package review

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct{ db *pgxpool.Pool }

func NewRepository(db *pgxpool.Pool) *Repository { return &Repository{db: db} }

func (r *Repository) Create(ctx context.Context, buyerID, orderItemID int64, request CreateRequest) (*PublicReview, error) {
	item := &PublicReview{}
	err := r.db.QueryRow(ctx, `INSERT INTO reviews (order_item_id, product_id, buyer_id, rating, title, body)
		SELECT oi.id, oi.product_id, o.buyer_id, $3, $4, $5
		FROM order_items oi
		JOIN seller_orders so ON so.id = oi.seller_order_id
		JOIN orders o ON o.id = so.order_id
		WHERE oi.id = $1 AND o.buyer_id = $2 AND o.payment_status = 'paid'
		  AND so.status = 'delivered'
		ON CONFLICT (order_item_id) DO NOTHING
		RETURNING id, rating, title, body, created_at`,
		orderItemID, buyerID, request.Rating, request.Title, request.Text,
	).Scan(&item.ID, &item.Rating, &item.Title, &item.Text, &item.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		var duplicate bool
		if checkErr := r.db.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM reviews WHERE order_item_id = $1 AND buyer_id = $2
		)`, orderItemID, buyerID).Scan(&duplicate); checkErr != nil {
			return nil, checkErr
		}
		if duplicate {
			return nil, ErrDuplicate
		}
		return nil, ErrNotEligible
	}
	if err != nil {
		return nil, err
	}
	return item, nil
}

func (r *Repository) ListPublic(ctx context.Context, productID int64) (*PublicPage, error) {
	tx, err := r.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var published bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM products WHERE id=$1 AND status='published')`, productID).Scan(&published); err != nil {
		return nil, err
	}
	if !published {
		return nil, ErrProductNotFound
	}
	page := &PublicPage{Items: []PublicReview{}}
	if err = tx.QueryRow(ctx, `SELECT COUNT(*), COALESCE(AVG(rating), 0)::float8
		FROM reviews WHERE product_id=$1 AND status='visible'`, productID).Scan(&page.ReviewCount, &page.AverageRating); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT id, rating, title, body, created_at
		FROM reviews WHERE product_id=$1 AND status='visible'
		ORDER BY created_at DESC, id DESC`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item PublicReview
		if err = rows.Scan(&item.ID, &item.Rating, &item.Title, &item.Text, &item.CreatedAt); err != nil {
			return nil, err
		}
		page.Items = append(page.Items, item)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return page, nil
}
