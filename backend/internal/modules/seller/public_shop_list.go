package seller

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
)

// publicShopListItem exposes only public storefront information.
type publicShopListItem struct {
	publicShop
	ProductCount  int64   `json:"product_count"`
	CoverImageURL *string `json:"cover_image_url"`
}

// listPublicShops uses the same visibility rules as the public catalog.
func (r *Repository) listPublicShops(ctx context.Context) ([]publicShopListItem, error) {
	const query = `
        SELECT s.id, s.name, s.slug, COALESCE(s.description, ''),
               s.country_code, s.profile_image_url, s.banner_image_url,
               (SELECT COUNT(*) FROM products p
                JOIN categories c ON c.id = p.category_id
                WHERE p.shop_id = s.id AND p.status = 'published' AND c.is_active),
               (SELECT pi.image_url FROM products p
                JOIN categories c ON c.id = p.category_id
                JOIN product_images pi ON pi.product_id = p.id
                WHERE p.shop_id = s.id AND p.status = 'published' AND c.is_active
                  AND NULLIF(BTRIM(pi.image_url), '') IS NOT NULL
                ORDER BY p.id DESC, pi.sort_order, pi.id LIMIT 1)
        FROM shops s
        WHERE s.status = 'active'
        ORDER BY s.name, s.id
    `
	rows, err := r.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]publicShopListItem, 0)
	for rows.Next() {
		var item publicShopListItem
		if err := rows.Scan(&item.ID, &item.Name, &item.Slug, &item.Description,
			&item.CountryCode, &item.ProfileImageURL, &item.BannerImageURL,
			&item.ProductCount, &item.CoverImageURL); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

// ListPublicShops serves GET /api/v1/shops without requiring authentication.
func (h *Handler) ListPublicShops(c *gin.Context) {
	items, err := h.service.repo.listPublicShops(c.Request.Context())
	if err != nil {
		respondSellerError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": len(items)})
}
