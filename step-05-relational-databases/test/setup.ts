import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { inject } from "vitest";

// Each test file starts with an empty sign-in database that has the real tables.
await applyD1Migrations(env.AUTH_DB, inject("migrations"));
