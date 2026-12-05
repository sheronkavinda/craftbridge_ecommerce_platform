package review

import (
	"context"
	"strings"
	"unicode/utf8"
)

type Store interface {
	Create(context.Context, int64, int64, CreateRequest) (*PublicReview, error)
	ListPublic(context.Context, int64) (*PublicPage, error)
}

type Service struct{ store Store }

func NewService(store Store) *Service { return &Service{store: store} }

func (s *Service) Create(ctx context.Context, buyerID, orderItemID int64, request CreateRequest) (*PublicReview, error) {
	request.Title = strings.TrimSpace(request.Title)
	request.Text = strings.TrimSpace(request.Text)
	titleLength := utf8.RuneCountInString(request.Title)
	textLength := utf8.RuneCountInString(request.Text)
	if buyerID <= 0 || orderItemID <= 0 || request.Rating < 1 || request.Rating > 5 ||
		titleLength < 3 || titleLength > 120 || textLength < 10 || textLength > 2000 {
		return nil, ErrInvalidInput
	}
	return s.store.Create(ctx, buyerID, orderItemID, request)
}

func (s *Service) ListPublic(ctx context.Context, productID int64) (*PublicPage, error) {
	if productID <= 0 {
		return nil, ErrProductNotFound
	}
	return s.store.ListPublic(ctx, productID)
}
