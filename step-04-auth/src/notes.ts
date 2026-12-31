import { createHash } from "node:crypto";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { type Caller, personPrefix } from "./caller.ts";

// The kinds of contact a note can be about. A fixed list means the AI can't invent its own.
export const noteTypes = ["call", "meeting", "email", "other"] as const;

// What Workers KV holds for one note. KV hands back plain JSON, so we check its shape.
export const noteSchema = z.object({
	id: z.string(),
	customer: z.string(),
	company: z.string().optional(),
	type: z.enum(noteTypes),
	tags: z.array(z.string()),
	text: z.string(),
	createdAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

// The short version for lists: the start of the text instead of all of it.
export const summarySchema = noteSchema.omit({ text: true }).extend({ preview: z.string() });
export type NoteSummary = z.infer<typeof summarySchema>;

// One way to name a note everywhere, for example: Ali, Lahore Traders (call; pricing)
export function describeNote(note: Pick<Note, "customer" | "company" | "type" | "tags">): string {
	const who = note.company ? `${note.customer}, ${note.company}` : note.customer;
	const labels = note.tags.length > 0 ? `${note.type}; ${note.tags.join(", ")}` : note.type;
	return `${who} (${labels})`;
}

// The company and the person come first in every key, so nobody can reach a colleague's notes
// or another company's, even with the right note code.
const notesPrefix = (caller: Caller) => `${personPrefix(caller)}note:`;
const PREVIEW_LENGTH = 80;
export const PAGE_SIZE = 10;

// Codes a person can read out: two letters from the company (or customer) and five digits,
// so Lahore Traders gets codes like LT00657.
export const NOTE_ID_PATTERN = /^[A-Z]{2}\d{5}$/;

export function codeLetters(name: string): string {
	const words = name.toUpperCase().match(/[A-Z]+/g) ?? [];
	const letters = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "");
	// Names with no A to Z letters, such as names in Urdu script, get XX.
	return letters.slice(0, 2).padEnd(2, "X");
}

// The digits are random, not 1, 2, 3: KV can't count safely when two reps save at the same moment.
async function newNoteId(caller: Caller, name: string): Promise<string> {
	for (let attempt = 0; attempt < 10; attempt++) {
		const digits = (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 100_000;
		const id = `${codeLetters(name)}${String(digits).padStart(5, "0")}`;
		if ((await env.NOTES.get(notesPrefix(caller) + id)) === null) return id;
	}
	throw new Error("Couldn't find a free note code. Try again.");
}

export async function createNote(
	caller: Caller,
	input: Omit<Note, "id" | "createdAt">,
): Promise<Note> {
	const note: Note = {
		// The server makes the code and checks it is free, so two of this person's notes don't share one.
		id: await newNoteId(caller, input.company ?? input.customer),
		...input,
		createdAt: new Date().toISOString(),
	};
	const { text, ...rest } = note;
	const oneLine = text.replace(/\s+/g, " ");
	const preview =
		oneLine.length > PREVIEW_LENGTH ? `${oneLine.slice(0, PREVIEW_LENGTH)}...` : oneLine;
	const summary: NoteSummary = { ...rest, preview };

	// Metadata comes back with the list of keys, so listing doesn't have to open every note.
	await env.NOTES.put(notesPrefix(caller) + note.id, JSON.stringify(note), { metadata: summary });
	return note;
}

export async function getNote(caller: Caller, id: string): Promise<Note | null> {
	const stored = await env.NOTES.get(notesPrefix(caller) + id, "json");
	return stored === null ? null : noteSchema.parse(stored);
}

export async function deleteNote(caller: Caller, id: string): Promise<void> {
	await env.NOTES.delete(notesPrefix(caller) + id);
}

// The AI can't work this code out, so it has to make a first call that only shows the note.
// It makes the AI stop and look. It isn't a password: signing in decides whose notes these are.
export function confirmationCode(caller: Caller, id: string): string {
	return createHash("sha256").update(`delete ${notesPrefix(caller)}${id}`).digest("hex").slice(0, 6);
}

// KV can only find keys by how they start, so we read all the summaries and filter them here.
// That's fine for a small notebook. Step 5 moves real data to a database that can search.
export async function listNotes(
	caller: Caller,
	filter: { customer?: string | undefined; tag?: string | undefined },
	page: number,
	pageSize = PAGE_SIZE,
) {
	const summaries: NoteSummary[] = [];
	let cursor: string | undefined;
	do {
		const result = await env.NOTES.list({ prefix: notesPrefix(caller), cursor });
		summaries.push(...result.keys.map((key) => summarySchema.parse(key.metadata)));
		cursor = result.list_complete ? undefined : result.cursor;
	} while (cursor);

	const wanted = filter.customer?.toLowerCase();
	const matches = summaries
		.filter((note) => !filter.tag || note.tags.includes(filter.tag))
		.filter((note) => !wanted || `${note.customer} ${note.company ?? ""}`.toLowerCase().includes(wanted))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

	const start = (page - 1) * pageSize;
	return { total: matches.length, notes: matches.slice(start, start + pageSize) };
}
