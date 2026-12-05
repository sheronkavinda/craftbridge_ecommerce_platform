package payment

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestLocalMockProviderNeverVerifiesNotification(t *testing.T) {
	p := LocalMockProvider{}
	result, err := p.InitiatePayment(context.Background(), InitiateRequest{AttemptID: "att-test", AmountCents: 12345, Currency: "USD"})
	if err != nil || result.CheckoutURL != "/payments/test/att-test" || result.Method != "GET" || result.Fields["amount"] != "123.45" {
		t.Fatalf("unexpected local checkout: %+v, %v", result, err)
	}
	if _, err := p.VerifyNotification(NotificationInput{}); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("notification error = %v", err)
	}
}

type mockOrderMarker struct{}

func (mockOrderMarker) MarkPaidTx(context.Context, pgx.Tx, int64) error { return nil }

// inMemoryMockResolver exercises the service contract while production uses
// payment and order row locks in Repository.ResolveMockAttempt.
type inMemoryMockResolver struct {
	*fakePaymentRepo
	mu        sync.Mutex
	order     OrderForPayment
	paidCalls int
}

func (r *inMemoryMockResolver) GetAttemptByID(ctx context.Context, id string) (*PaymentAttempt, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.fakePaymentRepo.GetAttemptByID(ctx, id)
}

func (r *inMemoryMockResolver) ResolveMockAttempt(_ context.Context, buyerID, id string, outcome PaymentStatus,
	now time.Time, _ OrderPaidMarker, _ error) (*PaymentAttempt, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	attempt, err := r.fakePaymentRepo.GetAttemptByID(context.Background(), id)
	if err != nil {
		return nil, err
	}
	already, err := validateMockAttempt(buyerID, attempt, outcome)
	if err != nil {
		return nil, err
	}
	if already {
		return attempt, nil
	}
	if err := validateMockOrder(buyerID, attempt, r.order, now); err != nil {
		return nil, err
	}
	if outcome == PaymentStatusSuccess {
		r.paidCalls++
		r.order.Status = "PROCESSING"
		r.order.PaymentStatus = "PAID"
	}
	r.attempts[id].Status = outcome
	return r.fakePaymentRepo.GetAttemptByID(context.Background(), id)
}

func TestResolveMockPaymentBuyerAndRepeatedSubmissions(t *testing.T) {
	now := time.Now().UTC()
	expires := now.Add(time.Hour)
	repo := &inMemoryMockResolver{
		fakePaymentRepo: &fakePaymentRepo{attempts: map[string]*PaymentAttempt{
			"att-test": {ID: "att-test", OrderID: "42", UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusPending, AmountCents: 12345, Currency: "USD"},
		}},
		order: OrderForPayment{OrderID: "42", UserID: "buyer-1", Status: "PENDING_PAYMENT", PaymentStatus: "PENDING", ExpiresAt: &expires, AmountCents: 12345, Currency: "USD"},
	}
	svc := NewService(repo, &fakeOrderReader{}, LocalMockProvider{})
	svc.EnableMockCheckout(mockOrderMarker{}, nil)
	if _, err := svc.ResolveMockPayment(context.Background(), Actor{ID: "buyer-2", Role: "BUYER"}, "att-test", PaymentStatusSuccess); !errors.Is(err, ErrAttemptNotFound) {
		t.Fatalf("other buyer: %v", err)
	}
	if _, err := svc.ResolveMockPayment(context.Background(), Actor{ID: "buyer-1", Role: "SELLER"}, "att-test", PaymentStatusSuccess); !errors.Is(err, ErrForbidden) {
		t.Fatalf("seller: %v", err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			item, err := svc.ResolveMockPayment(context.Background(), Actor{ID: "buyer-1", Role: "BUYER"}, "att-test", PaymentStatusSuccess)
			if err != nil || item == nil || item.Status != PaymentStatusSuccess {
				t.Errorf("repeated success: item=%+v error=%v", item, err)
			}
		}()
	}
	wg.Wait()
	if repo.paidCalls != 1 {
		t.Fatalf("paid transition count = %d, want 1", repo.paidCalls)
	}
	if _, err := svc.ResolveMockPayment(context.Background(), Actor{ID: "buyer-1", Role: "BUYER"}, "att-test", PaymentStatusFailed); !errors.Is(err, ErrMockAlreadyResolved) {
		t.Fatalf("opposite outcome: %v", err)
	}
}

func TestResolveMockPaymentFailureLeavesOrderPending(t *testing.T) {
	now := time.Now().UTC()
	expires := now.Add(time.Hour)
	repo := &inMemoryMockResolver{
		fakePaymentRepo: &fakePaymentRepo{attempts: map[string]*PaymentAttempt{
			"att-fail": {ID: "att-fail", OrderID: "43", UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusPending, AmountCents: 500, Currency: "USD"},
		}},
		order: OrderForPayment{OrderID: "43", UserID: "buyer-1", Status: "PENDING_PAYMENT", PaymentStatus: "PENDING", ExpiresAt: &expires, AmountCents: 500, Currency: "USD"},
	}
	svc := NewService(repo, &fakeOrderReader{}, LocalMockProvider{})
	svc.EnableMockCheckout(mockOrderMarker{}, nil)
	actor := Actor{ID: "buyer-1", Role: "BUYER"}
	item, err := svc.ResolveMockPayment(context.Background(), actor, "att-fail", PaymentStatusFailed)
	if err != nil || item == nil || item.Status != PaymentStatusFailed {
		t.Fatalf("failed result: item=%+v error=%v", item, err)
	}
	if repo.paidCalls != 0 || repo.order.Status != "PENDING_PAYMENT" {
		t.Fatalf("failure changed order: %+v paid calls=%d", repo.order, repo.paidCalls)
	}
	if _, err := svc.ResolveMockPayment(context.Background(), actor, "att-fail", PaymentStatusFailed); err != nil {
		t.Fatalf("repeat failure: %v", err)
	}
	if repo.paidCalls != 0 {
		t.Fatalf("failure called paid transition %d times", repo.paidCalls)
	}
}

func TestValidateMockAttempt(t *testing.T) {
	base := PaymentAttempt{ID: "att-test", UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusPending}
	for _, tc := range []struct {
		name    string
		attempt PaymentAttempt
		outcome PaymentStatus
		already bool
		wantErr error
	}{
		{"success", base, PaymentStatusSuccess, false, nil},
		{"failure", base, PaymentStatusFailed, false, nil},
		{"payhere attempt", PaymentAttempt{UserID: "buyer-1", Provider: "payhere_sandbox", Status: PaymentStatusPending}, PaymentStatusSuccess, false, ErrNotMockAttempt},
		{"repeated success", PaymentAttempt{UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusSuccess}, PaymentStatusSuccess, true, nil},
		{"changed outcome", PaymentAttempt{UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusFailed}, PaymentStatusSuccess, false, ErrMockAlreadyResolved},
		{"expired", PaymentAttempt{UserID: "buyer-1", Provider: "local_mock", Status: PaymentStatusExpired}, PaymentStatusSuccess, false, ErrMockAlreadyResolved},
	} {
		t.Run(tc.name, func(t *testing.T) {
			already, err := validateMockAttempt("buyer-1", &tc.attempt, tc.outcome)
			if already != tc.already || !errors.Is(err, tc.wantErr) {
				t.Fatalf("got already=%t error=%v; want already=%t error=%v", already, err, tc.already, tc.wantErr)
			}
		})
	}
	if _, err := validateMockAttempt("other-buyer", &base, PaymentStatusSuccess); !errors.Is(err, ErrAttemptNotFound) {
		t.Fatalf("ownership error = %v", err)
	}
}

func TestValidateMockOrder(t *testing.T) {
	now := time.Now().UTC()
	expires := now.Add(time.Minute)
	attempt := &PaymentAttempt{OrderID: "42", UserID: "buyer-1", AmountCents: 12345, Currency: "USD"}
	base := OrderForPayment{OrderID: "42", UserID: "buyer-1", AmountCents: 12345, Currency: "USD", Status: "PENDING_PAYMENT", PaymentStatus: "PENDING", ExpiresAt: &expires}
	if err := validateMockOrder("buyer-1", attempt, base, now); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name   string
		change func(*OrderForPayment)
		want   error
	}{
		{"other buyer", func(o *OrderForPayment) { o.UserID = "other" }, ErrAttemptNotFound},
		{"cancelled", func(o *OrderForPayment) { o.Status = "CANCELLED" }, ErrOrderNotPayable},
		{"expired", func(o *OrderForPayment) { past := now.Add(-time.Second); o.ExpiresAt = &past }, ErrOrderNotPayable},
		{"amount changed", func(o *OrderForPayment) { o.AmountCents++ }, ErrAmountMismatch},
		{"currency changed", func(o *OrderForPayment) { o.Currency = "EUR" }, ErrAmountMismatch},
	} {
		t.Run(tc.name, func(t *testing.T) {
			order := base
			tc.change(&order)
			if err := validateMockOrder("buyer-1", attempt, order, now); !errors.Is(err, tc.want) {
				t.Fatalf("got %v; want %v", err, tc.want)
			}
		})
	}
}
