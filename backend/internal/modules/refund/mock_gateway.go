package refund

import (
	"context"
	"log"
	"strings"
)

// MockRefundGateway is a dev-only RefundGateway that immediately returns COMPLETED
// without contacting PayHere. It must never be enabled in production.
type MockRefundGateway struct{}

// NewMockRefundGateway creates a dev-only mock refund gateway.
func NewMockRefundGateway() *MockRefundGateway {
	return &MockRefundGateway{}
}

// RefundPayment returns a deterministic COMPLETED refund outcome using "mock-" + IdempotencyKey.
func (g *MockRefundGateway) RefundPayment(_ context.Context, input GatewayRefundInput) (GatewayRefundOutput, error) {
	return GatewayRefundOutput{
		ProviderRefundReference: "mock-" + input.IdempotencyKey,
		Status:                  GatewayOutcomeCompleted,
	}, nil
}

// SelectRefundGateway chooses between the real gateway and the dev-only mock gateway based on
// APP_ENV and REFUND_GATEWAY_MODE. Production refuses mock mode and keeps realGateway.
func SelectRefundGateway(appEnv, gatewayMode string, realGateway RefundGateway) (RefundGateway, bool) {
	if !strings.EqualFold(strings.TrimSpace(gatewayMode), "mock") {
		return realGateway, false
	}
	if strings.EqualFold(strings.TrimSpace(appEnv), "production") {
		log.Printf("WARNING: REFUND_GATEWAY_MODE=mock refused in APP_ENV=production; using real refund gateway")
		return realGateway, false
	}
	log.Printf("WARNING: REFUND_GATEWAY_MODE=mock is enabled (dev-only mock refund gateway active; no real provider refunds will be issued)")
	return NewMockRefundGateway(), true
}
