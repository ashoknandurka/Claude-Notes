-- Business reports (chapter 17.10). "Sales" = orders that were paid for.
SET search_path = shop, public;

\echo '1. Monthly revenue, change against the previous month, running total'
WITH m AS (
  SELECT date_trunc('month', placed_at, 'UTC') AS month, count(*) AS orders, sum(total) AS revenue
  FROM orders WHERE status IN ('paid', 'shipped', 'delivered') GROUP BY 1)
SELECT to_char(month AT TIME ZONE 'UTC', 'YYYY-MM') AS month, orders, revenue,
       round(100 * (revenue / lag(revenue) OVER w - 1), 1) AS change_pct, sum(revenue) OVER w AS running_total
FROM m WINDOW w AS (ORDER BY month) ORDER BY month DESC LIMIT 4;

\echo '2. Best sellers of November 2026 per top-level category'
WITH RECURSIVE tree AS (
  SELECT id, name AS top FROM categories WHERE parent_id IS NULL
  UNION ALL SELECT c.id, t.top FROM categories c JOIN tree t ON c.parent_id = t.id),
sales AS (
  SELECT t.top, p.name, sum(oi.quantity) AS units, sum(oi.line_total) AS revenue,
         row_number() OVER (PARTITION BY t.top ORDER BY sum(oi.line_total) DESC, p.id) AS rank
  FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN variants v ON v.id = oi.variant_id
  JOIN products p ON p.id = v.product_id JOIN tree t ON t.id = p.category_id
  WHERE o.status IN ('paid', 'shipped', 'delivered')
    AND o.placed_at >= '2026-11-01 00:00+00' AND o.placed_at < '2026-12-01 00:00+00'
  GROUP BY t.top, p.id)
SELECT top, rank, name, units, revenue FROM sales WHERE rank <= 2 ORDER BY top, rank;

\echo '3. Repeat customers: how many ordered once, 2-5 times, more'
SELECT CASE WHEN n = 1 THEN '1' WHEN n <= 5 THEN '2-5' ELSE '6+' END AS orders, count(*) AS customers,
       round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct
FROM (SELECT customer_id, count(*) AS n FROM orders WHERE status IN ('paid','shipped','delivered') GROUP BY 1) x
GROUP BY 1 ORDER BY min(n);

\echo '4. Selling fast, nearly sold out (30 days before 2026-11-30)'
SELECT v.sku, i.on_hand - i.reserved AS available, sum(oi.quantity) AS sold_30d
FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN variants v ON v.id = oi.variant_id
JOIN inventory i ON i.variant_id = v.id
WHERE o.status IN ('paid','shipped','delivered')
  AND o.placed_at >= '2026-10-31 00:00+00' AND o.placed_at < '2026-11-30 00:00+00'
GROUP BY v.id, i.variant_id HAVING sum(oi.quantity) > 2 * (i.on_hand - i.reserved)
ORDER BY sold_30d DESC, v.sku LIMIT 3;
