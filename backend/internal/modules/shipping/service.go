package shipping

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrInvalidShipment    = errors.New("invalid shipment update")
	ErrShipmentNotFound   = errors.New("shipment or order not found")
	ErrFulfillmentState   = errors.New("invalid fulfillment state")
	ErrOrderFullyRefunded = errors.New("order has been fully refunded and cannot be shipped")
)

type Service struct {
	db *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{db: db}
}

type SellerOrderItem struct {
	ID             int64  `json:"id"`
	ProductID      int64  `json:"product_id"`
	Title          string `json:"title"`
	UnitPriceCents int64  `json:"unit_price_cents"`
	Quantity       int32  `json:"quantity"`
	LineTotalCents int64  `json:"line_total_cents"`
}

type SellerOrderView struct {
	ID              int64             `json:"id"`
	OrderID         int64             `json:"order_id"`
	ShopID          int64             `json:"shop_id"`
	ShopName        string            `json:"shop_name"`
	SubtotalCents   int64             `json:"subtotal_cents"`
	ShippingCents   int64             `json:"shipping_cents"`
	RefundedCents   int64             `json:"refunded_cents"`
	Currency        string            `json:"currency"`
	Status          string            `json:"status"`
	PaymentStatus   string            `json:"payment_status"`
	BuyerName       string            `json:"buyer_name"`
	CreatedAt       time.Time         `json:"created_at"`
	AddressSnapshot json.RawMessage   `json:"address_snapshot"`
	Items           []SellerOrderItem `json:"items"`
	Carrier         *string           `json:"carrier,omitempty"`
	TrackingNumber  *string           `json:"tracking_number,omitempty"`
	ShippedAt       *time.Time        `json:"shipped_at,omitempty"`
	DeliveredAt     *time.Time        `json:"delivered_at,omitempty"`
	Events          []ShipmentEvent   `json:"events"`
}

type FulfillmentRequest struct {
	Status         string `json:"status" binding:"required"`
	Carrier        string `json:"carrier"`
	TrackingNumber string `json:"tracking_number"`
	Note           string `json:"note"`
}

type ShipmentEvent struct {
	Status    string    `json:"status"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"created_at"`
}

type TrackingInfo struct {
	SellerOrderID int64           `json:"seller_order_id"`
	ShopName      string          `json:"shop_name"`
	Status        string          `json:"fulfillment_status"`
	Carrier       *string         `json:"carrier"`
	TrackingNo    *string         `json:"tracking_number"`
	Events        []ShipmentEvent `json:"events"`
}

// List only the seller's own orders.
func (s *Service) ListSellerOrders(
	ctx context.Context,
	sellerUserID int64,
) ([]SellerOrderView, error) {
	if sellerUserID <= 0 {
		return nil, ErrInvalidShipment
	}

	return s.querySellerOrders(ctx, sellerUserID, 0)
}

// GetSellerOrder returns a single seller suborder owned by the authenticated seller.
func (s *Service) GetSellerOrder(
	ctx context.Context,
	sellerUserID, sellerOrderID int64,
) (*SellerOrderView, error) {
	if sellerUserID <= 0 || sellerOrderID <= 0 {
		return nil, ErrInvalidShipment
	}

	items, err := s.querySellerOrders(ctx, sellerUserID, sellerOrderID)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, ErrShipmentNotFound
	}
	return &items[0], nil
}

const (
	querySellerOrdersSQL = `
		SELECT so.id, so.order_id, so.shop_id, shop.name,
		       so.subtotal_cents, so.shipping_cents,
		       COALESCE(
		           (
		               SELECT SUM(COALESCE(NULLIF(rf.amount_cents, 0), ROUND(COALESCE(rf.amount, 0) * 100)::bigint))
		               FROM refunds rf
		               WHERE rf.order_id = o.id::text
		                 AND rf.status = 'COMPLETED'
		                 AND (
		                     rf.seller_id = ($1::bigint)::text
		                     OR (
		                         (rf.seller_id IS NULL OR BTRIM(rf.seller_id) = '')
		                         AND (SELECT COUNT(*) FROM seller_orders so2 WHERE so2.order_id = o.id) = 1
		                     )
		                 )
		           ),
		           0
		       )::bigint AS refunded_cents,
		       o.currency, so.status, o.payment_status,
		       COALESCE(NULLIF(o.address_snapshot->>'full_name', ''), COALESCE(u.name, ''), ''),
		       so.created_at,
		       o.address_snapshot::text,
		       sh.carrier, sh.tracking_number, sh.shipped_at, sh.delivered_at, sh.id
		FROM seller_orders so
		JOIN shops shop ON shop.id = so.shop_id
		JOIN orders o ON o.id = so.order_id
		LEFT JOIN users u ON u.id = o.buyer_id
		LEFT JOIN shipments sh ON sh.seller_order_id = so.id
		WHERE shop.owner_user_id = $1::bigint
		  AND o.payment_status = 'paid'
		  AND ($2::bigint = 0 OR so.id = $2::bigint)
		ORDER BY so.created_at DESC, so.id DESC
		LIMIT 100
	`

	queryCompletedRefundsSQL = `
		SELECT COALESCE(
			SUM(COALESCE(NULLIF(rf.amount_cents, 0), ROUND(COALESCE(rf.amount, 0) * 100)::bigint)),
			0
		)::bigint
		FROM refunds rf
		WHERE rf.order_id = ($1::bigint)::text
		  AND rf.status = 'COMPLETED'
		  AND (
			  rf.seller_id = ($2::bigint)::text
			  OR (
				  (rf.seller_id IS NULL OR BTRIM(rf.seller_id) = '')
				  AND (SELECT COUNT(*) FROM seller_orders so2 WHERE so2.order_id = $1::bigint) = 1
			  )
		  )
	`
)

func (s *Service) querySellerOrders(
	ctx context.Context,
	sellerUserID, sellerOrderID int64,
) ([]SellerOrderView, error) {
	rows, err := s.db.Query(ctx, querySellerOrdersSQL, sellerUserID, sellerOrderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type rowBundle struct {
		View       SellerOrderView
		ShipmentID *int64
	}

	bundles := make([]rowBundle, 0)

	for rows.Next() {
		var b rowBundle
		var address string

		err := rows.Scan(
			&b.View.ID, &b.View.OrderID, &b.View.ShopID, &b.View.ShopName,
			&b.View.SubtotalCents, &b.View.ShippingCents, &b.View.RefundedCents,
			&b.View.Currency, &b.View.Status, &b.View.PaymentStatus,
			&b.View.BuyerName, &b.View.CreatedAt, &address,
			&b.View.Carrier, &b.View.TrackingNumber, &b.View.ShippedAt, &b.View.DeliveredAt, &b.ShipmentID,
		)
		if err != nil {
			return nil, err
		}

		b.View.AddressSnapshot = json.RawMessage(address)
		b.View.Items = make([]SellerOrderItem, 0)
		b.View.Events = make([]ShipmentEvent, 0)
		bundles = append(bundles, b)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := make([]SellerOrderView, 0, len(bundles))
	for _, b := range bundles {
		itemRows, itemErr := s.db.Query(ctx, `
			SELECT id, product_id, product_title_snapshot,
			       unit_price_cents, quantity, line_total_cents
			FROM order_items
			WHERE seller_order_id = $1
			ORDER BY id
		`, b.View.ID)
		if itemErr != nil {
			return nil, itemErr
		}
		for itemRows.Next() {
			var it SellerOrderItem
			if scanErr := itemRows.Scan(
				&it.ID, &it.ProductID, &it.Title,
				&it.UnitPriceCents, &it.Quantity, &it.LineTotalCents,
			); scanErr != nil {
				itemRows.Close()
				return nil, scanErr
			}
			b.View.Items = append(b.View.Items, it)
		}
		if err := itemRows.Err(); err != nil {
			itemRows.Close()
			return nil, err
		}
		itemRows.Close()

		if b.ShipmentID != nil {
			evRows, evErr := s.db.Query(ctx, `
				SELECT status, COALESCE(note, ''), created_at
				FROM shipment_events
				WHERE shipment_id = $1
				ORDER BY created_at, id
			`, *b.ShipmentID)
			if evErr != nil {
				return nil, evErr
			}
			for evRows.Next() {
				var ev ShipmentEvent
				if scanErr := evRows.Scan(&ev.Status, &ev.Note, &ev.CreatedAt); scanErr != nil {
					evRows.Close()
					return nil, scanErr
				}
				b.View.Events = append(b.View.Events, ev)
			}
			if err := evRows.Err(); err != nil {
				evRows.Close()
				return nil, err
			}
			evRows.Close()
		}

		result = append(result, b.View)
	}

	return result, nil
}

// Update seller fulfilment after verified payment.
func (s *Service) UpdateFulfillment(
	ctx context.Context,
	sellerUserID, sellerOrderID int64,
	req FulfillmentRequest,
) error {
	if sellerUserID <= 0 || sellerOrderID <= 0 {
		return ErrInvalidShipment
	}

	req.Status = strings.TrimSpace(req.Status)
	req.Carrier = strings.TrimSpace(req.Carrier)
	req.TrackingNumber = strings.TrimSpace(req.TrackingNumber)
	req.Note = strings.TrimSpace(req.Note)

	if req.Status != "shipped" && req.Status != "delivered" {
		return ErrInvalidShipment
	}
	if len(req.Carrier) > 100 ||
		len(req.TrackingNumber) > 150 ||
		len(req.Note) > 255 {
		return ErrInvalidShipment
	}
	if req.Status == "shipped" &&
		(req.Carrier == "" || req.TrackingNumber == "") {
		return ErrInvalidShipment
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Verify the authenticated seller owns this suborder.
	var orderID int64
	err = tx.QueryRow(ctx, `
		SELECT so.order_id
		FROM seller_orders so
		JOIN shops shop ON shop.id = so.shop_id
		WHERE so.id = $1 AND shop.owner_user_id = $2
	`, sellerOrderID, sellerUserID).Scan(&orderID)

	if errors.Is(err, pgx.ErrNoRows) {
		return ErrShipmentNotFound
	}
	if err != nil {
		return err
	}

	// Lock parent order first to serialize payment,
	// cancellation, and parallel seller delivery updates.
	var parentStatus, paymentStatus string
	err = tx.QueryRow(ctx, `
		SELECT status, payment_status
		FROM orders WHERE id = $1 FOR UPDATE
	`, orderID).Scan(&parentStatus, &paymentStatus)
	if err != nil {
		return err
	}

	var (
		currentStatus string
		subtotalCents int64
		shippingCents int64
	)
	err = tx.QueryRow(ctx, `
		SELECT status, subtotal_cents, shipping_cents
		FROM seller_orders
		WHERE id = $1 FOR UPDATE
	`, sellerOrderID).Scan(&currentStatus, &subtotalCents, &shippingCents)
	if err != nil {
		return err
	}

	var completedRefundCents int64
	err = tx.QueryRow(ctx, queryCompletedRefundsSQL, orderID, sellerUserID).Scan(&completedRefundCents)
	if err != nil {
		return err
	}

	if err := validateFulfillmentTransition(
		paymentStatus,
		parentStatus,
		currentStatus,
		req.Status,
		subtotalCents+shippingCents,
		completedRefundCents,
	); err != nil {
		return err
	}

	// Duplicate status requests have no second effect.
	if currentStatus == req.Status {
		return nil
	}

	_, err = tx.Exec(ctx, `
		UPDATE seller_orders
		SET status = $2, updated_at = NOW()
		WHERE id = $1
	`, sellerOrderID, req.Status)
	if err != nil {
		return err
	}

	var shipmentID int64

	if req.Status == "shipped" {
		err = tx.QueryRow(ctx, `
			INSERT INTO shipments (
				seller_order_id, carrier, tracking_number,
				status, shipped_at
			)
			VALUES ($1, $2, $3, 'shipped', NOW())
			ON CONFLICT (seller_order_id)
			DO UPDATE SET
				carrier = EXCLUDED.carrier,
				tracking_number = EXCLUDED.tracking_number,
				status = 'shipped',
				shipped_at = NOW(),
				updated_at = NOW()
			RETURNING id
		`, sellerOrderID, req.Carrier,
			req.TrackingNumber).Scan(&shipmentID)
	} else {
		err = tx.QueryRow(ctx, `
			UPDATE shipments
			SET status = 'delivered',
			    delivered_at = NOW(),
			    updated_at = NOW()
			WHERE seller_order_id = $1
			  AND status = 'shipped'
			RETURNING id
		`, sellerOrderID).Scan(&shipmentID)
	}

	if err != nil {
		return err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO shipment_events (
			shipment_id, status, note
		)
		VALUES ($1, $2, $3)
	`, shipmentID, req.Status, req.Note)
	if err != nil {
		return err
	}

	if req.Status == "delivered" {
		var outstanding int64

		err = tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM seller_orders
			WHERE order_id = $1 AND status <> 'delivered'
		`, orderID).Scan(&outstanding)
		if err != nil {
			return err
		}

		if outstanding == 0 && parentStatus != "completed" {
			_, err = tx.Exec(ctx, `
				UPDATE orders
				SET status = 'completed', updated_at = NOW()
				WHERE id = $1
			`, orderID)
			if err != nil {
				return err
			}

			_, err = tx.Exec(ctx, `
				INSERT INTO order_status_history (
					order_id, from_status, to_status,
					actor_user_id, reason
				)
				VALUES (
					$1, 'processing', 'completed',
					$2, 'all_sellers_delivered'
				)
			`, orderID, sellerUserID)
			if err != nil {
				return err
			}
		}
	}

	return tx.Commit(ctx)
}

func validateFulfillmentTransition(
	paymentStatus string,
	parentStatus string,
	currentStatus string,
	targetStatus string,
	suborderTotalCents int64,
	completedRefundCents int64,
) error {
	if paymentStatus != "paid" ||
		(parentStatus != "processing" && parentStatus != "completed") {
		return ErrFulfillmentState
	}
	if suborderTotalCents > 0 && completedRefundCents >= suborderTotalCents {
		return ErrOrderFullyRefunded
	}
	if currentStatus == targetStatus {
		return nil
	}
	if targetStatus == "shipped" && currentStatus != "processing" {
		return ErrFulfillmentState
	}
	if targetStatus == "delivered" && currentStatus != "shipped" {
		return ErrFulfillmentState
	}
	return nil
}

// GetBuyerTracking ensures only the buyer can view
// shipment information for the parent order.
func (s *Service) GetBuyerTracking(
	ctx context.Context,
	buyerID, orderID int64,
) ([]TrackingInfo, error) {
	if buyerID <= 0 || orderID <= 0 {
		return nil, ErrInvalidShipment
	}

	var exists bool
	err := s.db.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM orders
			WHERE id = $1 AND buyer_id = $2
		)
	`, orderID, buyerID).Scan(&exists)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrShipmentNotFound
	}

	rows, err := s.db.Query(ctx, `
		SELECT so.id, shop.name, so.status,
		       sh.carrier, sh.tracking_number,
		       sh.id
		FROM seller_orders so
		JOIN shops shop ON shop.id = so.shop_id
		LEFT JOIN shipments sh ON sh.seller_order_id = so.id
		WHERE so.order_id = $1
		ORDER BY so.id
	`, orderID)
	if err != nil {
		return nil, err
	}

	type trackingRow struct {
		Info       TrackingInfo
		ShipmentID *int64
	}

	records := make([]trackingRow, 0)

	for rows.Next() {
		var record trackingRow

		err := rows.Scan(
			&record.Info.SellerOrderID,
			&record.Info.ShopName,
			&record.Info.Status,
			&record.Info.Carrier,
			&record.Info.TrackingNo,
			&record.ShipmentID,
		)
		if err != nil {
			rows.Close()
			return nil, err
		}

		record.Info.Events = make([]ShipmentEvent, 0)
		records = append(records, record)
	}

	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	result := make([]TrackingInfo, 0, len(records))

	for _, record := range records {
		if record.ShipmentID != nil {
			eventRows, err := s.db.Query(ctx, `
				SELECT status, COALESCE(note, ''),
				       created_at
				FROM shipment_events
				WHERE shipment_id = $1
				ORDER BY created_at, id
			`, *record.ShipmentID)
			if err != nil {
				return nil, err
			}

			for eventRows.Next() {
				var event ShipmentEvent
				err := eventRows.Scan(
					&event.Status, &event.Note,
					&event.CreatedAt,
				)
				if err != nil {
					eventRows.Close()
					return nil, err
				}
				record.Info.Events = append(
					record.Info.Events, event,
				)
			}

			if err := eventRows.Err(); err != nil {
				eventRows.Close()
				return nil, err
			}
			eventRows.Close()
		}

		result = append(result, record.Info)
	}

	return result, nil
}
