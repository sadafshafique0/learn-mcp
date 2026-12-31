import type { AskDatabase } from "./db.ts";
import { cityOn } from "./questions.ts";

// The same question, asked of the old spreadsheet and of the tidy tables.
// The spreadsheet's queries are what an honest person would write, and they still go wrong:
// a cell like '2750; 450' isn't a number, so its row has to be left out.
const ONE_VALUE = "org_id = $1 AND unit_price NOT LIKE '%;%'";
const TIDY = `sales.order_items i
	JOIN sales.orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
	JOIN sales.customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
	${cityOn("o.order_date")} city_then ON true
	JOIN sales.products p ON p.org_id = i.org_id AND p.product_id = i.product_id
	WHERE i.org_id = $1`;

const comparisons = {
	revenue_by_city: {
		flat: `SELECT customer_city AS label, sum(unit_price::numeric * quantity::int)::float8 AS value
			FROM staging.flat_sales WHERE ${ONE_VALUE} GROUP BY label`,
		tidy: `SELECT city_then.city AS label, sum(i.unit_price * i.quantity)::float8 AS value FROM ${TIDY} GROUP BY label`,
	},
	revenue_by_product: {
		flat: `SELECT product_name AS label, sum(unit_price::numeric * quantity::int)::float8 AS value
			FROM staging.flat_sales WHERE ${ONE_VALUE} GROUP BY label`,
		tidy: `SELECT p.name AS label, sum(i.unit_price * i.quantity)::float8 AS value FROM ${TIDY} GROUP BY label`,
	},
	customers_by_city: {
		flat: `SELECT customer_city AS label, count(DISTINCT customer_email)::int AS value
			FROM staging.flat_sales WHERE org_id = $1 GROUP BY label`,
		tidy: `SELECT city_now.city AS label, count(*)::int AS value FROM sales.customers c
			${cityOn("current_date")} city_now ON true WHERE c.org_id = $1 GROUP BY label`,
	},
} as const;

export type ComparisonName = keyof typeof comparisons;
export const comparisonNames = Object.keys(comparisons) as [ComparisonName, ...ComparisonName[]];

type Answer = { label: string; value: number };

export async function compareDesigns(ask: AskDatabase, question: ComparisonName) {
	const flat = await ask<Answer>(comparisons[question].flat);
	const tidy = await ask<Answer>(comparisons[question].tidy);
	const inFlat = new Map(flat.map((row) => [row.label, row.value]));
	const inTidy = new Map(tidy.map((row) => [row.label, row.value]));
	const results = [...new Set([...inTidy.keys(), ...inFlat.keys()])]
		.map((label) => {
			const spreadsheet = inFlat.get(label) ?? 0;
			const tables = inTidy.get(label) ?? 0;
			return { label, spreadsheet, tables, difference: spreadsheet - tables };
		})
		.sort((a, b) => b.tables - a.tables || a.label.localeCompare(b.label));

	// Update problem: the same customer with two cities, because a change missed some rows.
	const cities = await ask<{ customer: string; city: string; orders: number; first_order: string; last_order: string }>(
		`SELECT customer_name AS customer, customer_city AS city, count(DISTINCT order_no)::int AS orders,
			min(order_date)::text AS first_order, max(order_date)::text AS last_order
		FROM staging.flat_sales
		WHERE org_id = $1 AND customer_email IN (
			SELECT customer_email FROM staging.flat_sales WHERE org_id = $1
			GROUP BY customer_email HAVING count(DISTINCT customer_city) > 1)
		GROUP BY customer_name, customer_city ORDER BY customer, first_order LIMIT 20`,
	);
	// Several products in one cell: these rows can't be added up.
	const lists = await ask<{ order_no: string; products: string }>(
		`SELECT order_no, product_name AS products FROM staging.flat_sales
		WHERE org_id = $1 AND product_name LIKE '%;%' ORDER BY sheet_row LIMIT 20`,
	);
	// Delete problem: a customer known only from one order disappears together with it.
	const oneOrder = await ask<{ customer: string; order_no: string }>(
		`SELECT customer_name AS customer, min(order_no) AS order_no FROM staging.flat_sales
		WHERE org_id = $1 GROUP BY customer_name HAVING count(DISTINCT order_no) = 1 ORDER BY customer LIMIT 20`,
	);
	return { question, results, problems: { several_cities: cities, several_products_in_a_cell: lists, lost_with_one_order: oneOrder } };
}
