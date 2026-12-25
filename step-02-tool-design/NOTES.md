Live server: https://learn-mcp-step-02.sadafshafique.workers.dev/mcp

# Step 02 notes: Designing good tools

Route: FDE Hackathon
Hours: at home about 1.4 · total about 1.4

## What I built and how to run it

Stockroom's sales reps need to save short notes about customers. I built four tools for that: `list_notes`, `get_note`, `create_note` and `delete_note`. The notes are kept in Workers KV, a shared notebook on Cloudflare that every copy of the server, and every AI app connected to it, can read.

Run these from `step-02-tool-design/`:

| Job | Command |
| --- | --- |
| Install the packages (first time only) | `npm install` |
| Look for mistakes with TypeScript | `npm run typecheck` |
| Run the tests | `npm test` |
| Run the server on my computer | `npm run dev`, then use `http://localhost:5173/mcp` |
| Create the notebook (first time only) | `npx cf kv namespaces create --title learn-mcp-step-02-notes`, then put its `id` in `cloudflare.config.ts` |
| Put it online | `npm run deploy` |

There is no sign-in until step 04, so anyone with the address can read or delete the notes. That's why I used only made-up customers. There are no secrets, so there is no `.dev.vars` file.

## My decisions

- **A unique code for every note (my decision):** two customers can have the same name, so the server gives each note its own code, such as `note_14608f192c35`. Claude added an optional company box, to tell "Ali, Karachi Foods" from "Ali, Lahore Traders".
- **The words people really use (my decision):** I said a greeting should work for hi and hey, not only hello. This step has no greeting, so the idea went into the tool descriptions: `create_note` lists note, save, log and remember.
- **The user chooses what to delete (my decision):** when several notes could match, the AI shouldn't guess. My words: "the user must tell the unique code for deletion".
- **Say clearly when there is no record (my decision):** a search that finds nothing isn't an error, but the answer should say so. It now says `There is no record for "Sara"`.
- **Four doors, not one "manage" door:** each job has its own tool, so reading and deleting don't share the same rules.
- **No edit tool:** Stockroom's list doesn't have one, so the descriptions say that saving and deleting don't edit a note.

## The bad tool and the good tool

I inspected a badly designed delete tool called `manage` before I saw the answers. The faults I found, in my words:

- The AI should ask for the unique code, and say that several notes with that name exist.
- "Manage" is the wrong name. It should be "delete", so the AI can tell the doors apart.
- "Error 404 should come with a reason and a solution of what AI should do next."

I missed that it had no safety annotation and that its answer, "ok", doesn't say what was deleted. The full table is in `COMPARISON.md`.

## What I tested (2026-12-25)

| Check | Result |
| --- | --- |
| `npm run typecheck` on my computer, final code | No errors |
| `npm test` on my computer, final code | 13 of 13 passed |
| Live server, final version | Claude called it from outside my computer. An empty search says there is no record, and a delete needs two calls |
| Claude, five messages that name no tool | Right tool every time: save, save, list, open, then it asked which Ali |
| ChatGPT, the same five messages | Right tool for save, save, list and open. The delete is the story below |
| Saved text | Exactly what I said, with no details added, in both apps |
| One notebook, two apps | ChatGPT found the note I had saved through Claude |

In the first message I named the connector ("Use learn mcp Step 02"), but never a tool.

**The delete that went wrong, and how I fixed it.** There were notes about more than one Ali, and I said "Delete Ali's note" to ChatGPT:

| Version | What changed | What ChatGPT did |
| --- | --- | --- |
| 1 | The description said a code is needed | Deleted the last note it had opened, without asking (`chatgpt-5-deleted-without-asking.png`) |
| 2 | I added a sentence saying the user must give the code | Still deleted without asking, after I refreshed the connector |
| 3 | `delete_note` needs two calls. The first deletes nothing, shows the note and gives a confirmation code | Asked which Ali, showed the note and waited for my yes (`chatgpt-6-asks-first-after-fix.png`, `chatgpt-7-deleted-after-yes.png`) |

The sign asks, but the code decides. A description only guides the AI, and the code is what can refuse.

**What still isn't solved:** the server only knows that the AI called twice, not that a person agreed. After I said yes, Claude made both calls by itself (`claude-7-asks-first-after-fix.png`). Claude's app also showed no permission box, even though the tool is marked `destructiveHint: true`, so that mark is only a hint. Step 16 makes the server ask the person.

## Problems and fixes

- **My Step 01 server stopped answering.** My account's `workers.dev` name had changed from `sadafshafique` to `sadaf-shafique0`. I hadn't changed it myself. I changed it back, and the old address started working again. The lesson is that a new name breaks the connection for everyone already connected, so a real client should have its own web address.
- **A new or deleted note can take up to a minute to show in the list.** That's how KV works, and the description of `list_notes` says so.

## What I got wrong, and now know

- I thought the server ran on the rep's side or inside ChatGPT. It runs on Cloudflare, and ChatGPT and Claude call it from outside.
- I thought ChatGPT read the instructions in the code. It only sees the names, descriptions and input rules.

## Reflection

- What I learned: I learned how to set up rules, put boundaries around any permanent action, choose the most suitable title, write a clear description or error message, and make rules that tell duplicates apart. I also learned that:
  - AI must be tested multiple times, instead of blindly trusting what it built.
  - The code decides what happens, and the sign only guides the AI.
  - The safety sticker was something entirely new to me, and it was quite helpful.
  - A shared notebook is important, so that every note is available to all the reps and a customer's query can be answered without missing anything.
- What was hard, and how I got past it: Understanding Cloudflare, and the "door": how the AI reads the rules. I got past it by reading some Agent Factory chapters and examples.
- What I will learn next on my own: How I can improve these tools even more and make them better.
