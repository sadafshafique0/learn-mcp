import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../db/migrate.ts";

declare module "vitest" {
	interface ProvidedContext {
		databaseAddress: string;
	}
}

// Finds a free door (port) on this computer, so the test database never gets in the way of another.
export async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
	const { port } = server.address() as { port: number };
	await new Promise((closed) => server.close(closed));
	return port;
}

// Vitest runs this once before all the tests. It starts a real Postgres that belongs to this
// test run, builds it with the same migration files as Neon, and deletes it at the end.
export default async function setup(project: TestProject) {
	const address = new URL(project.getProvidedContext().databaseAddress);
	const databaseDir = await mkdtemp(join(tmpdir(), "learn-mcp-step-05-"));
	const messages: string[] = [];
	const keep = (message: unknown) => messages.push(String(message));
	const postgres = new EmbeddedPostgres({
		databaseDir,
		port: Number(address.port),
		user: address.username,
		password: address.password,
		persistent: false,
		// Postgres refuses to run as root, which some cloud computers use.
		createPostgresUser: process.getuid?.() === 0,
		initdbFlags: ["--encoding=UTF8", "--locale=C"],
		// Only this computer may connect.
		postgresFlags: ["-c", "listen_addresses=localhost"],
		// Postgres is chatty, so keep its messages and show them only if it can't start.
		onLog: keep,
		onError: keep,
	});
	try {
		await postgres.initialise();
		await postgres.start();
	} catch (error) {
		throw new Error(`The test Postgres didn't start.\n${messages.join("\n")}`, { cause: error });
	}
	const stop = async () => {
		await postgres.stop();
		await rm(databaseDir, { recursive: true, force: true });
	};
	try {
		const client = new pg.Client(address.href);
		await client.connect();
		await migrate(client, "./db/migrations").finally(() => client.end());
	} catch (error) {
		await stop();
		throw error;
	}
	return stop;
}
