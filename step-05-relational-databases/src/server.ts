import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import type { Caller } from "./caller.ts";
import { membersOf, roles } from "./companies.ts";
import { type AskDatabase, readSales } from "./db.ts";
import { compareDesigns, comparisonNames } from "./designs.ts";
import { questionGuide, questionNames, questions } from "./questions.ts";
import { describeTables } from "./schema.ts";

// A clear "no", with what the person can do about it.
function refuse(text: string) {
	return { isError: true, content: [{ type: "text" as const, text }] };
}

const cell = z.union([z.string(), z.number(), z.null()]);
const row = z.record(z.string(), cell);

// Rows as short lines of text, for AI apps that read only the text.
const asLines = (rows: Record<string, unknown>[]) => rows.map((r) => Object.values(r).join(" | "));

const day = z.iso.date("Write a day as 2026-11-30.");

// The factory. It runs for every request, so each request gets its own server,
// and every tool below works for this one caller only.
export function createServer(caller: Caller): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-05", version: "1.0.0" });

	// Every sales tool goes through here, so each one gets this caller's company and nothing else.
	const withSales = async <T extends CallToolResult>(work: (ask: AskDatabase) => Promise<T>) => {
		try {
			return await readSales(env.DATABASE_URL, caller, work);
		} catch (error) {
			// The details go to our logs. The AI hears only what it can do about it.
			console.error("A sales question failed:", (error as Error).message);
			return refuse("The sales database didn't answer. Nothing is wrong with the question. Try again in a minute.");
		}
	};

	server.registerTool(
		"describe_schema",
		{
			title: "Explain how the sales data is organized",
			description:
				"Shows the tables, columns, keys and rules of the sales database, and how many rows the user's company has in each. Use it when the user asks how the data is stored, organized or connected. It shows the design, never the sales: for a question about sales, use answer_business_question.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				tables: z.array(
					z.object({
						name: z.string(),
						about: z.string(),
						columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
						rules: z.array(z.string()).describe("Primary key first, then unique values, foreign keys and checks."),
						rows: z.number().describe("Rows that belong to the user's company."),
					}),
				),
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		() =>
			withSales(async (ask) => {
				const tables = await describeTables(ask);
				const text = tables.map((t) => {
					const columns = t.columns.map((c) => `${c.name} ${c.type}`).join(", ");
					return `${t.name} (${t.rows} rows): ${t.about}\n  Columns: ${columns}\n  Rules: ${t.rules.join("; ")}`;
				});
				return { content: [{ type: "text", text: text.join("\n") }], structuredContent: { tables } };
			}),
	);

	server.registerTool(
		"answer_business_question",
		{
			title: "Answer a question about sales",
			description: `Answers one of ten fixed questions about the sales of the user's company. Money is in Pakistani rupees (PKR). Use it for anything about revenue, products, customers, orders or prices. Choose the closest question: ${questionGuide}. For "last month" or "this year", send the first and last day. If none of the ten fits, say so instead of guessing.`,
			inputSchema: z.object({
				question: z.enum(questionNames).describe("Which of the ten questions to answer."),
				from: day.optional().describe("First day to count, for example 2026-11-01. Leave it out to start at the first order."),
				to: day.optional().describe("Last day to count, for example 2026-11-30. Leave it out to count up to the newest order."),
				limit: z.number().int().min(1).max(24).default(12).describe("The most rows to return."),
			}),
			outputSchema: z.object({
				question: z.enum(questionNames),
				from: z.string().nullable(),
				to: z.string().nullable(),
				rows: z.array(row),
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ question, from, to, limit }) => {
			if (from && to && from > to) return refuse("The first day is after the last day. Swap from and to.");
			return withSales(async (ask) => {
				const rows = await ask<z.infer<typeof row>>(questions[question].sql, from ?? null, to ?? null, limit);
				const period = `${from ?? "the first order"} to ${to ?? "the newest order"}`;
				// Finding nothing is a real answer, so it isn't an error.
				const text = rows.length
					? [`${question}, ${period}. ${Object.keys(rows[0] ?? {}).join(" | ")}`, ...asLines(rows)].join("\n")
					: `No sales match ${question} for ${period}.`;
				return {
					content: [{ type: "text", text }],
					structuredContent: { question, from: from ?? null, to: to ?? null, rows },
				};
			});
		},
	);

	server.registerTool(
		"compare_designs",
		{
			title: "Compare the old spreadsheet with the new tables",
			description:
				"Asks the same question of the company's old sales spreadsheet and of the new database, and shows where the answers differ and why. Use it when the user asks why the old spreadsheet was wrong, why a customer had two cities, or why the data was reorganized. For the real sales figures, use answer_business_question.",
			inputSchema: z.object({
				question: z
					.enum(comparisonNames)
					.describe("What to compare. For a customer with two cities, use customers_by_city."),
			}),
			outputSchema: z.object({
				question: z.enum(comparisonNames),
				results: z.array(
					z.object({ label: z.string(), spreadsheet: z.number(), tables: z.number(), difference: z.number() }),
				),
				problems: z.object({
					several_cities: z.array(row).describe("Customers whose city differs between rows: a change missed some of them."),
					several_products_in_a_cell: z.array(row).describe("Rows the spreadsheet can't add up."),
					lost_with_one_order: z.array(row).describe("Customers who would disappear if their only order were deleted."),
				}),
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		({ question }) =>
			withSales(async (ask) => {
				const result = await compareDesigns(ask, question);
				const { several_cities, several_products_in_a_cell, lost_with_one_order } = result.problems;
				const text = [
					`${question}: label | spreadsheet | tables | difference. The tables count every row once, with the customer's city on the day of the order.`,
					...asLines(result.results),
					"Same customer, different cities (customer | city | orders | first | last):",
					...asLines(several_cities),
					"Several products in one cell, so the row can't be added up:",
					...asLines(several_products_in_a_cell),
					"Known from one order only, so deleting it loses the customer:",
					...asLines(lost_with_one_order),
				].join("\n");
				return { content: [{ type: "text", text }], structuredContent: result };
			}),
	);

	server.registerTool(
		"list_company_members",
		{
			title: "List the people in my company",
			description:
				"Lists the people in the signed-in user's company, with their email and role. Use it when the user asks who works there, or who is an admin. Only the company's admins may see this list. It always uses the company the user chose when connecting, so it can't show another company.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				members: z.array(
					z.object({ name: z.string(), email: z.string(), role: z.enum(roles) }),
				),
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async () => {
			// The server decides, not the AI. The role was read from the database for this request.
			if (caller.role !== "admin") {
				return refuse(
					"Not allowed (403): only an admin of the company can see this list. Ask an admin for it. Trying again won't help.",
				);
			}
			const people = await membersOf(env.AUTH_DB, caller.orgId);
			const members = people.map(({ name, email, role }) => ({ name, email, role }));
			const lines = members.map((m) => `${m.name} | ${m.email} | ${m.role}`);
			const text = [`People in your company: ${members.length}.`, ...lines].join("\n");
			return { content: [{ type: "text", text }], structuredContent: { members } };
		},
	);

	return server;
}
