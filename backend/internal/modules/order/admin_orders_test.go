package order

import (
	"context"
	"errors"
	"testing"
)

func TestListAdminOrdersValidatesFiltersBeforeSQL(t *testing.T) {
	service := NewService(nil, nil)
	for _, filter := range []AdminOrderFilter{
		{Limit: 0}, {Limit: 201}, {Limit: 20, Offset: -1},
		{Limit: 20, Status: "shipped"}, {Limit: 20, PaymentStatus: "success"},
	} {
		if _, err := service.ListAdminOrders(context.Background(), filter); !errors.Is(err, ErrInvalidOrder) {
			t.Fatalf("filter %+v: %v", filter, err)
		}
	}
}
