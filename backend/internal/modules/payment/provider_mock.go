package payment

import (
	"context"
	"fmt"
	"net/url"
	"strings"
)

// LocalMockProvider creates a checkout descriptor that never leaves this application.
type LocalMockProvider struct{}

func (LocalMockProvider) Name() string { return "local_mock" }

func (LocalMockProvider) InitiatePayment(_ context.Context, req InitiateRequest) (InitiateResult, error) {
	id := strings.TrimSpace(req.AttemptID)
	if id == "" || req.AmountCents <= 0 {
		return InitiateResult{}, fmt.Errorf("%w: mock attempt id and amount are required", ErrInvalidPaymentInput)
	}
	currency := strings.ToUpper(strings.TrimSpace(req.Currency))
	if currency == "" {
		currency = "USD"
	}
	return InitiateResult{
		ProviderReference: id,
		CheckoutURL:       "/payments/test/" + url.PathEscape(id),
		Method:            "GET",
		Fields: map[string]string{
			"amount":   FormatCentsDecimal(req.AmountCents),
			"currency": currency,
		},
	}, nil
}

// Mock checkout is resolved only by the authenticated buyer endpoint.
func (LocalMockProvider) VerifyNotification(NotificationInput) (VerifiedEvent, error) {
	return VerifiedEvent{}, ErrInvalidSignature
}

func (LocalMockProvider) QueryStatus(_ context.Context, providerRef string) (ProviderStatus, error) {
	return ProviderStatus{ProviderReference: providerRef, Status: PaymentStatusPending}, nil
}
