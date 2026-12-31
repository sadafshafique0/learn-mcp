import { env } from "cloudflare:workers";
import worker from "../src/index.ts";

// Pretend people who really sign in: they fill in our pages, press Allow and get a token.
// Nothing is faked on the server's side, so the tests walk through the same door as Claude.

export const SITE = "https://example.com";
export const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const PASSWORD = "a long test password";

export const send = async (path: string, init: RequestInit = {}): Promise<Response> =>
	worker.fetch(
		new Request<unknown, IncomingRequestCfProperties>(
			new URL(path, SITE).href,
			{ redirect: "manual", ...init } as RequestInit<IncomingRequestCfProperties>,
		),
		env,
	);

export class Browser {
	#cookies = new Map<string, string>();
	// Each person has their own internet address, so one person's limit doesn't stop another.
	readonly ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;

	async open(path: string, form?: Record<string, string>, origin = SITE): Promise<Response> {
		const headers = new Headers({
			Cookie: [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; "),
			"CF-Connecting-IP": this.ip,
			Accept: "text/html",
		});
		if (form) headers.set("Origin", origin);
		const body = form ? new URLSearchParams(form) : undefined;
		const response = await send(path, { method: form ? "POST" : "GET", headers, ...(body && { body }) });
		for (const cookie of response.headers.getSetCookie()) {
			const [name = "", value = ""] = (cookie.split(";")[0] ?? "").split(/=(.*)/s);
			this.#cookies.set(name, value);
		}
		return response;
	}
}

export const goesTo = (response: Response) => new URL(response.headers.get("Location") ?? "", SITE);

const base64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export async function registerApp(name = "Test app", redirect = CALLBACK): Promise<string> {
	const response = await send("/api/auth/oauth2/register", {
		method: "POST",
		headers: { "Content-Type": "application/json", "CF-Connecting-IP": new Browser().ip },
		body: JSON.stringify({
			client_name: name,
			redirect_uris: [redirect],
			token_endpoint_auth_method: "none",
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
		}),
	});
	const client = (await response.json()) as { client_id?: string };
	if (!client.client_id) throw new Error(`Couldn't register: ${JSON.stringify(client)}`);
	return client.client_id;
}

export interface Tokens {
	access_token: string;
	refresh_token: string;
	scope: string;
}

export const askForToken = (fields: Record<string, string>) =>
	send("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": new Browser().ip },
		body: new URLSearchParams({ resource: `${SITE}/mcp`, ...fields }),
	});

export const ALL_SCOPES = "offline_access notes:read notes:write";

export async function startSignIn(clientId: string, scope = ALL_SCOPES) {
	const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	const query = new URLSearchParams({
		client_id: clientId,
		response_type: "code",
		redirect_uri: CALLBACK,
		scope,
		state: "test-state",
		code_challenge: base64url(new Uint8Array(hash)),
		code_challenge_method: "S256",
		resource: `${SITE}/mcp`,
	});
	return { verifier, path: `/api/auth/oauth2/authorize?${query}` };
}

export class Person {
	readonly browser = new Browser();
	readonly email: string;

	constructor(readonly name: string) {
		this.email = `${name.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@example.com`;
	}

	createAccount(path = "/sign-in?new=1") {
		return this.browser.open(path, { name: this.name, email: this.email, password: PASSWORD });
	}

	// Another browser means someone else's computer.
	signIn(path = "/sign-in", password = PASSWORD, browser = this.browser) {
		return browser.open(path, { email: this.email, password });
	}

	// Connects an app the way Claude does. Needs an account first.
	async connect(options: { scope?: string; company?: string; clientId?: string } = {}): Promise<Tokens> {
		const clientId = options.clientId ?? (await registerApp());
		const { verifier, path } = await startSignIn(clientId, options.scope);
		let next = goesTo(await this.browser.open(path));
		if (next.pathname === "/company") {
			if (!options.company) throw new Error("This person must choose a company.");
			next = goesTo(await this.browser.open(next.href, { company: options.company }));
		}
		if (next.pathname === "/consent") {
			const shown = await (await this.browser.open(next.href)).text();
			const company = shown.match(/name="company" value="([^"]+)"/)?.[1] ?? "";
			next = goesTo(await this.browser.open(next.href, { company, answer: "allow" }));
		}
		const code = next.searchParams.get("code");
		if (!code) throw new Error(`No code. The browser ended at ${next}`);
		const response = await askForToken({
			grant_type: "authorization_code",
			code,
			redirect_uri: CALLBACK,
			client_id: clientId,
			code_verifier: verifier,
		});
		if (!response.ok) throw new Error(`No token: ${await response.text()}`);
		return response.json();
	}

	async id(): Promise<string> {
		const row = await env.AUTH_DB.prepare("SELECT id FROM user WHERE email = ?")
			.bind(this.email)
			.first<{ id: string }>();
		if (!row) throw new Error("No such user");
		return row.id;
	}

	ownCompany = async () => `personal-${await this.id()}`;

	// Uses the real invitation page, as a colleague would.
	async invite(colleague: Person, role: string): Promise<string> {
		const company = await this.ownCompany();
		const page = await this.browser.open("/team", { company, email: colleague.email, role, do: "invite" });
		const link = (await page.text()).match(/\/invite\?id=[\w-]+/)?.[0];
		if (!link) throw new Error("No invitation link");
		return link;
	}
}

export async function newPerson(name: string): Promise<Person> {
	const person = new Person(name);
	const response = await person.createAccount();
	if (response.status !== 303) throw new Error(`No account: ${await response.text()}`);
	return person;
}

// Someone who works in the boss's company with this role, and their token for that company.
export async function newColleague(boss: Person, name: string, role: string) {
	const person = await newPerson(name);
	const joined = await person.browser.open(await boss.invite(person, role), {});
	if (joined.status !== 303) throw new Error(`Couldn't join: ${await joined.text()}`);
	const { access_token } = await person.connect({ company: await boss.ownCompany() });
	return { person, token: access_token };
}
