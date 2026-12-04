-- A rollback converts review states to drafts; published products remain published.
UPDATE products SET status = 'draft' WHERE status IN ('pending_review', 'rejected');
DROP INDEX IF EXISTS idx_products_moderation_queue;
ALTER TABLE products DROP COLUMN IF EXISTS submitted_at;
ALTER TABLE products DROP COLUMN IF EXISTS reviewed_at;
ALTER TABLE products DROP COLUMN IF EXISTS rejection_reason;
ALTER TABLE products DROP CONSTRAINT products_status_check;
ALTER TABLE products ADD CONSTRAINT products_status_check
    CHECK (status IN ('draft', 'published', 'archived'));
