package audit

import (
	"context"
	"errors"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
)

var ErrInvalidAuditInput = errors.New("invalid audit log input")

// RepositoryStore defines the persistence contract required by the audit service.
type RepositoryStore interface {
	Create(ctx context.Context, input CreateAuditLogInput) (*AuditLog, error)
	List(ctx context.Context, filter ListAuditLogsFilter) ([]AuditLog, error)
}

// Service provides business logic for recording and querying append-only audit logs.
type Service struct {
	repo RepositoryStore
}

// NewService creates a new audit service.
func NewService(repo RepositoryStore) *Service {
	return &Service{repo: repo}
}

// LogAction sanitizes and validates inputs before persisting an immutable audit trail entry.
func (s *Service) LogAction(ctx context.Context, input CreateAuditLogInput) (*AuditLog, error) {
	input, err := normalizeAuditInput(input)
	if err != nil {
		return nil, err
	}
	return s.repo.Create(ctx, input)
}

// LogActionTx uses the same validation inside a caller's transaction.
func LogActionTx(ctx context.Context, tx pgx.Tx, input CreateAuditLogInput) error {
	input, err := normalizeAuditInput(input)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO audit_logs
		(actor_id, actor_name, action, target, outcome, request_id, details)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`, input.ActorID, input.ActorName,
		input.Action, input.Target, input.Outcome, input.RequestID, input.Details)
	return err
}

func normalizeAuditInput(input CreateAuditLogInput) (CreateAuditLogInput, error) {
	input.ActorID = sanitizeText(input.ActorID, 128)
	input.ActorName = sanitizeText(input.ActorName, 128)
	input.Action = strings.ToUpper(sanitizeText(input.Action, 64))
	input.Target = sanitizeText(input.Target, 256)
	input.Outcome = strings.ToUpper(sanitizeText(input.Outcome, 32))
	input.RequestID = sanitizeText(input.RequestID, 64)
	input.Details = sanitizeText(input.Details, 1024)

	if input.Action == "" || input.Target == "" {
		return input, ErrInvalidAuditInput
	}
	if input.ActorID == "" {
		input.ActorID = "system"
	}
	if input.ActorName == "" {
		input.ActorName = "System"
	}
	if input.Outcome != "SUCCESS" && input.Outcome != "FAILURE" {
		input.Outcome = "SUCCESS"
	}

	return input, nil
}

// ListLogs sanitizes filter parameters and returns append-only audit log entries.
func (s *Service) ListLogs(ctx context.Context, filter ListAuditLogsFilter) ([]AuditLog, error) {
	filter.ActorID = sanitizeText(filter.ActorID, 128)
	filter.Action = strings.ToUpper(sanitizeText(filter.Action, 64))
	filter.Outcome = strings.ToUpper(sanitizeText(filter.Outcome, 32))
	return s.repo.List(ctx, filter)
}

func sanitizeText(val string, maxRunes int) string {
	cleaned := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, val)
	trimmed := strings.TrimSpace(cleaned)
	if maxRunes > 0 {
		runes := []rune(trimmed)
		if len(runes) > maxRunes {
			return string(runes[:maxRunes])
		}
	}
	return trimmed
}
