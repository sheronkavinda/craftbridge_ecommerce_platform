package shipping

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type fakeShippingService struct {
	listFn   func(ctx context.Context, sellerUserID int64) ([]SellerOrderView, error)
	getFn    func(ctx context.Context, sellerUserID, sellerOrderID int64) (*SellerOrderView, error)
	updateFn func(ctx context.Context, sellerUserID, sellerOrderID int64, req FulfillmentRequest) error
	trackFn  func(ctx context.Context, buyerID, orderID int64) ([]TrackingInfo, error)
}

func (f *fakeShippingService) ListSellerOrders(ctx context.Context, sellerUserID int64) ([]SellerOrderView, error) {
	return f.listFn(ctx, sellerUserID)
}
func (f *fakeShippingService) GetSellerOrder(ctx context.Context, sellerUserID, sellerOrderID int64) (*SellerOrderView, error) {
	return f.getFn(ctx, sellerUserID, sellerOrderID)
}
func (f *fakeShippingService) UpdateFulfillment(ctx context.Context, sellerUserID, sellerOrderID int64, req FulfillmentRequest) error {
	return f.updateFn(ctx, sellerUserID, sellerOrderID, req)
}
func (f *fakeShippingService) GetBuyerTracking(ctx context.Context, buyerID, orderID int64) ([]TrackingInfo, error) {
	return f.trackFn(ctx, buyerID, orderID)
}
func (f *fakeShippingService) GetSellerShippingRate(context.Context, int64, string) (*ShippingRate, error) {
	return nil, nil
}
func (f *fakeShippingService) UpsertSellerShippingRate(context.Context, int64, string, UpsertShippingRateRequest) (*ShippingRate, error) {
	return nil, nil
}

func setupShippingTestRouter(svc ServiceContract, userID int64) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	v1 := r.Group("/api/v1")
	auth := func(c *gin.Context) {
		if userID > 0 {
			c.Set("user_id", userID)
		}
		c.Next()
	}
	RegisterRoutes(v1, NewHandler(svc), auth)
	return r
}

func TestSellerShippingHandlers(t *testing.T) {
	t.Parallel()

	sampleOrder := SellerOrderView{
		ID:              101,
		OrderID:         42,
		ShopID:          10,
		ShopName:        "Serendib Studio",
		SubtotalCents:   6000,
		ShippingCents:   800,
		Currency:        "USD",
		Status:          "processing",
		PaymentStatus:   "paid",
		BuyerName:       "Olivia Reed",
		CreatedAt:       time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC),
		AddressSnapshot: json.RawMessage(`{"full_name":"Olivia Reed","city":"Austin","state":"TX"}`),
		Items: []SellerOrderItem{
			{ID: 1, ProductID: 55, Title: "Ceramic Serving Bowl", UnitPriceCents: 6000, Quantity: 1, LineTotalCents: 6000},
		},
		Events: []ShipmentEvent{},
	}

	t.Run("GET /api/v1/seller/orders returns enriched SellerOrderView items", func(t *testing.T) {
		t.Parallel()
		svc := &fakeShippingService{
			listFn: func(_ context.Context, sellerUserID int64) ([]SellerOrderView, error) {
				if sellerUserID != 7 {
					t.Fatalf("got sellerUserID %d, want 7", sellerUserID)
				}
				return []SellerOrderView{sampleOrder}, nil
			},
		}
		router := setupShippingTestRouter(svc, 7)
		req := httptest.NewRequest(http.MethodGet, "/api/v1/seller/orders", nil)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("got status %d, want 200", rec.Code)
		}
		var resp struct {
			Items []SellerOrderView `json:"items"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(resp.Items) != 1 || resp.Items[0].BuyerName != "Olivia Reed" || len(resp.Items[0].Items) != 1 {
			t.Fatalf("unexpected items: %+v", resp.Items)
		}
	})

	t.Run("GET /api/v1/seller/orders/:id returns 200 and 404 on missing", func(t *testing.T) {
		t.Parallel()
		svc := &fakeShippingService{
			getFn: func(_ context.Context, _, sellerOrderID int64) (*SellerOrderView, error) {
				if sellerOrderID == 101 {
					return &sampleOrder, nil
				}
				return nil, ErrShipmentNotFound
			},
		}
		router := setupShippingTestRouter(svc, 7)

		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/seller/orders/101", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("got status %d, want 200", rec.Code)
		}

		rec404 := httptest.NewRecorder()
		router.ServeHTTP(rec404, httptest.NewRequest(http.MethodGet, "/api/v1/seller/orders/999", nil))
		if rec404.Code != http.StatusNotFound {
			t.Fatalf("got status %d, want 404", rec404.Code)
		}
	})

	t.Run("PATCH /api/v1/seller/orders/:id/fulfillment maps 200, 409 state conflict, and 409 fully refunded", func(t *testing.T) {
		t.Parallel()
		svc := &fakeShippingService{
			updateFn: func(_ context.Context, _, sellerOrderID int64, req FulfillmentRequest) error {
				if sellerOrderID == 202 {
					return ErrOrderFullyRefunded
				}
				if sellerOrderID == 101 && req.Status == "shipped" {
					return nil
				}
				if req.Status == "delivered" {
					return ErrFulfillmentState
				}
				return ErrInvalidShipment
			},
		}
		router := setupShippingTestRouter(svc, 7)

		bodyOk := []byte(`{"status":"shipped","carrier":"Sri Lanka Post","tracking_number":"LK123456789"}`)
		reqOk := httptest.NewRequest(http.MethodPatch, "/api/v1/seller/orders/101/fulfillment", bytes.NewReader(bodyOk))
		reqOk.Header.Set("Content-Type", "application/json")
		recOk := httptest.NewRecorder()
		router.ServeHTTP(recOk, reqOk)
		if recOk.Code != http.StatusOK {
			t.Fatalf("got status %d, want 200", recOk.Code)
		}

		bodyConflict := []byte(`{"status":"delivered"}`)
		reqConflict := httptest.NewRequest(http.MethodPatch, "/api/v1/seller/orders/101/fulfillment", bytes.NewReader(bodyConflict))
		reqConflict.Header.Set("Content-Type", "application/json")
		recConflict := httptest.NewRecorder()
		router.ServeHTTP(recConflict, reqConflict)
		if recConflict.Code != http.StatusConflict {
			t.Fatalf("got status %d, want 409", recConflict.Code)
		}

		reqRefunded := httptest.NewRequest(http.MethodPatch, "/api/v1/seller/orders/202/fulfillment", bytes.NewReader(bodyOk))
		reqRefunded.Header.Set("Content-Type", "application/json")
		recRefunded := httptest.NewRecorder()
		router.ServeHTTP(recRefunded, reqRefunded)
		if recRefunded.Code != http.StatusConflict {
			t.Fatalf("got status %d, want 409", recRefunded.Code)
		}
		var errBody map[string]string
		if err := json.Unmarshal(recRefunded.Body.Bytes(), &errBody); err != nil {
			t.Fatalf("unmarshal error: %v", err)
		}
		if errBody["error"] != ErrOrderFullyRefunded.Error() {
			t.Fatalf("got error %q, want %q", errBody["error"], ErrOrderFullyRefunded.Error())
		}
	})
}

func TestValidateFulfillmentTransition(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name                 string
		currentStatus        string
		targetStatus         string
		suborderTotalCents   int64
		completedRefundCents int64
		wantErr              error
	}{
		{
			name:                 "fully refunded order blocks shipping with ErrOrderFullyRefunded",
			currentStatus:        "processing",
			targetStatus:         "shipped",
			suborderTotalCents:   3200,
			completedRefundCents: 3200,
			wantErr:              ErrOrderFullyRefunded,
		},
		{
			name:                 "partially refunded order remains shippable",
			currentStatus:        "processing",
			targetStatus:         "shipped",
			suborderTotalCents:   3200,
			completedRefundCents: 1000,
			wantErr:              nil,
		},
		{
			name:                 "not refunded order ships cleanly",
			currentStatus:        "processing",
			targetStatus:         "shipped",
			suborderTotalCents:   3200,
			completedRefundCents: 0,
			wantErr:              nil,
		},
		{
			name:                 "delivered after shipped works when not fully refunded",
			currentStatus:        "shipped",
			targetStatus:         "delivered",
			suborderTotalCents:   3200,
			completedRefundCents: 0,
			wantErr:              nil,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			err := validateFulfillmentTransition(
				"paid",
				"processing",
				tc.currentStatus,
				tc.targetStatus,
				tc.suborderTotalCents,
				tc.completedRefundCents,
			)
			if err != tc.wantErr {
				t.Fatalf("got err %v, want %v", err, tc.wantErr)
			}
		})
	}
}

func TestRefundLookupSQLParameterCasts(t *testing.T) {
	t.Parallel()

	t.Run("querySellerOrdersSQL types $1 and $2 consistently as bigint", func(t *testing.T) {
		t.Parallel()
		for _, bad := range []string{"$1::text", "$2::text"} {
			if strings.Contains(querySellerOrdersSQL, bad) {
				t.Fatalf("querySellerOrdersSQL must not cast parameter directly to text (%s)", bad)
			}
		}
		for _, want := range []string{
			"rf.order_id = o.id::text",
			"rf.seller_id = ($1::bigint)::text",
			"shop.owner_user_id = $1::bigint",
			"($2::bigint = 0 OR so.id = $2::bigint)",
		} {
			if !strings.Contains(querySellerOrdersSQL, want) {
				t.Fatalf("querySellerOrdersSQL missing expected cast %q", want)
			}
		}
	})

	t.Run("queryCompletedRefundsSQL types $1 and $2 consistently as bigint", func(t *testing.T) {
		t.Parallel()
		for _, bad := range []string{"$1::text", "$2::text"} {
			if strings.Contains(queryCompletedRefundsSQL, bad) {
				t.Fatalf("queryCompletedRefundsSQL must not cast parameter directly to text (%s)", bad)
			}
		}
		for _, want := range []string{
			"rf.order_id = ($1::bigint)::text",
			"rf.seller_id = ($2::bigint)::text",
			"so2.order_id = $1::bigint",
		} {
			if !strings.Contains(queryCompletedRefundsSQL, want) {
				t.Fatalf("queryCompletedRefundsSQL missing expected cast %q", want)
			}
		}
	})
}
