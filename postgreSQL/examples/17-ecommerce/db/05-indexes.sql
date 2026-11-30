SET search_path = shop, public;
-- Each index serves a measured query (chapter 17.9). Keys and unique constraints already cover the rest.
CREATE INDEX orders_expiring_idx    ON orders (expires_at) WHERE status = 'pending';              -- expiry worker
CREATE INDEX orders_placed_at_idx   ON orders (placed_at);                                        -- reports on short periods
CREATE INDEX order_items_variant_idx ON order_items (variant_id);                                 -- reviews, invariants
CREATE INDEX products_search_idx    ON products USING gin (search);                               -- full-text search
CREATE INDEX products_name_trgm_idx ON products USING gin (name public.gin_trgm_ops);             -- name ILIKE '%...%'
