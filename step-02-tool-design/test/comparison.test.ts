import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { registerBadTool } from "../src/bad-example.ts";
import { createNote, listNotes } from "../src/notes.ts";
import { callTool } from "./call-tool.ts";

// A separate server, used only here, that offers the bad tool.
const badHandler = createMcpHandler(
	() => {
		const server = new McpServer({ name: "bad-example", version: "1.0.0" });
		registerBadTool(server);
		return server;
	},
	{ route: "/mcp" },
);

beforeEach(async () => {
	await createNote({ customer: "Ali", company: "Karachi Foods", type: "call", text: "Wants rice" });
	await createNote({ customer: "Ali", company: "Lahore Traders", type: "call", text: "Wants tea" });
});

it("the bad tool guesses which Ali and deletes a note", async () => {
	const before = (await listNotes("Ali", 1)).total;
	const reply = await callTool("manage", { data: "Ali" }, (request) =>
		badHandler(request, env, createExecutionContext()),
	);
	expect(reply).toMatchObject({ result: { content: [{ text: "ok" }] } });
	expect((await listNotes("Ali", 1)).total).toBe(before - 1);
});

it("the good tool refuses a name and deletes nothing", async () => {
	const before = (await listNotes("Ali", 1)).total;
	expect(await callTool("delete_note", { id: "Ali" })).toMatchObject({ result: { isError: true } });
	expect((await listNotes("Ali", 1)).total).toBe(before);
});
