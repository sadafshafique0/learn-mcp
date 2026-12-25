import { createHash } from "node:crypto";
import { env } from "cloudflare:workers";
import { z } from "zod";

// The kinds of contact a note can be about. A fixed list means the AI can't invent its own.
export const noteTypes = ["call", "meeting", "email", "other"] as const;

// What Workers KV holds for one note. KV hands back plain JSON, so we check its shape.
export const noteSchema = z.object({
	id: z.string(),
	customer: z.string(),
	company: z.string().optional(),
	type: z.enum(noteTypes),
	text: z.string(),
	createdAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

// The short version for lists: the start of the text instead of all of it.
export const summarySchema = noteSchema.omit({ text: true }).extend({ preview: z.string() });
export type NoteSummary = z.infer<typeof summarySchema>;

const PREFIX = "note:";
const PREVIEW_LENGTH = 80;
export const PAGE_SIZE = 10;

export async function createNote(input: Omit<Note, "id" | "createdAt">): Promise<Note> {
	const note: Note = {
		// The server makes the code, so two customers called Ali can never share one.
		id: `note_${crypto.randomUUID().slice(-12)}`,
		...input,
		createdAt: new Date().toISOString(),
	};
	const { text, ...rest } = note;
	const oneLine = text.replace(/\s+/g, " ");
	const preview =
		oneLine.length > PREVIEW_LENGTH ? `${oneLine.slice(0, PREVIEW_LENGTH)}...` : oneLine;
	const summary: NoteSummary = { ...rest, preview };

	// Metadata comes back with the list of keys, so listing doesn't have to open every note.
	await env.NOTES.put(PREFIX + note.id, JSON.stringify(note), { metadata: summary });
	return note;
}

export async function getNote(id: string): Promise<Note | null> {
	const stored = await env.NOTES.get(PREFIX + id, "json");
	return stored === null ? null : noteSchema.parse(stored);
}

export async function deleteNote(id: string): Promise<void> {
	await env.NOTES.delete(PREFIX + id);
}

// The AI can't work this code out, so it has to make a first call that only shows the note.
// It makes the AI stop and look. It isn't a password: step 04 adds real sign-in.
export function confirmationCode(id: string): string {
	return createHash("sha256").update(`delete ${id}`).digest("hex").slice(0, 6);
}

// KV can only find keys by how they start, so we read all the summaries and filter them here.
// That's fine for a small notebook. Step 5 moves real data to a database that can search.
export async function listNotes(search: string | undefined, page: number) {
	const summaries: NoteSummary[] = [];
	let cursor: string | undefined;
	do {
		const result = await env.NOTES.list({ prefix: PREFIX, cursor });
		summaries.push(...result.keys.map((key) => summarySchema.parse(key.metadata)));
		cursor = result.list_complete ? undefined : result.cursor;
	} while (cursor);

	const wanted = search?.toLowerCase();
	const matches = summaries
		.filter((note) => !wanted || `${note.customer} ${note.company ?? ""}`.toLowerCase().includes(wanted))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

	const start = (page - 1) * PAGE_SIZE;
	return { total: matches.length, notes: matches.slice(start, start + PAGE_SIZE) };
}
