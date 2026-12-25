import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		// Today's date in UTC. It fixes which version of the Workers runtime rules we get.
		compatibilityDate: "2026-12-25",
		entrypoint,
		env: {
			// The shared notebook. The ID isn't a secret: it only says which KV namespace to use.
			NOTES: bindings.kv({ id: "d19d7d601b614cb894bbcf9c62f0c71d" }),
		},
		// Keep logs, so we can see what happened if a request fails after deploying.
		observability: {
			enabled: true,
			logs: { enabled: true },
		},
	},
});
