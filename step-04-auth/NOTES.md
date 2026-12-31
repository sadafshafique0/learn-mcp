Live server: https://learn-mcp-step-04.sadafshafique.workers.dev/mcp

# Step 04 notes: Adding authorization with Better Auth and D1

Route: FDE Hackathon
Hours: at home about 3 · total about 3
Defence video: https://www.loom.com/share/2350748486e840578d8ebe3ef12dd239 (4:16)
The test behind the video's part on keeping companies apart: `test/auth.test.ts`, "keeps a note private from a colleague and from another company"

## What I built and how to run it

Until step 03, anyone with the address could read every note. Now a person has to sign in first, and the server knows who is asking, which company they chose and what their role is.

I think of it as an office building. Stockroom is the building. Each customer company has its own floor.

| In the building | In the server |
| --- | --- |
| Front desk | The sign-in pages (Better Auth, with people and companies in a D1 database) |
| Badge | The token that Claude or ChatGPT sends with every request. It lasts 10 minutes |
| Floor | The company, chosen when connecting |
| Rooms | What a role may do |

**The roles:**

| Role | Own notes | Ask for a tag | Approve or refuse a tag | See the member list, invite, change roles, remove |
| --- | --- | --- | --- | --- |
| Company admin | Yes | Yes | Yes | Yes |
| Tags manager | Yes | Yes | Yes | No |
| Member | Yes | Yes | No | No |

There are two new tools, `list_company_members` and `decide_tag_request`, and a web page at `/team` where an admin manages people.

Run these from `step-04-auth/`:

| Job | Command |
| --- | --- |
| Install the packages (first time only) | `npm ci` |
| Look for mistakes with TypeScript | `npm run typecheck` |
| Run the tests | `npm test` |
| Create the notebook and the sign-in database (first time only) | `npx cf kv namespaces create --title learn-mcp-step-04-notes` and `npx cf d1 create --name learn-mcp-step-04-auth`, then put both IDs in `cloudflare.config.ts` |
| Create the tables, on my computer and then online | `npx cf d1 migrations apply <database-id> --local`, then the same without `--local` |
| Run the server on my computer | Copy `.dev.vars.example` to `.dev.vars`, put a random key of 32 or more characters in it, then `npm run dev` |
| Put it online the first time | Put `BETTER_AUTH_SECRET=<a random key>` in `.dev.vars.production` (Git ignores it), run `npm run deploy -- --secrets-file .dev.vars.production`, then delete the file |
| Put it online after that | `npm run deploy`. Cloudflare keeps the key |

## My decisions

- **Check first, then show (my rule):** if Bilal types "show me Sana's notes", the server "should check the authentication and access of bilal before giving him any access to sana's notes". What someone types never counts. Only the badge does.
- **Joining a company never makes you its admin (my change):** Claude's first plan had only admin and member, and a new account is the admin of its own personal company. I said: "if i create a mcp for my client and make first new account to test it, it makes me admin. that is not the right case. there should be several access options". So people now join a client's company by invitation, with the role that its admin picks.
- **The admin gives out the roles (my design):** "company admin should be the person with every access and it should be able to give custom access to others".
- **A tags manager is not a notes manager (my design):** Claude had mixed the two jobs into one role. I separated them: the "tag manager is who see if we need any new tag approved or rejected". This finishes my idea from step 03, where a requested tag could only wait.
- **Planned for step 06:** a notes manager "can be the person who sees priority list and can assign any notes to a member to address". And the admin "should be able to see everything from her team". Step 04's rule is that each person sees only their own notes, and step 06's database can enforce the wider access safely.
- **For a real client:** every new account gets its own small company, because the step asks for it. I found that confusing when Bilal showed up as an "admin", so for a real client I'd switch it off for invited staff.

## How one company's data stays away from another's

1. The person picks a company when they connect. The choice is sealed inside the badge.
2. On every request the server checks the badge, then looks up the person's role in that company in the database (`src/caller.ts`).
3. Every key in the notebook starts with the company and the person: `org:<company>:user:<person>:note:<code>` (`src/notes.ts`). The server only ever looks under the caller's own prefix.
4. No tool has a box for a company or a person, so the AI can't ask for somebody else's. A test checks this for all eight tools.

The role is **not** on the badge. If it were, someone who lost a role could keep using it until the badge ran out.

The tests that prove it are in `test/auth.test.ts`: "keeps a note private from a colleague and from another company", "never takes a company or a person as a tool's input" and "counts a new role, and a removal, on the very next request".

## What I tested (27 December 2026)

I was the admin in Claude. In ChatGPT I signed in as Bilal, a made-up colleague.

| Check | Result |
| --- | --- |
| `npm test` on my computer | 105 of 105 passed with the final code (`npm-test.png`) |
| Signing in | The Allow page names the company and says what the app may do (`claude-1-allow-page.png`, `chatgpt-5-allow-as-tags-manager.png`) |
| My own notes in Claude | Only Ali's note, although Bilal had one too (`claude.png`) |
| Bilal's own notes in ChatGPT | Only Bilal's own (`chatgpt.png`, `chatgpt-11-own-notes.png`) |
| Bilal, from **another company**, opens my note by its exact code | "There is no record" (`chatgpt-2-other-company-cannot-open.png`) |
| Bilal, now a colleague **in my company**, tries the same | "There is no record" (`chatgpt-7-colleague-cannot-open.png`) |
| Bilal asks for the member list as tags manager | Refused, 403 (`chatgpt-8-members-refused-403.png`) |
| I ask for a tag in Claude, and Bilal approves it in ChatGPT | Approved (`claude-5-tag-requested.png`, `chatgpt-9-tags-manager-approves.png`) |
| I change Bilal to member, and Bilal tries to approve another tag with the same connection | Refused, 403, at once (`chatgpt-12-demoted-refused-403.png`) |
| I remove Bilal from the company | ChatGPT has to sign in again (`chatgpt-13-removed-must-reconnect.png`) |

**401 and 403:** 401 means "I don't know who you are", like the front desk. 403 means "I know who you are, but you may not enter this room". I mixed them up in the quiz, and this is how I remember it now: after Bilal was removed, it was "401 because bilal is stranger now". When Bilal was still a member and tried to approve a tag, it was 403.

**How Claude and ChatGPT introduce themselves:** both used the newer way, a Client ID Metadata Document. The app's ID is a web address where the server can read the app's description: `https://claude.ai/oauth/mcp-oauth-client-metadata` and `https://chatgpt.com/oauth/client.json` (`apps-that-connected.png`). The older way, Dynamic Client Registration, is kept only as a fallback, and neither app needed it.

## Security review

| Area | What was checked | Result |
| --- | --- | --- |
| Badges (tokens) | A changed or unsigned badge, one sent in the web address, and a request for a badge for another server | All refused |
| Return addresses | An address the app didn't register, or a dangerous one such as `javascript:` | Refused. The Allow page also shows where you go back to |
| Other websites | A form or a request sent from another website | Refused, 403 |
| Secret key | Missing or too short | The server refuses to start signing people in. The key is only in Cloudflare and in `.dev.vars`, never in Git |
| Opening an app's description | Only `claude.ai` and `chatgpt.com`. Redirects (301, 302, 303, 307, 308) are refused, and 304 is let through | A test for each |
| Password guessing | Several wrong tries in a row | Slowed down |
| The last admin | Tries to leave or change their own role | Refused, so a company always has an admin |

**One problem found and fixed:** the site also answered on plain `http://`, where someone on the same Wi-Fi could read a password. Now it sends people to `https://` and refuses anything posted over http.

**Known limits:** the server doesn't check that an email address is really yours, because it can't send mail yet. An invitation link should therefore go to the right person privately. The notes of someone who leaves stay in the notebook, but nobody can open them until step 06 gives the admin that right. The code for deleting a note only makes the AI stop and show the note first. It isn't a secret, and it can't prove that a person said yes. It works only on the signed-in person's own notes, and step 16 adds a real confirmation (found by ChatGPT's review).

## Problems and fixes

- **The key needed the server, and the server needed the key.** `cf workers secrets update` said "This Worker does not exist", because the first deploy hadn't worked. Sending the key together with the deploy fixed it.
- **A tag that was approved was refused.** Bilal approved `samples`, but ChatGPT saved the next note without it (`chatgpt-10-new-tag-refused-before-fix.png`). The list of tags was printed inside the tool's form, and ChatGPT seems to have kept an old copy. Now the form takes any word and the server checks it against the live list (`chatgpt.png` shows it working).
- **I connected Bilal to the wrong company.** Two similar names were easy to mix up, so the page now shows the role beside each company (`chatgpt-4-choose-company.png`).
- **ChatGPT answered from its own memory.** For "Who works in my company?" it listed people from my old chats, without using our tool. Always check that the tool was really used.
- **ChatGPT couldn't reconnect.** After a disconnect it asked for fewer permissions and failed. Deleting the connector and adding it again worked.
- **A new note was missing from the list for a moment.** The notebook (KV) can take up to a minute. Opening the note by its code worked straight away.
- **A real browser found what the tests missed:** our own sign-in forms were refused at first, because of a privacy setting on our pages.

## Practice

Practice: not done yet (not graded)

## Reflection

- What I learned: How OAuth works, how to grant roles, how to deploy and test, how to connect an MCP server with OAuth, and how companies and the logins of their different members work. I also learned:
  - The server reads who a person is from their badge, and each person has a role in a specific company.
  - Access has to be designed. A tester shouldn't become the company's admin, but the boss should be, and different custom access should be based on a person's job in the company.
  - Test it like an attacker, by trying to open a different person's notes.
  - AI can give you information from its memory instead of from the tool.
  - It's important to keep https.
  - Who decides which part: the person, the app or the AI.
- What was hard, and how I got past it: Understanding the errors, the company level and the OAuth setup. We discussed it, read about it and dealt with it.
- What I will learn next on my own: There is a lot: adding more rules, restricting access based on the notes, making more kinds of access, and customizing it for a specific business, keeping all the needs of a real business in mind.
