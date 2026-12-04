package admin

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"craftbridge/backend/internal/modules/catalog"

	"github.com/gin-gonic/gin"
)

type ProductModerator interface {
	ListPendingModeration(context.Context, int, int) (*catalog.ModerationPage, error)
	ModerateProduct(context.Context, int64, string, string, string, string, string) (*catalog.Product, error)
}

func (h *Handler) ListPendingProducts(c *gin.Context) {
	limit, err := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if err != nil || limit < 1 || limit > 100 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "limit must be between 1 and 100"})
		return
	}
	offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
	if err != nil || offset < 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "offset must be non-negative"})
		return
	}
	if h.moderator == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "moderation unavailable"})
		return
	}
	page, err := h.moderator.ListPendingModeration(c.Request.Context(), limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list pending products"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": page})
}

func (h *Handler) DecideProduct(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid product ID"})
		return
	}
	var input struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if err = c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid decision payload"})
		return
	}
	if h.moderator == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "moderation unavailable"})
		return
	}
	actorID, actorName, requestID := extractVerifiedActor(c)
	product, err := h.moderator.ModerateProduct(c.Request.Context(), id, actorID, actorName, requestID, input.Decision, input.Reason)
	switch {
	case errors.Is(err, catalog.ErrInvalidProductInput):
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid decision or rejection reason"})
	case errors.Is(err, catalog.ErrInvalidTransition):
		c.JSON(http.StatusConflict, gin.H{"error": "listing is no longer eligible for this decision"})
	case errors.Is(err, catalog.ErrProductNotFound):
		c.JSON(http.StatusNotFound, gin.H{"error": "product not found"})
	case errors.Is(err, catalog.ErrShopUnavailable), errors.Is(err, catalog.ErrCategoryUnavailable):
		c.JSON(http.StatusConflict, gin.H{"error": "shop or category is unavailable"})
	case err != nil:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to moderate product"})
	default:
		c.JSON(http.StatusOK, gin.H{"data": product})
	}
}
