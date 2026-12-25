# Step 00 notes: Are You Ready? Readiness Check

Route: FDE Hackathon
Hours: at home about 2 · total about 2

## Tool versions

Checked on 2026-12-20 on Windows (PowerShell), in `C:\Users\HomePC\Documents\GitHub\learn-mcp`.

| Tool | Version |
| --- | --- |
| node | v24.24.0 (was v24.19.0, older than 24.22.1, so I installed the latest Node 24 LTS) |
| npm | 11.17.0 |
| git | 2.53.0.windows.2 |
| npx cf | 1.2.0 |

My clone's remotes: `origin` is my fork (sadafshafique0/learn-mcp), `upstream` is panaversity/learn-mcp.

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Yes (2026-12-25) | Forked and cloned in GitHub Desktop. In the Changes tab, I read the `NOTES.md` diff. It added my tool versions, results and explanations for all seven checks, my decisions, and my reflections. I committed it to `main` as `step-00: readiness check`, created the `step-00-done` tag in History, and clicked Push origin. I found both the commit and tag on my fork's GitHub page. In my words: a fork is my own copy of the bootcamp repo on GitHub, under my account. A clone is a copy of my fork that I download to my computer and work in. When I push, my commits go from the clone up to my fork. |
| 2. The terminal | Yes (2026-12-20) | In PowerShell I used `cd` to move into my clone and ran `node --version` (v24.19.0, older than 24.22.1, so I installed Node 24.24.0 from nodejs.org), `npm --version` (11.17.0) and `git --version` (2.53.0); `npx cf --version` printed 1.2.0. I set `$env:STOCKROOM_ENV = "dev"`, and `echo $env:STOCKROOM_ENV` printed `dev`. In a new PowerShell window, the same `echo` printed nothing. In my words: a variable set with `$env:` exists only in the terminal window where I set it, and only while that window is open. Other windows never see it, and closing the window deletes it. That's why secrets for my server go in `.dev.vars`, a file git ignores, instead of the code. |
| 3. Reading TypeScript | Yes, on the second try (2026-12-25) | **First try (20 Dec), the README's `checkStock`, with hints:** (1) `checkStock({ sku: "A-1", quantity: 2.5 }, url)` returns `{ ok: false, message: "sku and a positive whole quantity are required" }`, because 2.5 breaks `.int()` (it isn't a whole number), so `safeParse` fails before any request is sent. (2) `fetch` returns a promise; `await` waits for the real response before the next line uses `res.ok`. (3) A 404 returns `{ ok: false, message: "Stock service answered 404" }`, because `res.ok` is false outside 200 to 299. **Second try (25 Dec), a new function `signUp` with the same ideas:** on my own I said `age: 16` breaks `.min(18)`, so it returns the validation message, and that without `await` the code moves on before the answer arrives. For the 409 question I picked the right branch (`ok: false`) but kept the `${ }` in the message, so Claude showed me a demo and the full answer: `{ ok: false, message: "Sign-up service answered 409" }`. Then I got two new template-string questions right with no hints. |
| 4. HTTP, JSON and APIs | Yes, on the second try (2026-12-25) | I read 14.7 but found it too technical, so Claude explained it with a letter-to-a-shop example. **Request:** the *method* says what I want to do (GET asks for something, POST gives the server new information, like a sign-up form), the *URL* is the address, *headers* are notes on the envelope (`Authorization: Bearer <key>` is my membership card, the credential that shows who I am), and the *body* is the data I send. My `curl.exe -i https://api.github.com/repos/panaversity/learn-mcp` was a GET to that URL, with no body. **Response:** the *status code* was `200` (OK), the `content-type` *header* was `application/json`, and the *body* was JSON, where I found `"default_branch": "main"`. A repo that doesn't exist gives `404`; I first guessed 400 but knew it was a 4xx because I asked wrong. 2xx means it worked, 4xx means I asked wrong, 5xx means the server failed. |
| 5. SQL basics | Yes, on the second try (2026-12-25) | Read 19.2 and 19.3, then went through the query piece by piece with Claude. `JOIN orders o ON o.customer_id = c.id` puts each order next to the customer whose `id` matches its `customer_id`: orders 10 and 11 go with Karachi Foods (id 1), and order 12 goes with Lahore Traders (id 2). Answer: one row, Karachi Foods 500; WHERE removes order 12 (50) before GROUP BY, so Lahore Traders doesn't appear. `orders.customer_id` is a foreign key to the primary key `customers.id`. I first misread `>` as "less than" |
| 6. Keeping secrets safe | Yes (2026-12-20, production part retaken 2026-12-25) | In `.gitignore` I found the lines that keep secrets out of git: `.dev.vars` and `.dev.vars.*`, with `!.dev.vars.example` as the exception, so the example file with placeholder values *is* committed. Locally, a Worker reads `NEON_URL` from `.dev.vars`. In production it reads a Cloudflare secret set with `cf workers secrets update NEON_URL` (I needed a hint to recall this). I run that command in my own PowerShell and paste the value at its prompt, because anything pasted into a chat is saved, so a key never goes into a chat, the code or a commit. If I push a real key to my public fork, the first thing I do is **rotate it** (make a new key and revoke the old one). Deleting the commit isn't enough, because the key may already have been copied. |
| 7. Working with Claude in a Claude project | Yes (2026-12-25) | My project has my local `learn-mcp` folder, my GitHub fork (added 2026-12-25) and instructions that say Claude must never commit or push. In my first thread, Claude explained the step and proposed a plan before changing anything. I **approved** folder access to my clone, **approved** one Remote Control session (it only ran the version commands), and **refused** Claude's request to add my fork to the project. I uploaded work-checker (self-test 38/38) and practice-questions (29/29), installed Anthropic's mcp-server-dev plugin, and started `/build-mcp-server` myself; it answered "a remote server over Streamable HTTP" without editing files. I asked Claude which permissions, folders and accounts it could use: its answer matched my Project settings (my folder and repo), except that this thread couldn't reach my fork because I added it after the thread started. In GitHub Desktop's History, the only new commit is mine. In my words: an instruction is what we write in the project instructions or a prompt, and an AI can sometimes act against it; a permission is a fixed boundary that the AI cannot cross. |

## My decisions

- I added my fork to the Claude project on 2026-12-25, but Claude still never commits or pushes: I commit, tag and push myself in GitHub Desktop.
- I parked checks 4 and 5 to come back to after reading 14.7, 19.2 and 19.3.

## Reflection

- What I learned: An `$env:` variable lives only in the terminal window where I set it, and closing the window deletes it, so secrets go in `.dev.vars` instead. `await` makes the program wait for the result of the previous order instead of moving on. In HTTP, GET asks for something and POST gives the server new info, 2xx means it worked, 4xx means I asked wrong, and the Bearer header is my membership card. In SQL, `WHERE` filters rows out before `GROUP BY` adds them up.
- What was hard, and how I got past it: TypeScript was hardest for me, and the book lessons felt too technical. What helped was breaking each test into tiny steps, seeing a small demo run, and everyday examples like a letter to a shop. Template strings (`${ }`) still took me two tries.
- What I will learn next on my own: Reread 14.8 (async and await) and practise template strings, then keep going at about an hour a day alongside Step 01.
