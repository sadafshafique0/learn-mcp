-- Lahore Traders moved, and one city for each customer forgets where they were before.
-- "How many orders came from them while they were in Lahore?" needs the history.
-- The city depends on the customer AND the date, so it gets a table of its own with that key.
-- Orders still hold no city: the order's date finds the right row here.
CREATE TABLE sales.customer_cities (
	org_id text NOT NULL,
	customer_id integer NOT NULL,
	valid_from date NOT NULL,      -- the first day in this city; it lasts until the next row
	city text NOT NULL CHECK (city <> ''),
	PRIMARY KEY (org_id, customer_id, valid_from),
	FOREIGN KEY (org_id, customer_id) REFERENCES sales.customers (org_id, customer_id) ON DELETE CASCADE
);
COMMENT ON TABLE sales.customer_cities IS 'The cities each customer has been in, with the first day in each. A move adds a row and changes none, so history is kept.';
COMMENT ON TABLE sales.customers IS 'One row for each customer, so a name and an email are written once.';

-- The spreadsheet doesn't say when a customer moved, so we use the first order with each city.
INSERT INTO sales.customer_cities (org_id, customer_id, valid_from, city)
SELECT f.org_id, c.customer_id, min(f.order_date), f.customer_city
FROM staging.flat_sales f
JOIN sales.customers c ON c.org_id = f.org_id AND c.email = f.customer_email
GROUP BY f.org_id, c.customer_id, f.customer_city;

-- The city now lives in one place only, so it leaves the customers table.
ALTER TABLE sales.customers DROP COLUMN city;
