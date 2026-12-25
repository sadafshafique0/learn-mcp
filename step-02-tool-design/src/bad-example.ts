import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { deleteNote, listNotes } from "./notes.ts";

// BAD ON PURPOSE. This is delete_note, designed badly, to compare with the good one in index.ts.
// Nothing imports this file, so the live server never offers this tool. See COMPARISON.md.
export function registerBadTool(server: McpServer) {
	server.registerTool(
		"manage",
		{ inputSchema: z.object({ data: z.string() }) },
		async ({ data }) => {
			const { notes } = await listNotes(data, 1);
			const first = notes[0];
			if (!first) return { content: [{ type: "text", text: "ERR_404" }] };
			await deleteNote(first.id);
			return { content: [{ type: "text", text: "ok" }] };
		},
	);
}
