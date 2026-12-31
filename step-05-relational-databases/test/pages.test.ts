import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { authOptions } from "../src/auth.ts";
import { fetchClientMetadata, isAllowedClientUrl } from "../src/client-metadata.ts";
import { Browser, goesTo, newPerson, Person, registerApp, send, startSignIn } from "./people.ts";

afterEach(() => vi.restoreAllMocks());

it("gives a new person a company of their own, once, as its admin", async () => {
	const person = await newPerson("Sana");
	await person.signIn();
	const { results } = await env.AUTH_DB.prepare(
		"SELECT o.name, m.role FROM member m JOIN organization o ON o.id = m.organizationId WHERE m.userId = ?",
	)
		.bind(await person.id())
		.all();
	expect(results).toEqual([{ name: "Sana's company", role: "admin" }]);
});

it("lets a new person create an account in the middle of connecting an app", async () => {
	const person = new Person("Ali");
	const { path } = await startSignIn(await registerApp());
	const signIn = goesTo(await person.browser.open(path));
	expect(signIn.pathname).toBe("/sign-in");
	const page = await (await person.browser.open(signIn.href)).text();
	const link = page.match(/href="([^"]+new=1)"/)?.[1]?.replaceAll("&amp;", "&") ?? "";
	expect(goesTo(await person.createAccount(link)).pathname).toBe("/consent");
});

it("refuses a wrong password and a short new one", async () => {
	const person = await newPerson("Bilal");
	const wrong = await person.signIn("/sign-in", "not the right password");
	expect(wrong.status).toBe(400);
	expect(wrong.headers.getSetCookie()).toEqual([]);
	const short = await new Browser().open("/sign-in?new=1", { name: "A", email: "a@example.com", password: "short" });
	expect(short.status).toBe(400);
});

it("slows down someone who keeps guessing passwords", async () => {
	const person = await newPerson("Omar");
	const statuses: string[] = [];
	for (let i = 0; i < 6; i++) statuses.push(await (await person.signIn("/sign-in", `wrong guess ${i}`)).text());
	expect(statuses.at(-1)).toContain("Too many tries");
});

it("refuses an invitation that was made for somebody else", async () => {
	const boss = await newPerson("Nida");
	const link = await boss.invite(new Person("Invited"), "admin");
	const stranger = await newPerson("Stranger");
	expect((await stranger.browser.open(link, {})).status).toBe(403);
	expect(await (await stranger.browser.open("/team")).text()).not.toContain("Nida's company");
});

it("lets only a company's admin invite people", async () => {
	const boss = await newPerson("Hira");
	const outsider = await newPerson("Zara");
	const form = { company: await boss.ownCompany(), email: "x@example.com", role: "admin", do: "invite" };
	expect(await (await outsider.browser.open("/team", form)).text()).not.toContain("/invite?id=");

	const member = await newPerson("Ali");
	await member.browser.open(await boss.invite(member, "member"), {});
	expect(await (await member.browser.open("/team", form)).text()).not.toContain("/invite?id=");
});

it("lets an admin change roles and remove people, and nobody else", async () => {
	const boss = await newPerson("Sana");
	const ali = await newPerson("Ali");
	await ali.browser.open(await boss.invite(ali, "member"), {});
	const company = await boss.ownCompany();
	const find = env.AUTH_DB.prepare("SELECT id, role FROM member WHERE organizationId = ? AND userId = ?");
	const memberOf = async (p: Person) =>
		find.bind(company, await p.id()).first<{ id: string; role: string }>();
	const aliRow = await memberOf(ali);
	const bossRow = await memberOf(boss);
	const change = (by: Person, member: string | undefined, role: string, act = "role") =>
		by.browser.open("/team", { company, member: member ?? "", role, do: act });

	// Ali tries to make himself the admin, and to remove the boss.
	await change(ali, aliRow?.id, "admin");
	await change(ali, bossRow?.id, "", "remove");
	expect(await memberOf(ali)).toMatchObject({ role: "member" });
	expect(await memberOf(boss)).toMatchObject({ role: "admin" });

	await change(boss, aliRow?.id, "member");
	expect(await memberOf(ali)).toMatchObject({ role: "member" });
	// A company must keep an admin, or nobody could ever invite people again.
	await change(boss, bossRow?.id, "member");
	expect(await memberOf(boss)).toMatchObject({ role: "admin" });

	await change(boss, aliRow?.id, "", "remove");
	expect(await memberOf(ali)).toBeNull();
});

it("doesn't let another company's admin change or remove a person, whatever company the form names", async () => {
	const boss = await newPerson("Sana");
	const ali = await newPerson("Ali");
	await ali.browser.open(await boss.invite(ali, "member"), {});
	const company = await boss.ownCompany();
	const find = env.AUTH_DB.prepare("SELECT id, role FROM member WHERE organizationId = ? AND userId = ?").bind(company, await ali.id());
	const before = await find.first<{ id: string; role: string }>();
	const omar = await newPerson("Omar");
	for (const named of [company, await omar.ownCompany()]) {
		for (const act of ["role", "remove"]) {
			await omar.browser.open("/team", { company: named, member: before?.id ?? "", role: "admin", do: act });
		}
	}
	expect(before).not.toBeNull();
	expect(await find.first()).toEqual(before);
});

it("refuses a form that another website sends", async () => {
	const person = await newPerson("Ayesha");
	const form = { company: await person.ownCompany(), email: "x@example.com", role: "admin", do: "invite" };
	expect((await person.browser.open("/team", form, "https://evil.example")).status).toBe(403);
});

it("shows an app's name as text, never as page code", async () => {
	const person = await newPerson("Sana");
	const { path } = await startSignIn(await registerApp("<script>alert(1)</script>"));
	const page = await person.browser.open(goesTo(await person.browser.open(path)).href);
	const shown = await page.text();
	expect(shown).not.toContain("<script>");
	expect(shown).toContain("&lt;script&gt;");
	expect(shown).toContain("claude.ai");
	// "no-referrer" would make a real browser hide where our forms come from.
	expect(page.headers.get("Referrer-Policy")).toBe("same-origin");
	expect(page.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
});

it("gives the app nothing when the person presses Don't allow", async () => {
	const person = await newPerson("Bilal");
	const { path } = await startSignIn(await registerApp());
	const consent = goesTo(await person.browser.open(path));
	const answer = await person.browser.open(consent.href, { company: await person.ownCompany(), answer: "deny" });
	expect(goesTo(answer).searchParams.get("error")).toBe("access_denied");
	expect(goesTo(answer).searchParams.get("code")).toBeNull();
});

it("never sends a person back to an address the app didn't register", async () => {
	const person = await newPerson("Omar");
	const { path } = await startSignIn(await registerApp());
	const changed = path.replace(encodeURIComponent("claude.ai"), "evil.example");
	const response = await person.browser.open(changed);
	expect(goesTo(response).hostname).not.toBe("evil.example");
});

it("ignores a next address that isn't one of our pages", async () => {
	const person = await newPerson("Nida");
	const response = await person.signIn(`/sign-in?next=${encodeURIComponent("https://evil.example")}`);
	expect(goesTo(response).pathname).toBe("/team");
});

it.each(["/api/auth/sign-up/email", "/api/auth/organization/list-members", "/api/auth/get-session", "/api/auth/token"])(
	"keeps %s closed to the outside",
	async (path) => {
		expect((await send(path)).status).toBe(404);
	},
);

it.each(["", "short"])("won't start with the key '%s'", (key) => {
	expect(() => authOptions({ ...env, BETTER_AUTH_SECRET: key })).toThrow("BETTER_AUTH_SECRET");
});

const document = "https://chatgpt.com/oauth/client.json";

it.each([
	["https://claude.ai/oauth/client", true],
	[document, true],
	["http://chatgpt.com/oauth/client.json", false],
	["https://chatgpt.com.evil.example/client.json", false],
	["https://evil.example/client.json", false],
	["https://127.0.0.1/client.json", false],
	["not an address", false],
])("knows which app addresses it may open: %s", (address, allowed) => {
	expect(isAllowedClientUrl(address)).toBe(allowed);
});

it.each([301, 302, 303, 307, 308])("refuses a %s redirect from an app's address", async (status) => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		new Response(null, { status, headers: { Location: "https://evil.example" } }),
	);
	await expect(fetchClientMetadata(document)).rejects.toThrow("another address");
});

it("lets 304 through, because it only means nothing has changed", async () => {
	const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 304 }));
	expect((await fetchClientMetadata(document, { headers: { "If-None-Match": '"1"' } })).status).toBe(304);
	expect(spy.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual" });
});

it("never opens an address that isn't on the list", async () => {
	const spy = vi.spyOn(globalThis, "fetch");
	await expect(fetchClientMetadata("https://evil.example/client.json")).rejects.toThrow("isn't allowed");
	expect(spy).not.toHaveBeenCalled();
});

// Found while testing in ChatGPT: the browser was signed in as the boss, and then changed to the colleague.
it("asks a person in two companies which one, also after changing accounts", async () => {
	const boss = await newPerson("Sana");
	const colleague = await newPerson("Bilal");
	const { browser } = boss;
	await colleague.browser.open(await boss.invite(colleague, "member"), {});

	const { path } = await startSignIn(await registerApp());
	const consent = goesTo(await browser.open(path));
	expect(consent.pathname).toBe("/consent");
	const signIn = goesTo(await browser.open(`/sign-out${consent.search}`, {}));
	expect(signIn.pathname).toBe("/sign-in");

	const next = goesTo(await colleague.signIn(signIn.href, undefined, browser));
	expect(next.pathname).toBe("/company");
	const choices = await (await browser.open(next.href)).text();
	expect(choices).toContain("Sana&#39;s company (your role: Member)");
	expect(choices).toContain("Bilal&#39;s company (your role: Company admin)");

	const allow = goesTo(await browser.open(next.href, { company: await boss.ownCompany() }));
	expect(allow.pathname).toBe("/consent");
	expect(await (await browser.open(allow.href)).text()).toContain("Sana&#39;s company");
});
