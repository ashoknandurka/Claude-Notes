-- Chapter 18 (cheat sheet): small sample database "cheat". Load or reset (from the postgreSQL/ folder):
--   docker exec -i pg-learn psql -U dev -d learn < sql/18-cheatsheet.sql
-- WARNING: drops and recreates the database cheat.
DROP DATABASE IF EXISTS cheat;
CREATE DATABASE cheat;
\c cheat
CREATE EXTENSION pg_trgm;
CREATE TABLE customers (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE, name text NOT NULL, country text NOT NULL,
    referred_by bigint REFERENCES customers);
CREATE TABLE products (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku text NOT NULL UNIQUE, name text NOT NULL, price numeric(10,2) NOT NULL CHECK (price >= 0),
    stock int NOT NULL DEFAULT 0 CHECK (stock >= 0),
    tags text[] NOT NULL DEFAULT '{}', attrs jsonb NOT NULL DEFAULT '{}');
CREATE TABLE orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers, status text NOT NULL DEFAULT 'pending',
    total numeric(10,2) NOT NULL, placed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE order_items (
    order_id bigint REFERENCES orders ON DELETE CASCADE, product_id bigint REFERENCES products,
    quantity int NOT NULL CHECK (quantity > 0), unit_price numeric(10,2) NOT NULL,
    PRIMARY KEY (order_id, product_id));
CREATE TABLE jobs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, payload jsonb NOT NULL, done_at timestamptz);
INSERT INTO customers (email, name, country, referred_by) VALUES
  ('asha@example.com','Asha','IN',NULL), ('ben@example.com','Ben','US',1), ('chloe@example.com','Chloe','US',2), ('dev@example.com','Dev','IN',NULL);
INSERT INTO products (sku, name, price, stock, tags, attrs) VALUES
  ('KB-1','Keyboard',89.99,25,'{office,input}','{"color":"black","wireless":false}'),
  ('MS-1','Mouse',24.50,100,'{office,input}','{"color":"white","wireless":true}'),
  ('MN-1','Monitor',279.00,2,'{office}','{"color":"black","ports":["hdmi","usb-c"]}');
INSERT INTO orders (customer_id, status, total, placed_at) VALUES
  (1,'paid',114.49,'2026-10-05 10:00+00'), (1,'paid',279.00,'2026-11-02 10:00+00'),
  (2,'paid',24.50,'2026-11-10 10:00+00'), (3,'cancelled',89.99,'2026-11-12 10:00+00');
INSERT INTO order_items VALUES (1,1,1,89.99),(1,2,1,24.50),(2,3,1,279.00),(3,2,1,24.50),(4,1,1,89.99);
INSERT INTO jobs (payload) VALUES ('{"task":"email"}'), ('{"task":"report"}');
