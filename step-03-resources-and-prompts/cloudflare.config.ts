import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		// Today's date in UTC. It fixes which version of the Workers runtime rules we get.
		compatibilityDate: "2026-12-26",
		entrypoint,
		env: {
			// The shared notebook. The ID isn't a secret: it only says which KV namespace to use.
			NOTES: bindings.kv({ id: "af1ea124e34f4ea687f9a5c5d7471efc" }),
		},
		// Keep logs, so we can see what happened if a request fails after deploying.
		observability: {
			enabled: true,
			logs: { enabled: true },
		},
	},
});
