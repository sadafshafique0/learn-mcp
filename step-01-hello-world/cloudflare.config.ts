import { defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-01",
		// Today's date in UTC. It fixes which version of the Workers runtime rules we get.
		compatibilityDate: "2026-12-25",
		entrypoint,
		// Keep logs, so we can see what happened if a request fails after deploying.
		observability: {
			enabled: true,
			logs: { enabled: true },
		},
	},
});
