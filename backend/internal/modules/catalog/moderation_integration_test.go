package catalog

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestProductModerationMigratedSchema(t *testing.T) {
	url := os.Getenv("M06_MODERATION_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set M06_MODERATION_TEST_DATABASE_URL for disposable migrated PostgreSQL")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	if config.ConnConfig.Database != "craftbridge_m06_moderation_disposable" {
		t.Fatal("fixtures require craftbridge_m06_moderation_disposable")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	stamp := strconv.FormatInt(time.Now().UnixNano(), 10)
	var sellerID, otherSellerID, adminID, applicationID, shopID, categoryID int64
	insertUser := func(label string) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO users(email,password_hash,name) VALUES($1,'test-only',$2) RETURNING id`, label+stamp+"@example.invalid", label).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	sellerID, otherSellerID, adminID = insertUser("seller"), insertUser("other-seller"), insertUser("admin")
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DROP TRIGGER IF EXISTS fail_product_approval ON audit_logs`)
		_, _ = pool.Exec(ctx, `DROP FUNCTION IF EXISTS fail_product_approval()`)
		_, _ = pool.Exec(ctx, `DELETE FROM audit_logs WHERE target LIKE 'product:%' AND actor_id IN ($1,$2)`, strconv.FormatInt(sellerID, 10), strconv.FormatInt(adminID, 10))
		_, _ = pool.Exec(ctx, `DELETE FROM inventory WHERE product_id IN (SELECT id FROM products WHERE shop_id=$1)`, shopID)
		_, _ = pool.Exec(ctx, `DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE shop_id=$1)`, shopID)
		_, _ = pool.Exec(ctx, `DELETE FROM products WHERE shop_id=$1`, shopID)
		_, _ = pool.Exec(ctx, `DELETE FROM shops WHERE id=$1`, shopID)
		_, _ = pool.Exec(ctx, `DELETE FROM seller_applications WHERE id=$1`, applicationID)
		_, _ = pool.Exec(ctx, `DELETE FROM categories WHERE id=$1`, categoryID)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id IN ($1,$2,$3)`, sellerID, otherSellerID, adminID)
	})
	if err = pool.QueryRow(ctx, `INSERT INTO seller_applications(user_id,store_name,country_code,status) VALUES($1,'Test shop','LK','approved') RETURNING id`, sellerID).Scan(&applicationID); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `INSERT INTO shops(owner_user_id,application_id,name,slug,country_code) VALUES($1,$2,'Test shop',$3,'LK') RETURNING id`, sellerID, applicationID, "moderation-test-"+stamp).Scan(&shopID); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `INSERT INTO categories(name,slug) VALUES('Test category',$1) RETURNING id`, "moderation-category-"+stamp).Scan(&categoryID); err != nil {
		t.Fatal(err)
	}
	createProduct := func(title, status string) int64 {
		t.Helper()
		var id int64
		if err := pool.QueryRow(ctx, `INSERT INTO products(shop_id,category_id,title,description,price_cents,status)
			VALUES($1,$2,$3,'Handmade item',1500,$4) RETURNING id`, shopID, categoryID, title, status).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO inventory(product_id,available_qty) VALUES($1,3)`, id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	legacyID := createProduct("Legacy published "+stamp, "published")
	firstID := createProduct("Review me "+stamp, "draft")
	secondID := createProduct("Reject me "+stamp, "draft")
	failedID := createProduct("Audit failure "+stamp, "draft")
	service := NewService(NewRepository(pool))
	if _, err = service.GetPublicProduct(ctx, legacyID); err != nil {
		t.Fatalf("existing published detail hidden: %v", err)
	}
	public, err := service.ListPublicProducts(ctx, ListOptions{Page: 1, PageSize: 50, Sort: "newest"})
	if err != nil {
		t.Fatal(err)
	}
	foundLegacy := false
	for _, item := range public.Items {
		if item.ID == legacyID {
			foundLegacy = true
		}
	}
	if !foundLegacy {
		t.Fatal("existing published listing absent from public browse")
	}
	if _, err = service.SubmitProduct(ctx, otherSellerID, firstID); !errors.Is(err, ErrProductNotFound) {
		t.Fatalf("other seller submitted product: %v", err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, firstID); err != nil {
		t.Fatal(err)
	}
	if _, err = service.GetPublicProduct(ctx, firstID); !errors.Is(err, ErrProductNotFound) {
		t.Fatalf("pending detail visible: %v", err)
	}
	public, err = service.ListPublicProducts(ctx, ListOptions{Page: 1, PageSize: 50, Sort: "newest"})
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range public.Items {
		if item.ID == firstID {
			t.Fatal("pending listing in public browse")
		}
	}
	images, err := service.repo.ListPublicProductImages(ctx, firstID)
	if err != nil || len(images) != 0 {
		t.Fatalf("pending images visible: %+v %v", images, err)
	}
	queue, err := service.ListPendingModeration(ctx, 1, 0)
	if err != nil || queue.Total != 1 || len(queue.Items) != 1 || queue.Items[0].ID != firstID || queue.Items[0].ShopName != "Test shop" || queue.Items[0].CategoryName != "Test category" || queue.Items[0].SubmittedAt == nil {
		t.Fatalf("pending queue: %+v %v", queue, err)
	}
	published := "published"
	if _, err = service.UpdateProduct(ctx, sellerID, firstID, UpdateProductRequest{Status: &published}); !errors.Is(err, ErrInvalidProductInput) {
		t.Fatalf("PATCH published bypass: %v", err)
	}
	newTitle := "Changed without decision"
	if _, err = service.UpdateProduct(ctx, sellerID, firstID, UpdateProductRequest{Title: &newTitle}); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("pending edit: %v", err)
	}
	if _, err = service.ModerateProduct(ctx, firstID, strconv.FormatInt(adminID, 10), "Admin", "approve-1", "approve", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = service.GetPublicProduct(ctx, firstID); err != nil {
		t.Fatalf("approved detail hidden: %v", err)
	}
	if _, err = service.ModerateProduct(ctx, firstID, strconv.FormatInt(adminID, 10), "Admin", "approve-retry", "approve", ""); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("repeated approval: %v", err)
	}
	checkAudit := func(productID int64, action string, want int, reason string) {
		t.Helper()
		var count int
		actorID := adminID
		if action == "PRODUCT_SUBMITTED" {
			actorID = sellerID
		}
		err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE target=$1 AND action=$2
			AND outcome='SUCCESS' AND details=$3 AND actor_id=$4 AND created_at IS NOT NULL`,
			"product:"+strconv.FormatInt(productID, 10), action, reason, strconv.FormatInt(actorID, 10)).Scan(&count)
		if err != nil || count != want {
			t.Fatalf("audit %s: %d %v want %d", action, count, err, want)
		}
	}
	checkAudit(firstID, "PRODUCT_SUBMITTED", 1, "")
	checkAudit(firstID, "PRODUCT_APPROVED", 1, "")
	if _, err = service.SubmitProduct(ctx, sellerID, secondID); err != nil {
		t.Fatal(err)
	}
	if _, err = service.ModerateProduct(ctx, secondID, strconv.FormatInt(adminID, 10), "Admin", "reject-empty", "reject", ""); !errors.Is(err, ErrInvalidProductInput) {
		t.Fatalf("empty reason: %v", err)
	}
	if _, err = service.ModerateProduct(ctx, secondID, strconv.FormatInt(adminID, 10), "Admin", "reject-1", "reject", "Insufficient photos"); err != nil {
		t.Fatal(err)
	}
	if _, err = service.GetPublicProduct(ctx, secondID); !errors.Is(err, ErrProductNotFound) {
		t.Fatalf("rejected detail visible: %v", err)
	}
	public, err = service.ListPublicProducts(ctx, ListOptions{Search: "Reject me " + stamp, Page: 1, PageSize: 50, Sort: "newest"})
	if err != nil || public.Total != 0 {
		t.Fatalf("rejected listing visible in search: %+v %v", public, err)
	}
	owned, err := service.GetMyProduct(ctx, sellerID, secondID)
	if err != nil || owned.RejectionReason != "Insufficient photos" {
		t.Fatalf("seller rejection reason: %+v %v", owned, err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, secondID); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("unchanged resubmission: %v", err)
	}
	sameTitle := owned.Title
	if _, err = service.UpdateProduct(ctx, sellerID, secondID, UpdateProductRequest{Title: &sameTitle}); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("no-op revision: %v", err)
	}
	newTitle = "Revised listing " + stamp
	if _, err = service.UpdateProduct(ctx, sellerID, secondID, UpdateProductRequest{Title: &newTitle}); err != nil {
		t.Fatalf("valid revision: %v", err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, secondID); err != nil {
		t.Fatalf("revised resubmission: %v", err)
	}
	checkAudit(secondID, "PRODUCT_REJECTED", 1, "Insufficient photos")
	if _, err = service.ModerateProduct(ctx, secondID, strconv.FormatInt(adminID, 10), "Admin", "archive-1", "archive", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = service.GetPublicProduct(ctx, secondID); !errors.Is(err, ErrProductNotFound) {
		t.Fatalf("archived detail visible: %v", err)
	}
	public, err = service.ListPublicProducts(ctx, ListOptions{Search: "Revised listing " + stamp, Page: 1, PageSize: 50, Sort: "newest"})
	if err != nil || public.Total != 0 {
		t.Fatalf("archived listing visible in search: %+v %v", public, err)
	}
	if _, err = service.ModerateProduct(ctx, secondID, strconv.FormatInt(adminID, 10), "Admin", "archive-retry", "archive", ""); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("repeated archive: %v", err)
	}
	checkAudit(secondID, "PRODUCT_ARCHIVED", 1, "")
	imageRevisionID := createProduct("Photo revision "+stamp, "draft")
	image, err := service.repo.AddProductImage(ctx, sellerID, imageRevisionID, "https://example.invalid/photo.jpg", "photo")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, imageRevisionID); err != nil {
		t.Fatal(err)
	}
	if _, err = service.ModerateProduct(ctx, imageRevisionID, strconv.FormatInt(adminID, 10), "Admin", "photo-reject-1", "reject", "Replace the photo"); err != nil {
		t.Fatal(err)
	}
	if _, err = service.repo.RemoveProductImage(ctx, sellerID, image.ID); err != nil {
		t.Fatalf("remove image revision: %v", err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, imageRevisionID); err != nil {
		t.Fatalf("resubmit after image removal: %v", err)
	}
	if _, err = service.ModerateProduct(ctx, imageRevisionID, strconv.FormatInt(adminID, 10), "Admin", "photo-reject-2", "reject", "Add a better photo"); err != nil {
		t.Fatal(err)
	}
	if _, err = service.repo.AddProductImage(ctx, sellerID, imageRevisionID, "https://example.invalid/better-photo.jpg", "better photo"); err != nil {
		t.Fatalf("add image revision: %v", err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, imageRevisionID); err != nil {
		t.Fatalf("resubmit after image addition: %v", err)
	}
	if _, err = service.ModerateProduct(ctx, legacyID, strconv.FormatInt(adminID, 10), "Admin", "archive-published", "archive", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = service.GetPublicProduct(ctx, legacyID); !errors.Is(err, ErrProductNotFound) {
		t.Fatalf("archived published detail visible: %v", err)
	}
	if _, err = service.SubmitProduct(ctx, sellerID, failedID); err != nil {
		t.Fatal(err)
	}
	_, err = pool.Exec(ctx, fmt.Sprintf(`CREATE FUNCTION fail_product_approval() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.action='PRODUCT_APPROVED' AND NEW.target='product:%d' THEN
		RAISE EXCEPTION 'test audit failure'; END IF; RETURN NEW; END; $$`, failedID))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `CREATE TRIGGER fail_product_approval BEFORE INSERT ON audit_logs
		FOR EACH ROW EXECUTE FUNCTION fail_product_approval()`); err != nil {
		t.Fatal(err)
	}
	if _, err = service.ModerateProduct(ctx, failedID, strconv.FormatInt(adminID, 10), "Admin", "audit-fail", "approve", ""); err == nil {
		t.Fatal("approval succeeded despite audit failure")
	}
	var failedStatus string
	if err = pool.QueryRow(ctx, `SELECT status FROM products WHERE id=$1`, failedID).Scan(&failedStatus); err != nil || failedStatus != "pending_review" {
		t.Fatalf("failed audit changed product: %s %v", failedStatus, err)
	}
	checkAudit(failedID, "PRODUCT_APPROVED", 0, "")
}
