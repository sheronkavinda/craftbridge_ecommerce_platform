package payment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	ErrMockUnavailable     = errors.New("mock checkout is unavailable")
	ErrNotMockAttempt      = errors.New("payment attempt is not a mock checkout")
	ErrMockAlreadyResolved = errors.New("mock payment attempt already resolved")
)

// MockAttemptResolver atomically resolves one owned local attempt and, for success,
// performs the existing order paid transition in the same transaction.
type MockAttemptResolver interface {
	ResolveMockAttempt(ctx context.Context, buyerID, attemptID string, outcome PaymentStatus,
		now time.Time, marker OrderPaidMarker, invalidTransition error) (*PaymentAttempt, error)
}

// EnableMockCheckout connects the existing order transition for local mock mode.
func (s *Service) EnableMockCheckout(marker OrderPaidMarker, invalidTransition error) {
	s.mockOrderMarker = marker
	s.mockInvalidTransition = invalidTransition
}

// ResolveMockPayment accepts only a buyer's pending local attempt. The amount and
// currency come from the stored order and attempt; the request supplies only outcome.
func (s *Service) ResolveMockPayment(ctx context.Context, actor Actor, attemptID string, outcome PaymentStatus) (*BuyerPaymentItem, error) {
	if s.provider == nil || s.provider.Name() != "local_mock" || s.mockOrderMarker == nil {
		return nil, ErrMockUnavailable
	}
	buyerID := strings.TrimSpace(actor.ID)
	if buyerID == "" {
		return nil, ErrUnauthorized
	}
	if !strings.EqualFold(strings.TrimSpace(actor.Role), "BUYER") {
		return nil, ErrForbidden
	}
	attemptID = strings.TrimSpace(attemptID)
	if attemptID == "" || len(attemptID) > 64 {
		return nil, ErrAttemptNotFound
	}
	if outcome != PaymentStatusSuccess && outcome != PaymentStatusFailed {
		return nil, fmt.Errorf("%w: outcome must be success or failure", ErrInvalidPaymentInput)
	}
	resolver, ok := s.repo.(MockAttemptResolver)
	if !ok {
		return nil, ErrProviderNotConfigured
	}
	if _, err := resolver.ResolveMockAttempt(ctx, buyerID, attemptID, outcome,
		s.nowFn(), s.mockOrderMarker, s.mockInvalidTransition); err != nil {
		return nil, err
	}
	return s.GetBuyerPayment(ctx, actor, attemptID)
}

// validateMockAttempt runs after the attempt row is locked. Repeating the same
// outcome is idempotent; changing a terminal outcome is refused.
func validateMockAttempt(buyerID string, attempt *PaymentAttempt, outcome PaymentStatus) (bool, error) {
	if attempt == nil || strings.TrimSpace(attempt.UserID) != buyerID {
		return false, ErrAttemptNotFound
	}
	if attempt.Provider != "local_mock" {
		return false, ErrNotMockAttempt
	}
	if attempt.Status == outcome {
		return true, nil
	}
	if attempt.Status != PaymentStatusPending {
		return false, ErrMockAlreadyResolved
	}
	return false, nil
}

func validateMockOrder(buyerID string, attempt *PaymentAttempt, order OrderForPayment, now time.Time) error {
	if strings.TrimSpace(order.UserID) != buyerID || order.OrderID != attempt.OrderID {
		return ErrAttemptNotFound
	}
	if !strings.EqualFold(strings.TrimSpace(order.Status), "PENDING_PAYMENT") ||
		!strings.EqualFold(strings.TrimSpace(order.PaymentStatus), "PENDING") ||
		order.ExpiresAt == nil || !now.Before(*order.ExpiresAt) {
		return ErrOrderNotPayable
	}
	if order.AmountCents != attempt.AmountCents ||
		!strings.EqualFold(strings.TrimSpace(order.Currency), strings.TrimSpace(attempt.Currency)) {
		return ErrAmountMismatch
	}
	return nil
}

// ResolveMockAttempt locks both the attempt and order rows. A successful mock
// resolution commits the existing MarkPaidTx transition and attempt status together.
func (r *Repository) ResolveMockAttempt(ctx context.Context, buyerID, attemptID string, outcome PaymentStatus,
	now time.Time, marker OrderPaidMarker, invalidTransition error) (*PaymentAttempt, error) {
	if marker == nil {
		return nil, ErrProviderNotConfigured
	}
	var resolved *PaymentAttempt
	err := r.RunInTx(ctx, func(txCtx context.Context) error {
		tx, ok := txCtx.Value(ctxKeyPgxTx{}).(pgx.Tx)
		if !ok || tx == nil {
			return ErrProviderNotConfigured
		}
		var lockedID string
		if err := tx.QueryRow(txCtx,
			"SELECT id::text FROM payment_attempts WHERE id::text = $1 FOR UPDATE", attemptID).Scan(&lockedID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrAttemptNotFound
			}
			return err
		}
		attempt, err := r.GetAttemptByID(txCtx, lockedID)
		if err != nil {
			return err
		}
		already, err := validateMockAttempt(buyerID, attempt, outcome)
		if err != nil {
			return err
		}
		if already {
			resolved = attempt
			return nil
		}

		orderID, err := strconv.ParseInt(attempt.OrderID, 10, 64)
		if err != nil || orderID <= 0 {
			return ErrOrderNotPayable
		}
		var lockedOrderID int64
		if err := tx.QueryRow(txCtx,
			"SELECT id FROM orders WHERE id = $1 FOR UPDATE", orderID).Scan(&lockedOrderID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrOrderNotFound
			}
			return err
		}
		order, err := r.GetOrderForPayment(txCtx, attempt.OrderID)
		if err != nil {
			return err
		}
		if err := validateMockOrder(buyerID, attempt, order, now); err != nil {
			return err
		}
		if outcome == PaymentStatusSuccess {
			if err := marker.MarkPaidTx(txCtx, tx, orderID); err != nil {
				if invalidTransition != nil && errors.Is(err, invalidTransition) {
					return ErrOrderNotPayable
				}
				return err
			}
		}
		var reason *string
		if outcome == PaymentStatusFailed {
			failure := "mock_failed"
			reason = &failure
		}
		updated, err := r.UpdateAttemptStatus(txCtx, attempt.ID, outcome, nil, reason, &now)
		if err != nil {
			return err
		}
		payload, _ := json.Marshal(map[string]string{"source": "local_test_checkout", "outcome": string(outcome)})
		_, _, err = r.InsertEventIfNew(txCtx, PaymentEvent{
			ID: generateEventID(), Provider: "local_mock",
			ProviderEventID: "mock:" + attempt.ID + ":" + string(outcome),
			AttemptID:       &attempt.ID, EventType: "MOCK_" + string(outcome),
			Payload: payload, SignatureValid: false, ProcessedAt: &now, CreatedAt: now,
		})
		if err != nil {
			return err
		}
		resolved = updated
		return nil
	})
	if err != nil {
		return nil, err
	}
	return resolved, nil
}
