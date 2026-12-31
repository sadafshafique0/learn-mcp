import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

declare module "vitest" {
	interface ProvidedContext {
		migrations: Awaited<ReturnType<typeof readD1Migrations>>;
	}
}

export default defineConfig(async () => ({
	// config: true reads cloudflare.config.ts, so tests run the same Worker we deploy.
	plugins: [
		cloudflareTest({
			config: true,
			// Made-up values, so the tests never need the real secret.
			miniflare: {
				bindings: {
					BETTER_AUTH_URL: "https://example.com",
					BETTER_AUTH_SECRET: "test-only-value-never-used-anywhere-else",
				},
			},
		}),
	],
	test: {
		// Signing in hashes a password, which is slow on purpose, so give tests more time.
		testTimeout: 20_000,
		setupFiles: ["./test/setup.ts"],
		provide: { migrations: await readD1Migrations("./migrations") },
	},
}));
