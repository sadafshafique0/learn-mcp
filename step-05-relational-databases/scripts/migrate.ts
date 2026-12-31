import { join } from "node:path";
import { migrate } from "../db/migrate.ts";
import { withDatabase } from "./connect.ts";

await withDatabase(async (client) => {
	const ran = await migrate(client, join(import.meta.dirname, "../db/migrations"));
	console.log(ran.length ? `Ran ${ran.length}: ${ran.join(", ")}` : "Nothing new to run. The database is up to date.");
});
