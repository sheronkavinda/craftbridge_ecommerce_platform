package order

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

// GetAdminOrderDetail reads every part of the order from one consistent snapshot.
func (r *Repository) GetAdminOrderDetail(ctx context.Context, id int64, refundWindowDays int) (*AdminOrderDetail, error) {
	tx, err := r.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	result := &AdminOrderDetail{SellerOrders: []AdminSellerOrderDetail{}, Payment: AdminPaymentDetail{Refunds: []AdminRefundDetail{}}}
	err = tx.QueryRow(ctx, `SELECT id,status,payment_status,subtotal_cents,shipping_total_cents,grand_total_cents,currency,created_at
		FROM orders WHERE id=$1`, id).Scan(&result.ID, &result.Status, &result.PaymentStatus, &result.SubtotalCents,
		&result.ShippingTotalCents, &result.GrandTotalCents, &result.Currency, &result.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrOrderNotFound
	}
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT so.id,so.shop_id,s.name,so.status,so.subtotal_cents,so.shipping_cents,
		sh.status,sh.carrier,sh.tracking_number FROM seller_orders so JOIN shops s ON s.id=so.shop_id
		LEFT JOIN shipments sh ON sh.seller_order_id=so.id WHERE so.order_id=$1 ORDER BY so.id`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var sub AdminSellerOrderDetail
		sub.Items = []AdminOrderItemDetail{}
		if err = rows.Scan(&sub.ID, &sub.ShopID, &sub.ShopName, &sub.Status, &sub.SubtotalCents, &sub.ShippingCents,
			&sub.ShipmentStatus, &sub.Carrier, &sub.TrackingReference); err != nil {
			rows.Close()
			return nil, err
		}
		result.SellerOrders = append(result.SellerOrders, sub)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	for i := range result.SellerOrders {
		items, queryErr := tx.Query(ctx, `SELECT id,product_id,product_title_snapshot,unit_price_cents,quantity,line_total_cents
			FROM order_items WHERE seller_order_id=$1 ORDER BY id`, result.SellerOrders[i].ID)
		if queryErr != nil {
			return nil, queryErr
		}
		for items.Next() {
			var item AdminOrderItemDetail
			if err = items.Scan(&item.ID, &item.ProductID, &item.Title, &item.UnitPriceCents, &item.Quantity, &item.LineTotalCents); err != nil {
				items.Close()
				return nil, err
			}
			result.SellerOrders[i].Items = append(result.SellerOrders[i].Items, item)
		}
		err = items.Err()
		items.Close()
		if err != nil {
			return nil, err
		}
	}
	var provider string
	var capturedAt time.Time
	err = tx.QueryRow(ctx, `SELECT provider_reference,amount_cents,provider,
		COALESCE(completed_at,updated_at,created_at) FROM payment_attempts
		WHERE order_id=$1 AND status='SUCCESS' ORDER BY COALESCE(completed_at,updated_at,created_at) DESC,id DESC LIMIT 1`,
		strconv.FormatInt(id, 10)).Scan(&result.Payment.ProviderReference, &result.Payment.CapturedAmountCents, &provider, &capturedAt)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	refundRows, err := tx.Query(ctx, `SELECT id,
		COALESCE(NULLIF(amount_cents,0),ROUND(COALESCE(amount,0)*100)::bigint),status,reason,
		COALESCE(requested_at,created_at) FROM refunds WHERE order_id=$1
		ORDER BY COALESCE(requested_at,created_at) DESC,id DESC`, strconv.FormatInt(id, 10))
	if err != nil {
		return nil, err
	}
	var reserved int64
	for refundRows.Next() {
		var refund AdminRefundDetail
		if err = refundRows.Scan(&refund.ID, &refund.AmountCents, &refund.Status, &refund.Reason, &refund.Date); err != nil {
			refundRows.Close()
			return nil, err
		}
		result.Payment.Refunds = append(result.Payment.Refunds, refund)
		if refund.Status == "COMPLETED" {
			result.Payment.CompletedRefundTotalCents += refund.AmountCents
		}
		if refund.Status != "REJECTED" {
			reserved += refund.AmountCents
		}
	}
	err = refundRows.Err()
	refundRows.Close()
	if err != nil {
		return nil, err
	}
	result.Payment.NetCapturedCents = result.Payment.CapturedAmountCents - result.Payment.CompletedRefundTotalCents
	if result.Payment.CapturedAmountCents > 0 && provider != "local_mock" && result.PaymentStatus == "paid" &&
		(refundWindowDays <= 0 || time.Since(capturedAt) <= time.Duration(refundWindowDays)*24*time.Hour) {
		remaining := result.Payment.CapturedAmountCents - reserved
		if remaining > 0 {
			result.Payment.RemainingRefundableCents = remaining
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}
