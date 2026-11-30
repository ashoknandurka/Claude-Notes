-- Chapter 10 (JSON, JSONB, arrays and custom types): sample catalog.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/10-json.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d catalog
-- WARNING: drops and recreates the database catalog.

DROP DATABASE IF EXISTS catalog;
CREATE DATABASE catalog;
\c catalog

-- Products: shared fields are columns; category-specific fields live in attributes (jsonb).
CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text          NOT NULL UNIQUE,
    name        text          NOT NULL,
    category    text          NOT NULL CHECK (category IN ('laptop', 'shirt', 'book')),
    price       numeric(10,2) NOT NULL CHECK (price >= 0),
    tags        text[]        NOT NULL DEFAULT '{}',
    attributes  jsonb         NOT NULL DEFAULT '{}'
);

INSERT INTO products (sku, name, category, price, tags, attributes) VALUES
    ('LP-001', 'DevBook Pro 14', 'laptop', 1899.00, '{new,featured}',
     '{"cpu": "M4 Pro", "ram_gb": 32, "storage": {"type": "ssd", "size_gb": 1024},
       "ports": ["usb-c", "usb-c", "hdmi"], "weight_kg": 1.6}'),
    ('LP-002', 'DevBook Air 13', 'laptop', 1099.00, '{bestseller}',
     '{"cpu": "M4", "ram_gb": 16, "storage": {"type": "ssd", "size_gb": 512},
       "ports": ["usb-c", "usb-c"], "weight_kg": 1.2}'),
    ('LP-003', 'Budget Book 15', 'laptop', 549.00, '{sale}',
     '{"cpu": "i5-1335U", "ram_gb": 8, "storage": {"type": "hdd", "size_gb": 1000},
       "ports": ["usb-a", "usb-c", "hdmi", "ethernet"], "weight_kg": 2.1, "refurbished": true}'),
    ('SH-001', 'Linen Shirt', 'shirt', 59.00, '{summer}',
     '{"material": "linen", "color": "white", "sizes": ["S", "M", "L"], "care": {"machine_wash": false}}'),
    ('SH-002', 'Oxford Shirt', 'shirt', 49.00, '{bestseller,sale}',
     '{"material": "cotton", "color": "blue", "sizes": ["M", "L", "XL"], "care": {"machine_wash": true}}'),
    ('BK-001', 'Designing Data-Intensive Applications', 'book', 45.00, '{bestseller}',
     '{"author": "Martin Kleppmann", "pages": 616, "isbn": "978-1449373320", "format": "paperback"}'),
    ('BK-002', 'PostgreSQL Internals', 'book', 39.00, '{}',
     '{"author": "Egor Rogov", "pages": 664, "format": "ebook", "language": null}');

-- Customers: preferences in jsonb, interests as a text array.
CREATE TABLE customers (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text  NOT NULL UNIQUE,
    full_name  text  NOT NULL,
    interests  text[] NOT NULL DEFAULT '{}',
    settings   jsonb NOT NULL DEFAULT '{}'
);

INSERT INTO customers (email, full_name, interests, settings) VALUES
    ('asha@example.com', 'Asha Rao',   '{laptops,books}',
     '{"theme": "dark", "language": "en", "notifications": {"email": true, "sms": false, "push": true}}'),
    ('ben@example.com',  'Ben Carter', '{shirts}',
     '{"theme": "light", "notifications": {"email": false}}'),
    ('chen@example.com', 'Chen Li',    '{}',
     '{}');

-- Orders stored "document style": line items as a jsonb array (to practise expanding JSON).
CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint      NOT NULL REFERENCES customers(id),
    placed_at    timestamptz NOT NULL,
    items        jsonb       NOT NULL CHECK (jsonb_typeof(items) = 'array')
);

INSERT INTO orders (customer_id, placed_at, items) VALUES
    (1, '2026-11-02 10:00+00', '[{"sku": "LP-002", "qty": 1, "price": 1099.00},
                                 {"sku": "BK-001", "qty": 2, "price": 45.00}]'),
    (2, '2026-11-05 14:30+00', '[{"sku": "SH-002", "qty": 3, "price": 49.00}]'),
    (1, '2026-11-20 09:15+00', '[{"sku": "SH-001", "qty": 1, "price": 59.00},
                                 {"sku": "BK-002", "qty": 1, "price": 39.00, "gift_wrap": true}]');

-- Raw third-party webhook payloads, kept exactly as received (json, not jsonb).
CREATE TABLE webhook_events (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source       text        NOT NULL,
    received_at  timestamptz NOT NULL DEFAULT now(),
    payload      json        NOT NULL
);

INSERT INTO webhook_events (source, received_at, payload) VALUES
    ('stripe', '2026-11-20 09:16+00',
     '{"id": "evt_1", "type": "payment_intent.succeeded",
       "data": {"object": {"id": "pi_9", "amount": 9800, "currency": "usd", "metadata": {"order_id": "3"}}}}'),
    ('stripe', '2026-11-21 11:02+00',
     '{"id": "evt_2", "type": "charge.refunded",
       "data": {"object": {"id": "ch_4", "amount": 4900, "currency": "usd", "metadata": {"order_id": "2"}}}}');
