-- file: migrations/003-millisecond-timestamps.sql
-- JavaScript dates have millisecond precision, PostgreSQL microseconds. A keyset cursor built from a
-- JavaScript date lost the microseconds, and pages repeated or skipped rows. Store milliseconds only.
-- Existing values are rounded (not truncated) to the nearest millisecond.
ALTER TABLE products ALTER COLUMN created_at TYPE timestamptz(3);
ALTER TABLE orders ALTER COLUMN created_at TYPE timestamptz(3);
