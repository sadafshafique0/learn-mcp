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
| 1. Git and GitHub | Fork and clone done in GitHub Desktop. The commit, the `step-00-done` tag and the push finish this check | In my words: a fork is my own copy of the bootcamp repo on GitHub, under my account. A clone is a copy of my fork that I download to my computer and work in. When I push, my commits go from the clone up to my fork |
| 2. The terminal | Yes | Nothing yet. Learned: a `$env:` variable lives only in that one terminal window (and the programs it starts), and closing the window deletes it |
| 3. Reading TypeScript | Yes, on the second try (2026-12-25), on a new function (`signUp`) with the same ideas | Read 13.x and 14.x lessons, then retook it with Claude: schema rule `.min(18)` fails so `safeParse` stops the function; `await` waits for the response before the next line; a 409 gives `{ ok: false, message: "Sign-up service answered 409" }`. Template strings (`${ }`) took me two tries |
| 4. HTTP, JSON and APIs | Yes, on the second try (2026-12-25) | Read 14.7 (found it too technical), then went through it with Claude using a letter-to-a-shop example. Ran `curl.exe -i`: status 200, content-type application/json, default_branch main; a missing repo gives 404; the Bearer header carries the key, like a membership card |
| 5. SQL basics | Yes, on the second try (2026-12-25) | Read 19.2 and 19.3, then went through the query piece by piece with Claude. Answer: one row, Karachi Foods 500; WHERE removes order 12 (50) before GROUP BY, so Lahore Traders doesn't appear. `orders.customer_id` is a foreign key to the primary key `customers.id`. I first misread `>` as "less than" |
| 6. Keeping secrets safe | Yes | Found the `.dev.vars` lines in `.gitignore`; a leaked key is rotated first |
| 7. Working with Claude in a Claude project | Yes. My local folder and (since 2026-12-25) my GitHub fork are in the project, with instructions never to commit or push | Uploaded work-checker (self-test 38/38) and practice-questions (29/29), installed the mcp-server-dev plugin, ran `/build-mcp-server` (answer: a remote server over Streamable HTTP) |

## My decisions

- I added my fork to the Claude project on 2026-12-25, but Claude still never commits or pushes: I commit, tag and push myself in GitHub Desktop.
- I parked checks 4 and 5 to come back to after reading 14.7, 19.2 and 19.3.

## Reflection

- What I learned: An `$env:` variable lives only in the terminal window where I set it, and closing the window deletes it, so secrets go in `.dev.vars` instead. `await` makes the program wait for the result of the previous order instead of moving on. In HTTP, GET asks for something and POST gives the server new info, 2xx means it worked, 4xx means I asked wrong, and the Bearer header is my membership card. In SQL, `WHERE` filters rows out before `GROUP BY` adds them up.
- What was hard, and how I got past it: TypeScript was hardest for me, and the book lessons felt too technical. What helped was breaking each test into tiny steps, seeing a small demo run, and everyday examples like a letter to a shop. Template strings (`${ }`) still took me two tries.
- What I will learn next on my own: Reread 14.8 (async and await) and practise template strings, then keep going at about an hour a day alongside Step 01.
