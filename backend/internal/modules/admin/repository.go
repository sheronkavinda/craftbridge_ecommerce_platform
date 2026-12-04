package admin

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strconv"

	"craftbridge/backend/internal/modules/report"
	"craftbridge/backend/internal/modules/seller"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound             = errors.New("record not found")
	ErrCategorySlugExists   = errors.New("category slug already exists")
	ErrRefundAlreadyDecided = errors.New("refund has already been decided")
	ErrLastAdmin            = errors.New("cannot remove the last administrator")
	ErrSellerAlreadyDecided = errors.New("seller application has already been decided")
)

type ctxKeyRequestID struct{}

// WithRequestID attaches a request ID to a context for repository error logging.
func WithRequestID(ctx context.Context, requestID string) context.Context {
	return context.WithValue(ctx, ctxKeyRequestID{}, requestID)
}

func reqIDFromContext(ctx context.Context) string {
	if val, ok := ctx.Value(ctxKeyRequestID{}).(string); ok && val != "" {
		return val
	}
	return "unknown"
}

// Repository executes 100% parameterized SQL queries using pgx to prevent SQL injection.
type Repository struct {
	db            *pgxpool.Pool
	reportService *report.Service
	sellerService *seller.Service
}

// NewRepository creates a new admin repository backed by a pgx connection pool.
func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{
		db:            db,
		reportService: report.NewService(report.NewRepository(db)),
		sellerService: seller.NewService(seller.NewRepository(db)),
	}
}

// GetRevenueSummary delegates to the report module service so revenue SQL is never duplicated.
func (r *Repository) GetRevenueSummary(ctx context.Context, startStr, endStr string) (*report.RevenueSummary, error) {
	return r.reportService.GetRevenueSummary(ctx, startStr, endStr)
}

// ListUsers retrieves platform users with parameterized role, status, and case-insensitive search filters.
func (r *Repository) ListUsers(ctx context.Context, role, status, search string, limit, offset int) ([]UserSummary, error) {
	const query = `
        WITH accounts AS (
            SELECT
                u.id,
                COALESCE(u.name, '') AS name,
                u.email,
                UPPER(u.status) AS status,
                u.created_at,
                ARRAY(
                    SELECT UPPER(r.name)
                    FROM user_roles ur
                    JOIN roles r ON r.id = ur.role_id
                    WHERE ur.user_id = u.id
                    ORDER BY CASE r.name
                        WHEN 'admin' THEN 1
                        WHEN 'seller' THEN 2
                        WHEN 'buyer' THEN 3
                        ELSE 4
                    END, r.name
                ) AS assigned_roles
            FROM users u
        )
        SELECT id::text, name, email,
               COALESCE(assigned_roles[1], 'UNASSIGNED'),
               status, created_at
        FROM accounts
        WHERE ($1 = '' OR $1 = ANY(assigned_roles))
          AND ($2 = '' OR status = $2)
          AND ($3 = '' OR name ILIKE '%' || $3 || '%' ESCAPE '\'
                       OR email ILIKE '%' || $3 || '%' ESCAPE '\')
        ORDER BY created_at DESC, id DESC
        LIMIT $4 OFFSET $5
	`

	rows, err := r.db.Query(ctx, query, role, status, search, limit, offset)
	if err != nil {
		log.Printf("[req_id=%s] repository.ListUsers query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to list users: %w", err)
	}
	defer rows.Close()

	users := make([]UserSummary, 0)
	for rows.Next() {
		var u UserSummary
		if err := rows.Scan(&u.ID, &u.Name, &u.Email, &u.Role, &u.Status, &u.CreatedAt); err != nil {
			log.Printf("[req_id=%s] repository.ListUsers scan error: %v", reqIDFromContext(ctx), err)
			return nil, fmt.Errorf("failed to scan user row: %w", err)
		}
		users = append(users, u)
	}

	if err := rows.Err(); err != nil {
		log.Printf("[req_id=%s] repository.ListUsers rows iteration error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("error iterating user rows: %w", err)
	}

	return users, nil
}

// mutateUser serializes admin changes through the admin role row. This makes the
// last-active-admin check and mutation atomic even when two admins act at once.
func (r *Repository) mutateUser(ctx context.Context, userID, status, role string) (*UserSummary, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var adminRoleID int16
	if err = tx.QueryRow(ctx, `SELECT id FROM roles WHERE name = 'admin' FOR UPDATE`).Scan(&adminRoleID); err != nil {
		return nil, err
	}
	var id int64
	var currentStatus string
	var hasAdmin bool
	err = tx.QueryRow(ctx, `SELECT u.id, u.status, EXISTS (
		SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = $2
	) FROM users u WHERE u.id::text = $1 FOR UPDATE`, userID, adminRoleID).Scan(&id, &currentStatus, &hasAdmin)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	removingAdmin := hasAdmin && currentStatus == "active" &&
		((status != "" && status == "DISABLED") || (role != "" && role != "ADMIN"))
	if removingAdmin {
		var activeAdmins int64
		err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM users u JOIN user_roles ur ON ur.user_id = u.id
			WHERE ur.role_id = $1 AND u.status = 'active'`, adminRoleID).Scan(&activeAdmins)
		if err != nil {
			return nil, err
		}
		if activeAdmins <= 1 {
			return nil, ErrLastAdmin
		}
	}
	if status != "" {
		_, err = tx.Exec(ctx, `UPDATE users SET status = LOWER($2), updated_at = NOW() WHERE id = $1`, id, status)
	} else {
		// A role change selects one primary privilege, while retaining the base buyer role.
		_, err = tx.Exec(ctx, `DELETE FROM user_roles WHERE user_id = $1
			AND role_id IN (SELECT id FROM roles WHERE name IN ('admin', 'seller'))`, id)
		if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO user_roles (user_id, role_id)
			SELECT $1, id FROM roles WHERE name = 'buyer' ON CONFLICT DO NOTHING`, id)
		}
		if err == nil && role != "BUYER" {
			_, err = tx.Exec(ctx, `INSERT INTO user_roles (user_id, role_id)
			SELECT $1, id FROM roles WHERE name = LOWER($2) ON CONFLICT DO NOTHING`, id, role)
		}
		if err == nil {
			_, err = tx.Exec(ctx, `UPDATE users SET updated_at = NOW() WHERE id = $1`, id)
		}
	}
	if err != nil {
		return nil, err
	}
	// JWTs contain roles; revoke sessions with the mutation so stale claims cannot survive.
	if _, err = tx.Exec(ctx, `UPDATE sessions SET revoked_at = NOW()
		WHERE user_id = $1 AND revoked_at IS NULL`, id); err != nil {
		return nil, err
	}
	const summaryQuery = `SELECT u.id::text, COALESCE(u.name, ''), u.email,
		COALESCE((SELECT UPPER(r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id
			WHERE ur.user_id = u.id ORDER BY CASE r.name WHEN 'admin' THEN 1 WHEN 'seller' THEN 2 ELSE 3 END LIMIT 1), 'UNASSIGNED'),
		UPPER(u.status), u.created_at FROM users u WHERE u.id = $1`
	var user UserSummary
	if err = tx.QueryRow(ctx, summaryQuery, id).Scan(&user.ID, &user.Name, &user.Email, &user.Role, &user.Status, &user.CreatedAt); err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &user, nil
}

func (r *Repository) UpdateUserStatus(ctx context.Context, userID, status string) (*UserSummary, error) {
	return r.mutateUser(ctx, userID, status, "")
}

func (r *Repository) UpdateUserRole(ctx context.Context, userID, role string) (*UserSummary, error) {
	return r.mutateUser(ctx, userID, "", role)
}

// ListSellerApplications fetches seller applications filtered by approval status.
func (r *Repository) ListSellerApplications(ctx context.Context, status string, limit, offset int) ([]SellerApplication, error) {
	const query = `
        SELECT
            s.id::text,
            s.user_id::text,
            COALESCE(u.name, ''),
            COALESCE(u.email, ''),
            s.store_name,
            UPPER(s.status),
            COALESCE(s.decision_reason, ''),
            s.created_at,
            s.reviewed_at
        FROM seller_applications s
        LEFT JOIN users u ON u.id = s.user_id
        WHERE ($1 = '' OR s.status = LOWER($1))
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT $2 OFFSET $3
	`

	rows, err := r.db.Query(ctx, query, status, limit, offset)
	if err != nil {
		log.Printf("[req_id=%s] repository.ListSellerApplications query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to list seller applications: %w", err)
	}
	defer rows.Close()

	sellers := make([]SellerApplication, 0)
	for rows.Next() {
		var s SellerApplication
		if err := rows.Scan(&s.ID, &s.UserID, &s.UserName, &s.UserEmail, &s.StoreName, &s.Status, &s.Notes, &s.SubmittedAt, &s.ReviewedAt); err != nil {
			log.Printf("[req_id=%s] repository.ListSellerApplications scan error: %v", reqIDFromContext(ctx), err)
			return nil, fmt.Errorf("failed to scan seller application row: %w", err)
		}
		sellers = append(sellers, s)
	}

	if err := rows.Err(); err != nil {
		log.Printf("[req_id=%s] repository.ListSellerApplications rows iteration error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("error iterating seller application rows: %w", err)
	}

	return sellers, nil
}

// UpdateSellerStatus keeps the legacy admin endpoint while using M02's decision workflow.
func (r *Repository) UpdateSellerStatus(ctx context.Context, sellerID, status, notes, actorID string) (*SellerApplication, error) {
	applicationID, err := strconv.ParseInt(sellerID, 10, 64)
	if err != nil {
		return nil, ErrNotFound
	}
	adminID, err := strconv.ParseInt(actorID, 10, 64)
	if err != nil {
		return nil, ErrForbiddenIDOR
	}
	switch status {
	case "APPROVED":
		_, err = r.sellerService.ApproveSellerApplication(ctx, applicationID, adminID)
	case "REJECTED":
		_, err = r.sellerService.RejectSellerApplication(ctx, applicationID, adminID, notes)
	default:
		return nil, fmt.Errorf("%w: unsupported seller application decision", ErrInvalidInput)
	}
	if errors.Is(err, seller.ErrApplicationNotFound) {
		return nil, ErrNotFound
	}
	if errors.Is(err, seller.ErrApplicationNotPending) {
		return nil, ErrSellerAlreadyDecided
	}
	if err != nil {
		return nil, err
	}
	const query = `SELECT s.id::text, s.user_id::text, COALESCE(u.name, ''), COALESCE(u.email, ''),
		s.store_name, UPPER(s.status), COALESCE(s.decision_reason, ''), s.created_at, s.reviewed_at
		FROM seller_applications s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1`
	var application SellerApplication
	err = r.db.QueryRow(ctx, query, applicationID).Scan(&application.ID, &application.UserID,
		&application.UserName, &application.UserEmail, &application.StoreName, &application.Status,
		&application.Notes, &application.SubmittedAt, &application.ReviewedAt)
	if err != nil {
		return nil, err
	}
	return &application, nil
}

// ListRefunds retrieves refund requests filtered by status using parameterized queries.
func (r *Repository) ListRefunds(ctx context.Context, status string, limit, offset int) ([]RefundRecord, error) {
	const query = `
		SELECT id::text, order_id::text, amount::float8, status, COALESCE(reason, ''), created_at, reviewed_at
		FROM refunds
		WHERE ($1 = '' OR status = $1)
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3
	`

	rows, err := r.db.Query(ctx, query, status, limit, offset)
	if err != nil {
		log.Printf("[req_id=%s] repository.ListRefunds query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to list refunds: %w", err)
	}
	defer rows.Close()

	refunds := make([]RefundRecord, 0)
	for rows.Next() {
		var rec RefundRecord
		if err := rows.Scan(&rec.ID, &rec.OrderID, &rec.Amount, &rec.Status, &rec.Reason, &rec.CreatedAt, &rec.ReviewedAt); err != nil {
			log.Printf("[req_id=%s] repository.ListRefunds scan error: %v", reqIDFromContext(ctx), err)
			return nil, fmt.Errorf("failed to scan refund row: %w", err)
		}
		refunds = append(refunds, rec)
	}

	if err := rows.Err(); err != nil {
		log.Printf("[req_id=%s] repository.ListRefunds rows iteration error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("error iterating refund rows: %w", err)
	}

	return refunds, nil
}

// UpdateRefundStatus approves or rejects a PENDING refund request using parameterized queries.
func (r *Repository) UpdateRefundStatus(ctx context.Context, refundID, status, reason string) (*RefundRecord, error) {
	const query = `
		UPDATE refunds
		SET status = $2, reason = COALESCE(NULLIF($3, ''), reason), reviewed_at = NOW(), updated_at = NOW()
		WHERE id::text = $1 AND status = 'PENDING'
		RETURNING id::text, order_id::text, amount::float8, status, COALESCE(reason, ''), created_at, reviewed_at
	`

	var rec RefundRecord
	err := r.db.QueryRow(ctx, query, refundID, status, reason).Scan(
		&rec.ID, &rec.OrderID, &rec.Amount, &rec.Status, &rec.Reason, &rec.CreatedAt, &rec.ReviewedAt,
	)
	if err != nil {
		log.Printf("[req_id=%s] repository.UpdateRefundStatus error (refund_id=%s): %v", reqIDFromContext(ctx), refundID, err)
		if errors.Is(err, pgx.ErrNoRows) {
			var exists bool
			checkErr := r.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM refunds WHERE id::text = $1)`, refundID).Scan(&exists)
			if checkErr == nil && exists {
				return nil, ErrRefundAlreadyDecided
			}
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("failed to update refund status: %w", err)
	}

	return &rec, nil
}

// ListCategories retrieves all catalog categories ordered by name.
func (r *Repository) ListCategories(ctx context.Context) ([]Category, error) {
	const query = `
		SELECT id::text, name, slug, COALESCE(description, ''), is_active, created_at
		FROM categories
		ORDER BY name ASC
	`

	rows, err := r.db.Query(ctx, query)
	if err != nil {
		log.Printf("[req_id=%s] repository.ListCategories query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to list categories: %w", err)
	}
	defer rows.Close()

	categories := make([]Category, 0)
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Name, &c.Slug, &c.Description, &c.IsActive, &c.CreatedAt); err != nil {
			log.Printf("[req_id=%s] repository.ListCategories scan error: %v", reqIDFromContext(ctx), err)
			return nil, fmt.Errorf("failed to scan category row: %w", err)
		}
		categories = append(categories, c)
	}

	if err := rows.Err(); err != nil {
		log.Printf("[req_id=%s] repository.ListCategories rows iteration error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("error iterating category rows: %w", err)
	}

	return categories, nil
}

// CreateCategory lets the BIGSERIAL default allocate the category ID.
func (r *Repository) CreateCategory(ctx context.Context, name, slug, description string, isActive bool) (*Category, error) {
	const query = `
		INSERT INTO categories (name, slug, description, is_active)
		VALUES ($1, $2, $3, $4)
		RETURNING id::text, name, slug, COALESCE(description, ''), is_active, created_at
	`

	var c Category
	err := r.db.QueryRow(ctx, query, name, slug, description, isActive).Scan(
		&c.ID, &c.Name, &c.Slug, &c.Description, &c.IsActive, &c.CreatedAt,
	)
	if err != nil {
		log.Printf("[req_id=%s] repository.CreateCategory error (slug=%s): %v", reqIDFromContext(ctx), slug, err)
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, ErrCategorySlugExists
		}
		return nil, fmt.Errorf("failed to create category: %w", err)
	}

	return &c, nil
}

// UpdateCategory updates an existing category by ID.
func (r *Repository) UpdateCategory(ctx context.Context, categoryID, name, slug, description string, isActive bool) (*Category, error) {
	const query = `
		UPDATE categories
		SET name = $2, slug = $3, description = $4, is_active = $5
		WHERE id::text = $1
		RETURNING id::text, name, slug, COALESCE(description, ''), is_active, created_at
	`

	var c Category
	err := r.db.QueryRow(ctx, query, categoryID, name, slug, description, isActive).Scan(
		&c.ID, &c.Name, &c.Slug, &c.Description, &c.IsActive, &c.CreatedAt,
	)
	if err != nil {
		log.Printf("[req_id=%s] repository.UpdateCategory error (category_id=%s): %v", reqIDFromContext(ctx), categoryID, err)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, ErrCategorySlugExists
		}
		return nil, fmt.Errorf("failed to update category: %w", err)
	}

	return &c, nil
}

// DeleteCategory removes a category by ID.
func (r *Repository) DeleteCategory(ctx context.Context, categoryID string) error {
	const query = `DELETE FROM categories WHERE id::text = $1`
	tag, err := r.db.Exec(ctx, query, categoryID)
	if err != nil {
		log.Printf("[req_id=%s] repository.DeleteCategory error (category_id=%s): %v", reqIDFromContext(ctx), categoryID, err)
		return fmt.Errorf("failed to delete category: %w", err)
	}
	if tag.RowsAffected() == 0 {
		log.Printf("[req_id=%s] repository.DeleteCategory not found (category_id=%s)", reqIDFromContext(ctx), categoryID)
		return ErrNotFound
	}
	return nil
}

// GetDashboardCounts executes aggregate COUNT/SUM FILTER queries for users, sellers, refunds, and categories.
func (r *Repository) GetDashboardCounts(ctx context.Context) (*DashboardCounts, error) {
	const usersQuery = `
		SELECT
			COUNT(DISTINCT u.id)::bigint AS total,
			COUNT(DISTINCT u.id) FILTER (WHERE u.status = 'active')::bigint AS active,
			COUNT(DISTINCT u.id) FILTER (WHERE u.status = 'disabled')::bigint AS suspended,
			COUNT(DISTINCT u.id) FILTER (WHERE r.name = 'buyer')::bigint AS buyer_count,
			COUNT(DISTINCT u.id) FILTER (WHERE r.name = 'seller')::bigint AS seller_count,
			COUNT(DISTINCT u.id) FILTER (WHERE r.name = 'admin')::bigint AS admin_count
		FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id
		LEFT JOIN roles r ON r.id = ur.role_id
	`
	const sellersQuery = `
		SELECT
			(SELECT COUNT(*) FROM seller_applications WHERE status = 'pending')::bigint AS pending,
			(SELECT COUNT(*) FROM seller_applications WHERE status = 'approved')::bigint AS approved,
			(SELECT COUNT(*) FROM seller_applications WHERE status = 'rejected')::bigint AS rejected,
			(SELECT COUNT(*) FROM shops WHERE status = 'suspended')::bigint AS suspended
	`
	const refundsQuery = `
		SELECT
			COUNT(*) FILTER (WHERE UPPER(status) = 'PENDING')::bigint AS pending_count,
			COALESCE(SUM(amount) FILTER (WHERE UPPER(status) = 'PENDING'), 0)::float8 AS pending_amount
		FROM refunds
	`
	const categoriesQuery = `
		SELECT
			COUNT(*)::bigint AS total,
			COUNT(*) FILTER (WHERE is_active = TRUE)::bigint AS active
		FROM categories
	`

	var counts DashboardCounts

	if err := r.db.QueryRow(ctx, usersQuery).Scan(
		&counts.Users.Total,
		&counts.Users.Active,
		&counts.Users.Suspended,
		&counts.Users.ByRole.Buyer,
		&counts.Users.ByRole.Seller,
		&counts.Users.ByRole.Admin,
	); err != nil {
		log.Printf("[req_id=%s] repository.GetDashboardCounts users query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to aggregate user stats: %w", err)
	}

	if err := r.db.QueryRow(ctx, sellersQuery).Scan(
		&counts.Sellers.Pending,
		&counts.Sellers.Approved,
		&counts.Sellers.Rejected,
		&counts.Sellers.Suspended,
	); err != nil {
		log.Printf("[req_id=%s] repository.GetDashboardCounts sellers query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to aggregate seller stats: %w", err)
	}

	if err := r.db.QueryRow(ctx, refundsQuery).Scan(
		&counts.Refunds.PendingCount,
		&counts.Refunds.PendingAmount,
	); err != nil {
		log.Printf("[req_id=%s] repository.GetDashboardCounts refunds query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to aggregate refund stats: %w", err)
	}

	if err := r.db.QueryRow(ctx, categoriesQuery).Scan(
		&counts.Categories.Total,
		&counts.Categories.Active,
	); err != nil {
		log.Printf("[req_id=%s] repository.GetDashboardCounts categories query error: %v", reqIDFromContext(ctx), err)
		return nil, fmt.Errorf("failed to aggregate category stats: %w", err)
	}

	return &counts, nil
}
