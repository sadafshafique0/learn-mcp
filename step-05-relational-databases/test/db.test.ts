import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { connectionSettings } from "../src/connection.ts";
import { compareDesigns, comparisonNames } from "../src/designs.ts";
import { type AskDatabase, forgottenTables, readSales } from "../src/db.ts";
import { questions } from "../src/questions.ts";
import { describeTables } from "../src/schema.ts";

const demo = { orgId: "demo" };
const ask = (sql: string) => readSales(env.DATABASE_URL, demo, (question) => question(sql));

it("asks a real Postgres, for one company", async () => {
	expect(await ask("SELECT count(*)::int AS rows FROM sales.orders WHERE org_id = $1")).toEqual([{ rows: 119 }]);
});

it("won't ask a question that forgets the company", async () => {
	await expect(ask("SELECT * FROM sales.orders")).rejects.toThrow("doesn't say which company");
});

it.each([
	["the company is only in a subquery", "SELECT * FROM sales.orders o WHERE EXISTS (SELECT 1 FROM sales.customers WHERE org_id = $1)"],
	["a joined table isn't tied to a company", "SELECT * FROM sales.orders o JOIN sales.customers c ON c.customer_id = o.customer_id WHERE o.org_id = $1"],
	["a table after a comma is forgotten", "SELECT * FROM sales.orders o, sales.products WHERE o.org_id = $1"],
])("won't ask when %s", async (_label, sql) => {
	await expect(ask(sql)).rejects.toThrow("doesn't say which company");
});

it("finds a company for every table in every SQL our tools send", async () => {
	const sent: string[] = Object.values(questions).map((question) => question.sql);
	const listen: AskDatabase = async (sql) => {
		sent.push(sql);
		return [];
	};
	for (const name of comparisonNames) await compareDesigns(listen, name);
	await describeTables(listen);
	expect(sent.length).toBeGreaterThan(20);
	for (const sql of sent) expect(forgottenTables(sql)).toEqual([]);
});

it.each([
	["a deleted row", "DELETE FROM sales.orders WHERE org_id = $1"],
	["a changed price", "UPDATE sales.products p SET list_price = 1 WHERE p.org_id = $1"],
])("can't make a change: %s", async (_label, sql) => {
	await expect(ask(sql)).rejects.toThrow("read-only transaction");
});

it("stops a question that takes too long", async () => {
	const slow = "SELECT pg_sleep(8) FROM sales.customers WHERE org_id = $1 LIMIT 1";
	await expect(ask(slow)).rejects.toThrow("statement timeout");
});

it("always encrypts outside this computer", () => {
	const { connectionString } = connectionSettings("postgresql://me:pw@db.example.com/sales?sslmode=disable");
	expect(connectionString).toContain("sslmode=verify-full");
});

it.each([undefined, "", "me:secret-password@host"])("never shows a wrong address: %s", (address) => {
	expect(() => connectionSettings(address)).toThrow(/^DATABASE_URL is missing, or it isn't a postgresql:\/\/ address\.$/);
});
