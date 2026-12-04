package order

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	ErrInvalidOrder         = errors.New("invalid order request")
	ErrEmptyCart            = errors.New("cart is empty")
	ErrInvalidAddress       = errors.New("invalid delivery address")
	ErrStockUnavailable     = errors.New("product unavailable or insufficient stock")
	ErrOrderNotFound        = errors.New("order not found")
	ErrInvalidTransition    = errors.New("invalid order state transition")
	ErrInventoryUnavailable = errors.New("inventory integration unavailable")
	ErrIdempotencyConflict  = errors.New("idempotency key reused for another checkout")
)

// Kanishka's catalog service implements this interface.
// Do not create another independent inventory table.
type InventoryManager interface {
	ReserveForCheckout(
		context.Context, pgx.Tx, int64, int32,
	) error

	ReleaseCheckoutReservation(
		context.Context, pgx.Tx, int64, int32,
	) error

	ConfirmCheckoutReservation(
		context.Context, pgx.Tx, int64, int32,
	) error
}

type CheckoutRequest struct {
	AddressID int64 `json:"address_id" binding:"required,gt=0"`
}

type Order struct {
	ID                 int64           `json:"id"`
	BuyerID            int64           `json:"buyer_id"`
	AddressID          int64           `json:"address_id"`
	AddressSnapshot    json.RawMessage `json:"address_snapshot"`
	SubtotalCents      int64           `json:"subtotal_cents"`
	ShippingTotalCents int64           `json:"shipping_total_cents"`
	GrandTotalCents    int64           `json:"grand_total_cents"`
	Currency           string          `json:"currency"`
	PaymentStatus      string          `json:"payment_status"`
	Status             string          `json:"status"`
	ExpiresAt          time.Time       `json:"expires_at"`
	CreatedAt          time.Time       `json:"created_at"`
	SellerOrders       []SellerOrder   `json:"seller_orders"`
}

type SellerOrder struct {
	ID            int64       `json:"id"`
	ShopID        int64       `json:"shop_id"`
	ShopName      string      `json:"shop_name"`
	SubtotalCents int64       `json:"subtotal_cents"`
	ShippingCents int64       `json:"shipping_cents"`
	Status        string      `json:"status"`
	Items         []OrderItem `json:"items"`
}

type OrderItem struct {
	ID             int64  `json:"id"`
	ProductID      int64  `json:"product_id"`
	Title          string `json:"title"`
	UnitPriceCents int64  `json:"unit_price_cents"`
	Quantity       int32  `json:"quantity"`
	LineTotalCents int64  `json:"line_total_cents"`
}

type OrderSummary struct {
	ID            int64     `json:"id"`
	GrandTotal    int64     `json:"grand_total_cents"`
	PaymentStatus string    `json:"payment_status"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
}

// AdminOrderSummary contains only fields needed by the read-only admin list.
type AdminOrderSummary struct {
	ID               int64     `json:"id"`
	Status           string    `json:"status"`
	PaymentStatus    string    `json:"payment_status"`
	GrandTotalCents  int64     `json:"grand_total_cents"`
	Currency         string    `json:"currency"`
	CreatedAt        time.Time `json:"created_at"`
	SellerOrderCount int64     `json:"seller_order_count"`
}

type AdminOrderFilter struct {
	Status        string
	PaymentStatus string
	Limit         int
	Offset        int
}

type AdminOrderPage struct {
	Items  []AdminOrderSummary `json:"items"`
	Total  int64               `json:"total"`
	Limit  int                 `json:"limit"`
	Offset int                 `json:"offset"`
}

// AdminOrderDetail is a read-only projection without buyer contact or gateway payloads.
type AdminOrderDetail struct {
	ID                 int64                    `json:"id"`
	Status             string                   `json:"status"`
	PaymentStatus      string                   `json:"payment_status"`
	SubtotalCents      int64                    `json:"subtotal_cents"`
	ShippingTotalCents int64                    `json:"shipping_total_cents"`
	GrandTotalCents    int64                    `json:"grand_total_cents"`
	Currency           string                   `json:"currency"`
	CreatedAt          time.Time                `json:"created_at"`
	SellerOrders       []AdminSellerOrderDetail `json:"seller_orders"`
	Payment            AdminPaymentDetail       `json:"payment"`
}

type AdminSellerOrderDetail struct {
	ID                int64                  `json:"id"`
	ShopID            int64                  `json:"shop_id"`
	ShopName          string                 `json:"shop_name"`
	Status            string                 `json:"status"`
	SubtotalCents     int64                  `json:"subtotal_cents"`
	ShippingCents     int64                  `json:"shipping_cents"`
	ShipmentStatus    *string                `json:"shipment_status"`
	Carrier           *string                `json:"carrier"`
	TrackingReference *string                `json:"tracking_reference"`
	Items             []AdminOrderItemDetail `json:"items"`
}

type AdminOrderItemDetail struct {
	ID             int64  `json:"id"`
	ProductID      int64  `json:"product_id"`
	Title          string `json:"title"`
	UnitPriceCents int64  `json:"unit_price_cents"`
	Quantity       int32  `json:"quantity"`
	LineTotalCents int64  `json:"line_total_cents"`
}

type AdminPaymentDetail struct {
	ProviderReference         *string             `json:"provider_reference"`
	CapturedAmountCents       int64               `json:"captured_amount_cents"`
	CompletedRefundTotalCents int64               `json:"completed_refund_total_cents"`
	NetCapturedCents          int64               `json:"net_captured_cents"`
	RemainingRefundableCents  int64               `json:"remaining_refundable_cents"`
	Refunds                   []AdminRefundDetail `json:"refunds"`
}

type AdminRefundDetail struct {
	ID          string    `json:"id"`
	AmountCents int64     `json:"amount_cents"`
	Status      string    `json:"status"`
	Reason      string    `json:"reason"`
	Date        time.Time `json:"date"`
}

type checkoutItem struct {
	ProductID int64
	ShopID    int64
	Title     string
	Price     int64
	Quantity  int32
}

type checkoutGroup struct {
	ShopID   int64
	Subtotal int64
	Shipping int64
	Items    []checkoutItem
}
