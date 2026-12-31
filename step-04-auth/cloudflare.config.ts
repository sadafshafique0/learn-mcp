import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-04",
		// Today's date in UTC. It fixes which version of the Workers runtime rules we get.
		compatibilityDate: "2026-12-27",
		entrypoint,
		env: {
			// The notes. An ID isn't a secret: it only says which store to use.
			NOTES: bindings.kv({ id: "9f9550841a56428cb5f2ddac46a61f75" }),
			// People, companies, roles and sign-ins. Only sign-in data goes here.
			AUTH_DB: bindings.d1({
				id: "95227cb5-c0b0-47eb-ad11-cd67481bbf14",
				name: "learn-mcp-step-04-auth",
			}),
			// This server's own address. Every token is made for it, so it must be exact.
			BETTER_AUTH_URL: bindings.text<string>(
				mode === "development"
					? "http://localhost:5173"
					: "https://learn-mcp-step-04.sadafshafique.workers.dev",
			),
			// The key that seals sign-ins and tokens. Only its name is here, never its value.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
		// Keep logs, so we can see what happened if a request fails after deploying.
		observability: {
			enabled: true,
			logs: { enabled: true },
		},
	},
}));
