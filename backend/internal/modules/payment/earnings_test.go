package payment

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type fakeSellerSalesReader struct {
	sellerMap map[string]string
	orders    map[string][]SellerPaidOrderRow
	payouts   map[string][]SellerPayoutRecord
	paidSums  map[string]int64
}

func (f *fakeSellerSalesReader) ResolveSellerID(_ context.Context, actorID string) (string, error) {
	if f.sellerMap != nil {
		if mapped, ok := f.sellerMap[actorID]; ok && mapped != "" {
			return mapped, nil
		}
	}
	return actorID, nil
}

func (f *fakeSellerSalesReader) ListSellerPaidOrders(_ context.Context, sellerID string) ([]SellerPaidOrderRow, error) {
	if f.orders != nil {
		if rows, ok := f.orders[sellerID]; ok {
			return rows, nil
		}
	}
	return []SellerPaidOrderRow{}, nil
}

func (f *fakeSellerSalesReader) ListSellerPayouts(_ context.Context, sellerID string) ([]SellerPayoutRecord, int64, error) {
	if f.payouts != nil {
		if p, ok := f.payouts[sellerID]; ok {
			return p, f.paidSums[sellerID], nil
		}
	}
	return []SellerPayoutRecord{}, 0, nil
}

func TestComputeCommissionCents_Rounding(t *testing.T) {
	t.Parallel()

	cases := []struct {
		merchandise int64
		percent     int
		want        int64
	}{
		{merchandise: 333, percent: 10, want: 33},
		{merchandise: 335, percent: 10, want: 34},
		{merchandise: 334, percent: 10, want: 33},
		{merchandise: 10000, percent: 10, want: 1000},
		{merchandise: 1999, percent: 10, want: 200},
		{merchandise: 0, percent: 10, want: 0},
		{merchandise: 5000, percent: 0, want: 0},
	}

	for _, tc := range cases {
		got := ComputeCommissionCents(tc.merchandise, tc.percent)
		if got != tc.want {
			t.Errorf("ComputeCommissionCents(%d, %d) = %d, want %d", tc.merchandise, tc.percent, got, tc.want)
		}
	}
}

func TestSellerEarnings_CalculationIsolationRangeAndRBAC(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 11, 17, 12, 0, 0, 0, time.UTC)

	// Hold boundary is 7 days (holdCutoff = now - 7d):
	// - Order A (paid 2 days ago): within hold (< 7d) -> Pending
	//   merchandise = 10000, shipping = 500, completed_refund = 0, effective_merch = 10000, commission(10%) = 1000 -> net = 9500 (COMPLETED)
	// - Order B (paid 10 days ago): older than hold (>= 7d) -> Available
	//   merchandise = 20000, shipping = 0, completed_refund = 5000, effective_merch = 15000, commission(10%) = 1500 -> net = 13500 (COMPLETED)
	// - Order C (paid 45 days ago): older than 30d range, but included in all-time summary Available!
	//   merchandise = 5000, shipping = 0, completed_refund = 5000 (full refund), effective_merch = 0, commission(10%) = 0 -> net = 0 (REFUNDED)
	salesReader := &fakeSellerSalesReader{
		sellerMap: map[string]string{
			"seller-u1": "seller-001",
			"seller-u2": "seller-002",
		},
		orders: map[string][]SellerPaidOrderRow{
			"seller-001": {
				{
					OrderID:          "order-A",
					OrderNumber:      "ORD-A",
					ProductTitle:     "Handcarved Teak Mask",
					PaidAt:           now.Add(-2 * 24 * time.Hour),
					MerchandiseCents: 10000,
					ShippingCents:    500,
					CompletedRefunds: 0,
					Currency:         "USD",
					PaymentAttemptID: "att-A",
				},
				{
					OrderID:          "order-B",
					OrderNumber:      "ORD-B",
					ProductTitle:     "Brass Oil Lamp",
					PaidAt:           now.Add(-10 * 24 * time.Hour),
					MerchandiseCents: 20000,
					ShippingCents:    0,
					CompletedRefunds: 5000,
					Currency:         "USD",
					PaymentAttemptID: "att-B",
				},
				{
					OrderID:          "order-C",
					OrderNumber:      "ORD-C",
					ProductTitle:     "Batik Wall Hanging",
					PaidAt:           now.Add(-45 * 24 * time.Hour),
					MerchandiseCents: 5000,
					ShippingCents:    0,
					CompletedRefunds: 5000,
					Currency:         "USD",
					PaymentAttemptID: "att-C",
				},
			},
			"seller-002": {
				{
					OrderID:          "order-other-seller",
					OrderNumber:      "ORD-OTHER",
					ProductTitle:     "Handloom Sarong",
					PaidAt:           now.Add(-1 * 24 * time.Hour),
					MerchandiseCents: 99000,
					ShippingCents:    0,
					CompletedRefunds: 0,
					Currency:         "USD",
					PaymentAttemptID: "att-other",
				},
			},
		},
	}

	svc := NewService(&fakePaymentRepo{}, &fakeOrderReader{}, validSandboxProvider())
	svc.SetSellerSalesReader(salesReader)
	svc.SetEarningsConfig(10, 7)
	svc.nowFn = func() time.Time { return now }
	router := setupPaymentTestRouter(svc)

	t.Run("default 30d range computes all-time summary (pending vs available, paid=0) and filters transactions to 30d with seller isolation", func(t *testing.T) {
		t.Parallel()

		req := httptest.NewRequest(http.MethodGet, "/api/v1/seller/earnings", nil)
		req.Header.Set("X-Actor-Role", "seller")
		req.Header.Set("X-Actor-ID", "seller-u1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("got HTTP %d, want 200 (body: %s)", rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "order-other-seller") {
			t.Fatalf("seller-u1 response leaked seller-002's order: %s", rec.Body.String())
		}

		var resp struct {
			Data SellerEarningsPayload `json:"data"`
			Meta PaginationMeta        `json:"meta"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal earnings response: %v", err)
		}

		// Summary is all-time:
		// Pending = Order A (9500)
		// Available = Order B (13500) + Order C (0) = 13500
		// Paid = 0 (no payouts table)
		if resp.Data.Summary.PendingCents != 9500 {
			t.Errorf("got pending_cents %d, want 9500", resp.Data.Summary.PendingCents)
		}
		if resp.Data.Summary.AvailableCents != 13500 {
			t.Errorf("got available_cents %d, want 13500", resp.Data.Summary.AvailableCents)
		}
		if resp.Data.Summary.PaidCents != 0 || len(resp.Data.Payouts) != 0 {
			t.Errorf("expected paid_cents=0 and empty payouts, got %d / %v", resp.Data.Summary.PaidCents, resp.Data.Payouts)
		}

		// Transactions in 30d range: Order A and Order B (2 items; Order C is 45d old)
		if resp.Meta.Total != 2 || len(resp.Data.Transactions) != 2 {
			t.Fatalf("got %d transactions (total %d) for 30d range, want 2", len(resp.Data.Transactions), resp.Meta.Total)
		}
		if resp.Data.Transactions[0].OrderID != "order-A" || resp.Data.Transactions[0].NetCents != 9500 || resp.Data.Transactions[0].Status != "COMPLETED" {
			t.Errorf("unexpected tx[0]: %+v", resp.Data.Transactions[0])
		}
		if resp.Data.Transactions[1].OrderID != "order-B" || resp.Data.Transactions[1].CommissionCents != 1500 || resp.Data.Transactions[1].NetCents != 13500 {
			t.Errorf("unexpected tx[1]: %+v", resp.Data.Transactions[1])
		}
	})

	t.Run("range_days=90 includes older order with status REFUNDED and pagination works", func(t *testing.T) {
		t.Parallel()

		req := httptest.NewRequest(http.MethodGet, "/api/v1/seller/earnings?range_days=90&page=2&page_size=2", nil)
		req.Header.Set("X-Actor-Role", "seller")
		req.Header.Set("X-Actor-ID", "seller-u1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("got HTTP %d, want 200", rec.Code)
		}
		var resp struct {
			Data SellerEarningsPayload `json:"data"`
			Meta PaginationMeta        `json:"meta"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)

		if resp.Meta.Total != 3 || resp.Meta.Page != 2 || len(resp.Data.Transactions) != 1 {
			t.Fatalf("unexpected page 2 meta/transactions: meta=%+v len=%d", resp.Meta, len(resp.Data.Transactions))
		}
		txC := resp.Data.Transactions[0]
		if txC.OrderID != "order-C" || txC.Status != "REFUNDED" || txC.CommissionCents != 0 || txC.NetCents != 0 {
			t.Errorf("expected order-C with status REFUNDED, commission_cents=0, and net_cents=0, got %+v", txC)
		}
	})

	t.Run("invalid range_days returns 400 and non-seller role returns 403", func(t *testing.T) {
		t.Parallel()

		reqInvalidRange := httptest.NewRequest(http.MethodGet, "/api/v1/seller/earnings?range_days=15", nil)
		reqInvalidRange.Header.Set("X-Actor-Role", "seller")
		reqInvalidRange.Header.Set("X-Actor-ID", "seller-u1")
		recInvalid := httptest.NewRecorder()
		router.ServeHTTP(recInvalid, reqInvalidRange)
		if recInvalid.Code != http.StatusBadRequest {
			t.Errorf("range_days=15 got HTTP %d, want 400", recInvalid.Code)
		}

		for _, role := range []string{"buyer", "admin"} {
			reqRole := httptest.NewRequest(http.MethodGet, "/api/v1/seller/earnings", nil)
			reqRole.Header.Set("X-Actor-Role", role)
			reqRole.Header.Set("X-Actor-ID", role+"-001")
			recRole := httptest.NewRecorder()
			router.ServeHTTP(recRole, reqRole)
			if recRole.Code != http.StatusForbidden {
				t.Errorf("role %s got HTTP %d, want 403", role, recRole.Code)
			}
		}
	})
}

func TestSellerEarnings_CommissionAfterRefunds(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)

	cases := []struct {
		name           string
		commissionPct  int
		merchCents     int64
		shippingCents  int64
		refundCents    int64
		wantCommission int64
		wantNet        int64
		wantStatus     string
	}{
		{
			name:           "no refund charges commission on full merchandise",
			commissionPct:  10,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    0,
			wantCommission: 250,
			wantNet:        2950,
			wantStatus:     "COMPLETED",
		},
		{
			name:           "partial refund reduces effective merchandise before commission",
			commissionPct:  10,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    1000,
			wantCommission: 150,
			wantNet:        2050,
			wantStatus:     "COMPLETED",
		},
		{
			name:           "full refund including shipping gives 0 commission and 0 net",
			commissionPct:  10,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    3200,
			wantCommission: 0,
			wantNet:        0,
			wantStatus:     "REFUNDED",
		},
		{
			name:           "refund larger than merchandise caps refundedMerch at merchandiseCents",
			commissionPct:  10,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    2800,
			wantCommission: 0,
			wantNet:        400,
			wantStatus:     "COMPLETED",
		},
		{
			name:           "multiple partial refunds summed (e.g. 600 + 400 = 1000) yield same net",
			commissionPct:  10,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    600 + 400,
			wantCommission: 150,
			wantNet:        2050,
			wantStatus:     "COMPLETED",
		},
		{
			name:           "zero commission rate charges 0 commission",
			commissionPct:  0,
			merchCents:     2500,
			shippingCents:  700,
			refundCents:    1000,
			wantCommission: 0,
			wantNet:        2200,
			wantStatus:     "COMPLETED",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			salesReader := &fakeSellerSalesReader{
				orders: map[string][]SellerPaidOrderRow{
					"seller-u1": {
						{
							OrderID:          "2",
							OrderNumber:      "2",
							ProductTitle:     "Handwoven Basket",
							PaidAt:           now.Add(-24 * time.Hour),
							MerchandiseCents: tc.merchCents,
							ShippingCents:    tc.shippingCents,
							CompletedRefunds: tc.refundCents,
							Currency:         "USD",
							PaymentAttemptID: "att-2",
						},
					},
				},
			}

			svc := NewService(&fakePaymentRepo{}, &fakeOrderReader{}, validSandboxProvider())
			svc.SetSellerSalesReader(salesReader)
			svc.SetEarningsConfig(tc.commissionPct, 7)
			svc.nowFn = func() time.Time { return now }

			payload, _, err := svc.GetSellerEarnings(context.Background(), Actor{ID: "seller-u1", Role: "SELLER"}, 30, 1, 20)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if len(payload.Transactions) != 1 {
				t.Fatalf("got %d transactions, want 1", len(payload.Transactions))
			}

			tx := payload.Transactions[0]
			if tx.CommissionCents != tc.wantCommission {
				t.Errorf("got commission_cents %d, want %d", tx.CommissionCents, tc.wantCommission)
			}
			if tx.RefundCents != tc.refundCents {
				t.Errorf("got refund_cents %d, want %d", tx.RefundCents, tc.refundCents)
			}
			if tx.NetCents != tc.wantNet {
				t.Errorf("got net_cents %d, want %d", tx.NetCents, tc.wantNet)
			}
			if tx.Status != tc.wantStatus {
				t.Errorf("got status %q, want %q", tx.Status, tc.wantStatus)
			}
			if payload.Summary.PendingCents != tc.wantNet {
				t.Errorf("got summary pending_cents %d, want %d", payload.Summary.PendingCents, tc.wantNet)
			}
		})
	}
}
