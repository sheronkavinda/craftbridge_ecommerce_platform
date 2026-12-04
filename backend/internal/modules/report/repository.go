package report

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository executes parameterized SQL aggregation queries for sales and revenue reporting.
type Repository struct {
	db reportQuerier
}

type reportQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

// NewRepository creates a new report repository backed by a pgx connection pool.
func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{db: db}
}

// GetRevenueSummary calculates successful charges minus completed refunds over an optional date range.
func (r *Repository) GetRevenueSummary(ctx context.Context, filter DateRangeFilter) (*RevenueSummary, error) {
	const query = `
		WITH payment_totals AS (
			SELECT
				COALESCE(SUM(pa.amount_cents), 0)::bigint AS gross_payments,
				COUNT(*)::bigint AS payment_count
			FROM payment_attempts pa
			WHERE pa.status = 'SUCCESS'
			  AND ($1::timestamptz IS NULL OR COALESCE(pa.completed_at, pa.updated_at, pa.created_at) >= $1)
			  AND ($2::timestamptz IS NULL OR COALESCE(pa.completed_at, pa.updated_at, pa.created_at) <= $2)
		),
		refund_totals AS (
			SELECT
				COALESCE(SUM(CASE WHEN rf.amount_cents <> 0 THEN rf.amount_cents ELSE ROUND(rf.amount * 100)::bigint END), 0)::bigint AS total_refunds,
				COUNT(*)::bigint AS refund_count
			FROM refunds rf
			WHERE rf.status = 'COMPLETED'
			  AND ($1::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) >= $1)
			  AND ($2::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) <= $2)
		)
		SELECT
			p.gross_payments,
			r.total_refunds,
			p.payment_count,
			r.refund_count
		FROM payment_totals p
		CROSS JOIN refund_totals r
	`

	var summary RevenueSummary
	var grossCents, refundCents int64
	err := r.db.QueryRow(ctx, query, filter.StartDate, filter.EndDate).Scan(
		&grossCents,
		&refundCents,
		&summary.VerifiedPaymentCount,
		&summary.RefundCount,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to query revenue summary: %w", err)
	}
	summary.GrossVerifiedPayments = float64(grossCents) / 100
	summary.TotalRefunds = float64(refundCents) / 100
	summary.NetRevenue = float64(grossCents-refundCents) / 100

	if filter.StartDate != nil {
		summary.StartDate = filter.StartDate.Format("2006-01-02")
	}
	if filter.EndDate != nil {
		summary.EndDate = filter.EndDate.Format("2006-01-02")
	}
	summary.GeneratedAt = time.Now().UTC()

	return &summary, nil
}

// GetDailyRevenueBreakdown aggregates daily verified payments minus daily refunds.
func (r *Repository) GetDailyRevenueBreakdown(ctx context.Context, filter DateRangeFilter) ([]DailyRevenuePoint, error) {
	limit := filter.Limit
	if limit <= 0 || limit > 365 {
		limit = 30
	}

	const query = `
		WITH daily_payments AS (
			SELECT
				(COALESCE(pa.completed_at, pa.updated_at, pa.created_at) AT TIME ZONE 'UTC')::date AS day,
				COALESCE(SUM(pa.amount_cents), 0)::bigint AS verified_payments
			FROM payment_attempts pa
			WHERE pa.status = 'SUCCESS'
			  AND ($1::timestamptz IS NULL OR COALESCE(pa.completed_at, pa.updated_at, pa.created_at) >= $1)
			  AND ($2::timestamptz IS NULL OR COALESCE(pa.completed_at, pa.updated_at, pa.created_at) <= $2)
			GROUP BY 1
		),
		daily_refunds AS (
			SELECT
				(COALESCE(rf.completed_at, rf.updated_at, rf.created_at) AT TIME ZONE 'UTC')::date AS day,
				COALESCE(SUM(CASE WHEN rf.amount_cents <> 0 THEN rf.amount_cents ELSE ROUND(rf.amount * 100)::bigint END), 0)::bigint AS refunds
			FROM refunds rf
			WHERE rf.status = 'COMPLETED'
			  AND ($1::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) >= $1)
			  AND ($2::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) <= $2)
			GROUP BY 1
		)
		SELECT
			TO_CHAR(COALESCE(p.day, r.day), 'YYYY-MM-DD') AS report_date,
			COALESCE(p.verified_payments, 0)::bigint AS verified_payments,
			COALESCE(r.refunds, 0)::bigint AS refunds
		FROM daily_payments p
		FULL OUTER JOIN daily_refunds r ON p.day = r.day
		ORDER BY COALESCE(p.day, r.day) DESC
		LIMIT $3
	`

	rows, err := r.db.Query(ctx, query, filter.StartDate, filter.EndDate, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query daily revenue breakdown: %w", err)
	}
	defer rows.Close()

	points := make([]DailyRevenuePoint, 0)
	for rows.Next() {
		var pt DailyRevenuePoint
		var grossCents, refundCents int64
		if err := rows.Scan(&pt.Date, &grossCents, &refundCents); err != nil {
			return nil, fmt.Errorf("failed to scan daily revenue row: %w", err)
		}
		pt.VerifiedPayments = float64(grossCents) / 100
		pt.Refunds = float64(refundCents) / 100
		pt.NetRevenue = float64(grossCents-refundCents) / 100
		points = append(points, pt)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error iterating daily revenue rows: %w", err)
	}

	return points, nil
}

// GetSellerRevenueReport aggregates verified payments minus refunds grouped by seller using pre-aggregated CTEs.
func (r *Repository) GetSellerRevenueReport(ctx context.Context, filter DateRangeFilter) ([]SellerSalesReport, error) {
	limit := filter.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}

	const query = `
		WITH paid_orders AS (
			SELECT pa.order_id, MIN(COALESCE(pa.completed_at, pa.updated_at, pa.created_at)) AS paid_at
			FROM payment_attempts pa
			WHERE pa.status = 'SUCCESS'
			GROUP BY pa.order_id
		), seller_sales AS (
			SELECT so.shop_id, COUNT(*)::bigint AS order_count,
			       COALESCE(SUM(so.subtotal_cents + so.shipping_cents), 0)::bigint AS gross_cents
			FROM seller_orders so
			JOIN orders o ON o.id = so.order_id
			JOIN paid_orders paid ON paid.order_id = o.id::text
			WHERE ($1::timestamptz IS NULL OR paid.paid_at >= $1)
			  AND ($2::timestamptz IS NULL OR paid.paid_at <= $2)
			GROUP BY so.shop_id
		), seller_refunds AS (
			SELECT so.shop_id,
			       COALESCE(SUM(CASE WHEN rf.amount_cents <> 0 THEN rf.amount_cents ELSE ROUND(rf.amount * 100)::bigint END), 0)::bigint AS refund_cents
			FROM refunds rf
			JOIN orders o ON o.id::text = rf.order_id
			JOIN seller_orders so ON so.order_id = o.id
			JOIN shops sh ON sh.id = so.shop_id
			WHERE rf.status = 'COMPLETED'
			  AND ($1::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) >= $1)
			  AND ($2::timestamptz IS NULL OR COALESCE(rf.completed_at, rf.updated_at, rf.created_at) <= $2)
			  AND (rf.seller_id = sh.owner_user_id::text
			       OR ((rf.seller_id IS NULL OR BTRIM(rf.seller_id) = '')
			           AND (SELECT COUNT(*) FROM seller_orders other WHERE other.order_id = o.id) = 1))
			GROUP BY so.shop_id
		)
		SELECT sh.owner_user_id::text AS seller_id, sh.name AS store_name,
		       COALESCE(sales.order_count, 0)::bigint,
		       COALESCE(sales.gross_cents, 0)::bigint,
		       COALESCE(refs.refund_cents, 0)::bigint
		FROM shops sh
		LEFT JOIN seller_sales sales ON sales.shop_id = sh.id
		LEFT JOIN seller_refunds refs ON refs.shop_id = sh.id
		ORDER BY COALESCE(sales.gross_cents, 0) - COALESCE(refs.refund_cents, 0) DESC, sh.id
		LIMIT $3
	`

	rows, err := r.db.Query(ctx, query, filter.StartDate, filter.EndDate, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query seller revenue report: %w", err)
	}
	defer rows.Close()

	reports := make([]SellerSalesReport, 0)
	for rows.Next() {
		var item SellerSalesReport
		var grossCents, refundCents int64
		if err := rows.Scan(
			&item.SellerID,
			&item.StoreName,
			&item.OrderCount,
			&grossCents,
			&refundCents,
		); err != nil {
			return nil, fmt.Errorf("failed to scan seller revenue row: %w", err)
		}
		item.VerifiedPayments = float64(grossCents) / 100
		item.Refunds = float64(refundCents) / 100
		item.NetRevenue = float64(grossCents-refundCents) / 100
		reports = append(reports, item)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error iterating seller revenue rows: %w", err)
	}

	return reports, nil
}
