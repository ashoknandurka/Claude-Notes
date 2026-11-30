SET search_path = shop, public;
INSERT INTO customers (email, full_name) VALUES ('asha@example.com', 'Asha Rao'), ('ben@example.com', 'Ben Carter');
INSERT INTO customers (email, full_name) SELECT 'buyer' || g || '@example.com', 'Buyer ' || g FROM generate_series(1, 18) g;
INSERT INTO addresses (customer_id, line1, city, postal_code, country, is_default)
SELECT id, id || ' Main Street', 'Pune', '411001', 'IN', true FROM customers;
INSERT INTO categories (parent_id, name, slug) VALUES
  (NULL, 'Electronics', 'electronics'), (1, 'Computers', 'computers'), (2, 'Keyboards', 'keyboards'),
  (NULL, 'Clothing', 'clothing'), (4, 'T-Shirts', 't-shirts');
INSERT INTO products (category_id, name, description, attributes) VALUES
  (3, 'Mechanical Keyboard', 'Tactile switches and an aluminium frame', '{"layout": "ISO", "wireless": false}'),
  (3, 'Compact Keyboard', 'Wireless travel keyboard', '{"layout": "ANSI", "wireless": true}'),
  (2, '27-inch Monitor', 'Sharp display for long days', '{"resolution": "4K"}'),
  (5, 'Organic T-Shirt', 'Soft cotton shirt', '{"material": "cotton"}');
INSERT INTO variants (product_id, sku, title, price) VALUES
  (1, 'KB-BRN', 'Brown switches', 89.99), (1, 'KB-RED', 'Red switches', 94.99), (2, 'CK-01', 'White', 49.50),
  (3, 'MN-27', 'Standard', 279.00), (4, 'TS-S', 'Small', 19.00), (4, 'TS-M', 'Medium', 19.00);
INSERT INTO inventory (variant_id, on_hand) SELECT id, CASE sku WHEN 'MN-27' THEN 2 ELSE 100 END FROM variants;
INSERT INTO stock_movements (variant_id, delta, reason) SELECT variant_id, on_hand, 'initial' FROM inventory;
INSERT INTO coupons (code, percent_off, min_subtotal, valid, max_uses) VALUES
  ('WELCOME10', 10, 50, '[2026-01-01,2100-01-01)', 1000), ('FIRST3', 20, 0, '[2026-01-01,2100-01-01)', 3),
  ('OLD', 50, 0, '[2020-01-01,2021-01-01)', 10);
