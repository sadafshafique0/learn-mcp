import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { z } from "zod";
import { callMcp, callTool } from "./call-tool.ts";

it("serves only the /mcp path", async () => {
	const response = await exports.default.fetch("https://example.com/");
	expect(response.status).toBe(404);
});

// Saves a note and returns its unique code, read from the tool's reply.
async function saveNote(args: Record<string, unknown>): Promise<string> {
	const reply = JSON.stringify(await callTool("create_note", args));
	const id = reply.match(/note_[0-9a-f]{12}/)?.[0];
	if (!id) throw new Error(`No note code in: ${reply}`);
	return id;
}

it("saves a note, finds it, opens it and deletes it", async () => {
	const text = "Wants a price list on Friday";
	const id = await saveNote({ customer: "Ali", company: "Karachi Foods", type: "call", text });

	expect(JSON.stringify(await callTool("list_notes", { customer: "karachi" }))).toContain(id);
	expect(JSON.stringify(await callTool("get_note", { id }))).toContain(text);

	const first = JSON.stringify(await callTool("delete_note", { id }));
	const confirmation_code = first.match(/confirmation_code ([0-9a-f]{6})/)?.[1];
	expect(await callTool("delete_note", { id, confirmation_code })).toMatchObject({
		result: { structuredContent: { status: "deleted" } },
	});
	expect(JSON.stringify(await callTool("list_notes", {}))).not.toContain(id);
});

it("shows the note and deletes nothing until the delete is confirmed", async () => {
	const id = await saveNote({ customer: "Ali", company: "Karachi Foods", text: "Wants dates" });

	// No code, and a made-up code: both must leave the note where it is.
	for (const args of [{ id }, { id, confirmation_code: "000000" }]) {
		const reply = await callTool("delete_note", args);
		expect(reply).toMatchObject({ result: { structuredContent: { status: "waiting_for_user" } } });
		expect(JSON.stringify(reply)).toContain("Karachi Foods");
	}
	expect(JSON.stringify(await callTool("get_note", { id }))).toContain("Wants dates");
});

it("gives two customers with the same name different codes", async () => {
	const first = await saveNote({ customer: "Ali", company: "Karachi Foods", text: "Wants rice" });
	const second = await saveNote({ customer: "Ali", company: "Lahore Traders", text: "Wants tea" });
	expect(first).not.toBe(second);

	const found = JSON.stringify(await callTool("list_notes", { customer: "Lahore" }));
	expect(found).toContain(second);
	expect(found).not.toContain(first);
});

it("lists ten notes at a time", async () => {
	for (let i = 0; i < 12; i++) await saveNote({ customer: "Sana", text: `Note ${i}` });
	const page2 = JSON.stringify(await callTool("list_notes", { customer: "Sana", page: 2 }));
	expect(page2).toContain("2 of 12 matching notes");
});

it.each([
	["an unknown type", "create_note", { customer: "Ali", type: "fax", text: "Hello" }],
	["an empty note", "create_note", { customer: "Ali", text: "  " }],
])("refuses %s", async (_label, tool, args) => {
	expect(await callTool(tool, args)).toMatchObject({ result: { isError: true } });
});

it("says what to do when a note doesn't exist", async () => {
	for (const tool of ["get_note", "delete_note"]) {
		expect(await callTool(tool, { id: "note_000000000000" })).toMatchObject({
			result: { isError: true, content: [{ text: expect.stringContaining("Use list_notes") }] },
		});
	}
});

it("explains the right kind of code when it gets a name instead", async () => {
	expect(await callTool("delete_note", { id: "Ali" })).toMatchObject({
		result: { isError: true, content: [{ text: expect.stringContaining("Call list_notes") }] },
	});
});

it("treats an empty search as an answer, not an error", async () => {
	const reply = await callTool("list_notes", { customer: "Nobody" });
	expect(reply).toMatchObject({
		result: {
			structuredContent: { total: 0, notes: [] },
			content: [{ text: expect.stringContaining('There is no record for "Nobody"') }],
		},
	});
	expect(reply).not.toMatchObject({ result: { isError: true } });
});

it("puts the right safety sticker on each tool", async () => {
	const reply = await callMcp("tools/list", {});
	const tools = z
		.object({
			result: z.object({
				tools: z.array(z.object({ name: z.string(), annotations: z.record(z.string(), z.boolean()) })),
			}),
		})
		.parse(reply).result.tools;
	const stickers = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]));

	expect(stickers.list_notes?.readOnlyHint).toBe(true);
	expect(stickers.get_note?.readOnlyHint).toBe(true);
	expect(stickers.create_note).toMatchObject({ readOnlyHint: false, destructiveHint: false });
	expect(stickers.delete_note).toMatchObject({ readOnlyHint: false, destructiveHint: true });
});
