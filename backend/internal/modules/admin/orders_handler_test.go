package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"craftbridge/backend/internal/modules/order"

	"github.com/gin-gonic/gin"
)

type fakeAdminOrderReader struct {
	filter    order.AdminOrderFilter
	page      *order.AdminOrderPage
	detail    *order.AdminOrderDetail
	detailErr error
}

func TestAdminOrderDetailRoute(t *testing.T) {
	reader := &fakeAdminOrderReader{detail: &order.AdminOrderDetail{ID: 42, Currency: "USD",
		SellerOrders: []order.AdminSellerOrderDetail{}, Payment: order.AdminPaymentDetail{Refunds: []order.AdminRefundDetail{}}}}
	router := adminOrderRouter(reader)
	request := func(path, role string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if role != "" {
			req.Header.Set("X-Actor-Role", role)
			req.Header.Set("X-Actor-ID", "1")
		}
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		return res
	}
	path := "/api/v1/admin/orders/42"
	if got := request(path, "").Code; got != http.StatusUnauthorized {
		t.Fatalf("signed out: %d", got)
	}
	if got := request(path, "buyer").Code; got != http.StatusForbidden {
		t.Fatalf("buyer: %d", got)
	}
	if got := request(path, "admin").Code; got != http.StatusOK {
		t.Fatalf("admin: %d", got)
	}
	for _, bad := range []string{"0", "-1", "abc", "999999999999999999999"} {
		if got := request("/api/v1/admin/orders/"+bad, "admin").Code; got != http.StatusBadRequest {
			t.Fatalf("id %s: %d", bad, got)
		}
	}
	reader.detailErr = order.ErrOrderNotFound
	if got := request(path, "admin").Code; got != http.StatusNotFound {
		t.Fatalf("missing: %d", got)
	}
	reader.detailErr = errors.New("database failure")
	if got := request(path, "admin").Code; got != http.StatusInternalServerError {
		t.Fatalf("error: %d", got)
	}
}

func (f *fakeAdminOrderReader) GetAdminOrderDetail(_ context.Context, _ int64) (*order.AdminOrderDetail, error) {
	return f.detail, f.detailErr
}

func (f *fakeAdminOrderReader) ListAdminOrders(_ context.Context, filter order.AdminOrderFilter) (*order.AdminOrderPage, error) {
	f.filter = filter
	return f.page, nil
}

func adminOrderRouter(reader AdminOrderReader) *gin.Engine {
	engine := gin.New()
	RegisterRoutes(engine.Group("/api/v1"), NewHandler(NewService(&fakeAdminRepo{}, nil), reader))
	return engine
}

func TestAdminOrdersRoute(t *testing.T) {
	reader := &fakeAdminOrderReader{page: &order.AdminOrderPage{
		Items: []order.AdminOrderSummary{{ID: 42, Status: "processing", PaymentStatus: "paid", GrandTotalCents: 4200,
			Currency: "USD", CreatedAt: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC), SellerOrderCount: 2}},
		Total: 1, Limit: 20, Offset: 0,
	}}
	router := adminOrderRouter(reader)
	request := func(path, role string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if role != "" {
			req.Header.Set("X-Actor-Role", role)
			req.Header.Set("X-Actor-ID", "1")
		}
		response := httptest.NewRecorder()
		router.ServeHTTP(response, req)
		return response
	}
	path := "/api/v1/admin/orders?status=PROCESSING&payment_status=PAID&limit=20&offset=0"
	if got := request(path, "").Code; got != http.StatusUnauthorized {
		t.Fatalf("signed-out status: %d", got)
	}
	if got := request(path, "buyer").Code; got != http.StatusForbidden {
		t.Fatalf("buyer status: %d", got)
	}
	res := request(path, "admin")
	if res.Code != http.StatusOK {
		t.Fatalf("admin status: %d %s", res.Code, res.Body.String())
	}
	if reader.filter.Status != "processing" || reader.filter.PaymentStatus != "paid" || reader.filter.Limit != 20 || reader.filter.Offset != 0 {
		t.Fatalf("filter: %+v", reader.filter)
	}
	var body struct {
		Data order.AdminOrderPage `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Data.Total != 1 || len(body.Data.Items) != 1 || body.Data.Items[0].SellerOrderCount != 2 {
		t.Fatalf("page: %+v", body.Data)
	}
	if strings.Contains(res.Body.String(), "address") || strings.Contains(res.Body.String(), "contact") {
		t.Fatal("private details in response")
	}
	for _, query := range []string{"limit=0", "limit=201", "limit=abc", "offset=-1", "offset=abc"} {
		if got := request("/api/v1/admin/orders?"+query, "admin").Code; got != http.StatusBadRequest {
			t.Fatalf("%s: %d", query, got)
		}
	}
	invalidRouter := adminOrderRouter(order.NewService(nil, nil))
	for _, query := range []string{"status=shipped", "payment_status=success"} {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/orders?"+query, nil)
		addAdminDevHeaders(req)
		response := httptest.NewRecorder()
		invalidRouter.ServeHTTP(response, req)
		if response.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d", query, response.Code)
		}
	}
}
