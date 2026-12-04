package report

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Run only against a disposable database with migrations 001, 010, 030, and 040 applied.
// Every fixture is rolled back, including on a failed assertion.
func TestRepositoryMigratedSchemaRevenue(t *testing.T) {
	url := os.Getenv("M06_REPORT_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M06_REPORT_TEST_DATABASE_URL to a disposable migrated database")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal("invalid test database URL")
	}
	if cfg.ConnConfig.Database != "craftbridge_m06_disposable" {
		t.Fatal("report integration tests require database craftbridge_m06_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	repo := &Repository{db: tx}
	key := fmt.Sprintf("m06-%d", time.Now().UnixNano())

	insertID := func(query string, args ...any) int64 {
		t.Helper()
		var id int64
		if err := tx.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	user := func(suffix string) int64 {
		return insertID(`INSERT INTO users (email, password_hash, name) VALUES ($1, 'test-only', $2) RETURNING id`,
			key+suffix+"@example.test", suffix)
	}
	buyer := user("buyer")
	sellers := []int64{user("seller-a"), user("seller-b"), user("seller-c")}
	address := insertID(`INSERT INTO addresses
		(user_id, full_name, address_line1, city, state, postal_code, country_code)
		VALUES ($1, 'Test Buyer', '1 Test Road', 'Colombo', 'Western', '00100', 'LK') RETURNING id`, buyer)
	shops := make([]int64, 3)
	for i, owner := range sellers {
		application := insertID(`INSERT INTO seller_applications
			(user_id, store_name, country_code, status) VALUES ($1, $2, 'LK', 'approved') RETURNING id`,
			owner, fmt.Sprintf("Shop %d", i+1))
		shops[i] = insertID(`INSERT INTO shops
			(owner_user_id, application_id, name, slug, country_code)
			VALUES ($1, $2, $3, $4, 'LK') RETURNING id`, owner, application,
			fmt.Sprintf("Shop %d", i+1), fmt.Sprintf("%s-shop-%d", key, i+1))
	}
	order := func(subtotal, shipping int64, suffix string) int64 {
		return insertID(`INSERT INTO orders
			(buyer_id, address_id, address_snapshot, idempotency_key,
			 subtotal_cents, shipping_total_cents, grand_total_cents, expires_at)
			VALUES ($1, $2, '{}'::jsonb, $3, $4, $5, $4::bigint + $5::bigint, NOW() + INTERVAL '1 day') RETURNING id`,
			buyer, address, key+suffix, subtotal, shipping)
	}
	multi := order(15000, 1500, "multi")
	single := order(3000, 300, "single")
	exec(`INSERT INTO seller_orders (order_id, shop_id, subtotal_cents, shipping_cents)
		VALUES ($1, $2, 10000, 1000), ($1, $3, 5000, 500), ($4, $5, 3000, 300)`,
		multi, shops[0], shops[1], single, shops[2])
	paid := func(suffix string, orderID int64, cents int64, captured string, completed bool) {
		if completed {
			exec(`INSERT INTO payment_attempts
				(id, order_id, user_id, amount_cents, status, completed_at)
				VALUES ($1, $2, $3, $4, 'SUCCESS', $5::timestamptz)`,
				key+suffix, fmt.Sprint(orderID), fmt.Sprint(buyer), cents, captured)
			return
		}
		exec(`INSERT INTO payment_attempts
			(id, order_id, user_id, amount_cents, status, completed_at, updated_at)
			VALUES ($1, $2, $3, $4, 'SUCCESS', NULL, $5::timestamptz)`,
			key+suffix, fmt.Sprint(orderID), fmt.Sprint(buyer), cents, captured)
	}
	paid("first", multi, 16500, "2026-11-01 10:00:00+00", true)
	paid("duplicate", multi, 16500, "2026-11-02 10:00:00+00", true)
	paid("single", single, 3300, "2026-11-03 10:00:00+00", false)
	refund := func(suffix, status, sellerID string, orderID int64, cents int64, decimal string) {
		exec(`INSERT INTO refunds
			(id, order_id, requested_by, seller_id, status, amount_cents, amount, completed_at, updated_at)
			VALUES ($1, $2, $3, NULLIF($4, ''), $5, $6, $7::numeric,
			        CASE WHEN $5 = 'COMPLETED' THEN '2026-11-03 12:00:00+00'::timestamptz ELSE NULL END,
			        '2026-11-03 12:00:00+00'::timestamptz)`,
			key+suffix, fmt.Sprint(orderID), fmt.Sprint(buyer), sellerID, status, cents, decimal)
	}
	refund("attributed", "COMPLETED", fmt.Sprint(sellers[0]), multi, 2500, "25")
	refund("unattributed-multi", "COMPLETED", "", multi, 700, "7")
	refund("legacy-single", "COMPLETED", "", single, 0, "3.00")
	refund("approved", "APPROVED", fmt.Sprint(sellers[1]), multi, 1000, "10")
	refund("processed", "PROCESSED", fmt.Sprint(sellers[1]), multi, 500, "5")

	filter, err := parseDateRange("2026-11-01", "2026-11-03", 0)
	if err != nil {
		t.Fatal(err)
	}
	summary, err := repo.GetRevenueSummary(ctx, filter)
	if err != nil {
		t.Fatal(err)
	}
	if summary.GrossVerifiedPayments != 363 || summary.TotalRefunds != 35 ||
		summary.NetRevenue != 328 || summary.VerifiedPaymentCount != 3 || summary.RefundCount != 3 {
		t.Fatalf("unexpected platform revenue: %+v", summary)
	}
	daily, err := repo.GetDailyRevenueBreakdown(ctx, filter)
	if err != nil {
		t.Fatal(err)
	}
	if len(daily) != 3 || daily[0].Date != "2026-11-03" ||
		daily[0].VerifiedPayments != 33 || daily[0].Refunds != 35 || daily[0].NetRevenue != -2 {
		t.Fatalf("unexpected daily revenue: %+v", daily)
	}
	sellerRows, err := repo.GetSellerRevenueReport(ctx, filter)
	if err != nil {
		t.Fatal(err)
	}
	got := make(map[string]SellerSalesReport)
	for _, row := range sellerRows {
		got[row.SellerID] = row
	}
	want := []struct{ gross, refunds, net float64 }{{110, 25, 85}, {55, 0, 55}, {33, 3, 30}}
	for i, sellerID := range sellers {
		row, ok := got[fmt.Sprint(sellerID)]
		if !ok || row.OrderCount != 1 || row.VerifiedPayments != want[i].gross ||
			row.Refunds != want[i].refunds || row.NetRevenue != want[i].net {
			t.Fatalf("seller %d: got %+v, want %+v", i, row, want[i])
		}
	}
}
