# One tool, designed badly and designed well

Both tools delete a customer note. The bad one is `manage` in `src/bad-example.ts`, which the live server never loads. The good one is `delete_note` in `src/index.ts`.

| Part | Bad: `manage` | Good: `delete_note` | Why the good one is called correctly more often |
| --- | --- | --- | --- |
| Name | "manage" could mean anything | Says the action and the thing | The AI matches the user's words, "delete the note", to the name. Some AI apps also search tool names for those words. |
| Description | None | Says it deletes forever, when to use it, and that it doesn't edit | Without a description, "update Ali's note" could reach a tool that deletes. |
| Input | `data`, any text at all | `id`, which must look like `note_3f9a1c2b7d4e` | A name like "Ali" is refused before anything is deleted. The bad tool accepts it. |
| Two customers called Ali | Deletes the newest match without asking which Ali | Needs one note's unique code | The right note goes, not a guess. |
| Steps | Deletes at once | The first call only shows the note. A second call, with a confirmation code, deletes it. | The user gets a chance to see which note will go. |
| Annotations | None | `destructiveHint: true` | The AI app can ask the person before it deletes. |
| Result | "ok" | The deleted note's code and customer | The AI can tell the user exactly what was removed. |
| Error | "ERR_404", sent as a normal answer | An error that says to use `list_notes` | The AI knows it failed and what to do next. |

**How we know:** `test/comparison.test.ts` saves notes for two customers called Ali and sends "Ali" to both tools. The bad tool deletes a note and answers "ok". The good tool refuses and both notes stay. The rows about which tool the AI picks are design reasons, not measurements. `NOTES.md` has what Claude and ChatGPT really did.
