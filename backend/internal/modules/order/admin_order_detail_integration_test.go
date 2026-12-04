package order

import (
	"context"
	"errors"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminOrderDetailMigratedSchema(t *testing.T) {
	url := os.Getenv("M06_ORDER_DETAIL_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M06_ORDER_DETAIL_TEST_DATABASE_URL for disposable migrated PostgreSQL")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	if config.ConnConfig.Database != "craftbridge_m06_order_detail_disposable" {
		t.Fatal("fixtures require craftbridge_m06_order_detail_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	stamp := strconv.FormatInt(time.Now().UnixNano(), 10)
	makeUser := func(name string) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO users(email,password_hash,name) VALUES($1,'test-only',$2) RETURNING id`, name+stamp+"@example.invalid", name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	buyer, seller1, seller2 := makeUser("buyer"), makeUser("seller1"), makeUser("seller2")
	var addressID, categoryID int64
	if err := pool.QueryRow(ctx, `INSERT INTO addresses(user_id,full_name,phone,address_line1,city,state,postal_code,country_code)
		VALUES($1,'Private Buyer','000','Private Street','City','State','10000','US') RETURNING id`, buyer).Scan(&addressID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO categories(name,slug) VALUES('Detail test',$1) RETURNING id`, "detail-"+stamp).Scan(&categoryID); err != nil {
		t.Fatal(err)
	}
	shops := []int64{}
	products := []int64{}
	for i, seller := range []int64{seller1, seller2} {
		var applicationID, shopID, productID int64
		if err := pool.QueryRow(ctx, `INSERT INTO seller_applications(user_id,store_name,country_code,status) VALUES($1,$2,'US','approved') RETURNING id`, seller, "Seller "+strconv.Itoa(i+1)).Scan(&applicationID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO shops(owner_user_id,application_id,name,slug,country_code) VALUES($1,$2,$3,$4,'US') RETURNING id`, seller, applicationID, "Seller "+strconv.Itoa(i+1), "detail-shop-"+stamp+strconv.Itoa(i)).Scan(&shopID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO products(shop_id,category_id,title,description,price_cents,status) VALUES($1,$2,'Current changed title','Item',1500,'published') RETURNING id`, shopID, categoryID).Scan(&productID); err != nil {
			t.Fatal(err)
		}
		shops = append(shops, shopID)
		products = append(products, productID)
	}
	makeOrder := func(label, status, payment string, amount int64) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO orders(buyer_id,address_id,address_snapshot,idempotency_key,subtotal_cents,grand_total_cents,status,payment_status,expires_at)
			VALUES($1,$2,'{}',$3,$4,$4,$5,$6,NOW()+INTERVAL '1 hour') RETURNING id`, buyer, addressID, label+stamp, amount, status, payment).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	paidID := makeOrder("paid", "processing", "paid", 3000)
	unpaidID := makeOrder("unpaid", "pending_payment", "pending", 1000)
	fullID := makeOrder("full", "completed", "paid", 1000)
	for i, shopID := range shops {
		var subID int64
		if err := pool.QueryRow(ctx, `INSERT INTO seller_orders(order_id,shop_id,subtotal_cents,status) VALUES($1,$2,1500,'processing') RETURNING id`, paidID, shopID).Scan(&subID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO order_items(seller_order_id,product_id,product_title_snapshot,unit_price_cents,quantity,line_total_cents)
			VALUES($1,$2,$3,1500,1,1500)`, subID, products[i], "Historical item "+strconv.Itoa(i+1)); err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			if _, err := pool.Exec(ctx, `INSERT INTO shipments(seller_order_id,carrier,tracking_number,status) VALUES($1,'Test carrier','TRACK-123','shipped')`, subID); err != nil {
				t.Fatal(err)
			}
		}
	}
	makeAttempt := func(orderID int64, suffix string, cents int64) {
		t.Helper()
		if _, err := pool.Exec(ctx, `INSERT INTO payment_attempts(id,order_id,user_id,provider,provider_reference,amount_cents,currency,status,completed_at)
			VALUES($1,$2,$3,'payhere_sandbox',$4,$5,'USD','SUCCESS',NOW())`, "attempt-"+suffix+stamp, strconv.FormatInt(orderID, 10), strconv.FormatInt(buyer, 10), "provider-"+suffix+stamp, cents); err != nil {
			t.Fatal(err)
		}
	}
	makeAttempt(paidID, "paid", 3000)
	makeAttempt(fullID, "full", 1000)
	makeRefund := func(orderID int64, suffix, status string, cents int64, decimal string) {
		t.Helper()
		if _, err := pool.Exec(ctx, `INSERT INTO refunds(id,order_id,status,reason,amount_cents,amount,currency)
			VALUES($1,$2,$3,$4,$5,$6::numeric,'USD')`, "refund-"+suffix+stamp, strconv.FormatInt(orderID, 10), status, "Reason "+suffix, cents, decimal); err != nil {
			t.Fatal(err)
		}
	}
	makeRefund(paidID, "completed", "COMPLETED", 0, "5.00")
	makeRefund(paidID, "pending", "PENDING", 200, "2.00")
	makeRefund(paidID, "approved", "APPROVED", 100, "1.00")
	makeRefund(paidID, "processed", "PROCESSED", 50, "0.50")
	makeRefund(paidID, "rejected", "REJECTED", 300, "3.00")
	makeRefund(fullID, "full", "COMPLETED", 1000, "10.00")
	service := NewService(pool, nil)
	paid, err := service.GetAdminOrderDetail(ctx, paidID)
	if err != nil {
		t.Fatal(err)
	}
	if len(paid.SellerOrders) != 2 || len(paid.SellerOrders[0].Items) != 1 || len(paid.SellerOrders[1].Items) != 1 ||
		paid.SellerOrders[0].Items[0].Title != "Historical item 1" || paid.SellerOrders[0].ShipmentStatus == nil ||
		*paid.SellerOrders[0].TrackingReference != "TRACK-123" || paid.SellerOrders[1].ShipmentStatus != nil {
		t.Fatalf("grouping/shipments: %+v", paid.SellerOrders)
	}
	if paid.Payment.CapturedAmountCents != 3000 || paid.Payment.CompletedRefundTotalCents != 500 ||
		paid.Payment.NetCapturedCents != 2500 || paid.Payment.RemainingRefundableCents != 2150 || len(paid.Payment.Refunds) != 5 {
		t.Fatalf("partial refunds: %+v", paid.Payment)
	}
	unpaid, err := service.GetAdminOrderDetail(ctx, unpaidID)
	if err != nil || unpaid.Payment.CapturedAmountCents != 0 || unpaid.Payment.RemainingRefundableCents != 0 || len(unpaid.Payment.Refunds) != 0 {
		t.Fatalf("unpaid: %+v %v", unpaid, err)
	}
	full, err := service.GetAdminOrderDetail(ctx, fullID)
	if err != nil || full.Payment.NetCapturedCents != 0 || full.Payment.RemainingRefundableCents != 0 {
		t.Fatalf("full refund: %+v %v", full, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE payment_attempts SET completed_at=NOW()-INTERVAL '31 days' WHERE order_id=$1`, strconv.FormatInt(paidID, 10)); err != nil {
		t.Fatal(err)
	}
	expired, err := service.GetAdminOrderDetail(ctx, paidID)
	if err != nil || expired.Payment.RemainingRefundableCents != 0 || expired.Payment.NetCapturedCents != 2500 {
		t.Fatalf("refund window: %+v %v", expired, err)
	}
	if _, err := service.GetAdminOrderDetail(ctx, 0); !errors.Is(err, ErrInvalidOrder) {
		t.Fatalf("invalid: %v", err)
	}
	if _, err := service.GetAdminOrderDetail(ctx, 9223372036854775807); !errors.Is(err, ErrOrderNotFound) {
		t.Fatalf("missing: %v", err)
	}
}
