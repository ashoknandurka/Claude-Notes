-- Chapter 11 (Views, Functions, Procedures and Triggers): sample shop.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/11-functions.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d shopfn
-- WARNING: drops and recreates the database shopfn.
-- The tables start WITHOUT views, functions or triggers: the chapter adds them step by step.

DROP DATABASE IF EXISTS shopfn;
CREATE DATABASE shopfn;
\c shopfn

CREATE TABLE customers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE,
    full_name   text        NOT NULL,
    country     text        NOT NULL,
    is_active   boolean     NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku           text          NOT NULL UNIQUE,
    name          text          NOT NULL,
    price         numeric(10,2) NOT NULL CHECK (price >= 0),
    stock         integer       NOT NULL DEFAULT 0 CHECK (stock >= 0),
    review_count  integer       NOT NULL DEFAULT 0,          -- denormalized counter (11.14)
    updated_at    timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint        NOT NULL REFERENCES customers(id),
    status       text          NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
    placed_at    timestamptz   NOT NULL DEFAULT now(),
    updated_at   timestamptz   NOT NULL DEFAULT now()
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
    product_id   bigint   NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    customer_id  bigint   NOT NULL REFERENCES customers(id),
    rating       smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body         text,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- Teams with a member limit: a cross-row rule no CHECK constraint can express (11.15).
CREATE TABLE teams (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name         text    NOT NULL UNIQUE,
    max_members  integer NOT NULL CHECK (max_members > 0)
);

CREATE TABLE team_members (
    team_id      bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    customer_id  bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, customer_id)
);

-- A category tree, to block cycles with a trigger (11.15).
CREATE TABLE categories (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text   NOT NULL UNIQUE,
    parent_id  bigint REFERENCES categories(id)
);

-- Generic audit log filled by a trigger (11.13).
CREATE TABLE audit_log (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_name  text        NOT NULL,
    row_id      text        NOT NULL,
    action      text        NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data    jsonb,
    new_data    jsonb,
    changed_by  text        NOT NULL DEFAULT current_user,
    changed_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO customers (email, full_name, country, created_at, updated_at) VALUES
    ('asha@example.com', 'Asha Rao',    'India',   '2026-01-10 09:00+00', '2026-01-10 09:00+00'),
    ('ben@example.com',  'Ben Carter',  'USA',     '2026-02-02 10:00+00', '2026-02-02 10:00+00'),
    ('chen@example.com', 'Chen Li',     'Singapore', '2026-03-15 11:00+00', '2026-03-15 11:00+00'),
    ('dina@example.com', 'Dina Shah',   'India',   '2026-05-20 12:00+00', '2026-05-20 12:00+00');

INSERT INTO products (sku, name, price, stock, updated_at) VALUES
    ('KB-001', 'Mechanical Keyboard', 89.99,  25, '2026-01-01 00:00+00'),
    ('MS-002', 'Wireless Mouse',      24.50, 120, '2026-01-01 00:00+00'),
    ('MN-003', '27-inch Monitor',    279.00,   8, '2026-01-01 00:00+00'),
    ('DK-004', 'Standing Desk',      449.00,   3, '2026-01-01 00:00+00');

INSERT INTO orders (customer_id, status, placed_at, updated_at) VALUES
    (1, 'shipped',   '2026-10-05 10:00+00', '2026-10-06 09:00+00'),   -- 1
    (1, 'paid',      '2026-11-12 18:30+00', '2026-11-12 18:31+00'),   -- 2
    (2, 'shipped',   '2026-11-02 09:00+00', '2026-11-03 15:00+00'),   -- 3
    (3, 'cancelled', '2026-11-04 14:00+00', '2026-11-04 16:00+00'),   -- 4
    (4, 'pending',   '2026-11-25 20:00+00', '2026-11-25 20:00+00');   -- 5

INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
    (1, 1, 1, 89.99), (1, 2, 2, 24.50),
    (2, 3, 1, 279.00),
    (3, 4, 1, 449.00), (3, 2, 1, 24.50),
    (4, 1, 1, 89.99),
    (5, 3, 2, 279.00);

INSERT INTO teams (name, max_members) VALUES ('Core', 2), ('Growth', 5);
INSERT INTO team_members VALUES (1, 1);

INSERT INTO categories (name, parent_id) VALUES ('Electronics', NULL), ('Computers', 1), ('Laptops', 2);
