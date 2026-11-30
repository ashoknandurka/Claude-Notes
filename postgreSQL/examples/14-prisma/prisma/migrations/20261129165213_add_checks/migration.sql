-- Prisma's schema language cannot express these, so they are written by hand.
-- (Created with: prisma migrate dev --create-only --name add_checks, then edited.)
-- BEGIN/COMMIT: Prisma does not run migrations in a transaction; this makes the file all-or-nothing.
BEGIN;
ALTER TABLE "customers" ADD CONSTRAINT "customers_email_lowercase" CHECK (email = lower(email));
ALTER TABLE "products"  ADD CONSTRAINT "products_price_non_negative" CHECK (price >= 0);
ALTER TABLE "products"  ADD CONSTRAINT "products_stock_non_negative" CHECK (stock >= 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK (quantity > 0);
ALTER TABLE "products"  ALTER COLUMN "tags" SET NOT NULL;
COMMIT;
