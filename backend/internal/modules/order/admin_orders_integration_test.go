package order

import (
	"context"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminOrdersMigratedSchema(t *testing.T) {
	url := os.Getenv("M06_ADMIN_ORDERS_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M06_ADMIN_ORDERS_TEST_DATABASE_URL for disposable migrated PostgreSQL")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	if config.ConnConfig.Database != "craftbridge_m06_orders_disposable" {
		t.Fatal("integration fixtures require craftbridge_m06_orders_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	stamp := strconv.FormatInt(time.Now().UnixNano(), 10)
	createUser := func(label string) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO users (email,password_hash,name) VALUES ($1,'test-only',$2) RETURNING id`, label+stamp+"@example.invalid", label).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	buyer, seller1, seller2 := createUser("buyer"), createUser("seller1"), createUser("seller2")
	userIDs := []int64{buyer, seller1, seller2}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM seller_orders WHERE order_id IN (SELECT id FROM orders WHERE buyer_id=$1)`, buyer)
		_, _ = pool.Exec(ctx, `DELETE FROM orders WHERE buyer_id=$1`, buyer)
		_, _ = pool.Exec(ctx, `DELETE FROM shops WHERE owner_user_id = ANY($1)`, userIDs)
		_, _ = pool.Exec(ctx, `DELETE FROM seller_applications WHERE user_id = ANY($1)`, userIDs)
		_, _ = pool.Exec(ctx, `DELETE FROM addresses WHERE user_id=$1`, buyer)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id = ANY($1)`, userIDs)
	})
	var addressID int64
	err = pool.QueryRow(ctx, `INSERT INTO addresses (user_id,full_name,phone,address_line1,city,state,postal_code,country_code)
		VALUES ($1,'Test Buyer','000','Test Street','Test City','Test State','00000','US') RETURNING id`, buyer).Scan(&addressID)
	if err != nil {
		t.Fatal(err)
	}
	shops := make([]int64, 0, 2)
	for i, ownerID := range []int64{seller1, seller2} {
		var applicationID, shopID int64
		if err = pool.QueryRow(ctx, `INSERT INTO seller_applications (user_id,store_name,country_code,status)
			VALUES ($1,$2,'US','approved') RETURNING id`, ownerID, "Test Seller "+strconv.Itoa(i)).Scan(&applicationID); err != nil {
			t.Fatal(err)
		}
		if err = pool.QueryRow(ctx, `INSERT INTO shops (owner_user_id,application_id,name,slug,country_code)
			VALUES ($1,$2,$3,$4,'US') RETURNING id`, ownerID, applicationID, "Test Seller "+strconv.Itoa(i), "orders-test-"+stamp+"-"+strconv.Itoa(i)).Scan(&shopID); err != nil {
			t.Fatal(err)
		}
		shops = append(shops, shopID)
	}
	created := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	createOrder := func(key, status, payment string, cents int64) int64 {
		t.Helper()
		var id int64
		err := pool.QueryRow(ctx, `INSERT INTO orders (buyer_id,address_id,address_snapshot,idempotency_key,
			subtotal_cents,grand_total_cents,currency,status,payment_status,expires_at,created_at)
			VALUES ($1,$2,'{}',$3,$4,$4,'USD',$5,$6,NOW()+INTERVAL '1 hour',$7) RETURNING id`,
			buyer, addressID, key, cents, status, payment, created).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first := createOrder("orders-test-a-"+stamp, "processing", "paid", 3000)
	second := createOrder("orders-test-b-"+stamp, "processing", "paid", 1500)
	_ = createOrder("orders-test-c-"+stamp, "cancelled", "failed", 900)
	for _, shopID := range shops {
		if _, err = pool.Exec(ctx, `INSERT INTO seller_orders (order_id,shop_id,subtotal_cents,status)
			VALUES ($1,$2,1500,'processing')`, first, shopID); err != nil {
			t.Fatal(err)
		}
	}
	service := NewService(pool, nil)
	filter := AdminOrderFilter{Status: "processing", PaymentStatus: "paid", Limit: 1}
	page, err := service.ListAdminOrders(ctx, filter)
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 2 || len(page.Items) != 1 || page.Items[0].ID != second {
		t.Fatalf("first page: %+v", page)
	}
	filter.Offset = 1
	page, err = service.ListAdminOrders(ctx, filter)
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 2 || len(page.Items) != 1 || page.Items[0].ID != first || page.Items[0].SellerOrderCount != 2 || page.Items[0].GrandTotalCents != 3000 || page.Items[0].Currency != "USD" {
		t.Fatalf("multi-seller second page: %+v", page)
	}
	filter.Offset = 10
	page, err = service.ListAdminOrders(ctx, filter)
	if err != nil || page.Total != 2 || len(page.Items) != 0 {
		t.Fatalf("empty page with total: %+v %v", page, err)
	}
	page, err = service.ListAdminOrders(ctx, AdminOrderFilter{Status: "cancelled", PaymentStatus: "failed", Limit: 20})
	if err != nil || page.Total != 1 || len(page.Items) != 1 {
		t.Fatalf("other filter: %+v %v", page, err)
	}
}
