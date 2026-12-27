import { expect, it } from "vitest";
import { callMcp } from "./call-tool.ts";

const getPrompt = (args: Record<string, string>) =>
	callMcp("prompts/get", { name: "summarize_notes", arguments: args }, "summarize_notes");

it("offers one prompt with an optional tag", async () => {
	const reply = await callMcp("prompts/list", {});
	expect(reply).toMatchObject({
		result: { prompts: [{ name: "summarize_notes", arguments: [{ name: "tag", required: false }] }] },
	});
	expect(JSON.stringify(reply)).toContain("pricing, delivery, orders, payment, complaint");
});

it("sends back a written request, most urgent first, that names our tools", async () => {
	const reply = JSON.stringify(await getPrompt({}));
	expect(reply).toContain(`Today is ${new Date().toISOString().slice(0, 10)} (UTC)`);
	expect(reply).toContain('"role":"user"');
	expect(reply).toContain("list_notes");
	expect(reply).toContain("get_note");
	expect(reply).not.toContain("that have the tag");
	// "By tomorrow" in a note saved on Saturday means Sunday, even when it is read on Monday.
	expect(reply).toContain("from the day the note was saved");
	// Inside Urgent: due today, then complaints to escalate, then due tomorrow.
	expect(reply).toMatch(/due today first.*Then complaints.*Escalate today.*Then what is due tomorrow/);
	expect(reply.indexOf("Urgent:")).toBeLessThan(reply.indexOf("This week:"));
	expect(reply.indexOf("This week:")).toBeLessThan(reply.indexOf("Can wait:"));
});

it("puts the manager's tag in the request", async () => {
	expect(JSON.stringify(await getPrompt({ tag: "pricing" }))).toContain("that have the tag pricing");
});

it("refuses a tag that isn't on the list", async () => {
	expect(await getPrompt({ tag: "cost" })).toMatchObject({
		error: { message: expect.stringContaining("pricing") },
	});
});

it("suggests tags while the manager types", async () => {
	expect(
		await callMcp("completion/complete", {
			ref: { type: "ref/prompt", name: "summarize_notes" },
			argument: { name: "tag", value: "p" },
		}),
	).toMatchObject({ result: { completion: { values: ["pricing", "payment"] } } });
});
