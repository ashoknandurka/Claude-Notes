SET search_path = shop, public;

-- Order state machine: illegal transitions are impossible, whoever writes.
CREATE FUNCTION check_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (OLD.status, NEW.status) IN (
        ('pending', 'paid'), ('pending', 'cancelled'), ('paid', 'shipped'),
        ('paid', 'cancelled'), ('shipped', 'delivered')) THEN
        RAISE EXCEPTION 'order % cannot go from % to %', OLD.id, OLD.status, NEW.status
            USING ERRCODE = 'check_violation', CONSTRAINT = 'orders_status_transition';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER orders_status_check BEFORE UPDATE OF status ON orders
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION check_order_status();

CREATE FUNCTION log_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO shop.order_events (order_id, old_status, new_status)
    VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status);
    RETURN NULL;
END $$;
CREATE TRIGGER orders_log_insert AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION log_order_status();
CREATE TRIGGER orders_log_update AFTER UPDATE OF status ON orders
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION log_order_status();

-- Must always return zero rows. Run it in tests and as a nightly job.
CREATE VIEW invariant_violations AS
SELECT 'reserved <> pending orders' AS problem, i.variant_id AS id
FROM inventory i
LEFT JOIN (SELECT oi.variant_id, sum(oi.quantity) AS qty
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.status = 'pending' GROUP BY 1) p USING (variant_id)
WHERE i.reserved <> coalesce(p.qty, 0)
UNION ALL
SELECT 'on_hand <> stock ledger', i.variant_id
FROM inventory i
LEFT JOIN (SELECT variant_id, sum(delta) AS qty FROM stock_movements GROUP BY 1) m USING (variant_id)
WHERE i.on_hand <> coalesce(m.qty, 0)
UNION ALL
SELECT 'subtotal <> sum of lines', o.id
FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id HAVING o.subtotal <> coalesce(sum(oi.line_total), 0)
UNION ALL
SELECT 'coupon count <> redemptions', c.id
FROM coupons c LEFT JOIN coupon_redemptions r ON r.coupon_id = c.id
GROUP BY c.id HAVING c.used_count <> count(r.order_id)
UNION ALL
SELECT 'paid order without accepted payment', o.id
FROM orders o
WHERE o.status IN ('paid', 'shipped', 'delivered') AND o.idempotency_key NOT LIKE 'seed-%'
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'accepted');
