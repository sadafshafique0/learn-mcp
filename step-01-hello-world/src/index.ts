import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// The factory. The handler calls it for every request, so each request gets
// its own server and nothing is shared between two callers.
function createServer(): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-01", version: "1.0.0" });

	server.registerTool(
		"greet",
		{
			title: "Greet a customer",
			// The model reads this text to decide when to call the tool.
			description:
				"Greets one person by name on behalf of Stockroom. Use it when the user asks to greet, welcome or say hello to someone.",
			inputSchema: z.object({
				name: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.describe("The name of the person to greet, for example Ali."),
			}),
			outputSchema: z.object({ greeting: z.string() }),
			// It only answers. It changes nothing and contacts no other service.
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}! Welcome to Stockroom.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Returns the current date and time in one timezone. Use it when the user asks what time or date it is, here or in another place. If the user names no place, pass the user's own timezone if you know it. Without a timezone, the answer is in UTC.",
			inputSchema: z.object({
				timezone: z
					.string()
					.trim()
					.min(1)
					.max(64)
					.optional()
					.describe(
						"IANA timezone name, for example Asia/Karachi or America/New_York. For a city, use the timezone that city is in.",
					),
			}),
			outputSchema: z.object({ timezone: z.string(), localTime: z.string() }),
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ timezone }) => {
			// The server can't see where the user is: requests come from the AI
			// app's computers. So with no timezone we use UTC and say so.
			const zone = timezone ?? "UTC";

			let localTime: string;
			try {
				localTime = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "short",
					timeZone: zone,
				}).format(new Date());
			} catch {
				// An unknown timezone is an ordinary mistake, so tell the model how to fix it.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `"${zone}" is not a known timezone. If it is a place, call this tool again with the IANA timezone that place uses, for example Asia/Karachi for Lahore.`,
						},
					],
				};
			}

			const note = timezone ? "" : " No timezone was given, so this is UTC, not the user's local time.";
			return {
				content: [{ type: "text", text: `It is ${localTime} (${zone}).${note}` }],
				structuredContent: { timezone: zone, localTime },
			};
		},
	);

	return server;
}

// The handler is created once, when the Worker starts. It holds no request data.
const handleMcp = createMcpHandler(createServer, { route: "/mcp" });

export default {
	fetch(request, env, ctx) {
		return handleMcp(request, env, ctx);
	},
} satisfies ExportedHandler;
