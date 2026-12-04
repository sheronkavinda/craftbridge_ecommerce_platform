package catalog

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"craftbridge/backend/internal/modules/audit"

	"github.com/jackc/pgx/v5"
)

func (r *Repository) SubmitProduct(ctx context.Context, sellerID, productID int64) (*Product, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var status, actorName string
	var updatedAt time.Time
	var reviewedAt *time.Time
	var shopActive, categoryActive bool
	err = tx.QueryRow(ctx, `SELECT p.status, p.updated_at, p.reviewed_at,
		COALESCE(u.name, 'Seller'), s.status='active', c.is_active
		FROM products p JOIN shops s ON s.id=p.shop_id
		JOIN users u ON u.id=s.owner_user_id JOIN categories c ON c.id=p.category_id
		WHERE p.id=$1 AND s.owner_user_id=$2 FOR UPDATE OF p`, productID, sellerID).
		Scan(&status, &updatedAt, &reviewedAt, &actorName, &shopActive, &categoryActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrProductNotFound
	}
	if err != nil {
		return nil, err
	}
	if !shopActive {
		return nil, ErrShopUnavailable
	}
	if !categoryActive {
		return nil, ErrCategoryUnavailable
	}
	if status != "draft" && status != "rejected" {
		return nil, ErrInvalidTransition
	}
	if status == "rejected" && (reviewedAt == nil || !updatedAt.After(*reviewedAt)) {
		return nil, ErrInvalidTransition
	}
	product, err := scanProduct(tx.QueryRow(ctx, `UPDATE products AS p SET status='pending_review',
		submitted_at=NOW(), reviewed_at=NULL, rejection_reason=NULL, updated_at=NOW()
		WHERE p.id=$1 RETURNING `+productFields, productID))
	if err != nil {
		return nil, err
	}
	if err = audit.LogActionTx(ctx, tx, audit.CreateAuditLogInput{
		ActorID: strconv.FormatInt(sellerID, 10), ActorName: actorName,
		Action: "PRODUCT_SUBMITTED", Target: fmt.Sprintf("product:%d", productID), Outcome: "SUCCESS",
	}); err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return product, nil
}

func (r *Repository) ModerateProduct(ctx context.Context, productID int64, actorID, actorName, requestID, decision, reason string) (*Product, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var status string
	var shopActive, categoryActive bool
	err = tx.QueryRow(ctx, `SELECT p.status, s.status='active', c.is_active
		FROM products p JOIN shops s ON s.id=p.shop_id JOIN categories c ON c.id=p.category_id
		WHERE p.id=$1 FOR UPDATE OF p`, productID).Scan(&status, &shopActive, &categoryActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrProductNotFound
	}
	if err != nil {
		return nil, err
	}
	if decision == "archive" {
		if status != "pending_review" && status != "published" {
			return nil, ErrInvalidTransition
		}
	} else if status != "pending_review" {
		return nil, ErrInvalidTransition
	}
	if decision == "approve" {
		if !shopActive {
			return nil, ErrShopUnavailable
		}
		if !categoryActive {
			return nil, ErrCategoryUnavailable
		}
	}
	nextStatus := map[string]string{"approve": "published", "reject": "rejected", "archive": "archived"}[decision]
	product, err := scanProduct(tx.QueryRow(ctx, `UPDATE products AS p SET status=$2::varchar(20),
		reviewed_at=NOW(), rejection_reason=CASE WHEN $2::varchar(20)='rejected' THEN $3::text ELSE NULL END,
		updated_at=NOW() WHERE p.id=$1 RETURNING `+productFields, productID, nextStatus, reason))
	if err != nil {
		return nil, err
	}
	action := map[string]string{"approve": "PRODUCT_APPROVED", "reject": "PRODUCT_REJECTED", "archive": "PRODUCT_ARCHIVED"}[decision]
	if err = audit.LogActionTx(ctx, tx, audit.CreateAuditLogInput{
		ActorID: actorID, ActorName: actorName, Action: action,
		Target: fmt.Sprintf("product:%d", productID), Outcome: "SUCCESS", RequestID: requestID, Details: reason,
	}); err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return product, nil
}

func (r *Repository) ListPendingModeration(ctx context.Context, limit, offset int) (*ModerationPage, error) {
	tx, err := r.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	page := &ModerationPage{Items: make([]ModerationItem, 0), Limit: limit, Offset: offset}
	if err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM products WHERE status='pending_review'`).Scan(&page.Total); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT `+productViewFields+`, COALESCE(img.image_url,'') `+productJoins+`
		LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id=p.id
			ORDER BY sort_order,id LIMIT 1) img ON TRUE
		WHERE p.status='pending_review' ORDER BY p.submitted_at DESC, p.id DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var item ModerationItem
		err = rows.Scan(&item.ID, &item.ShopID, &item.CategoryID, &item.Title, &item.Description,
			&item.PriceCents, &item.Currency, &item.Status, &item.CreatedAt, &item.UpdatedAt,
			&item.SubmittedAt, &item.ReviewedAt, &item.RejectionReason,
			&item.ShopName, &item.CategoryName, &item.AvailableQty, &item.ReservedQty, &item.ImageURL)
		if err != nil {
			rows.Close()
			return nil, err
		}
		page.Items = append(page.Items, item)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return page, nil
}
