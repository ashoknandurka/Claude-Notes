-- Chapter 12 (Query Optimization): a generated shop large enough for realistic plans.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/12-perf-lab.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d perf_lab
-- Takes about 30-90 seconds and roughly 400 MB. WARNING: drops and recreates perf_lab.
--
-- pg_stat_statements (section 12.10) needs the server started with
--   shared_preload_libraries = 'pg_stat_statements'
-- With Docker: add  -c shared_preload_libraries=pg_stat_statements  at the end of `docker run`.

DROP DATABASE IF EXISTS perf_lab;
CREATE DATABASE perf_lab;
\c perf_lab

SELECT setseed(0.12);

CREATE TABLE customers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE,
    full_name   text        NOT NULL,
    country     text        NOT NULL,
    city        text        NOT NULL,
    created_at  timestamptz NOT NULL
);

INSERT INTO customers (email, full_name, country, city, created_at)
SELECT 'customer' || g || '@example.com',
       'Customer ' || g,
       c.country,
       c.city,
       timestamptz '2023-01-01' + g * interval '9 minutes'
FROM generate_series(1, 100000) AS g
CROSS JOIN LATERAL (
    -- country and city are strongly correlated: every city belongs to exactly one country
    SELECT (ARRAY['India','India','India','USA','USA','Germany','UK','Brazil','Japan','Canada'])[1 + (g % 10)] AS country,
           (ARRAY['Pune','Mumbai','Bengaluru','Austin','Boston','Berlin','London','Recife','Osaka','Toronto'])[1 + (g % 10)] AS city
) AS c;

CREATE TABLE products (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku       text          NOT NULL UNIQUE,
    name      text          NOT NULL,
    category  text          NOT NULL,
    price     numeric(10,2) NOT NULL
);

INSERT INTO products (sku, name, category, price)
SELECT 'SKU-' || lpad(g::text, 5, '0'),
       'Product ' || g,
       (ARRAY['electronics','furniture','books','clothing','toys'])[1 + g % 5],
       round((5 + random() * 495)::numeric, 2)
FROM generate_series(1, 10000) AS g;

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint      NOT NULL REFERENCES customers(id),
    status       text        NOT NULL,
    placed_at    timestamptz NOT NULL
);

INSERT INTO orders (customer_id, status, placed_at)
SELECT 1 + floor(random() * 100000)::int,
       CASE WHEN r < 0.02 THEN 'pending' WHEN r < 0.08 THEN 'shipped'
            WHEN r < 0.96 THEN 'delivered' ELSE 'cancelled' END,
       timestamptz '2024-01-01' + g * interval '173 seconds'
FROM (SELECT g, random() AS r FROM generate_series(1, 500000) AS g) AS s;

CREATE TABLE order_items (
    order_id    bigint        NOT NULL REFERENCES orders(id),
    line_no     int           NOT NULL,
    product_id  bigint        NOT NULL REFERENCES products(id),
    quantity    int           NOT NULL,
    unit_price  numeric(10,2) NOT NULL,
    PRIMARY KEY (order_id, line_no)
);

INSERT INTO order_items (order_id, line_no, product_id, quantity, unit_price)
SELECT o.id, l.line_no, 1 + floor(random() * 10000)::int, 1 + floor(random() * 3)::int,
       round((5 + random() * 495)::numeric, 2)
FROM orders o
CROSS JOIN generate_series(1, 3) AS l(line_no);

-- Deliberately NOT created: indexes on orders.customer_id, orders.placed_at, order_items.product_id.
-- The chapter finds the need for them from plans and statistics.

VACUUM ANALYZE;
