package refund

import (
	"context"
	"testing"
)

func TestMockRefundGateway_RefundPayment(t *testing.T) {
	t.Parallel()

	gw := NewMockRefundGateway()
	out, err := gw.RefundPayment(context.Background(), GatewayRefundInput{
		ProviderReference: "ph-123",
		AmountCents:       2500,
		Currency:          "USD",
		Reason:            "ARRIVED_DAMAGED",
		IdempotencyKey:    "ref-abc-001",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if out.Status != GatewayOutcomeCompleted {
		t.Errorf("got status %q, want %q", out.Status, GatewayOutcomeCompleted)
	}
	if out.ProviderRefundReference != "mock-ref-abc-001" {
		t.Errorf("got provider ref %q, want %q", out.ProviderRefundReference, "mock-ref-abc-001")
	}
}

func TestSelectRefundGateway(t *testing.T) {
	t.Parallel()

	realGw := &fakeRefundGateway{}

	t.Run("unset mode returns real gateway unchanged", func(t *testing.T) {
		t.Parallel()
		gw, isMock := SelectRefundGateway("development", "", realGw)
		if isMock {
			t.Fatal("expected isMock=false when REFUND_GATEWAY_MODE is empty")
		}
		if gw != realGw {
			t.Fatal("expected real gateway to be returned")
		}
	})

	t.Run("mock mode in development returns MockRefundGateway", func(t *testing.T) {
		t.Parallel()
		gw, isMock := SelectRefundGateway("development", "mock", realGw)
		if !isMock {
			t.Fatal("expected isMock=true in development with REFUND_GATEWAY_MODE=mock")
		}
		if _, ok := gw.(*MockRefundGateway); !ok {
			t.Fatalf("expected *MockRefundGateway, got %T", gw)
		}
	})

	t.Run("mock mode is refused in production and falls back to real gateway", func(t *testing.T) {
		t.Parallel()
		gw, isMock := SelectRefundGateway("production", "mock", realGw)
		if isMock {
			t.Fatal("expected isMock=false in production even when REFUND_GATEWAY_MODE=mock")
		}
		if gw != realGw {
			t.Fatal("expected real gateway to be returned in production")
		}
	})
}
