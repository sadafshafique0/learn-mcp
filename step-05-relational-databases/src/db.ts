import pg from "pg";
import type { Caller } from "./caller.ts";
import { connectionSettings } from "./connection.ts";

type Row = Record<string, unknown>;
// Asks one question. In the SQL, $1 is always the signed-in person's company.
export type AskDatabase = <T extends Row = Row>(sql: string, ...values: unknown[]) => Promise<T[]>;

// Every sales table in the SQL must be tied to a company: either straight to $1, or to another
// table's org_id. One filter somewhere in the SQL isn't enough, because a second table could
// still be read whole. This catches our own mistakes; Step 06 makes the database enforce it.
export function forgottenTables(sql: string): string[] {
	const tables = [...sql.matchAll(/\b((?:sales|staging)\.\w+)(?:\s+(WHERE org_id = \$1|\w+))?/g)];
	const tied = (next = "") => next.startsWith("WHERE org_id") || new RegExp(`\\b${next}\\.org_id = (\\$1|\\w+\\.org_id)`).test(sql);
	return tables.filter(([, , next]) => !next || !tied(next)).map(([, table]) => table as string);
}

// Opens one connection, lets a tool ask its questions, and always closes it again.
// A Worker can't share a connection between two requests, so each request opens its own.
export async function readSales<T>(
	address: string,
	caller: Pick<Caller, "orgId">,
	work: (ask: AskDatabase) => Promise<T>,
): Promise<T> {
	const client = new pg.Client(connectionSettings(address));
	let closing = false;
	// Neon can drop a quiet connection. Without a listener, that would crash the request.
	// After we close it ourselves, "closed" is expected and not worth a line in the logs.
	client.on("error", (error) => {
		if (!closing) console.error("The database connection dropped:", error.message);
	});
	try {
		await client.connect();
		// READ ONLY means Postgres itself refuses any change, even if our code has a mistake.
		await client.query("BEGIN READ ONLY; SET LOCAL statement_timeout = '5s'");
		const result = await work(async (sql, ...values) => {
			// A question that forgets the company is a mistake in our code, so stop before asking it.
			const forgotten = sql.includes("org_id = $1") ? forgottenTables(sql) : ["any table"];
			if (forgotten.length) throw new Error(`This SQL doesn't say which company for ${forgotten.join(", ")}.`);
			return (await client.query(sql, [caller.orgId, ...values])).rows;
		});
		await client.query("COMMIT");
		return result;
	} finally {
		// Closing also undoes anything unfinished, so a failed request leaves nothing behind.
		closing = true;
		await client.end().catch(() => {});
	}
}
