-- Chapter 13 (PostgreSQL with Node.js): schema and seed data for the example Express API
-- in examples/13-express-pg/.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/13-api-schema.sql
-- WARNING: drops and recreates the database api_dev.

DROP DATABASE IF EXISTS api_dev;
CREATE DATABASE api_dev;
\c api_dev

CREATE TABLE customers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL CHECK (email = lower(email)),
    full_name   text        NOT NULL CHECK (length(trim(full_name)) > 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT customers_email_key UNIQUE (email)
);

CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text          NOT NULL,
    name        text          NOT NULL CHECK (length(trim(name)) > 0),
    price       numeric(10,2) NOT NULL CONSTRAINT products_price_non_negative CHECK (price >= 0),
    stock       integer       NOT NULL DEFAULT 0 CONSTRAINT products_stock_non_negative CHECK (stock >= 0),
    tags        text[]        NOT NULL DEFAULT '{}',
    created_at  timestamptz   NOT NULL DEFAULT now(),
    updated_at  timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT products_sku_key UNIQUE (sku)
);

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint      NOT NULL CONSTRAINT orders_customer_fkey REFERENCES customers(id),
    status       text        NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
    placed_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
    order_id    bigint        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id  bigint        NOT NULL REFERENCES products(id),
    quantity    integer       NOT NULL CHECK (quantity > 0),
    unit_price  numeric(10,2) NOT NULL,
    PRIMARY KEY (order_id, product_id)
);

CREATE INDEX orders_customer_id_placed_at_idx ON orders (customer_id, placed_at DESC);
CREATE INDEX order_items_product_id_idx ON order_items (product_id);
CREATE INDEX products_created_at_id_idx ON products (created_at DESC, id DESC);

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER products_set_updated_at BEFORE UPDATE ON products
    FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION set_updated_at();

INSERT INTO customers (email, full_name) VALUES
    ('asha@example.com', 'Asha Rao'),
    ('ben@example.com',  'Ben Carter');

INSERT INTO products (sku, name, price, stock, tags, created_at) VALUES
    ('KB-001', 'Mechanical Keyboard', 89.99,  25,  '{keyboards,bestseller}', '2026-11-01 10:00+00'),
    ('MS-002', 'Wireless Mouse',      24.50,  120, '{mice}',                 '2026-11-02 10:00+00'),
    ('MN-003', '27-inch Monitor',     279.00, 2,   '{monitors}',             '2026-11-03 10:00+00'),
    ('DK-004', 'Standing Desk',       449.00, 5,   '{furniture}',            '2026-11-04 10:00+00'),
    ('CB-005', 'USB-C Cable',         9.99,   500, '{cables}',               '2026-11-05 10:00+00');
