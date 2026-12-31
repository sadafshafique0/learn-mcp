-- THIRD NORMAL FORM (3NF): no column depends on another column that isn't the key.
-- Broken by, in orders_2nf: customer_name and customer_city. They depend on the customer
-- (customer_email), and only through the customer on the order.
-- The fix: a table for customers, so a city is written once. Categories get their own table
-- too, so a category's name is written once.
--
-- Every key starts with org_id, the company that owns the row. A foreign key includes it as
-- well, so an order can never point at another company's customer.
CREATE SCHEMA sales;

CREATE TABLE sales.customers (
	org_id text NOT NULL CHECK (org_id <> ''),
	customer_id integer GENERATED ALWAYS AS IDENTITY,
	name text NOT NULL CHECK (name <> ''),
	email text NOT NULL CHECK (email LIKE '%_@_%'),
	city text NOT NULL CHECK (city <> ''),
	PRIMARY KEY (org_id, customer_id),
	UNIQUE (org_id, email)
);

CREATE TABLE sales.categories (
	org_id text NOT NULL CHECK (org_id <> ''),
	category_id integer GENERATED ALWAYS AS IDENTITY,
	name text NOT NULL CHECK (name <> ''),
	PRIMARY KEY (org_id, category_id),
	UNIQUE (org_id, name)
);

CREATE TABLE sales.products (
	org_id text NOT NULL,
	product_id integer GENERATED ALWAYS AS IDENTITY,
	category_id integer NOT NULL,
	name text NOT NULL CHECK (name <> ''),
	list_price numeric(12, 2) NOT NULL CHECK (list_price >= 0),
	PRIMARY KEY (org_id, product_id),
	UNIQUE (org_id, name),
	FOREIGN KEY (org_id, category_id) REFERENCES sales.categories (org_id, category_id)
);

CREATE TABLE sales.orders (
	org_id text NOT NULL,
	order_id integer GENERATED ALWAYS AS IDENTITY,
	order_no text NOT NULL CHECK (order_no <> ''),
	customer_id integer NOT NULL,
	order_date date NOT NULL,
	PRIMARY KEY (org_id, order_id),
	UNIQUE (org_id, order_no),
	FOREIGN KEY (org_id, customer_id) REFERENCES sales.customers (org_id, customer_id)
);

CREATE TABLE sales.order_items (
	org_id text NOT NULL,
	order_id integer NOT NULL,
	product_id integer NOT NULL,
	quantity integer NOT NULL CHECK (quantity > 0),
	-- A COPY ON PURPOSE. products.list_price is today's price; this is the price on the day of
	-- the sale. When the list price changes, an old order must keep what the customer paid.
	unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
	PRIMARY KEY (org_id, order_id, product_id),
	FOREIGN KEY (org_id, order_id) REFERENCES sales.orders (org_id, order_id) ON DELETE CASCADE,
	FOREIGN KEY (org_id, product_id) REFERENCES sales.products (org_id, product_id)
);

-- Postgres makes an index for each primary key, but not for a foreign key. These make
-- "all orders of this customer", "orders of this month" and "sales of this product" quick.
CREATE INDEX ON sales.orders (org_id, customer_id);
CREATE INDEX ON sales.orders (org_id, order_date);
CREATE INDEX ON sales.order_items (org_id, product_id);
CREATE INDEX ON sales.products (org_id, category_id);

-- The spreadsheet gave Lahore Traders two cities. We trust the one on the newest order.
INSERT INTO sales.customers (org_id, name, email, city)
SELECT DISTINCT ON (org_id, customer_email) org_id, customer_name, customer_email, customer_city
FROM staging.orders_2nf
ORDER BY org_id, customer_email, order_date DESC, order_no DESC;

INSERT INTO sales.categories (org_id, name)
SELECT DISTINCT org_id, category FROM staging.products_2nf ORDER BY org_id, category;

INSERT INTO sales.products (org_id, category_id, name, list_price)
SELECT p.org_id, c.category_id, p.product_name, p.list_price
FROM staging.products_2nf p
JOIN sales.categories c ON c.org_id = p.org_id AND c.name = p.category
ORDER BY p.org_id, p.product_name;

INSERT INTO sales.orders (org_id, order_no, customer_id, order_date)
SELECT o.org_id, o.order_no, c.customer_id, o.order_date
FROM staging.orders_2nf o
JOIN sales.customers c ON c.org_id = o.org_id AND c.email = o.customer_email
ORDER BY o.org_id, o.order_date, o.order_no;

INSERT INTO sales.order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT i.org_id, o.order_id, p.product_id, i.quantity, i.unit_price
FROM staging.order_items_2nf i
JOIN sales.orders o ON o.org_id = i.org_id AND o.order_no = i.order_no
JOIN sales.products p ON p.org_id = i.org_id AND p.name = i.product_name;

-- A line about each table, kept in the database. The describe_schema tool reads these.
COMMENT ON TABLE staging.flat_sales IS 'The old spreadsheet: one row for each order line, with every fact repeated. Kept only to compare the two designs.';
COMMENT ON TABLE sales.customers IS 'One row for each customer, so a name and a city are written once.';
COMMENT ON TABLE sales.categories IS 'One row for each group of products.';
COMMENT ON TABLE sales.products IS 'One row for each product, with its category and its list price today.';
COMMENT ON TABLE sales.orders IS 'One row for each order: who bought, and when.';
COMMENT ON TABLE sales.order_items IS 'One row for each product on an order. unit_price is a copy on purpose: the price on the day of the sale.';

-- The steps in between have done their work. The spreadsheet stays, to compare the two designs.
DROP TABLE staging.sales_1nf, staging.orders_2nf, staging.products_2nf, staging.order_items_2nf;
