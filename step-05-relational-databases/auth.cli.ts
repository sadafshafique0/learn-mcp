// Used only by "npm run auth:generate", which writes the database tables Better Auth needs.
// It runs on your computer with an empty stand-in database. The Worker never uses this file.
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { authOptions } from "./src/auth.ts";

export const auth = betterAuth({
	...authOptions({
		AUTH_DB: undefined as unknown as D1Database,
		BETTER_AUTH_URL: "http://localhost:5173",
		BETTER_AUTH_SECRET: "dummy-value-for-writing-the-tables-only",
	}),
	database: new DatabaseSync(":memory:"),
});
