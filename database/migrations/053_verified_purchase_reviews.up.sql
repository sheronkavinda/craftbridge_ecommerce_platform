CREATE TABLE reviews (
    id BIGSERIAL PRIMARY KEY,
    order_item_id BIGINT NOT NULL UNIQUE REFERENCES order_items(id),
    product_id BIGINT NOT NULL REFERENCES products(id),
    buyer_id BIGINT NOT NULL REFERENCES users(id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    title VARCHAR(120) NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 10 AND 2000),
    status VARCHAR(20) NOT NULL DEFAULT 'visible'
        CHECK (status IN ('visible', 'hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reviews_public_product ON reviews (product_id, created_at DESC, id DESC)
    WHERE status = 'visible';
