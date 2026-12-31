import { expect, it } from "vitest";
import { callMcp, callTool } from "./call-tool.ts";

it("finds only the notes with the tag, whatever words the note uses", async () => {
	await callTool("create_note", { customer: "Ali", tags: ["pricing"], text: "Asked for a quote" });
	await callTool("create_note", { customer: "Sana", tags: ["pricing", "delivery"], text: "What does rice cost?" });
	await callTool("create_note", { customer: "Bilal", tags: ["delivery"], text: "Goods came late" });

	const reply = await callTool("list_notes", { tag: "pricing" });
	expect(reply).toMatchObject({ result: { structuredContent: { total: 2 } } });
	expect(JSON.stringify(reply)).not.toContain("Bilal");
});

it("saves a repeated tag once", async () => {
	expect(
		await callTool("create_note", { customer: "Ali", tags: ["pricing", "pricing"], text: "Hello" }),
	).toMatchObject({ result: { structuredContent: { tags: ["pricing"] } } });
});

it("says which tags exist, and how to ask for a new one, when a tag isn't on the list", async () => {
	const reply = JSON.stringify(await callTool("create_note", { customer: "Ali", tags: ["cost"], text: "Hello" }));
	expect(reply).toContain("pricing");
	expect(reply).toContain("request_tag");
});

it("keeps one request for each new tag and shows it to the manager", async () => {
	const ask = { tag: "samples", reason: "Wants to try first" };
	expect(await callTool("request_tag", ask)).toMatchObject({
		result: { structuredContent: { status: "waiting_for_review" } },
	});
	expect(await callTool("request_tag", { ...ask, tag: "SAMPLES" })).toMatchObject({
		result: { structuredContent: { status: "already_requested" } },
	});
	expect(await callTool("list_tags", {})).toMatchObject({
		result: { structuredContent: { requests: [{ tag: "samples", reason: "Wants to try first" }] } },
	});
	// Asking isn't adding: the tag stays refused until a manager has reviewed it.
	expect(
		await callTool("create_note", { customer: "Ali", tags: ["samples"], text: "Hello" }),
	).toMatchObject({ result: { isError: true } });
});

it("doesn't ask for a tag that is already on the list", async () => {
	expect(await callTool("request_tag", { tag: "pricing", reason: "Prices" })).toMatchObject({
		result: { structuredContent: { status: "already_a_tag" } },
	});
});

it.each(["", "two words", "x".repeat(25), "قیمت"])("refuses '%s' as a new tag", async (tag) => {
	expect(await callTool("request_tag", { tag, reason: "Test" })).toMatchObject({ result: { isError: true } });
});

// ChatGPT keeps a copy of our tools. With a fixed list in the copy, it refused a newly approved tag.
it("leaves the check of a tag to the server, not to the app's copy of the tools", async () => {
	const { result } = (await callMcp("tools/list", {})) as {
		result: { cacheScope?: string; tools: { name: string; inputSchema: { properties: object } }[] };
	};
	const schemas = Object.fromEntries(result.tools.map((t) => [t.name, t.inputSchema.properties]));
	expect(schemas.create_note).toMatchObject({ tags: { items: { type: "string" } } });
	expect(schemas.create_note).not.toHaveProperty("tags.items.enum");
	expect(schemas.list_notes).not.toHaveProperty("tag.enum");
	// The descriptions name this company's own tags, so no shared cache may keep them.
	expect(result.cacheScope).toBe("private");
});
