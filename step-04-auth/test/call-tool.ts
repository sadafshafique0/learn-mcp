import { expect } from "vitest";
import { newPerson, send } from "./people.ts";

// Most tests need just one signed-in person. They sign in once for each test file.
let defaultToken: Promise<string> | undefined;
const someone = () =>
	(defaultToken ??= newPerson("Tester").then(async (p) => (await p.connect()).access_token));

// Sends one request to the Worker, the way an AI app does.
// There is no handshake first: each request carries everything the server needs.
export async function callMcp(
	method: string,
	params: Record<string, unknown>,
	name?: string,
	token?: string,
) {
	const response = await send("/mcp", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token ?? (await someone())}`,
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": method,
			...(name ? { "Mcp-Name": name } : {}),
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
	expect(response.status).toBe(200);
	return response.json();
}

export function callTool(name: string, args: Record<string, unknown>, token?: string) {
	return callMcp("tools/call", { name, arguments: args }, name, token);
}
