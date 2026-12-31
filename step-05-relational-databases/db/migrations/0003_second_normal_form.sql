-- SECOND NORMAL FORM (2NF): every column depends on the whole key, not on a part of it.
-- The key of sales_1nf is (org_id, order_no, product_name). Broken by:
--   order_date and the customer's name, email and city: they depend on the order alone.
--   category: it depends on the product alone.
-- The fix: a table for orders, a table for products, and the lines that join them.
CREATE TABLE staging.orders_2nf (
	org_id text NOT NULL,
	order_no text NOT NULL,
	order_date date NOT NULL,
	customer_name text NOT NULL,
	customer_email text NOT NULL,
	customer_city text NOT NULL,
	PRIMARY KEY (org_id, order_no)
);

-- DISTINCT keeps one copy of rows that are the same. If one order had two dates or two cities,
-- the primary key would refuse it here, and we would hear about it.
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_no, order_date, customer_name, customer_email, customer_city
FROM staging.sales_1nf;

CREATE TABLE staging.products_2nf (
	org_id text NOT NULL,
	product_name text NOT NULL,
	category text NOT NULL,
	list_price numeric(12, 2) NOT NULL,
	PRIMARY KEY (org_id, product_name)
);

-- Today's price in the catalog is the one on the newest order. DISTINCT ON keeps the first row
-- for each product, and the ORDER BY puts the newest order first.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_name, order_date DESC, order_no DESC;

CREATE TABLE staging.order_items_2nf (
	org_id text NOT NULL,
	order_no text NOT NULL,
	product_name text NOT NULL,
	quantity integer NOT NULL,
	-- What the customer paid that day. It depends on the whole key: this product on this order.
	unit_price numeric(12, 2) NOT NULL,
	PRIMARY KEY (org_id, order_no, product_name)
);

INSERT INTO staging.order_items_2nf
SELECT org_id, order_no, product_name, quantity, unit_price
FROM staging.sales_1nf;
