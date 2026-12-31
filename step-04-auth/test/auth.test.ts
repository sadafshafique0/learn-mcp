import { env } from "cloudflare:workers";
import { beforeAll, expect, it } from "vitest";
import { callTool } from "./call-tool.ts";
import {
	ALL_SCOPES,
	askForToken,
	goesTo,
	newColleague,
	newPerson,
	type Person,
	registerApp,
	SITE,
	send,
	startSignIn,
} from "./people.ts";

const askMcp = (token?: string) =>
	send("/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			...(token && { Authorization: `Bearer ${token}` }),
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
	});

const saveNote = async (token: string, text: string) => {
	const reply = JSON.stringify(await callTool("create_note", { customer: "Ali", text }, token));
	return reply.match(/[A-Z]{2}\d{5}/)?.[0] ?? "";
};

const text = (reply: unknown) => JSON.stringify(reply);

// Sana runs one company, with Bilal and Nida in it. Omar runs another.
let sana: Person;
let sanaToken: string;
let bilal: { person: Person; token: string };
let nida: { person: Person; token: string };
let omarToken: string;

beforeAll(async () => {
	sana = await newPerson("Sana");
	sanaToken = (await sana.connect()).access_token;
	bilal = await newColleague(sana, "Bilal", "member");
	nida = await newColleague(sana, "Nida", "tags_manager");
	omarToken = (await (await newPerson("Omar")).connect()).access_token;
}, 30_000);

it("refuses a request with no token, and says where to sign in", async () => {
	const response = await askMcp();
	expect(response.status).toBe(401);
	const challenge = response.headers.get("WWW-Authenticate") ?? "";
	const metadataUrl = challenge.match(/resource_metadata="([^"]+)"/)?.[1] ?? "";
	expect(challenge).toContain(ALL_SCOPES);

	const metadata = await (await send(metadataUrl)).json<Record<string, string[]>>();
	expect(metadata).toMatchObject({
		resource: `${SITE}/mcp`,
		authorization_servers: [`${SITE}/api/auth`],
	});
	const server = await send("/.well-known/oauth-authorization-server/api/auth");
	// Claude introduces itself with a web address only when it sees both of these.
	expect(await server.json()).toMatchObject({
		client_id_metadata_document_supported: true,
		token_endpoint_auth_methods_supported: expect.arrayContaining(["none"]),
		code_challenge_methods_supported: ["S256"],
	});
});

it("refuses a token that was changed, even by one letter", async () => {
	const [head, body, seal] = sanaToken.split(".") as [string, string, string];
	const claims = JSON.parse(atob(body.replaceAll("-", "+").replaceAll("_", "/")));
	const forged = btoa(JSON.stringify({ ...claims, org: "another-company" })).replaceAll("=", "");
	expect((await askMcp(`${head}.${forged}.${seal}`)).status).toBe(401);
	expect((await askMcp("not-a-token")).status).toBe(401);
	expect((await askMcp(sanaToken)).status).toBe(200);
});

it("refuses to make a token for any other server", async () => {
	const { path } = await startSignIn(await registerApp());
	const elsewhere = path.replace(encodeURIComponent(`${SITE}/mcp`), encodeURIComponent("https://other.example/mcp"));
	const response = await sana.browser.open(elsewhere);
	expect(goesTo(response).searchParams.get("code")).toBeNull();
	expect(`${goesTo(response)} ${await response.text()}`).toContain("invalid_target");
});

it("keeps a note private from a colleague and from another company", async () => {
	const id = await saveNote(sanaToken, "Sana's private note");
	for (const token of [bilal.token, nida.token, omarToken]) {
		expect(text(await callTool("list_notes", {}, token))).not.toContain(id);
		expect(await callTool("get_note", { id }, token)).toMatchObject({ result: { isError: true } });
		const reply = await callTool("delete_note", { id }, token);
		expect(reply).toMatchObject({ result: { isError: true } });
		expect(text(reply)).not.toContain("private note");
	}
	expect(text(await callTool("get_note", { id }, sanaToken))).toContain("Sana's private note");
});

it("starts every key in the notebook with the company", async () => {
	const { keys } = await env.NOTES.list();
	expect(keys.length).toBeGreaterThan(0);
	for (const { name } of keys) expect(name).toMatch(/^org:[^:]+:(user:[^:]+:note|tag|tag-request):[^:]+$/);
});

it("shows the member list to the admin only", async () => {
	expect(await callTool("list_company_members", {}, sanaToken)).toMatchObject({
		result: {
			structuredContent: {
				members: [
					{ name: "Bilal", role: "member" },
					{ name: "Nida", role: "tags_manager" },
					{ name: "Sana", role: "admin" },
				],
			},
		},
	});
	for (const { token } of [bilal, nida]) {
		const reply = await callTool("list_company_members", {}, token);
		expect(reply).toMatchObject({ result: { isError: true } });
		expect(text(reply)).toContain("403");
		expect(text(reply)).not.toContain("@example.com");
	}
	// Omar is an admin too, but only of his own company.
	expect(text(await callTool("list_company_members", {}, omarToken))).not.toContain(sana.email);
});

it("lets a tags manager approve a tag, for their own company only", async () => {
	await callTool("request_tag", { tag: "samples", reason: "Wants to try first" }, bilal.token);
	const approve = { tag: "samples", decision: "approve", words: "free samples, trial goods" };
	const refused = await callTool("decide_tag_request", approve, bilal.token);
	expect(refused).toMatchObject({ result: { isError: true } });
	expect(text(refused)).toContain("403");
	// Omar's company never got this request, so there is nothing for him to approve.
	expect(text(await callTool("decide_tag_request", approve, omarToken))).toContain("Nobody has asked");

	expect(await callTool("decide_tag_request", approve, nida.token)).toMatchObject({
		result: { structuredContent: { status: "approved" } },
	});
	const note = { customer: "Ali", tags: ["samples"], text: "Wants free samples" };
	expect(await callTool("create_note", note, bilal.token)).toMatchObject({
		result: { structuredContent: { tags: ["samples"] } },
	});
	expect(await callTool("create_note", note, omarToken)).toMatchObject({ result: { isError: true } });
});

it("removes a refused tag from the waiting list without adding it", async () => {
	await callTool("request_tag", { tag: "weather", reason: "Rain" }, bilal.token);
	await callTool("decide_tag_request", { tag: "weather", decision: "refuse", words: "rain" }, sanaToken);
	expect(text(await callTool("list_tags", {}, sanaToken))).not.toContain("weather");
});

it("never takes a company or a person as a tool's input", async () => {
	const { result } = (await (await askMcp(sanaToken)).text().then((body) => {
		const line = body.split("\n").find((l) => l.startsWith("data: "));
		return JSON.parse(line ? line.slice(6) : body);
	})) as { result: { tools: { name: string; inputSchema: { properties?: object } }[] } };
	expect(result.tools).toHaveLength(8);
	for (const tool of result.tools) {
		expect(Object.keys(tool.inputSchema.properties ?? {}).join()).not.toMatch(/org|user|role|tenant/i);
	}
});

it("counts a new role, and a removal, on the very next request", async () => {
	const { person, token } = await newColleague(sana, "Zara", "admin");
	const setRole = env.AUTH_DB.prepare("UPDATE member SET role = ? WHERE organizationId = ? AND userId = ?");
	const [orgId, userId] = [await sana.ownCompany(), await person.id()];
	expect(await callTool("list_company_members", {}, token)).not.toMatchObject({ result: { isError: true } });

	await setRole.bind("member", orgId, userId).run();
	expect(await callTool("list_company_members", {}, token)).toMatchObject({ result: { isError: true } });

	await env.AUTH_DB.prepare("DELETE FROM member WHERE organizationId = ? AND userId = ?").bind(orgId, userId).run();
	expect((await askMcp(token)).status).toBe(401);
});

it("won't renew the token of a person who has left the company", async () => {
	const person = await newPerson("Hira");
	await person.browser.open(await sana.invite(person, "member"), {});
	const clientId = await registerApp();
	const company = await sana.ownCompany();
	const { refresh_token } = await person.connect({ clientId, company });
	const renew = (token: string) =>
		askForToken({ grant_type: "refresh_token", refresh_token: token, client_id: clientId });

	const renewed = await renew(refresh_token);
	expect(renewed.status).toBe(200);
	const next = await renewed.json<{ refresh_token: string }>();
	await env.AUTH_DB.prepare("DELETE FROM member WHERE organizationId = ? AND userId = ?")
		.bind(company, await person.id())
		.run();
	const refused = await renew(next.refresh_token);
	expect(refused.status).toBe(400);
	expect(await refused.json()).toMatchObject({ error: "invalid_grant" });
});

it("lets an app with read-only permission read, but not save", async () => {
	const { access_token } = await (await newPerson("Ayesha")).connect({ scope: "notes:read" });
	expect(await callTool("list_notes", {}, access_token)).toMatchObject({ result: { structuredContent: { total: 0 } } });
	const reply = await callTool("create_note", { customer: "Ali", text: "Hello" }, access_token);
	expect(reply).toMatchObject({ result: { isError: true } });
	expect(text(reply)).toContain("403");
});

it("never takes a password or a token over plain http", async () => {
	const http = SITE.replace("https:", "http:");
	const page = await send(`${http}/sign-in?next=x`);
	expect(page.status).toBe(308);
	expect(page.headers.get("Location")).toBe(`${SITE}/sign-in?next=x`);
	const headers = { Authorization: `Bearer ${sanaToken}` };
	expect((await send(`${http}/mcp`, { method: "POST", headers })).status).toBe(403);
	expect((await send("/sign-in")).headers.get("Strict-Transport-Security")).toContain("max-age");
});

it("doesn't let another website's page call the server from a browser", async () => {
	const headers = { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" };
	expect((await send("/mcp", { method: "OPTIONS", headers })).status).toBe(403);
	const used = { ...headers, Authorization: `Bearer ${sanaToken}`, "Content-Type": "application/json" };
	expect((await send("/mcp", { method: "POST", headers: used, body: "{}" })).status).toBe(403);
});
