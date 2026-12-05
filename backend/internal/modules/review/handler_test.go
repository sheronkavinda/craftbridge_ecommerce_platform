package review

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	platformhttp "craftbridge/backend/internal/platform/http"

	"github.com/gin-gonic/gin"
)

type handlerStore struct{ createErr error }

func (s handlerStore) Create(_ context.Context, _, _ int64, _ CreateRequest) (*PublicReview, error) {
	if s.createErr != nil {
		return nil, s.createErr
	}
	return &PublicReview{ID: 1, Rating: 5, Title: "Lovely bowl", Text: "Carefully made."}, nil
}

func (handlerStore) ListPublic(_ context.Context, _ int64) (*PublicPage, error) {
	return &PublicPage{Items: []PublicReview{}}, nil
}

func TestCreateReviewConflictResponse(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	handler := NewHandler(NewService(handlerStore{createErr: ErrDuplicate}))
	router.POST("/me/order-items/:itemID/review", func(c *gin.Context) {
		c.Set(platformhttp.ContextKeyActorID, "42")
		handler.Create(c)
	})
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/me/order-items/77/review",
		strings.NewReader(`{"rating":5,"title":"Lovely bowl","text":"Carefully made."}`))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusConflict {
		t.Fatalf("status=%d body=%s", recorder.Code, recorder.Body.String())
	}
	var body map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil || body["error"] != ErrDuplicate.Error() {
		t.Fatalf("unclear duplicate response: %v %+v", err, body)
	}
}
