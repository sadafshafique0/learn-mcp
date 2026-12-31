import { env } from "cloudflare:workers";
import pg from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { copyDemoSales } from "../db/seed.ts";
import { readSales } from "../src/db.ts";
import { questionNames, questions } from "../src/questions.ts";
import { callMcp, callTool } from "./call-tool.ts";
import { newColleague, newPerson } from "./people.ts";

// Sana's company has a copy of the demo sales, and Bilal works there. Omar's company has one
// small sale of its own, and Zara's has nothing.
let sana: string;
let bilal: string;
let omar: string;
let zara: string;
let sanaOrg: string;
let omarOrg: string;
const db = new pg.Client(env.DATABASE_URL);
// Every client needs a listener, or a connection that closes counts as a crash.
db.on("error", () => {});

beforeAll(async () => {
	const boss = await newPerson("Sana");
	sanaOrg = await boss.ownCompany();
	sana = (await boss.connect()).access_token;
	bilal = (await newColleague(boss, "Bilal", "member")).token;
	const other = await newPerson("Omar");
	omarOrg = await other.ownCompany();
	omar = (await other.connect()).access_token;
	zara = (await (await newPerson("Zara")).connect()).access_token;

	await db.connect();
	expect(await copyDemoSales(db, sanaOrg)).toBe(119);
	await db.query(`WITH c AS (INSERT INTO sales.customers (org_id, name, email)
			VALUES ('${omarOrg}', 'Omar Only Shop', 'omar@shop.example') RETURNING customer_id),
		h AS (INSERT INTO sales.customer_cities (org_id, customer_id, valid_from, city)
			SELECT '${omarOrg}', customer_id, d::date, city FROM c, (VALUES ('2026-01-01', 'Gwadar'), ('2026-11-05', 'Pasni')) v (d, city)),
		g AS (INSERT INTO sales.categories (org_id, name) VALUES ('${omarOrg}', 'Fish') RETURNING category_id),
		p AS (INSERT INTO sales.products (org_id, category_id, name, list_price)
			SELECT '${omarOrg}', category_id, 'Dried Fish 1kg', 900 FROM g RETURNING product_id),
		o AS (INSERT INTO sales.orders (org_id, order_no, customer_id, order_date)
			SELECT '${omarOrg}', 'SO-1001', customer_id, '2026-11-05' FROM c RETURNING order_id)
		INSERT INTO sales.order_items SELECT '${omarOrg}', order_id, product_id, 2, 850 FROM o, p`);
}, 30_000);
afterAll(() => db.end());

type Rows = Record<string, string | number | null>[];
async function answer(question: string, args: object = {}, token = sana): Promise<Rows> {
	const reply = (await callTool("answer_business_question", { question, ...args }, token)) as {
		result: { isError?: boolean; structuredContent: { rows: Rows } };
	};
	expect(reply.result.isError).toBeFalsy();
	return reply.result.structuredContent.rows;
}

// Works out the right answers from the spreadsheet in plain code, without any of the tools' SQL.
async function spreadsheetLines() {
	const { rows } = await db.query("SELECT *, order_date::text AS day FROM staging.flat_sales WHERE org_id = 'demo'");
	return rows.flatMap((row) => {
		const prices = row.unit_price.split("; ").map(Number);
		const amounts = row.quantity.split("; ").map(Number);
		return (row.product_name.split("; ") as string[]).map((product, i) => ({
			product,
			day: row.day as string,
			email: row.customer_email as string,
			customer: row.customer_name as string,
			order: row.order_no as string,
			total: prices[i] * amounts[i],
		}));
	});
}
const add = (lines: { total: number }[]) => lines.reduce((sum, line) => sum + line.total, 0);

it("lost and invented nothing on the way from the spreadsheet to the tables", async () => {
	const lines = await spreadsheetLines();
	const { rows } = await db.query(
		"SELECT count(*)::int AS lines, sum(quantity * unit_price)::float8 AS total FROM sales.order_items WHERE org_id = 'demo'",
	);
	expect(rows[0]).toEqual({ lines: lines.length, total: add(lines) });
});

it("answers monthly revenue the same as adding up the spreadsheet by hand", async () => {
	const lines = await spreadsheetLines();
	const months = await answer("monthly_revenue");
	expect(months).toHaveLength(12);
	for (const { month, revenue, orders } of months) {
		const mine = lines.filter((line) => line.day.startsWith(String(month)));
		expect({ revenue, orders }).toEqual({ revenue: add(mine), orders: new Set(mine.map((l) => l.order)).size });
	}
});

it("finds last month's best customer and best product", async () => {
	const november = (await spreadsheetLines()).filter((line) => line.day.startsWith("2026-11"));
	const best = (key: "customer" | "product") => {
		const totals = new Map<string, number>();
		for (const line of november) totals.set(line[key], (totals.get(line[key]) ?? 0) + line.total);
		return [...totals].sort((a, b) => b[1] - a[1])[0];
	};
	const period = { from: "2026-11-01", to: "2026-11-30", limit: 1 };
	const [customer] = await answer("best_customers", period);
	expect([customer?.customer, customer?.revenue]).toEqual(best("customer"));
	const [product] = await answer("top_products", period);
	expect([product?.product, product?.revenue]).toEqual(best("product"));
});

it.each(questionNames)("answers %s for the company, and nothing from another", async (question) => {
	const rows = await answer(question, { limit: 24 });
	expect(rows.length).toBeGreaterThan(0);
	expect(JSON.stringify(rows)).not.toMatch(/Omar|Gwadar|Pasni|Fish/);
	const omarsRows = JSON.stringify(await answer(question, { limit: 24 }, omar));
	expect(omarsRows).not.toMatch(/Karachi|Lahore|Rice|Basmati|SO-10[1-9]/);
	expect(await answer(question, {}, zara)).toEqual([]);
});

it("counts a customer's orders in the city they were in that day", async () => {
	// The spreadsheet says Lahore on 11 orders. One of them, on 15 September, was after the move.
	expect(await answer("customers_who_moved")).toMatchObject([
		{ customer: "Lahore Traders", city: "Lahore", orders: 10, last_order: "2026-08-11" },
		{ customer: "Lahore Traders", city: "Faisalabad", orders: 8, first_order: "2026-08-31" },
	]);
	// The new city counts from its first day.
	expect(await answer("revenue_by_city", {}, omar)).toMatchObject([{ city: "Pasni", orders: 1 }]);
	const cities = await answer("revenue_by_city", { limit: 24 });
	expect(cities.reduce((sum, row) => sum + Number(row.revenue), 0)).toBe(add(await spreadsheetLines()));
});

it("keeps each stay apart when a customer comes back to a city", async () => {
	await db.query(`WITH c AS (INSERT INTO sales.customers (org_id, name, email)
			VALUES ('returns', 'Comes Back Shop', 'back@shop.example') RETURNING customer_id),
		h AS (INSERT INTO sales.customer_cities (org_id, customer_id, valid_from, city)
			SELECT 'returns', customer_id, d::date, city FROM c,
				(VALUES ('2026-01-01', 'Lahore'), ('2026-08-01', 'Faisalabad'), ('2026-12-01', 'Lahore')) v (d, city)),
		g AS (INSERT INTO sales.categories (org_id, name) VALUES ('returns', 'Tea') RETURNING category_id),
		p AS (INSERT INTO sales.products (org_id, category_id, name, list_price)
			SELECT 'returns', category_id, 'Tea', 100 FROM g RETURNING product_id),
		o AS (INSERT INTO sales.orders (org_id, order_no, customer_id, order_date)
			SELECT 'returns', d, customer_id, d::date FROM c, (VALUES ('2026-01-10'), ('2026-08-10'), ('2026-12-10')) v (d)
			RETURNING order_id)
		INSERT INTO sales.order_items SELECT 'returns', order_id, product_id, 1, 100 FROM o, p`);
	const ask = (sql: string) => readSales(env.DATABASE_URL, { orgId: "returns" }, (question) => question(sql, null, null, 10));
	expect(await ask(questions.customers_who_moved.sql)).toMatchObject([
		{ city: "Lahore", first_order: "2026-01-10", orders: 1 },
		{ city: "Faisalabad", first_order: "2026-08-10", orders: 1 },
		{ city: "Lahore", first_order: "2026-12-10", orders: 1 },
	]);
	// The city itself still adds up both stays.
	expect(await ask(questions.revenue_by_city.sql)).toMatchObject([{ city: "Lahore", orders: 2 }, { city: "Faisalabad", orders: 1 }]);
});

it("counts only the days asked for, first and last day included", async () => {
	const [first] = await answer("biggest_orders", { from: "2026-11-05", to: "2026-11-05" }, omar);
	expect(first).toMatchObject({ order_no: "SO-1001", revenue: 1700 });
	expect(await answer("biggest_orders", { from: "2026-11-06" }, omar)).toEqual([]);
	expect(await answer("biggest_orders", { to: "2026-11-04" }, omar)).toEqual([]);
});

it("finds quiet customers, 60 days and more after their last order", async () => {
	expect(await answer("quiet_customers", { to: "2027-01-04" }, omar)).toEqual([]);
	expect(await answer("quiet_customers", { to: "2027-01-05" }, omar)).toMatchObject([{ days_since: 61 }]);
});

it("keeps the price of the day of the sale when the list price changes", async () => {
	expect(await answer("price_changes", {}, omar)).toMatchObject([{ price_paid: 850, price_today: 900 }]);
	await db.query("UPDATE sales.products SET list_price = 5000 WHERE org_id = $1", [omarOrg]);
	expect(await answer("best_customers", {}, omar)).toMatchObject([{ revenue: 1700 }]);
});

it("gives a colleague in the same company the same answer", async () => {
	expect(await answer("best_customers", {}, bilal)).toEqual(await answer("best_customers"));
});

it.each([
	["its own SQL", { question: "SELECT * FROM sales.orders" }],
	["SQL in a date", { question: "top_products", from: "2026-01-01'; DROP TABLE sales.orders; --" }],
	["a day that doesn't exist", { question: "top_products", from: "2026-02-30" }],
	["more rows than the limit", { question: "top_products", limit: 25 }],
	["days in the wrong order", { question: "top_products", from: "2026-02-01", to: "2026-01-01" }],
])("refuses %s", async (_label, args) => {
	expect(await callTool("answer_business_question", args, sana)).toMatchObject({ result: { isError: true } });
});

it("describes the tables, with keys and this company's own row counts", async () => {
	const describe = async (token: string) => {
		const reply = (await callTool("describe_schema", {}, token)) as {
			result: { structuredContent: { tables: { name: string; rules: string[]; rows: number }[] } };
		};
		return new Map(reply.result.structuredContent.tables.map((t) => [t.name, t]));
	};
	const tables = await describe(sana);
	expect([...tables.keys()]).toEqual([
		"sales.categories",
		"sales.customer_cities",
		"sales.customers",
		"sales.order_items",
		"sales.orders",
		"sales.products",
		"staging.flat_sales",
	]);
	for (const { rules } of tables.values()) expect(rules[0]).toMatch(/^PRIMARY KEY \(org_id, /);
	expect(tables.get("sales.orders")?.rules.join()).toContain("REFERENCES sales.customers(org_id, customer_id)");
	expect(tables.get("sales.orders")?.rows).toBe(119);
	expect((await describe(omar)).get("sales.orders")?.rows).toBe(1);
});

it("explains why the spreadsheet gave one customer two cities", async () => {
	expect(await callTool("compare_designs", { question: "customers_by_city" }, sana)).toMatchObject({
		result: {
			structuredContent: {
				results: expect.arrayContaining([{ label: "Lahore", spreadsheet: 2, tables: 1, difference: 1 }]),
				problems: {
					several_cities: [
						{ customer: "Lahore Traders", city: "Lahore" },
						{ customer: "Lahore Traders", city: "Faisalabad" },
					],
					lost_with_one_order: [{ customer: "Quetta Dry Fruits" }],
				},
			},
		},
	});
	expect(JSON.stringify(await callTool("compare_designs", { question: "revenue_by_city" }, omar))).not.toContain("Lahore");
});

// The database's own rules, for the day our code has a mistake.
it.each([
	["an order for another company's customer", `INSERT INTO sales.orders (org_id, order_no, customer_id, order_date)
		SELECT 'demo', 'X-1', customer_id, '2026-12-01' FROM sales.customers WHERE org_id = $1`, "foreign key"],
	["the same email twice in one company", `INSERT INTO sales.customers (org_id, name, email)
		SELECT org_id, 'Copy', email FROM sales.customers WHERE org_id = $1`, "unique"],
	["a quantity of zero", "UPDATE sales.order_items SET quantity = 0 WHERE org_id = $1", "check"],
	["a customer in no city", "UPDATE sales.customer_cities SET city = NULL WHERE org_id = $1", "not-null"],
])("Postgres refuses %s", async (_label, sql, rule) => {
	await expect(db.query(sql, [omarOrg])).rejects.toThrow(rule);
});

it("doesn't copy the demo sales into a company twice", async () => {
	expect(await copyDemoSales(db, sanaOrg)).toBe(0);
});

it("says so, without details, when the database can't be reached", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const connect = vi.spyOn(pg.Client.prototype, "connect").mockRejectedValue(new Error("no route to secret-host") as never);
	const reply = await callTool("describe_schema", {}, sana);
	connect.mockRestore();
	log.mockRestore();
	expect(reply).toMatchObject({ result: { isError: true, content: [{ text: expect.stringContaining("Try again in a minute") }] } });
	expect(JSON.stringify(reply)).not.toContain("secret-host");
});

it("marks every tool as read-only", async () => {
	const { result } = (await callMcp("tools/list", {})) as {
		result: { cacheScope?: string; tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
	};
	expect(result.tools.map((tool) => tool.name).sort()).toEqual([
		"answer_business_question",
		"compare_designs",
		"describe_schema",
		"list_company_members",
	]);
	for (const tool of result.tools) expect(tool.annotations.readOnlyHint).toBe(true);
	// One company's answer must never wait in a shared cache for the next company.
	expect(result.cacheScope).toBe("private");
});
