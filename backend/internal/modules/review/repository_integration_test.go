package review

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Fixtures are accepted only in a specifically named disposable database.
func TestReviewRepositoryMigratedSchema(t *testing.T) {
	url := os.Getenv("M03_REVIEW_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M03_REVIEW_TEST_DATABASE_URL for a migrated disposable PostgreSQL database")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.Database != "craftbridge_review_disposable" {
		t.Fatal("review fixtures require craftbridge_review_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var migrated bool
	if err = pool.QueryRow(ctx, `SELECT to_regclass('public.reviews') IS NOT NULL`).Scan(&migrated); err != nil || !migrated {
		t.Fatalf("review migration is required: %v", err)
	}
	stamp := strconv.FormatInt(time.Now().UnixNano(), 10)
	insertID := func(query string, args ...any) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	buyer := insertID(`INSERT INTO users(email,password_hash,name) VALUES($1,'test','Buyer') RETURNING id`, "review-buyer-"+stamp+"@example.test")
	otherBuyer := insertID(`INSERT INTO users(email,password_hash,name) VALUES($1,'test','Other Buyer') RETURNING id`, "review-other-"+stamp+"@example.test")
	seller := insertID(`INSERT INTO users(email,password_hash,name) VALUES($1,'test','Seller') RETURNING id`, "review-seller-"+stamp+"@example.test")
	siblingSeller := insertID(`INSERT INTO users(email,password_hash,name) VALUES($1,'test','Sibling Seller') RETURNING id`, "review-sibling-"+stamp+"@example.test")
	address := insertID(`INSERT INTO addresses(user_id,full_name,address_line1,city,state,postal_code,country_code)
		VALUES($1,'Buyer','1 Test Lane','Colombo','Western','00100','LK') RETURNING id`, buyer)
	application := func(user int64, name string) int64 {
		return insertID(`INSERT INTO seller_applications(user_id,store_name,country_code,status)
			VALUES($1,$2,'LK','approved') RETURNING id`, user, name)
	}
	shop := func(user, app int64, name string) int64 {
		return insertID(`INSERT INTO shops(owner_user_id,application_id,name,slug,country_code)
			VALUES($1,$2,$3,$4,'LK') RETURNING id`, user, app, name, name+"-"+stamp)
	}
	mainShop := shop(seller, application(seller, "Review Studio"), "Review Studio")
	otherShop := shop(siblingSeller, application(siblingSeller, "Sibling Studio"), "Sibling Studio")
	category := insertID(`INSERT INTO categories(name,slug) VALUES('Review Test',$1) RETURNING id`, "review-"+stamp)
	product := func(shopID int64, title string) int64 {
		return insertID(`INSERT INTO products(shop_id,category_id,title,description,price_cents,status)
			VALUES($1,$2,$3,'Test description',1000,'published') RETURNING id`, shopID, category, title)
	}
	mainProduct := product(mainShop, "Reviewed bowl")
	siblingProduct := product(otherShop, "Sibling bowl")
	orderID := insertID(`INSERT INTO orders(buyer_id,address_id,address_snapshot,idempotency_key,
		subtotal_cents,grand_total_cents,payment_status,status,expires_at)
		VALUES($1,$2,'{}',$3,2000,2000,'paid','processing',NOW()+INTERVAL '1 day') RETURNING id`, buyer, address, "review-"+stamp)
	sellerOrder := func(shopID int64, status string) int64 {
		return insertID(`INSERT INTO seller_orders(order_id,shop_id,subtotal_cents,status)
			VALUES($1,$2,1000,$3) RETURNING id`, orderID, shopID, status)
	}
	delivered := sellerOrder(mainShop, "delivered")
	processing := sellerOrder(otherShop, "processing")
	orderItem := func(suborder, productID int64, title string) int64 {
		return insertID(`INSERT INTO order_items(seller_order_id,product_id,product_title_snapshot,
			unit_price_cents,quantity,line_total_cents) VALUES($1,$2,$3,1000,1,1000) RETURNING id`,
			suborder, productID, title)
	}
	goodItem := orderItem(delivered, mainProduct, "Reviewed bowl")
	siblingItem := orderItem(processing, siblingProduct, "Sibling bowl")
	secondItem := orderItem(delivered, mainProduct, "Reviewed bowl")
	concurrentItem := orderItem(delivered, mainProduct, "Reviewed bowl")
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM reviews WHERE order_item_id IN ($1,$2,$3,$4)`, goodItem, siblingItem, secondItem, concurrentItem)
		_, _ = pool.Exec(ctx, `DELETE FROM order_items WHERE seller_order_id IN ($1,$2)`, delivered, processing)
		_, _ = pool.Exec(ctx, `DELETE FROM seller_orders WHERE order_id=$1`, orderID)
		_, _ = pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, orderID)
		_, _ = pool.Exec(ctx, `DELETE FROM products WHERE id IN ($1,$2)`, mainProduct, siblingProduct)
		_, _ = pool.Exec(ctx, `DELETE FROM categories WHERE id=$1`, category)
		_, _ = pool.Exec(ctx, `DELETE FROM shops WHERE id IN ($1,$2)`, mainShop, otherShop)
		_, _ = pool.Exec(ctx, `DELETE FROM seller_applications WHERE user_id IN ($1,$2)`, seller, siblingSeller)
		_, _ = pool.Exec(ctx, `DELETE FROM addresses WHERE id=$1`, address)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id IN ($1,$2,$3,$4)`, buyer, otherBuyer, seller, siblingSeller)
	})
	service := NewService(NewRepository(pool))
	request := CreateRequest{Rating: 5, Title: "Beautiful work", Text: "Well made and carefully packed."}
	created, err := service.Create(ctx, buyer, goodItem, request)
	if err != nil || created.Rating != 5 {
		t.Fatalf("delivered purchase review: %+v, %v", created, err)
	}
	if _, err = service.Create(ctx, otherBuyer, goodItem, request); !errors.Is(err, ErrNotEligible) {
		t.Fatalf("different buyer must be rejected, got %v", err)
	}
	if _, err = service.Create(ctx, buyer, siblingItem, request); !errors.Is(err, ErrNotEligible) {
		t.Fatalf("undelivered sibling must be rejected, got %v", err)
	}
	if _, err = service.Create(ctx, buyer, goodItem, request); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("duplicate review must conflict, got %v", err)
	}
	hidden, err := service.Create(ctx, buyer, secondItem, CreateRequest{Rating: 1, Title: "Poor quality", Text: "The second item was damaged."})
	if err != nil {
		t.Fatal(err)
	}
	page, err := service.ListPublic(ctx, mainProduct)
	if err != nil || page.ReviewCount != 2 || page.AverageRating != 3 || len(page.Items) != 2 {
		t.Fatalf("visible aggregate before hide: %+v, %v", page, err)
	}
	if _, err = pool.Exec(ctx, `UPDATE reviews SET status='hidden' WHERE id=$1`, hidden.ID); err != nil {
		t.Fatal(err)
	}
	page, err = service.ListPublic(ctx, mainProduct)
	if err != nil || page.ReviewCount != 1 || page.AverageRating != 5 || len(page.Items) != 1 || page.Items[0].ID != created.ID {
		t.Fatalf("hidden review leaked into public response: %+v, %v", page, err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, createErr := service.Create(ctx, buyer, concurrentItem, request)
			results <- createErr
		}()
	}
	wg.Wait()
	close(results)
	successes, conflicts := 0, 0
	for result := range results {
		switch {
		case result == nil:
			successes++
		case errors.Is(result, ErrDuplicate):
			conflicts++
		default:
			t.Fatal(fmt.Errorf("unexpected concurrent result: %w", result))
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("concurrent uniqueness: %d saved, %d conflicts", successes, conflicts)
	}
}
