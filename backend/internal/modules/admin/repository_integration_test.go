package admin

import (
	"context"
	"errors"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Run only against a disposable database migrated with the repository migrations.
func TestRepositoryAdminSchemaMigrated(t *testing.T) {
	url := os.Getenv("M06_ADMIN_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M06_ADMIN_TEST_DATABASE_URL for disposable migrated PostgreSQL")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	if config.ConnConfig.Database != "craftbridge_m06_disposable" {
		t.Fatal("integration fixtures require craftbridge_m06_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	repo := NewRepository(pool)
	stamp := strconv.FormatInt(time.Now().UnixNano(), 10)
	createUser := func(name string, admin bool) int64 {
		t.Helper()
		var id int64
		err := pool.QueryRow(ctx, `INSERT INTO users (email, password_hash, name)
			VALUES ($1, 'integration-only', $2) RETURNING id`, name+stamp+"@example.invalid", name).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		_, err = pool.Exec(ctx, `INSERT INTO user_roles (user_id, role_id)
			SELECT $1, id FROM roles WHERE name = 'buyer'`, id)
		if err != nil {
			t.Fatal(err)
		}
		if admin {
			_, err = pool.Exec(ctx, `INSERT INTO user_roles (user_id, role_id)
				SELECT $1, id FROM roles WHERE name = 'admin'`, id)
			if err != nil {
				t.Fatal(err)
			}
		}
		return id
	}
	admin1, admin2 := createUser("admin1", true), createUser("admin2", true)
	buyer, applicant1, applicant2, applicant3 := createUser("buyer", false), createUser("applicant1", false), createUser("applicant2", false), createUser("applicant3", false)
	ids := []int64{admin1, admin2, buyer, applicant1, applicant2, applicant3}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM shops WHERE owner_user_id = ANY($1)`, ids)
		_, _ = pool.Exec(ctx, `DELETE FROM seller_applications WHERE user_id = ANY($1)`, ids)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id = ANY($1)`, ids)
	})
	toID := func(id int64) string { return strconv.FormatInt(id, 10) }
	_, err = pool.Exec(ctx, `INSERT INTO sessions (id, user_id, expires_at)
		VALUES (gen_random_uuid(), $1, NOW() + INTERVAL '1 hour')`, admin1)
	if err != nil {
		t.Fatal(err)
	}
	user, err := repo.UpdateUserStatus(ctx, toID(admin1), "DISABLED")
	if err != nil || user.Status != "DISABLED" || user.Role != "ADMIN" {
		t.Fatalf("disable admin: user=%+v err=%v", user, err)
	}
	var activeSessions int
	if err = pool.QueryRow(ctx, `SELECT COUNT(*) FROM sessions WHERE user_id=$1 AND revoked_at IS NULL`, admin1).Scan(&activeSessions); err != nil || activeSessions != 0 {
		t.Fatalf("sessions not revoked: count=%d err=%v", activeSessions, err)
	}
	if _, err = repo.UpdateUserStatus(ctx, toID(admin2), "DISABLED"); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("last admin disable: %v", err)
	}
	if _, err = repo.UpdateUserRole(ctx, toID(admin2), "BUYER"); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("last admin demotion: %v", err)
	}
	if _, err = repo.UpdateUserStatus(ctx, toID(admin1), "ACTIVE"); err != nil {
		t.Fatal(err)
	}
	if _, err = repo.UpdateUserRole(ctx, toID(admin2), "SELLER"); err != nil {
		t.Fatal(err)
	}
	if _, err = repo.UpdateUserRole(ctx, toID(admin2), "ADMIN"); err != nil {
		t.Fatal(err)
	}
	// Concurrent requests must leave one active administrator.
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, id := range []int64{admin1, admin2} {
		wg.Add(1)
		go func(id int64) {
			defer wg.Done()
			_, err := repo.UpdateUserStatus(ctx, toID(id), "DISABLED")
			results <- err
		}(id)
	}
	wg.Wait()
	close(results)
	successes, protected := 0, 0
	for result := range results {
		if result == nil {
			successes++
		} else if errors.Is(result, ErrLastAdmin) {
			protected++
		} else {
			t.Fatal(result)
		}
	}
	if successes != 1 || protected != 1 {
		t.Fatalf("concurrent disable: successes=%d protected=%d", successes, protected)
	}
	disabledAdmins, err := repo.ListUsers(ctx, "ADMIN", "DISABLED", "", 10, 0)
	if err != nil || len(disabledAdmins) != 1 || disabledAdmins[0].Status != "DISABLED" {
		t.Fatalf("disabled admin list: %+v %v", disabledAdmins, err)
	}

	var app1, app2 int64
	for i, id := range []int64{applicant1, applicant2, applicant3} {
		var appID int64
		err = pool.QueryRow(ctx, `INSERT INTO seller_applications (user_id, store_name, country_code)
			VALUES ($1, $2, 'LK') RETURNING id`, id, "Test shop "+toID(id)).Scan(&appID)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			app1 = appID
		} else {
			app2 = appID
		}
	}
	approved, err := repo.UpdateSellerStatus(ctx, toID(app1), "APPROVED", "", toID(admin1))
	if err != nil || approved.Status != "APPROVED" {
		t.Fatalf("approve: %+v %v", approved, err)
	}
	var shopCount, sellerRoleCount int
	if err = pool.QueryRow(ctx, `SELECT COUNT(*) FROM shops WHERE application_id=$1`, app1).Scan(&shopCount); err != nil || shopCount != 1 {
		t.Fatalf("shop: %d %v", shopCount, err)
	}
	if err = pool.QueryRow(ctx, `SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.name='seller'`, applicant1).Scan(&sellerRoleCount); err != nil || sellerRoleCount != 1 {
		t.Fatalf("seller role: %d %v", sellerRoleCount, err)
	}
	if _, err = pool.Exec(ctx, `UPDATE shops SET status='suspended' WHERE application_id=$1`, app1); err != nil {
		t.Fatal(err)
	}
	rejected, err := repo.UpdateSellerStatus(ctx, toID(app2), "REJECTED", "Incomplete documents", toID(admin1))
	if err != nil || rejected.Status != "REJECTED" || rejected.Notes != "Incomplete documents" {
		t.Fatalf("reject: %+v %v", rejected, err)
	}
	if _, err = repo.UpdateSellerStatus(ctx, toID(app1), "APPROVED", "", toID(admin1)); !errors.Is(err, ErrSellerAlreadyDecided) {
		t.Fatalf("repeat decision: %v", err)
	}

	category, err := repo.CreateCategory(ctx, "Integration "+stamp, "integration-"+stamp, "test", true)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM categories WHERE id::text=$1`, category.ID) })
	if _, err = strconv.ParseInt(category.ID, 10, 64); err != nil {
		t.Fatalf("generated id: %q", category.ID)
	}
	updated, err := repo.UpdateCategory(ctx, category.ID, "Updated", "integration-updated-"+stamp, "test", true)
	if err != nil || updated.ID != category.ID {
		t.Fatalf("update generated id: %+v %v", updated, err)
	}
	counts, err := repo.GetDashboardCounts(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if counts.Users.Total != 6 || counts.Users.Active != 5 || counts.Users.Suspended != 1 || counts.Users.ByRole.Admin != 2 || counts.Users.ByRole.Seller != 1 || counts.Sellers.Approved != 1 || counts.Sellers.Rejected != 1 || counts.Sellers.Pending != 1 || counts.Sellers.Suspended != 1 || counts.Categories.Total != 1 {
		t.Fatalf("dashboard counts: %+v", counts)
	}
	if err = repo.DeleteCategory(ctx, category.ID); err != nil {
		t.Fatal(err)
	}
}
