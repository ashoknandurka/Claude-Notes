-- Chapter 6 (Joins and Subqueries) and Chapter 7 (CTEs and Window Functions): sample shop.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/06-shop.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d shop
-- WARNING: drops and recreates the database shop.

DROP DATABASE IF EXISTS shop;
CREATE DATABASE shop;
\c shop

CREATE TABLE categories (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text   NOT NULL UNIQUE,
    parent_id  bigint REFERENCES categories(id)          -- NULL = top-level category
);

CREATE TABLE customers (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email        text NOT NULL UNIQUE,
    full_name    text NOT NULL,
    country      text NOT NULL,
    referred_by  bigint REFERENCES customers(id)          -- who invited this customer
);

CREATE TABLE products (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku          text          NOT NULL UNIQUE,
    name         text          NOT NULL,
    category_id  bigint        REFERENCES categories(id), -- NULL = uncategorized
    price        numeric(10,2) NOT NULL CHECK (price >= 0)
);

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint      NOT NULL REFERENCES customers(id),
    status       text        NOT NULL CHECK (status IN ('pending', 'shipped', 'delivered', 'cancelled')),
    placed_at    timestamptz NOT NULL
);

CREATE TABLE order_items (
    order_id    bigint        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id  bigint        NOT NULL REFERENCES products(id),
    quantity    integer       NOT NULL CHECK (quantity > 0),
    unit_price  numeric(10,2) NOT NULL,
    PRIMARY KEY (order_id, product_id)
);

CREATE TABLE reviews (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id   bigint   NOT NULL REFERENCES products(id),
    customer_id  bigint   NOT NULL REFERENCES customers(id),
    rating       smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    created_at   timestamptz NOT NULL,
    UNIQUE (product_id, customer_id)
);

-- Not linked by a foreign key: people who signed up for the newsletter (some are not customers).
CREATE TABLE newsletter_subscribers (
    email          text PRIMARY KEY,
    subscribed_at  timestamptz NOT NULL
);

-- Small lookup tables for CROSS JOIN examples.
CREATE TABLE colors (name text PRIMARY KEY);
CREATE TABLE sizes  (name text PRIMARY KEY, sort_order int NOT NULL);

CREATE INDEX products_category_id_idx   ON products (category_id);
CREATE INDEX orders_customer_id_idx     ON orders (customer_id);
CREATE INDEX order_items_product_id_idx ON order_items (product_id);
CREATE INDEX reviews_customer_id_idx    ON reviews (customer_id);

INSERT INTO categories (name, parent_id) VALUES
    ('Electronics',          NULL),   -- 1
    ('Computer Accessories', 1),      -- 2
    ('Audio',                1),      -- 3
    ('Furniture',            NULL),   -- 4
    ('Garden',               NULL);   -- 5  (no products)

INSERT INTO customers (email, full_name, country, referred_by) VALUES
    ('asha@example.com',   'Asha Rao',    'India',     NULL),  -- 1
    ('ben@example.com',    'Ben Carter',  'USA',       1),     -- 2
    ('chen@example.com',   'Chen Li',     'Singapore', 1),     -- 3
    ('dina@example.com',   'Dina Shah',   'India',     2),     -- 4
    ('eli@example.com',    'Eli Novak',   'Germany',   NULL),  -- 5  (no orders)
    ('fatima@example.com', 'Fatima Khan', 'UAE',       NULL);  -- 6  (no orders)

INSERT INTO products (sku, name, category_id, price) VALUES
    ('KB-001', 'Mechanical Keyboard', 2,    89.99),   -- 1
    ('MS-002', 'Wireless Mouse',      2,    24.50),   -- 2
    ('HP-003', 'Headphones',          3,    129.00),  -- 3
    ('DK-004', 'Standing Desk',       4,    449.00),  -- 4
    ('CH-005', 'Ergonomic Chair',     4,    329.00),  -- 5
    ('GC-006', 'Gift Card',           NULL, 25.00),   -- 6  (no category, never ordered)
    ('SP-007', 'Bluetooth Speaker',   3,    59.00);   -- 7  (never ordered)

INSERT INTO orders (customer_id, status, placed_at) VALUES
    (1, 'delivered', '2026-09-05 10:15+00'),   -- 1
    (1, 'delivered', '2026-10-12 18:40+00'),   -- 2
    (2, 'shipped',   '2026-11-02 09:05+00'),   -- 3
    (3, 'delivered', '2026-10-20 08:00+00'),   -- 4
    (4, 'pending',   '2026-11-25 20:10+00'),   -- 5
    (2, 'cancelled', '2026-11-04 14:22+00'),   -- 6
    (1, 'shipped',   '2026-11-18 13:00+00');   -- 7

INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
    (1, 1, 1, 89.99),  (1, 2, 2, 24.50),
    (2, 3, 1, 129.00),
    (3, 4, 1, 449.00), (3, 2, 1, 24.50),
    (4, 2, 2, 24.50),
    (5, 5, 1, 329.00),
    (6, 1, 1, 89.99),
    (7, 3, 1, 119.00);                         -- headphones bought on discount

INSERT INTO reviews (product_id, customer_id, rating, created_at) VALUES
    (1, 1, 5, '2026-09-10 12:00+00'),
    (2, 1, 4, '2026-09-10 12:05+00'),
    (2, 3, 3, '2026-10-25 09:00+00'),
    (3, 1, 4, '2026-10-20 19:00+00'),
    (4, 2, 5, '2026-11-08 08:30+00');

INSERT INTO newsletter_subscribers (email, subscribed_at) VALUES
    ('asha@example.com',   '2025-01-15 10:00+00'),
    ('chen@example.com',   '2025-04-01 10:00+00'),
    ('eli@example.com',    '2025-09-02 10:00+00'),
    ('guest1@example.com', '2026-02-11 10:00+00'),
    ('guest2@example.com', '2026-06-30 10:00+00');

INSERT INTO colors (name) VALUES ('Black'), ('White');
INSERT INTO sizes (name, sort_order) VALUES ('S', 1), ('M', 2), ('L', 3);
