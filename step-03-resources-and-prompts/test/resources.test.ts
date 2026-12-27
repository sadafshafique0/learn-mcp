import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/index.ts";
import { callMcp, callTool } from "./call-tool.ts";

async function saveNote(args: Record<string, unknown>): Promise<string> {
	const reply = JSON.stringify(await callTool("create_note", args));
	const id = reply.match(/[A-Z]{2}\d{5}/)?.[0];
	if (!id) throw new Error(`No note code in: ${reply}`);
	return id;
}

const readResource = (uri: string) => callMcp("resources/read", { uri }, uri);

it("lists a note with a title a person can recognise, and reads it back", async () => {
	const text = "Wants a price list on Friday";
	const id = await saveNote({ customer: "Ali", company: "Lahore Traders", type: "call", tags: ["pricing"], text });

	expect(await callMcp("resources/list", {})).toMatchObject({
		result: {
			resources: expect.arrayContaining([
				expect.objectContaining({
					uri: `note://${id}`,
					title: expect.stringContaining("Ali, Lahore Traders (call; pricing)"),
				}),
			]),
		},
	});
	expect(await readResource(`note://${id}`)).toMatchObject({
		result: { contents: [{ uri: `note://${id}`, mimeType: "text/plain", text: expect.stringContaining(text) }] },
	});
});

it("offers one address pattern for every note", async () => {
	expect(await callMcp("resources/templates/list", {})).toMatchObject({
		result: { resourceTemplates: [{ uriTemplate: "note://{id}" }] },
	});
});

it.each(["note://ZZ00000", "note://Ali", "note://tag-request:samples"])(
	"says not found for %s, never an empty note",
	async (uri) => {
		expect(await readResource(uri)).toMatchObject({ error: { code: -32602 } });
	},
);

it("stops listing and reading a note once it is deleted", async () => {
	const id = await saveNote({ customer: "Ali", text: "Remove me" });
	const first = JSON.stringify(await callTool("delete_note", { id }));
	const confirmation_code = first.match(/confirmation_code ([0-9a-f]{6})/)?.[1];
	await callTool("delete_note", { id, confirmation_code });

	expect(JSON.stringify(await callMcp("resources/list", {}))).not.toContain(id);
	expect(await readResource(`note://${id}`)).toMatchObject({ error: { code: -32602 } });
});

// Opens a listening stream, the way an AI app does, and returns a function that reads
// until the stream has said the words we wait for.
async function listen(notifications: Record<string, unknown>) {
	const response = await worker.fetch(
		new Request<unknown, IncomingRequestCfProperties>("https://example.com/mcp", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": "2026-07-28",
				"Mcp-Method": "subscriptions/listen",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "subscriptions/listen",
				params: {
					notifications,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": "2026-07-28",
						"io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
						"io.modelcontextprotocol/clientCapabilities": {},
					},
				},
			}),
		}),
		env,
		createExecutionContext(),
	);
	const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
	if (!reader) throw new Error("The server didn't open a stream.");
	let heard = "";
	return {
		async until(words: string) {
			while (!heard.includes(words)) {
				const { value, done } = await reader.read();
				if (done) throw new Error(`The stream ended without: ${words}`);
				heard += value;
			}
			return heard;
		},
		stop: () => reader.cancel(),
	};
}

it("rings the bell when a note is saved", async () => {
	const stream = await listen({ resourcesListChanged: true });
	await stream.until("notifications/subscriptions/acknowledged");
	await saveNote({ customer: "Ali", text: "Wants tea" });
	await stream.until("notifications/resources/list_changed");
	await stream.stop();
});

it("tells an app that watches the tag requests when a new one arrives", async () => {
	const uri = "stockroom://tag-requests";
	const stream = await listen({ resourceSubscriptions: [uri] });
	await stream.until("notifications/subscriptions/acknowledged");
	await callTool("request_tag", { tag: "Samples", reason: "Ali wants to try the rice first" });
	expect(await stream.until("notifications/resources/updated")).toContain(uri);
	await stream.stop();

	expect(await readResource(uri)).toMatchObject({
		result: { contents: [{ text: expect.stringContaining("samples: Ali wants to try the rice first") }] },
	});
});
