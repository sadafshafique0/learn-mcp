import { expect, it } from "vitest";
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

it("shows the tags that are waiting for a manager", async () => {
	await callTool("request_tag", { tag: "Samples", reason: "Ali wants to try the rice first" });
	expect(await readResource("stockroom://tag-requests")).toMatchObject({
		result: { contents: [{ text: expect.stringContaining("samples: Ali wants to try the rice first") }] },
	});
});
