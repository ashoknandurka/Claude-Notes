-- E-commerce schema (chapter 17). Run as the owner; drops and recreates the schema "shop".
DROP SCHEMA IF EXISTS shop CASCADE;
CREATE SCHEMA shop;
SET search_path = shop, public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE TYPE order_status AS ENUM ('pending', 'paid', 'shipped', 'delivered', 'cancelled');

-- ---------- customers ----------
CREATE TABLE customers (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text NOT NULL CONSTRAINT customers_email_key UNIQUE
               CONSTRAINT customers_email_lowercase CHECK (email = lower(email)),
    full_name  text NOT NULL CHECK (trim(full_name) <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE addresses (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers ON DELETE CASCADE,
    line1       text NOT NULL,
    city        text NOT NULL,
    postal_code text NOT NULL,
    country     text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
    is_default  boolean NOT NULL DEFAULT false
);
CREATE INDEX addresses_customer_idx ON addresses (customer_id);
CREATE UNIQUE INDEX addresses_one_default ON addresses (customer_id) WHERE is_default;

-- ---------- catalog ----------
CREATE TABLE categories (
    id        int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    parent_id int REFERENCES categories,
    name      text NOT NULL,
    slug      text NOT NULL UNIQUE,
    CHECK (parent_id <> id)
);
CREATE INDEX categories_parent_idx ON categories (parent_id);
CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id int NOT NULL REFERENCES categories,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
    attributes  jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attributes) = 'object'),
    search      tsvector GENERATED ALWAYS AS (
                  setweight(to_tsvector('english', name), 'A') ||
                  setweight(to_tsvector('english', description), 'B')) STORED,
    created_at  timestamptz NOT NULL DEFAULT now()
);
-- what is actually sold: one size / colour of a product
CREATE TABLE variants (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id bigint NOT NULL REFERENCES products,
    sku        text NOT NULL CONSTRAINT variants_sku_key UNIQUE,
    title      text NOT NULL,
    price      numeric(12,2) NOT NULL CHECK (price >= 0)
);
CREATE INDEX variants_product_idx ON variants (product_id);

-- ---------- stock ----------
-- available = on_hand - reserved. Separate table: it changes all the time, variants rarely do.
CREATE TABLE inventory (
    variant_id bigint PRIMARY KEY REFERENCES variants,
    on_hand    int NOT NULL CONSTRAINT inventory_on_hand_ok  CHECK (on_hand >= 0),
    reserved   int NOT NULL DEFAULT 0
               CONSTRAINT inventory_reserved_ok CHECK (reserved >= 0 AND reserved <= on_hand)
);

-- ---------- cart and coupons ----------
CREATE TABLE cart_items (
    customer_id bigint NOT NULL REFERENCES customers ON DELETE CASCADE,
    variant_id  bigint NOT NULL REFERENCES variants,
    quantity    int NOT NULL CHECK (quantity BETWEEN 1 AND 100),
    PRIMARY KEY (customer_id, variant_id)
);
CREATE TABLE coupons (
    id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code         text NOT NULL UNIQUE CHECK (code = upper(code)),
    percent_off  int NOT NULL CHECK (percent_off BETWEEN 1 AND 90),
    min_subtotal numeric(12,2) NOT NULL DEFAULT 0,
    valid        tstzrange NOT NULL,
    max_uses     int NOT NULL CHECK (max_uses > 0),
    used_count   int NOT NULL DEFAULT 0,
    CONSTRAINT coupons_not_overused CHECK (used_count BETWEEN 0 AND max_uses)
);

-- ---------- orders ----------
CREATE TABLE orders (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id      bigint NOT NULL REFERENCES customers,
    status           order_status NOT NULL DEFAULT 'pending',
    coupon_id        int REFERENCES coupons,
    subtotal         numeric(12,2) NOT NULL CHECK (subtotal >= 0),
    discount         numeric(12,2) NOT NULL DEFAULT 0,
    shipping         numeric(12,2) NOT NULL DEFAULT 0 CHECK (shipping >= 0),
    total            numeric(12,2) GENERATED ALWAYS AS (subtotal - discount + shipping) STORED,
    shipping_address jsonb NOT NULL,            -- a copy: editing an address must not rewrite history
    idempotency_key  text NOT NULL,
    request_hash     text NOT NULL,
    placed_at        timestamptz NOT NULL DEFAULT now(),
    expires_at       timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    CHECK (discount BETWEEN 0 AND subtotal),
    CONSTRAINT orders_idempotency UNIQUE (customer_id, idempotency_key)
);
CREATE TABLE order_items (
    order_id   bigint NOT NULL REFERENCES orders ON DELETE CASCADE,
    variant_id bigint NOT NULL REFERENCES variants,
    sku        text NOT NULL,                   -- sku, name, price: copied at purchase time
    name       text NOT NULL,
    unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
    quantity   int NOT NULL CHECK (quantity > 0),
    line_total numeric(12,2) GENERATED ALWAYS AS (unit_price * quantity) STORED,
    PRIMARY KEY (order_id, variant_id)
);
-- one use per customer; the row is deleted when the order is cancelled
CREATE TABLE coupon_redemptions (
    coupon_id   int NOT NULL REFERENCES coupons,
    customer_id bigint NOT NULL REFERENCES customers,
    order_id    bigint NOT NULL UNIQUE REFERENCES orders,
    CONSTRAINT coupon_once_per_customer PRIMARY KEY (coupon_id, customer_id)
);
CREATE TABLE order_events (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id   bigint NOT NULL REFERENCES orders ON DELETE CASCADE,
    old_status order_status,
    new_status order_status NOT NULL,
    at         timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX order_events_order_idx ON order_events (order_id);

-- ---------- payments ----------
CREATE TABLE payments (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id     bigint NOT NULL REFERENCES orders,
    event_id     text NOT NULL CONSTRAINT payments_event_key UNIQUE,   -- webhook deduplication
    amount       numeric(12,2) NOT NULL CHECK (amount > 0),
    status       text NOT NULL CHECK (status IN ('accepted', 'refund_due', 'refunded')),
    reason       text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE UNIQUE INDEX payments_one_accepted ON payments (order_id) WHERE status = 'accepted';

-- every physical stock change, append-only: sum(delta) must equal inventory.on_hand
CREATE TABLE stock_movements (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    variant_id bigint NOT NULL REFERENCES variants,
    order_id   bigint REFERENCES orders,
    delta      int NOT NULL CHECK (delta <> 0),
    reason     text NOT NULL CHECK (reason IN ('initial', 'restock', 'sale', 'return')),
    at         timestamptz NOT NULL DEFAULT now()
);

-- ---------- reviews ----------
CREATE TABLE reviews (
    product_id  bigint NOT NULL REFERENCES products,
    customer_id bigint NOT NULL REFERENCES customers,
    rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body        text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, customer_id)
);

-- ---------- transactional outbox ----------
CREATE TABLE outbox (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic        text NOT NULL,
    payload      jsonb NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    attempts     int NOT NULL DEFAULT 0,
    locked_until timestamptz NOT NULL DEFAULT '-infinity',
    processed_at timestamptz
);
CREATE INDEX outbox_pending_idx ON outbox (id) WHERE processed_at IS NULL;
