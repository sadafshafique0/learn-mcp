import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Client } from "pg";

const FILE_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

// Runs every numbered SQL file that this database hasn't had yet, in order.
// Returns the names of the files it ran.
export async function migrate(client: Client, folder: string): Promise<string[]> {
	const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
	const wrong = files.find((name) => !FILE_NAME.test(name));
	if (wrong) throw new Error(`${wrong} needs a name like 0001_what_it_does.sql`);

	// A lock, so two people can't run the migrations at the same moment.
	await client.query("SELECT pg_advisory_lock(505)");
	try {
		// The list of files that already ran. The name is the primary key, so none is listed twice.
		await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
			name text PRIMARY KEY,
			applied_at timestamptz NOT NULL DEFAULT now()
		)`);
		const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
		const done = new Set(rows.map((row) => row.name));
		const ran: string[] = [];
		for (const name of files.filter((file) => !done.has(file))) {
			const sql = await readFile(join(folder, name), "utf8");
			// All or nothing: if one line fails, the whole file is undone and not recorded.
			await client.query("BEGIN");
			try {
				await client.query(sql);
				await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
				await client.query("COMMIT");
			} catch (error) {
				await client.query("ROLLBACK");
				throw new Error(`${name} failed, and nothing in it was kept: ${(error as Error).message}`, { cause: error });
			}
			ran.push(name);
		}
		return ran;
	} finally {
		await client.query("SELECT pg_advisory_unlock(505)");
	}
}
