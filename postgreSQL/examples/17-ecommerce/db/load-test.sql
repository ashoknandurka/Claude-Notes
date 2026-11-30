-- Optional volume for performance work. Run after reset: 50k customers, 20k products, 300k orders.
SET search_path = shop, public;
SELECT setseed(0.42);
INSERT INTO customers (email, full_name) SELECT 'load' || g || '@example.com', 'Load ' || g FROM generate_series(1, 50000) g;
INSERT INTO categories (parent_id, name, slug) SELECT 1 + g % 5, 'Category ' || g, 'category-' || g FROM generate_series(1, 200) g;
INSERT INTO products (category_id, name, description)
SELECT 6 + g % 200,
       (ARRAY['Red','Blue','Compact','Heavy','Smart','Classic'])[1 + g % 6] || ' ' ||
       (ARRAY['Lamp','Chair','Backpack','Bottle','Speaker','Jacket','Notebook'])[1 + g % 7] || ' ' || g,
       'Description of item ' || g FROM generate_series(1, 20000) g;
INSERT INTO variants (product_id, sku, title, price)
SELECT p.id, 'L-' || p.id || '-' || v, 'Option ' || v, (5 + (p.id * 37 + v * 11) % 300)::numeric + 0.99
FROM products p, generate_series(1, 2) v WHERE p.id > 4;
INSERT INTO inventory (variant_id, on_hand) SELECT id, (id * 7919) % 500 FROM variants WHERE sku LIKE 'L-%';
INSERT INTO stock_movements (variant_id, delta, reason)
SELECT variant_id, on_hand, 'initial' FROM inventory WHERE on_hand > 0 AND variant_id > 6;
CREATE TEMP TABLE o AS
SELECT g, 21 + floor(random() * 50000)::bigint AS customer_id,
       timestamptz '2026-11-30 00:00+00' - random() * interval '365 days' AS at,
       1 + floor(random() * 4)::int AS n FROM generate_series(1, 300000) g ORDER BY 3;
CREATE TEMP TABLE l AS
SELECT DISTINCT ON (g, variant_id) g, variant_id, 1 + floor(random() * 3)::int AS quantity
FROM (SELECT g, 7 + floor(power(random(), 2) * 40000)::bigint AS variant_id FROM o, generate_series(1, n) WHERE n > 0) x;
INSERT INTO orders (customer_id, status, subtotal, shipping, shipping_address, idempotency_key, request_hash, placed_at, expires_at)
SELECT o.customer_id, 'delivered', s.subtotal, 5, '{"country":"IN"}', 'seed-' || o.g, '', o.at, o.at + interval '15 minutes'
FROM o JOIN (SELECT g, sum(quantity * v.price) AS subtotal FROM l JOIN variants v ON v.id = l.variant_id GROUP BY g) s USING (g) ORDER BY o.at;
INSERT INTO order_items (order_id, variant_id, sku, name, unit_price, quantity)
SELECT od.id, v.id, v.sku, v.title, v.price, l.quantity
FROM l JOIN orders od ON od.idempotency_key = 'seed-' || l.g JOIN variants v ON v.id = l.variant_id;
ANALYZE;
