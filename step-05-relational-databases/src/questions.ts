// The ten questions the AI may ask. We wrote and tested each one, and the AI only picks a name.
// In every query: $1 = the company, $2 = first day, $3 = last day, $4 = how many rows.
// Empty dates mean "from the start" and "until today's newest order".

interface Question {
	about: string; // The model reads this to choose the right question.
	sql: string;
}

// A customer's city changes when they move. This finds the city on one day: the newest row that
// had started by then.
export const cityOn = (day: string) => `LEFT JOIN LATERAL (
		SELECT h.city, h.valid_from FROM sales.customer_cities h
		WHERE h.org_id = c.org_id AND h.customer_id = c.customer_id AND h.valid_from <= ${day}
		ORDER BY h.valid_from DESC LIMIT 1)`;

// The lines that most questions share: this company's order lines in the chosen period, with the
// customer's city on the day of the order (city_then) and today (city_now).
const LINES = `FROM sales.order_items i
	JOIN sales.orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
	JOIN sales.customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
	${cityOn("o.order_date")} city_then ON true
	${cityOn("current_date")} city_now ON true
	JOIN sales.products p ON p.org_id = i.org_id AND p.product_id = i.product_id
	JOIN sales.categories g ON g.org_id = p.org_id AND g.category_id = p.category_id
	WHERE i.org_id = $1
		AND o.order_date >= COALESCE($2::date, '-infinity') AND o.order_date <= COALESCE($3::date, 'infinity')`;

const REVENUE = "sum(i.quantity * i.unit_price)::float8 AS revenue";
const ORDERS = "count(DISTINCT o.order_id)::int AS orders";

export const questions = {
	monthly_revenue: {
		about: "revenue and number of orders for each month",
		sql: `SELECT to_char(o.order_date, 'YYYY-MM') AS month, ${REVENUE}, ${ORDERS}
			${LINES} GROUP BY month ORDER BY month LIMIT $4`,
	},
	top_products: {
		about: "the products that brought in the most money",
		sql: `SELECT p.name AS product, g.name AS category, sum(i.quantity)::int AS units, ${REVENUE}
			${LINES} GROUP BY p.name, g.name ORDER BY revenue DESC, product LIMIT $4`,
	},
	best_customers: {
		about: "the customers who bought the most",
		sql: `SELECT c.name AS customer, city_now.city, ${ORDERS}, ${REVENUE}
			${LINES} GROUP BY c.customer_id, c.name, city_now.city ORDER BY revenue DESC, customer LIMIT $4`,
	},
	revenue_by_category: {
		about: "revenue for each group of products",
		sql: `SELECT g.name AS category, sum(i.quantity)::int AS units, ${REVENUE}
			${LINES} GROUP BY g.name ORDER BY revenue DESC, category LIMIT $4`,
	},
	revenue_by_city: {
		about: "revenue for each city, using the city the customer was in on the day of the order",
		sql: `SELECT city_then.city, count(DISTINCT c.customer_id)::int AS customers, ${ORDERS}, ${REVENUE}
			${LINES} GROUP BY city_then.city ORDER BY revenue DESC, city LIMIT $4`,
	},
	customers_who_moved: {
		about: "customers who changed city, with their orders and revenue in each city. A customer who came back to a city has one row for each stay",
		sql: `SELECT c.name AS customer, city_then.city, min(o.order_date)::text AS first_order,
				max(o.order_date)::text AS last_order, ${ORDERS}, ${REVENUE}
			${LINES} AND (SELECT count(*) FROM sales.customer_cities h
				WHERE h.org_id = c.org_id AND h.customer_id = c.customer_id) > 1
			GROUP BY c.customer_id, c.name, city_then.city, city_then.valid_from ORDER BY customer, first_order LIMIT $4`,
	},
	biggest_orders: {
		about: "the single orders with the highest value",
		sql: `SELECT o.order_no, o.order_date::text, c.name AS customer, ${REVENUE}
			${LINES} GROUP BY o.order_no, o.order_date, c.name ORDER BY revenue DESC, order_no LIMIT $4`,
	},
	quiet_customers: {
		about: "customers who ordered in the period but not in its last 60 days, longest silence first",
		sql: `SELECT c.name AS customer, city_now.city, max(o.order_date)::text AS last_order,
				COALESCE($3::date, current_date) - max(o.order_date) AS days_since
			${LINES} GROUP BY c.customer_id, c.name, city_now.city
			HAVING max(o.order_date) < COALESCE($3::date, current_date) - 60
			ORDER BY days_since DESC, customer LIMIT $4`,
	},
	slowest_products: {
		about: "the products that sold the fewest units, also those that sold none",
		sql: `SELECT p.name AS product, COALESCE(sum(i.quantity) FILTER (WHERE o.order_id IS NOT NULL), 0)::int AS units,
				max(o.order_date)::text AS last_sold
			FROM sales.products p
			LEFT JOIN sales.order_items i ON i.org_id = p.org_id AND i.product_id = p.product_id
			LEFT JOIN sales.orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
				AND o.order_date >= COALESCE($2::date, '-infinity') AND o.order_date <= COALESCE($3::date, 'infinity')
			WHERE p.org_id = $1 GROUP BY p.product_id, p.name ORDER BY units, product LIMIT $4`,
	},
	price_changes: {
		about: "products sold at a price that differs from today's list price, with both prices",
		sql: `SELECT p.name AS product, i.unit_price::float8 AS price_paid, p.list_price::float8 AS price_today,
				min(o.order_date)::text AS first_sold, max(o.order_date)::text AS last_sold
			${LINES} AND i.unit_price <> p.list_price
			GROUP BY p.name, i.unit_price, p.list_price ORDER BY product, first_sold LIMIT $4`,
	},
} as const satisfies Record<string, Question>;

export type QuestionName = keyof typeof questions;
export const questionNames = Object.keys(questions) as [QuestionName, ...QuestionName[]];
export const questionGuide = questionNames.map((name) => `${name} (${questions[name].about})`).join("; ");
