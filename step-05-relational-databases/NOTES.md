Live server: https://learn-mcp-step-05.sadafshafique.workers.dev/mcp

# Step 05 notes: Relational databases with Neon

Route: FDE Hackathon
Hours: at home about 2 · total about 2

## What I built and how to run it

Until step 04, the server kept notes. Now it answers questions about a company's sales. The data came as one big spreadsheet that repeats everything: 266 rows for 119 orders. I split it into clean tables in a Neon Postgres database, and Claude and ChatGPT ask the database through my server.

The people, companies and sign-in are still in D1. The sales are in Neon.

| Tool | What it does | Who may use it |
| --- | --- | --- |
| `describe_schema` | Explains the tables, their links and their rules | Everybody in the company |
| `answer_business_question` | Answers one of ten ready-made sales questions | Everybody in the company |
| `compare_designs` | Asks the old spreadsheet and the new tables the same question, and shows where they differ | Everybody in the company |
| `list_company_members` | Shows who works in the company (from step 04) | Admin only |

All four only read. The notes, the tags and the tags manager role stay in step 04, because this server has no notes to manage.

Run these from `step-05-relational-databases/`:

| Job | Command |
| --- | --- |
| Install the packages (first time only) | `npm ci` |
| Look for mistakes with TypeScript | `npm run typecheck` |
| Run the tests (they start their own small Postgres) | `npm test` |
| Create the sign-in database (first time only) | `npx cf d1 create --name learn-mcp-step-05-auth`, put its ID in `cloudflare.config.ts`, then `npx cf d1 migrations apply <database-id> --local`, and the same without `--local` |
| Set up the keys | Copy `.dev.vars.example` to `.dev.vars`, then add a random key and the address of the Neon branch `dev` |
| Create the sales tables on `dev` | `npm run db:migrate` |
| Create the sales tables on the live branch | Put the same two keys in `.dev.vars.production` (Git ignores it), with the address of the branch `Step-05`, then `npm run db:migrate:live` |
| Put it online the first time | `npm run deploy -- --secrets-file .dev.vars.production` |
| Copy the practice sales into my company | `npm run db:seed:live -- <company id>`, then delete `.dev.vars.production` |
| Put it online after that | `npm run deploy`. Cloudflare keeps the keys |

In Neon, the branch `Step-05` belongs to the live server, and `dev` is a copy for trying things. Every migration ran on `dev` first.

## What was wrong with the spreadsheet

| Problem | What I saw |
| --- | --- |
| **Changing** a fact that is written many times | Lahore Traders moved to Faisalabad, and somebody had to type the new city by hand. "the customer city column also shows lahore in some rows" |
| **Adding** a fact that has no place of its own | A new product, Saffron, can't be added before somebody buys it: "order no is missing" (`neon-insert-problem.png`) |
| **Deleting** one thing and losing another | Quetta Dry Fruits has one order. If it is cancelled, "we also miss the customer email if we delete it" |

## From the spreadsheet to clean tables

### First normal form: one fact in each cell

- **Rule:** a cell holds one value, and every row can be found by its key.
- **What broke it:** `product_name`, `category`, `unit_price` and `quantity`. In 7 rows they hold several values. On order SO-1045, for example, one cell says "Cooking Oil 5L; Turmeric 500g", with the prices "2750; 450" and the quantities "2; 3".
- **The fix** (`0002_first_normal_form.sql`): one row for each product on an order, so 266 rows became 276. The key is the order number and the product.
- **How I got there:** my first idea was a separate column for item and quantity. But an order can have two products or ten, so the answer is **more rows, not more columns**. A receipt helped me: one order number at the top, and all the products listed under it.

### Second normal form: a fact depends on the whole key

- **Rule:** when a key has two parts (order and product), every other column must need both.
- **What broke it:** `order_date`, `customer_name`, `customer_email` and `customer_city` need only the order. `category` and the list price need only the product.
- **The fix** (`0003_second_normal_form.sql`): one table for orders, one for products, and one for the lines that join them.
- **In my words:** the quantity stays on the line, because "the order can have multiple products so to tell quantity, we need to know which products' quantity the person is asking".
- **My idea along the way** was a place where "when we give an order number, it fetches the products details, quantity and customer details and date". That is what a `JOIN` does with these tables.

### Third normal form: a fact depends on nothing but the key

- **Rule:** no column may depend on another column that isn't the key.
- **What broke it:** the customer's name and city sat on every order, but they depend on the customer, and only through the customer on the order.
- **The fix** (`0004_third_normal_form.sql`): `customers` and `categories` get their own tables, and an order only points at its customer.
- **In my words:** if a customer gets a new email address, I change one row in `customers`, and in `orders` "change nothing because the customer id will take to the customer table and it will have new email". In the spreadsheet, every order has to change, and if some are missed, "communication [is] lost and customers [get] ghosted".

### One step further: a city has a date (my change)

After the third form, each customer had one city. I looked at the result and didn't accept it, because all the old orders of Lahore Traders had moved to Faisalabad too:

> "it will make the database messy. what if I want the total number of orders from lahore traders when they were still in lahore? the full city name change is not right"

So the city now depends on the customer **and** the date, in a table called `customer_cities` (`0005_city_history.sql`). A move adds one row and changes nothing old. The date of the order decides which city it counts for. Lahore Traders has 10 orders for Lahore and 8 for Faisalabad (`neon-city-history.png`).

The spreadsheet says 11 and 7. The difference is the order of 15 September, two weeks after the move, where somebody typed the old city again.

## The tables now

```mermaid
erDiagram
    customers ||--o{ customer_cities : "has been in"
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "is sold on"
    categories ||--o{ products : groups

    customers {
        text org_id PK
        int customer_id PK
        text name
        text email "once in each company"
    }
    customer_cities {
        text org_id PK, FK
        int customer_id PK, FK
        date valid_from PK "first day in this city"
        text city
    }
    categories {
        text org_id PK
        int category_id PK
        text name "once in each company"
    }
    products {
        text org_id PK, FK
        int product_id PK
        int category_id FK
        text name "once in each company"
        numeric list_price "today's price"
    }
    orders {
        text org_id PK, FK
        int order_id PK
        text order_no "once in each company"
        int customer_id FK
        date order_date
    }
    order_items {
        text org_id PK, FK
        int order_id PK, FK
        int product_id PK, FK
        int quantity "above zero"
        numeric unit_price "price on the day of the sale"
    }
```

The old spreadsheet is still there, in `staging.flat_sales`, only so that `compare_designs` can compare the two.

## My decisions

- **Ready-made questions, not free SQL (my choice):** Claude could have written its own database queries. I chose "ready made questions for now because claude making it's own questions is something we might not control or gets too much for this step". The model picks one of ten questions and the dates. The SQL is ours.
- **Keep the history of a city (my change):** see above.
- **One copy on purpose, the price:** `products.list_price` is today's price, and `order_items.unit_price` is what the customer paid that day. Prices went up on 1 July. Without the copy, "the whole business calculations of expense, profit, loss etc will go wrong". If old orders used the new price, the "january sale total will be higher than the actual sale. all these details must be based on every order and date".
- **`pg` as the database driver:** Neon recommends it together with Hyperdrive, which step 06 adds, so this code can stay.
- **Our own small migration runner:** numbered SQL files, each run once and in order, on `dev` first and then on the live branch.
- **Tests use a real Postgres:** they start one for the run and throw it away, because a pretend database can't notice a wrong SQL statement.

## How one company's data stays away from another's

All companies share the same tables. My words for how the server knows which rows to fetch: it "looked at the badges of user and company name", and letting people type the name would be "dangerous because anyone can type any company's name to steal data".

1. The company comes from the badge, sealed at sign-in. No tool has a box for a company.
2. Every row carries its company (`org_id`), and it is the first part of every key.
3. Links between tables include the company, so an order can't point at another company's customer. Postgres itself refuses it.
4. Every question goes through one function (`src/db.ts`) that puts the caller's company in first. It also checks our SQL and refuses it if any sales table isn't tied to a company. That check reads the text of the SQL, so it catches our mistakes, but it isn't a guarantee. The guarantee comes in step 06.
5. The connection is opened for reading only, and a question that takes more than 5 seconds is stopped.

The tests that prove it are in `test/sales.test.ts` ("answers ... for the company, and nothing from another", for all ten questions, and "Postgres refuses an order for another company's customer"), `test/db.test.ts` ("won't ask when a joined table isn't tied to a company" and "finds a company for every table in every SQL our tools send") and `test/pages.test.ts` ("doesn't let another company's admin change or remove a person, whatever company the form names").

## What I tested (31 December 2026)

| Check | Result |
| --- | --- |
| `npm test` on my computer | 90 of 90 passed (`npm-test.png`) |
| The migrations on a fresh Neon branch | All five ran on `dev`, and then on the live branch. A second run had nothing to do |
| Nothing lost on the way | The spreadsheet and the tables have the same 119 orders and the same total, PKR 3,203,850 |
| Without signing in | Refused, 401 |
| Claude explains my schema | Six tables, their links and the design choices, all right (`claude-1-schema.png`) |
| Claude: my five best customers | Right (`claude-2-best-customers.png`) |
| Claude: money by city, and who moved | Right, with Lahore Traders split into 10 and 8 (`claude-3-cities.png`) |
| Claude: why the spreadsheet had two cities for one customer | It found the move and the wrong order of 15 September (`claude.png`) |
| ChatGPT explains the schema and ranks the categories | Right (`chatgpt.png`) |
| Bilal, the admin of **another company**, asks for the best customers | Nothing came back, although my orders are in the same tables (`chatgpt-2-bilal-sees-nothing.png`) |
| The only admin of a company tries to become a member | Refused, so a company always has an admin (`team-last-admin.png`) |

The sales figures were checked against a separate sum of the spreadsheet's rows that doesn't use the server.

**Known limits:** the server connects straight to Neon with the owner's login, and only our own code adds the company filter. In step 06, Hyperdrive looks after the connections, and the database itself checks the company with row-level security. The first day in a new city is the day of the first order from there, because the spreadsheet doesn't say when the move was. The import also trusts each city once: from the spreadsheet alone, nobody can tell a customer who came back to Lahore from a clerk who typed Lahore by mistake (the order of 15 September). The table itself can hold a return, as one more row, and a test proves it. A wrong date in `customer_cities` can still be typed, but then one row has to be corrected, not many. As in step 04, the server doesn't check that an email address is really yours.

## Problems and fixes

- **Ten tests failed at first on my computer.** An old test file for tags was left over from step 04, although the tags were gone. Deleting it fixed them.
- **Six security warnings from `npm audit`,** all in tools used only while building. One line in `package.json` now asks for the repaired version of `ws`, and the audit is at 0. `npm audit fix --force` could have replaced other packages, so we didn't use it.
- **The log said that the connection had dropped, when we had closed it ourselves.** That happened only on Windows. The server now ignores a close that it asked for.
- **ChatGPT's review found two weak spots (9.0/10 before the fixes).** First, my check for the company only looked for one filter somewhere in the SQL. Now every sales table must have its own. Second, a customer who moves away and comes back was shown as one long stay. Now each stay has its own row. I didn't change the import as it suggested, because it would have brought the typing mistake of 15 September back: 11 orders for Lahore and 7 for Faisalabad again.
- **Chrome couldn't open the live page** (`ERR_QUIC_PROTOCOL_ERROR`), although the server was fine. The problem was between my browser and the internet.
- **ChatGPT connected the second time without asking who I was,** because my browser was still signed in. "Use another account" on the team page signs out first.

## Practice

Practice: not done yet (not graded)

## Reflection

- What I learned: How tables are connected, how to apply the three rules (the normal forms), how to make a database, what Neon is, and how a business can get answers from its sales data. The biggest things for me:
  - A single spreadsheet is dangerous, because the same data is repeated on many rows. Editing or deleting one thing can end up in huge damage to the data.
  - The three rules: one value in a cell, columns that need the whole key, and every fact with its owner.
  - How the tables connect, like the email of a customer.
  - When a copy is right, because it must stay as it was on the day, like the prices of products.
  - How the history of orders can matter in calculations in the long run.
  - I put a limit on the AI writing its own database queries, to avoid something unpredictable, and I checked the MCP server with Claude and ChatGPT.
- What was hard, and how I got past it: Neon and the three rules. Neon was explained to me, and the rules became clear after practising with several quiz questions.
- What I will learn next on my own: I want to expand it into several roles and several functions based on the design, and make it efficient for a real business.
