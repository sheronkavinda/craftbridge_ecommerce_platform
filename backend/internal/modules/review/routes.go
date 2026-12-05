package review

import (
	platformhttp "craftbridge/backend/internal/platform/http"

	"github.com/gin-gonic/gin"
)

func RegisterRoutes(api *gin.RouterGroup, handler *Handler) {
	api.GET("/products/:id/reviews", handler.ListPublic)
	buyer := api.Group("/me/order-items")
	buyer.Use(platformhttp.RequireBuyerRole())
	buyer.POST("/:itemID/review", handler.Create)
}
