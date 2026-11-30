-- Written by hand (prisma migrate dev --create-only). Prisma does not wrap migrations in a
-- transaction, so CREATE INDEX CONCURRENTLY works here (it would fail inside BEGIN ... COMMIT).
-- The index is also declared in schema.prisma, otherwise the next migration would drop it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX CONCURRENTLY products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
