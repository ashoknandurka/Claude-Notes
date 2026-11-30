-- Chapter 8 (Indexes): a larger, generated dataset so that index effects are measurable.
-- Load or reset (run from the postgreSQL/ folder, container from 00-README section 6):
--   docker exec -i pg-learn psql -U dev -d learn < sql/08-index-lab.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d index_lab
-- Takes about 15-60 seconds and roughly 500 MB of disk. WARNING: drops and recreates index_lab.
--
-- Tables are created WITHOUT secondary indexes on purpose: the chapter adds them one by one.

DROP DATABASE IF EXISTS index_lab;
CREATE DATABASE index_lab;
\c index_lab

SELECT setseed(0.42);        -- deterministic random data

-- 100,000 users
CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL,
    full_name   text        NOT NULL,
    country     text        NOT NULL,
    status      text        NOT NULL,
    created_at  timestamptz NOT NULL,
    deleted_at  timestamptz
);

INSERT INTO users (email, full_name, country, status, created_at, deleted_at)
SELECT CASE WHEN g % 10 = 0 THEN 'User' || g || '@Example.com'      -- some mixed-case emails
            ELSE 'user' || g || '@example.com' END,
       'User ' || g,
       (ARRAY['India','USA','Germany','UK','Brazil','Japan','Canada','France','Singapore','UAE'])
           [1 + floor(random() * 10)::int],
       CASE WHEN random() < 0.95 THEN 'active'
            WHEN random() < 0.8  THEN 'pending'
            ELSE 'banned' END,
       timestamptz '2023-01-01' + (g * interval '13 minutes'),
       CASE WHEN random() < 0.05 THEN timestamptz '2026-06-01' + random() * interval '150 days' END
FROM generate_series(1, 100000) AS g;

-- 1,000,000 orders, created in time order (id order = time order)
CREATE TABLE orders (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint        NOT NULL REFERENCES users(id),
    status      text          NOT NULL,
    total       numeric(10,2) NOT NULL,
    created_at  timestamptz   NOT NULL
);

INSERT INTO orders (user_id, status, total, created_at)
SELECT 1 + floor(random() * 100000)::int,
       CASE WHEN r < 0.03 THEN 'pending'
            WHEN r < 0.10 THEN 'shipped'
            WHEN r < 0.95 THEN 'delivered'
            ELSE 'cancelled' END,
       round((5 + random() * 495)::numeric, 2),
       timestamptz '2024-01-01' + (g * interval '89 seconds')
FROM (SELECT g, random() AS r FROM generate_series(1, 1000000) AS g) AS s;

-- 50,000 products with JSONB attributes and tags
CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text   NOT NULL,
    name        text   NOT NULL,
    price       numeric(10,2) NOT NULL,
    attributes  jsonb  NOT NULL,
    tags        text[] NOT NULL
);

INSERT INTO products (sku, name, price, attributes, tags)
SELECT 'SKU-' || lpad(g::text, 6, '0'),
       (ARRAY['Wireless','Mechanical','Ergonomic','Portable','Smart','Classic','Ultra','Compact'])[1 + g % 8]
         || ' ' ||
       (ARRAY['Keyboard','Mouse','Headphones','Monitor','Desk','Chair','Lamp','Speaker','Webcam','Charger'])[1 + (g / 8) % 10]
         || ' ' || g,
       round((10 + random() * 990)::numeric, 2),
       jsonb_build_object(
           'color', (ARRAY['black','white','silver','blue','red'])[1 + floor(random() * 5)::int],
           'warranty_years', 1 + floor(random() * 3)::int,
           'wireless', random() < 0.4),
       CASE floor(random() * 5)::int
           WHEN 0 THEN ARRAY['sale', 'new']
           WHEN 1 THEN ARRAY['bestseller']
           WHEN 2 THEN ARRAY['eco', 'new']
           WHEN 3 THEN ARRAY['clearance']
           ELSE        ARRAY['gift']
       END
FROM generate_series(1, 50000) AS g;

-- 2,000,000 page views, inserted in time order (append-only log)
CREATE TABLE page_views (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint      NOT NULL,
    path        text        NOT NULL,
    viewed_at   timestamptz NOT NULL
);

INSERT INTO page_views (user_id, path, viewed_at)
SELECT 1 + floor(random() * 100000)::int,
       (ARRAY['/','/products','/cart','/checkout','/account','/search'])[1 + floor(random() * 6)::int],
       timestamptz '2026-01-01' + (g * interval '7 seconds')
FROM generate_series(1, 2000000) AS g;

VACUUM ANALYZE;              -- fresh statistics and visibility map
