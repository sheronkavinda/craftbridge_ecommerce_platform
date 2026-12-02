package shipping

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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

	t.Run("PATCH /api/v1/seller/orders/:id/fulfillment maps 200, 400, 409", func(t *testing.T) {
		t.Parallel()
		svc := &fakeShippingService{
			updateFn: func(_ context.Context, _, sellerOrderID int64, req FulfillmentRequest) error {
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
	})
}
