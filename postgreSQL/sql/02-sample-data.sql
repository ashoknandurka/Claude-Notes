-- Sample data for Chapter 2 (SQL Essentials).
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/02-sample-data.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d sql_essentials
-- WARNING: drops and recreates the database sql_essentials.

DROP DATABASE IF EXISTS sql_essentials;
CREATE DATABASE sql_essentials;
\c sql_essentials

CREATE TABLE customers (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text        NOT NULL UNIQUE,
    full_name     text        NOT NULL,
    country       text        NOT NULL,
    city          text,
    phone         text,
    signed_up_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text          NOT NULL UNIQUE,
    name        text          NOT NULL,
    category    text          NOT NULL,
    price       numeric(10,2) NOT NULL CHECK (price >= 0),
    stock       integer       NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_active   boolean       NOT NULL DEFAULT true,
    rating      numeric(2,1)  CHECK (rating BETWEEN 1 AND 5)
);

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint        NOT NULL REFERENCES customers(id),
    status       text          NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'shipped', 'delivered', 'cancelled')),
    total        numeric(10,2) NOT NULL CHECK (total >= 0),
    coupon_code  text,
    placed_at    timestamptz   NOT NULL DEFAULT now(),
    shipped_at   timestamptz
);

INSERT INTO customers (email, full_name, country, city, phone, signed_up_at) VALUES
    ('asha@example.com',   'Asha Rao',    'India',     'Bengaluru', '+91-98450-00001',  '2025-01-15 10:00+00'),
    ('ben@example.com',    'Ben Carter',  'USA',       'Austin',    NULL,               '2025-02-03 16:30+00'),
    ('chen@example.com',   'Chen Li',     'Singapore', NULL,        NULL,               '2025-03-22 08:45+00'),
    ('dina@example.com',   'Dina Shah',   'India',     'Mumbai',    '+91-98200-00004',  '2025-06-10 12:00+00'),
    ('eli@example.com',    'Eli Novak',   'Germany',   'Berlin',    NULL,               '2025-09-01 09:15+00'),
    ('fatima@example.com', 'Fatima Khan', 'UAE',       'Dubai',     '+971-50-000-0006', '2026-01-20 18:20+00');

INSERT INTO products (sku, name, category, price, stock, is_active, rating) VALUES
    ('KB-001', 'Mechanical Keyboard', 'Electronics', 89.99,  25,  true,  4.6),
    ('MS-002', 'Wireless Mouse',      'Electronics', 24.50,  120, true,  4.3),
    ('MN-003', '27-inch Monitor',     'Electronics', 279.00, 8,   true,  4.8),
    ('DK-004', 'Standing Desk',       'Furniture',   449.00, 0,   true,  4.5),
    ('CH-005', 'Ergonomic Chair',     'Furniture',   329.00, 5,   true,  NULL),
    ('LP-006', 'Laptop Stand',        'Accessories', 39.99,  60,  true,  4.1),
    ('CB-007', 'USB-C Cable',         'Accessories', 9.99,   500, true,  3.9),
    ('WC-008', 'HD Webcam',           'Electronics', 59.00,  0,   false, 3.2),
    ('NB-009', 'Notebook Set',        'Stationery',  12.00,  200, true,  NULL),
    ('LM-010', 'Desk Lamp',           'Furniture',   45.00,  30,  true,  4.4);

INSERT INTO orders (customer_id, status, total, coupon_code, placed_at, shipped_at) VALUES
    (1, 'delivered', 114.49, NULL,          '2026-09-05 10:15+00', '2026-09-06 09:00+00'),
    (1, 'delivered', 279.00, 'WELCOME10',   '2026-10-12 18:40+00', '2026-10-13 11:20+00'),
    (2, 'shipped',   449.00, NULL,          '2026-11-02 09:05+00', '2026-11-03 15:00+00'),
    (2, 'cancelled', 24.50,  NULL,          '2026-11-04 14:22+00', NULL),
    (3, 'delivered', 49.98,  NULL,          '2026-10-20 08:00+00', '2026-10-21 10:30+00'),
    (4, 'pending',   329.00, 'BLACKFRIDAY', '2026-11-25 20:10+00', NULL),
    (4, 'delivered', 89.99,  NULL,          '2026-08-14 11:30+00', '2026-08-15 08:10+00'),
    (4, 'shipped',   57.00,  'BLACKFRIDAY', '2026-11-20 16:45+00', '2026-11-21 12:00+00'),
    (5, 'pending',   9.99,   NULL,          '2026-11-27 07:55+00', NULL),
    (1, 'shipped',   45.00,  NULL,          '2026-11-18 13:00+00', '2026-11-19 17:45+00');
