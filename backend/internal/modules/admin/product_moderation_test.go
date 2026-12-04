package admin

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"craftbridge/backend/internal/modules/catalog"

	"github.com/gin-gonic/gin"
)

type fakeProductModerator struct{ decisions int }

func (f *fakeProductModerator) ListPendingModeration(_ context.Context, limit, offset int) (*catalog.ModerationPage, error) {
	return &catalog.ModerationPage{Items: []catalog.ModerationItem{}, Limit: limit, Offset: offset}, nil
}
func (f *fakeProductModerator) ModerateProduct(_ context.Context, _ int64, _, _, _, _, _ string) (*catalog.Product, error) {
	f.decisions++
	return &catalog.Product{Status: "published"}, nil
}

func TestProductModerationAdminOnly(t *testing.T) {
	moderator := &fakeProductModerator{}
	router := gin.New()
	handler := NewHandler(NewService(&fakeAdminRepo{}, nil))
	handler.SetProductModerator(moderator)
	RegisterRoutes(router.Group("/api/v1"), handler)
	for _, route := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/v1/admin/products/pending", ""},
		{http.MethodPost, "/api/v1/admin/products/42/decision", `{"decision":"approve"}`},
	} {
		for _, role := range []string{"", "buyer", "admin"} {
			req := httptest.NewRequest(route.method, route.path, bytes.NewBufferString(route.body))
			if role != "" {
				req.Header.Set("X-Actor-Role", role)
				req.Header.Set("X-Actor-ID", "1")
			}
			if route.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			res := httptest.NewRecorder()
			router.ServeHTTP(res, req)
			want := http.StatusOK
			if role == "" {
				want = http.StatusUnauthorized
			} else if role == "buyer" {
				want = http.StatusForbidden
			}
			if res.Code != want {
				t.Fatalf("%s %s role %q: got %d want %d", route.method, route.path, role, res.Code, want)
			}
		}
	}
	if moderator.decisions != 1 {
		t.Fatalf("decisions: %d", moderator.decisions)
	}
	for _, path := range []string{"/api/v1/admin/products/pending?limit=0", "/api/v1/admin/products/pending?offset=-1"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		addAdminDevHeaders(req)
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d", path, res.Code)
		}
	}
	// Service validation must reject a missing reason before touching persistence.
	invalid := catalog.NewService(nil)
	if _, err := invalid.ModerateProduct(context.Background(), 42, "1", "Admin", "req", "reject", ""); err != catalog.ErrInvalidProductInput {
		t.Fatalf("missing reason: %v", err)
	}
}
