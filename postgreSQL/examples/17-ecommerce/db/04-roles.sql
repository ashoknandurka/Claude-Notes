-- The API logs in as shop_api: no DDL, no DELETE on history, append-only ledgers (chapter 15).
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'shop_api') THEN
    CREATE ROLE shop_api LOGIN PASSWORD 'api-pw';          -- lab value only
  END IF;
END $$;
ALTER ROLE shop_api SET search_path = shop, public;
ALTER ROLE shop_api SET statement_timeout = '5s';
ALTER ROLE shop_api SET idle_in_transaction_session_timeout = '15s';
GRANT USAGE ON SCHEMA shop TO shop_api;
GRANT SELECT ON ALL TABLES IN SCHEMA shop TO shop_api;
GRANT INSERT, UPDATE, DELETE ON shop.cart_items TO shop_api;
GRANT INSERT ON shop.orders, shop.order_items, shop.order_events, shop.payments, shop.stock_movements, shop.outbox TO shop_api;
GRANT INSERT, DELETE ON shop.coupon_redemptions TO shop_api;
GRANT INSERT, UPDATE (rating, body) ON shop.reviews TO shop_api;
GRANT UPDATE (status) ON shop.orders TO shop_api;
GRANT UPDATE (on_hand, reserved) ON shop.inventory TO shop_api;
GRANT UPDATE (used_count) ON shop.coupons TO shop_api;
GRANT UPDATE (attempts, locked_until, processed_at) ON shop.outbox TO shop_api;
GRANT UPDATE (full_name) ON shop.customers TO shop_api;    -- also what allows SELECT ... FOR UPDATE
