-- Paste these into the Neon console: SQL Editor, with the branch set to "dev".
-- Run one question at a time. None of them changes anything.

-- 1. UPDATE problem: Lahore Traders moved to Faisalabad in August. Where are they now?
SELECT order_date, order_no, customer_name, customer_city
FROM staging.flat_sales
WHERE customer_name = 'Lahore Traders' AND order_date >= '2026-07-15'
ORDER BY order_date;

-- 2. INSERT problem: we want to add a new product, Saffron 10g, that nobody has bought yet.
-- This one ends with an error on purpose. Which column does it complain about?
INSERT INTO staging.flat_sales (org_id, sheet_row, product_name, category, unit_price, quantity)
VALUES ('demo', 9999, 'Saffron 10g', 'Spices', '1500', '0');

-- 3. DELETE problem: Quetta Dry Fruits cancels its only order. What do we lose with that row?
SELECT order_no, customer_name, customer_email, customer_city, product_name, category, unit_price
FROM staging.flat_sales
WHERE customer_name = 'Quetta Dry Fruits' OR product_name LIKE '%Pine Nuts%';

-- 4. More than one thing in a cell: how many packs of Garam Masala were in these orders?
SELECT order_no, product_name, unit_price, quantity
FROM staging.flat_sales
WHERE product_name LIKE '%;%';
