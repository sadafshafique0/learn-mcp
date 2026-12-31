import pg from "pg";
import { connectionSettings } from "../src/connection.ts";

// Used by the scripts you run in the terminal. It opens the database named in DATABASE_URL,
// says which one it is, does the work, closes it, and shows a short message if something fails.
export async function withDatabase(work: (client: pg.Client) => Promise<void>): Promise<void> {
	try {
		const client = new pg.Client(connectionSettings(process.env.DATABASE_URL));
		client.on("error", (error) => console.error("The database connection dropped:", error.message));
		await client.connect();
		try {
			console.log(`Connected to ${client.host} (Postgres ${await version(client)})`);
			await work(client);
		} finally {
			await client.end();
		}
	} catch (error) {
		console.error(`Stopped: ${(error as Error).message}`);
		process.exitCode = 1;
	}
}

async function version(client: pg.Client): Promise<string> {
	const { rows } = await client.query<{ server_version: string }>("SHOW server_version");
	return rows[0]?.server_version ?? "?";
}
