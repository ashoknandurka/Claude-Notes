-- Speeds up name ILIKE '%...%' searches (chapter 8: pg_trgm + GIN).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
