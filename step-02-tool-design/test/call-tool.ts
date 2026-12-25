import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import worker from "../src/index.ts";

type Send = (
	request: Request<unknown, IncomingRequestCfProperties>,
) => Response | Promise<Response>;

const sendToOurServer: Send = (request) => worker.fetch(request, env, createExecutionContext());

// Sends one request to the Worker, the way an AI app does.
// There is no handshake first: each request carries everything the server needs.
export async function callMcp(
	method: string,
	params: Record<string, unknown>,
	toolName?: string,
	send: Send = sendToOurServer,
) {
	const request = new Request<unknown, IncomingRequestCfProperties>("https://example.com/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": method,
			...(toolName ? { "Mcp-Name": toolName } : {}),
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
	const response = await send(request);
	expect(response.status).toBe(200);
	return response.json();
}

export function callTool(name: string, args: Record<string, unknown>, send?: Send) {
	return callMcp("tools/call", { name, arguments: args }, name, send);
}
