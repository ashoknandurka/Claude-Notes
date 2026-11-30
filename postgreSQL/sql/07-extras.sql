-- Chapter 7 (CTEs and Window Functions): extra data on top of sql/06-shop.sql.
-- Load AFTER the shop database (run from the postgreSQL/ folder):
--   docker exec -i pg-learn psql -U dev -d learn < sql/06-shop.sql
--   docker exec -i pg-learn psql -U dev -d shop  < sql/07-extras.sql
-- Then connect:  docker exec -it pg-learn psql -U dev -d shop
-- Note: this adds categories, so some chapter 6 outputs change once it is loaded.

-- A deeper category tree for recursive queries.
INSERT INTO categories (name, parent_id) VALUES
    ('Keyboards',            2),   -- 6  under Computer Accessories
    ('Mice',                 2),   -- 7  under Computer Accessories
    ('Office Chairs',        4),   -- 8  under Furniture
    ('Mechanical Keyboards', 6);   -- 9  under Keyboards

-- Days on which customers logged in (for "streaks" / gaps and islands).
CREATE TABLE logins (
    customer_id  bigint NOT NULL REFERENCES customers(id),
    login_date   date   NOT NULL,
    PRIMARY KEY (customer_id, login_date)
);

INSERT INTO logins (customer_id, login_date) VALUES
    (1, '2026-11-01'), (1, '2026-11-02'), (1, '2026-11-03'),
    (1, '2026-11-05'), (1, '2026-11-06'),
    (1, '2026-11-10'),
    (2, '2026-11-02'), (2, '2026-11-03'), (2, '2026-11-04'), (2, '2026-11-05'),
    (3, '2026-11-07');

-- Monthly revenue figures for running totals and period-over-period comparisons.
CREATE TABLE monthly_revenue (
    region   text          NOT NULL,
    month    date          NOT NULL,        -- first day of the month
    revenue  numeric(12,2) NOT NULL,
    PRIMARY KEY (region, month)
);

INSERT INTO monthly_revenue (region, month, revenue) VALUES
    ('APAC', '2026-01-01', 12000), ('APAC', '2026-02-01', 13500), ('APAC', '2026-03-01', 12800),
    ('APAC', '2026-04-01', 15100), ('APAC', '2026-05-01', 16900), ('APAC', '2026-06-01', 16900),
    ('EMEA', '2026-01-01',  9000), ('EMEA', '2026-02-01',  9900), ('EMEA', '2026-03-01', 11200),
    ('EMEA', '2026-04-01', 10400), ('EMEA', '2026-05-01', 12600), ('EMEA', '2026-06-01', 13100);
