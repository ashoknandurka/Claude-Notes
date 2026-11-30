-- Custom migration (drizzle-kit generate --custom): things the schema builder cannot express.
-- Drizzle runs migrations inside a transaction, so CONCURRENTLY is not possible here (see 14.8).
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
