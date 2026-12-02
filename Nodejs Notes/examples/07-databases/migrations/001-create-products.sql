-- file: migrations/001-create-products.sql
CREATE TABLE products (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  price_in_cents integer NOT NULL CHECK (price_in_cents >= 0),
  category       text NOT NULL CHECK (category IN ('books', 'games', 'music', 'electronics')),
  stock          integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX products_name_key ON products (lower(name));
CREATE INDEX products_category_price_idx ON products (category, price_in_cents, id);
CREATE INDEX products_created_idx ON products (created_at, id);
