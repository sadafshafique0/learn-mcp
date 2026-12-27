Live server: https://learn-mcp-step-03.sadafshafique.workers.dev/mcp

# Step 03 notes: Resources and prompts

Route: FDE Hackathon
Hours: at home about 1.6 · total about 1.6

## What I built and how to run it

Stockroom's reps want to attach a customer's note to a chat, and managers want one ready-made way to ask for a summary of the week. So the notes server from step 02 now also offers:

- **Resources:** every note has an address, such as `note://LT68972`. The list shows the newest 50 notes, and an older one can still be read by its address. `stockroom://tag-requests` shows the new tags waiting for review.
- **One prompt:** `summarize_notes` asks for a summary of the last 7 days, most urgent first, with an optional tag.
- **Tags:** a fixed list, with two new tools, `list_tags` and `request_tag`. The four tools from step 02 are still there.
- **A bell:** the server tells apps that are listening when a note is saved or deleted.

Run these from `step-03-resources-and-prompts/`:

| Job | Command |
| --- | --- |
| Install the packages (first time only) | `npm ci` |
| Look for mistakes with TypeScript | `npm run typecheck` |
| Run the tests | `npm test` |
| Run the server on my computer | `npm run dev`, then use `http://localhost:5173/mcp` |
| Create the notebook (first time only) | `npx cf kv namespaces create --title learn-mcp-step-03-notes`, then put its `id` in `cloudflare.config.ts` |
| Put it online | `npm run deploy` |
| See the resources and the prompt | `npx -y @modelcontextprotocol/inspector@2.20.0 --server-url https://learn-mcp-step-03.sadafshafique.workers.dev/mcp --transport http` |

To hear the bell, run `npm run dev`, then use two more windows. The first one listens and the second one saves a note:

```text
curl -N http://localhost:5173/mcp -H @curl/listen-headers.txt --data @curl/listen.json
curl http://localhost:5173/mcp -H @curl/create-note-headers.txt --data @curl/create-note.json
```

There is no sign-in until step 04, so anyone with the address can read or delete the notes. That's why I used only made-up customers. There are no secrets, so there is no `.dev.vars` file.

## My decisions

In short: I decided how the tags should work so that they help in an actual business setup, asked for specific codes to tell similar notes apart, and decided that complaints and deadlines should both be handled without losing either one.

- **A fixed list of tags (my decision, against Claude's suggestion):** Claude suggested letting reps write their own tags. I said no: "the pricing could be price, quote, cost etc and other synonyms and when manager asks for pricing notes, it can miss others". Claude picked the five tags: pricing, delivery, orders, payment and complaint.
- **A rep can ask for a new tag (my decision):** a manager reviews it before it joins the list. For now the request waits in a list, and an approved tag is added in `src/tags.ts`. Approving it in the app needs roles (step 04), and a real alert needs events (step 15).
- **Simple codes (my decision):** I asked for codes a rep can recognise, "like for lahore traders LT00657". The letters come from the company or the customer. The digits are random, because KV can't count safely when two reps save at the same moment.
- **Most urgent first (my decision):** the summary has three groups: Urgent, This week and Can wait.
- **The order inside Urgent:** Claude first suggested complaints first. I said "complaints is something we can escalate and nearest deadline can make us lose a potential customer". So it is now: due today, then complaints marked "Escalate today", then due tomorrow. One limit is that a note can't say how serious a complaint is.

## Why MCP prompts are rarely used today, and what skills change

`summarize_notes` is a prompt: a ready-written request that a manager picks. The server sends the request, and the AI writes the summary. Prompts are still in the MCP spec, but few servers use them, for three reasons:

- A person has to know the prompt exists and pick it. If the manager just types "what's urgent this week?", nothing happens with the prompt.
- Every AI app shows prompts in its own way, and some don't show them at all.
- A prompt is only a message. It can't bring extra files, such as examples or a checklist.

Step 10 serves the same kind of know-how as a **skill**:

| | Prompt | Skill served over MCP |
| --- | --- | --- |
| Who picks it | A person, from a menu | The AI, when the task fits the skill's description |
| When it loads | When the person picks it | The short description comes first, and the full steps load only when needed |
| Why it travels better | It needs a menu in each AI app | The user just asks in their own words, in any app that supports skills |

Support for skills over MCP is still rolling out too, so the tools stay as the way that works everywhere.

## Tool, resource or prompt?

The question to ask is "who decides to use it?" The AI decides on tools, the person or the app picks resources, and the person picks prompts.

| Feature | What it is | Why |
| --- | --- | --- |
| `create_note`, `delete_note` | Tools | They change something, and the AI calls them after the user asks. Reading a resource must never change anything |
| `list_notes` | Tool | The AI chooses the search words or the tag at that moment |
| `get_note` and `note://{id}` | Tool and resource | The same note by two doors. The AI opens the tool, and a rep attaches the resource |
| `request_tag` | Tool | It saves a request, so it changes something |
| `list_tags` and `stockroom://tag-requests` | Tool and resource | The AI can look up the tags, and a manager can open or attach the waiting list |
| `summarize_notes` | Prompt | A manager picks a ready-written request from a menu |

**Should anything move?**

- Nothing needs to move now. The two pairs look like repeats, but some AI apps don't show resources, so the tools are the way that always works.
- `summarize_notes` should become a skill in step 10, so a manager can ask in their own words instead of finding a menu.
- Approving a requested tag should become a tool for managers only, once step 04 adds sign-in and roles.

## What I tested (26 and 27 December 2026)

| Check | Result |
| --- | --- |
| `npm test` on my computer | 58 of 58 passed with the final code, 27 December (`npm-test.png`) |
| The bell, with two curl commands on my computer | The listening window showed `acknowledged`, then `list_changed` when I saved a note |
| Three notes in Claude | "Quote" got the tag pricing, damaged bags got complaint, and free samples got no tag. Claude offered to request a new one |
| The same three notes in ChatGPT | The same main tags, plus orders and delivery. No tag for samples, but it didn't offer to request one |
| MCP Inspector, live server | Ali's note opened as a resource, the prompt was listed with its tag box, and **Get Prompt** returned the full written request (`inspector-1-note-as-resource.png`, `inspector-2-prompt.png`, `inspector-3-prompt-messages.png`) |

**How the apps show resources and prompts today.** Claude's connector page listed my six tools, but no resources or prompts (`claude-4-details-show-only-tools.png`). OpenAI's [help page on custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) mentions only tools. In ChatGPT's **+** menu I saw the connector's name, `learn-MCP-step-03`, but no notes and no prompt (`chatgpt-4-menu-names-only.png`). I used the Inspector to see them, and pasted the prompt's text into both apps by hand. This is why the tools have to stay.

**The same question, with and without our rules:**

| | What I sent | What came back |
| --- | --- | --- |
| Before | Only the prompt's description, by mistake | Claude said "the urgency order is my own judgment" (`claude-5-summary-from-description-only.png`) |
| After | The full written request | Both apps used our groups and gave a reason for each customer (`claude.png`, `chatgpt.png`) |

Both apps worked out that "by tomorrow", in a note saved on the 26th, means the 27th. ChatGPT still made two small slips: it called the 27th "tomorrow" when it was already today, and it showed an empty "This week" heading. A prompt guides the AI, but can't force it. The screenshots were taken before I chose the order inside Urgent.

## Problems and fixes

- **"Tomorrow" goes out of date.** Claude noticed that a note saying "by tomorrow" has no date. The prompt now counts such words from the day the note was saved.
- **My Cloudflare sign-in had expired.** `npx cf auth login` fixed it.
- **"Not Found" at the front page is normal.** The server only answers at `/mcp`.
- **The bell reaches only apps that are listening at that moment**, and only on the same copy of the server. That's fine here, because the notes are safe in KV and an app sees them the next time it asks.

## What I got wrong, and now know

- I thought the safety annotation had stopped the delete in step 02. It was the code.
- I called the AI's search a resource, because it only reads. The question is who decides, so it's a tool.
- I thought the AI attaches a note to the chat. The rep or the app does.

## Reflection

- What I learned: Who decides which part of the job: what a tool, a resource or the code is for. I also learned:
  - The signs guide, like the stickers we used, but the code is what actually restricts the action. The AI can't read the code, only the tools and their descriptions.
  - Where the server actually runs, and how it works.
  - What a prompt is, and how to connect it to a specific action. For example, "Summarize my notes" sends a written request (the prompt) to get the summary.
  - Claude and ChatGPT can give different answers, depending on the model.
- What was hard, and how I got past it: Understanding how to use and connect a custom MCP server, and the errors with Cloudflare. I read, practised and discussed it in depth with AI, and got it done.
- What I will learn next on my own: Authentication, and how I can use it in my professional daily job.
