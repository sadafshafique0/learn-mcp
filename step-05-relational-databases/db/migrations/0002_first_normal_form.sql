-- FIRST NORMAL FORM (1NF): one value in each cell, and no lists.
-- Broken by: product_name, category, unit_price and quantity, which sometimes hold several
-- values, such as 'Cooking Oil 5L; Turmeric 500g'.
-- The fix: give each product its own row. Now prices and quantities can be real numbers.
CREATE TABLE staging.sales_1nf (
	org_id text NOT NULL,
	order_no text NOT NULL,
	product_name text NOT NULL,
	order_date date NOT NULL,
	customer_name text NOT NULL,
	customer_email text NOT NULL,
	customer_city text NOT NULL,
	category text NOT NULL,
	unit_price numeric(12, 2) NOT NULL,
	quantity integer NOT NULL,
	-- One row is one product on one order of one company, so the key needs all three.
	PRIMARY KEY (org_id, order_no, product_name)
);

-- string_to_array cuts a cell at each '; '. unnest lays the pieces out as rows, in step:
-- the first product with the first price, the second with the second.
INSERT INTO staging.sales_1nf
SELECT f.org_id, f.order_no, piece.product_name, f.order_date,
	f.customer_name, f.customer_email, f.customer_city,
	piece.category, piece.unit_price::numeric, piece.quantity::integer
FROM staging.flat_sales f
CROSS JOIN LATERAL unnest(
	string_to_array(f.product_name, '; '),
	string_to_array(f.category, '; '),
	string_to_array(f.unit_price, '; '),
	string_to_array(f.quantity, '; ')
) AS piece (product_name, category, unit_price, quantity);
