import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/index.ts";

// Sends one tools/call request to the Worker, the way an AI app does.
// There is no handshake first: each request carries everything the server needs.
async function callTool(id: number, name: string, args: Record<string, string>) {
	const request = new Request<unknown, IncomingRequestCfProperties>("https://example.com/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": "tools/call",
			"Mcp-Name": name,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: {
				name,
				arguments: args,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
	// Calling the Worker directly lets concurrent calls truly overlap inside it.
	const response = await worker.fetch(request, env, createExecutionContext());
	expect(response.status).toBe(200);
	return response.json();
}

it("serves only the /mcp path", async () => {
	const response = await exports.default.fetch("https://example.com/");
	expect(response.status).toBe(404);
});

it("gives 20 concurrent callers their own greeting", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}`);

	// Promise.all starts all 20 calls together instead of one after another.
	const replies = await Promise.all(names.map((name, i) => callTool(i, "greet", { name })));

	replies.forEach((reply, i) => {
		expect(reply).toMatchObject({
			id: i,
			result: { structuredContent: { greeting: `Hello, ${names[i]}! Welcome to Stockroom.` } },
		});
	});
});

it("rejects an empty name", async () => {
	expect(await callTool(1, "greet", { name: "  " })).toMatchObject({ result: { isError: true } });
});

it("uses UTC when no timezone is given", async () => {
	expect(await callTool(1, "get_time", {})).toMatchObject({
		result: { structuredContent: { timezone: "UTC" } },
	});
});

it("returns a helpful error for an unknown timezone", async () => {
	expect(await callTool(1, "get_time", { timezone: "Lahore" })).toMatchObject({
		result: { isError: true, content: [{ text: expect.stringContaining("IANA timezone") }] },
	});
});
