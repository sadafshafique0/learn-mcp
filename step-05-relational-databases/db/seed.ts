import type { Client } from "pg";

// Copies the practice company's sales ('demo') into another company, for testing.
// Returns the number of orders copied, or 0 if that company already has sales.
export async function copyDemoSales(client: Client, orgId: string): Promise<number> {
	await client.query("BEGIN");
	try {
		const { rows } = await client.query("SELECT 1 FROM sales.customers WHERE org_id = $1 LIMIT 1", [orgId]);
		if (rows.length > 0) {
			await client.query("ROLLBACK");
			return 0;
		}
		let orders = 0;
		for (const sql of COPIES) {
			const { rowCount } = await client.query(sql, [orgId]);
			if (sql.includes("INTO sales.orders ")) orders = rowCount ?? 0;
		}
		await client.query("COMMIT");
		return orders;
	} catch (error) {
		await client.query("ROLLBACK");
		throw error;
	}
}

// Parents first, then the rows that point at them. New rows get new IDs, so we find each
// parent by its natural name: a customer by email, a product by name, an order by number.
const COPIES = [
	`INSERT INTO staging.flat_sales
	SELECT $1, sheet_row, order_no, order_date, customer_name, customer_email, customer_city,
		product_name, category, unit_price, quantity
	FROM staging.flat_sales WHERE org_id = 'demo'`,
	`INSERT INTO sales.customers (org_id, name, email)
	SELECT $1, name, email FROM sales.customers WHERE org_id = 'demo'`,
	`INSERT INTO sales.customer_cities (org_id, customer_id, valid_from, city)
	SELECT $1, mine.customer_id, h.valid_from, h.city
	FROM sales.customer_cities h
	JOIN sales.customers c USING (org_id, customer_id)
	JOIN sales.customers mine ON mine.org_id = $1 AND mine.email = c.email
	WHERE h.org_id = 'demo'`,
	`INSERT INTO sales.categories (org_id, name)
	SELECT $1, name FROM sales.categories WHERE org_id = 'demo'`,
	`INSERT INTO sales.products (org_id, category_id, name, list_price)
	SELECT $1, mine.category_id, p.name, p.list_price
	FROM sales.products p
	JOIN sales.categories c USING (org_id, category_id)
	JOIN sales.categories mine ON mine.org_id = $1 AND mine.name = c.name
	WHERE p.org_id = 'demo'`,
	`INSERT INTO sales.orders (org_id, order_no, customer_id, order_date)
	SELECT $1, o.order_no, mine.customer_id, o.order_date
	FROM sales.orders o
	JOIN sales.customers c USING (org_id, customer_id)
	JOIN sales.customers mine ON mine.org_id = $1 AND mine.email = c.email
	WHERE o.org_id = 'demo'`,
	`INSERT INTO sales.order_items (org_id, order_id, product_id, quantity, unit_price)
	SELECT $1, my_order.order_id, my_product.product_id, i.quantity, i.unit_price
	FROM sales.order_items i
	JOIN sales.orders o USING (org_id, order_id)
	JOIN sales.products p USING (org_id, product_id)
	JOIN sales.orders my_order ON my_order.org_id = $1 AND my_order.order_no = o.order_no
	JOIN sales.products my_product ON my_product.org_id = $1 AND my_product.name = p.name
	WHERE i.org_id = 'demo'`,
];
