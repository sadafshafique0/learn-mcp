import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-05",
		// Today's date in UTC. It fixes which version of the Workers runtime rules we get.
		compatibilityDate: "2026-12-31",
		entrypoint,
		env: {
			// People, companies, roles and sign-ins. Only sign-in data goes here.
			// An ID isn't a secret: it only says which database to use.
			AUTH_DB: bindings.d1({
				id: "2bd1cb7a-1b1a-4a2b-90d1-a38146a7bc4f",
				name: "learn-mcp-step-05-auth",
			}),
			// This server's own address. Every token is made for it, so it must be exact.
			BETTER_AUTH_URL: bindings.text<string>(
				mode === "development"
					? "http://localhost:5173"
					: "https://learn-mcp-step-05.sadafshafique.workers.dev",
			),
			// The key that seals sign-ins and tokens. Only its name is here, never its value.
			BETTER_AUTH_SECRET: bindings.secret(),
			// Where the sales data is: a Neon address with a password in it, so it's a secret too.
			DATABASE_URL: bindings.secret(),
		},
		// Keep logs, so we can see what happened if a request fails after deploying.
		observability: {
			enabled: true,
			logs: { enabled: true },
		},
	},
}));
