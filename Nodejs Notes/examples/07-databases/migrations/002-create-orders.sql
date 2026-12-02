-- file: migrations/002-create-orders.sql
CREATE TABLE orders (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        bigint NOT NULL,
  total_in_cents integer NOT NULL CHECK (total_in_cents >= 0),
  status         text NOT NULL DEFAULT 'pending',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_items (
  order_id       bigint NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id     bigint NOT NULL REFERENCES products (id),
  name           text NOT NULL,
  price_in_cents integer NOT NULL,
  quantity       integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, product_id)
);
CREATE INDEX order_items_product_idx ON order_items (product_id);
CREATE INDEX orders_user_created_idx ON orders (user_id, created_at DESC);
