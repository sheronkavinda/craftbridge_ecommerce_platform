-- Existing published products remain published and visible.
ALTER TABLE products DROP CONSTRAINT products_status_check;
ALTER TABLE products ADD CONSTRAINT products_status_check
    CHECK (status IN ('draft', 'pending_review', 'rejected', 'published', 'archived'));
ALTER TABLE products ADD COLUMN submitted_at TIMESTAMPTZ;
ALTER TABLE products ADD COLUMN reviewed_at TIMESTAMPTZ;
ALTER TABLE products ADD COLUMN rejection_reason TEXT;
CREATE INDEX idx_products_moderation_queue ON products (submitted_at DESC, id DESC)
    WHERE status = 'pending_review';
