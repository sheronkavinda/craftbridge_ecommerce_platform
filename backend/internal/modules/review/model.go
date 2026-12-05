package review

import (
	"errors"
	"time"
)

var (
	ErrInvalidInput    = errors.New("rating must be 1–5, title 3–120 characters, and review 10–2000 characters")
	ErrNotEligible     = errors.New("only your paid, delivered order item can be reviewed")
	ErrDuplicate       = errors.New("this order item has already been reviewed")
	ErrProductNotFound = errors.New("product not found")
)

type CreateRequest struct {
	Rating int    `json:"rating"`
	Title  string `json:"title"`
	Text   string `json:"text"`
}

// PublicReview contains no buyer, order, or contact fields.
type PublicReview struct {
	ID        int64     `json:"id"`
	Rating    int       `json:"rating"`
	Title     string    `json:"title"`
	Text      string    `json:"text"`
	CreatedAt time.Time `json:"created_at"`
}

type PublicPage struct {
	Items         []PublicReview `json:"items"`
	AverageRating float64        `json:"average_rating"`
	ReviewCount   int64          `json:"review_count"`
}
