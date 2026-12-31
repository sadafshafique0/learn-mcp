import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { freePort } from "./test/postgres.ts";

declare module "vitest" {
	interface ProvidedContext {
		migrations: Awaited<ReturnType<typeof readD1Migrations>>;
	}
}

export default defineConfig(async () => {
	const databaseAddress = `postgresql://postgres:test-only@localhost:${await freePort()}/postgres`;
	return {
		// config: true reads cloudflare.config.ts, so tests run the same Worker we deploy.
		plugins: [
			cloudflareTest({
				config: true,
				// Made-up values, so the tests never need the real secrets or your Neon database.
				miniflare: {
					bindings: {
						BETTER_AUTH_URL: "https://example.com",
						BETTER_AUTH_SECRET: "test-only-value-never-used-anywhere-else",
						DATABASE_URL: databaseAddress,
					},
				},
			}),
		],
		test: {
			// Signing in hashes a password, which is slow on purpose, so give tests more time.
			testTimeout: 20_000,
			// Starts the test Postgres before the tests, and stops it after them.
			globalSetup: ["./test/postgres.ts"],
			setupFiles: ["./test/setup.ts"],
			provide: { databaseAddress, migrations: await readD1Migrations("./migrations") },
		},
	};
});
