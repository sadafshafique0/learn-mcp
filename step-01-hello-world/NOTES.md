Live server: https://learn-mcp-step-01.sadafshafique.workers.dev/mcp

# Step 01 notes: Hello World, a minimal remote MCP server on Cloudflare

Route: FDE Hackathon
Hours: at home about 1.2 (1 hour 10 minutes) · total about 1.2

## What I built and how to run it

I built a custom MCP server that can be connected to ChatGPT, Claude or any other AI platform that allows custom connectors. It has two tools:

- `greet` greets a customer by name and welcomes them to Stockroom (the name of the shop).
- `get_time` tells the time in any timezone.

The same idea could suit shops that want to give customers a price or another specific set of details, and answer questions that have a fixed response.

**How it works, in my words:** A person asks ChatGPT for a greeting or the time. ChatGPT goes to the connector, the connector answers by its set rules, and ChatGPT takes that answer back to the person. It's like a customer who comes to the counter at Stockroom. The attendant takes the order, goes back to the warehouse, gets the order and returns to the customer.

Run these from `step-01-hello-world/`:

| Job | Command |
| --- | --- |
| Install the packages (first time only) | `npm install` |
| Look for mistakes with TypeScript | `npm run typecheck` |
| Run the tests | `npm test` |
| Run the server on my computer | `npm run dev`, then use `http://localhost:5173/mcp` |
| Try the tools without an AI, in a second window | `npx -y @modelcontextprotocol/inspector@2.20.0 --server-url http://localhost:5173/mcp --transport http` |
| Sign in to Cloudflare (first time only) | `npx cf auth login` |
| Put it online | `npm run deploy` |

This step has no sign-in and no secrets, so it needs no `.dev.vars` file. Anyone with the address can call the two tools, which is safe because they only say hello and tell the time.

## My decisions

- **The person's own location (my decision):** if someone asks for the time without naming a place, I wanted the answer to use their own location. The server can't see where they are, so the tool's description asks the AI to pass the person's timezone if it knows it. If it doesn't, the answer is in UTC and says so.
- **Places with no timezone name of their own (my decision):** there is no "Lahore" timezone, so I wanted it to find the timezone Lahore uses and tell the time from that. The AI does the finding, and our error message tells it what to send: `Asia/Karachi for Lahore`.
- **A new server for every request:** `createServer` is a factory, so each request gets its own `McpServer` and nothing is shared between two customers. Before we built it, I predicted that a shared one could answer one customer with another's name.
- **Removed from Cloudflare's starter (Claude's choice):** formatting and lint tools, a sample greeting and trace sampling, to keep the project small.

## What I tested (2026-12-25)

I tested it on my own laptop first, then in the browser on localhost with the MCP Inspector. Then I connected Cloudflare, put it online, and tested it in both ChatGPT and Claude.

| Check | Result |
| --- | --- |
| `npm run typecheck` on my computer | No errors |
| `npm test` on my computer | 5 of 5 passed, including 20 customers calling `greet` at once, each getting their own name |
| MCP Inspector, local server | `greet` with my name worked. `get_time` worked empty (UTC, with a note) and with `Asia/Karachi`; `lahore` gave the helpful error |
| Live server | Both tools listed, and both answered correctly from outside my computer |
| Claude | Called `greet` for Ali (`claude.png`) |
| ChatGPT, free plan | Called `get_time` and `greet` for Ahmad, and pasted the exact results (`chatgpt.png`) |

**Does the 20-customer test really catch the mistake?** Claude tried one shared `McpServer` in a throwaway copy. The first version of the test still passed, because the calls didn't overlap. After Claude changed the test so that they do, the shared server fails with status 500, because the MCP package refuses to connect one server twice. A test is only useful if it fails when the code is wrong.

## Problems and fixes

- **The live address didn't work at first** ("connection was reset"). My `workers.dev` name was new, and it started working a few minutes later without any change.
- **The browser says "Method not allowed" at `/mcp`.** That's normal. A browser sends GET, and the server takes POST.
- **Claude said the tools weren't loaded.** A new chat with the connector switched on fixed it.
- **ChatGPT couldn't find OAuth settings.** I changed Authentication to **No authentication**, because this server has no sign-in yet.
- **ChatGPT added "!" and 👋 to the greeting.** I think that's because no rule told it to stop at the exact text. When I asked for the exact text, it added nothing. I'll use this in step 02, because a changed price or stock count would mislead a customer.

## Reflection

- What I learned: I learned about Cloudflare, connecting with the server, setting fixed rules for how the MCP server responds, using logic to set those rules, and understanding the connectors in both AI apps.
- What was hard, and how I got past it: Code is hard for me, but after reading about it and discussing it, it was understandable.
- What I will learn next on my own: I will learn to understand code better, how MCP works, and custom servers. I also want to learn how to keep to an exact set of rules and true facts, so the AI doesn't add extra details of its own.
