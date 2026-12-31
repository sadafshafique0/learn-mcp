import type { Auth, AuthEnv } from "./auth.ts";
import { type Company, companiesOf, membersOf, ROLE_NAMES, type Role, roles, toRole } from "./companies.ts";
import { html, page } from "./html.ts";

// The pages a person sees: sign in, choose a company, allow the app, and invite a colleague.
// Better Auth does the real work. These pages only show forms and pass the answers on.

interface Visit {
	request: Request;
	url: URL;
	env: AuthEnv;
	auth: Auth;
}

// Sends one form to Better Auth the way a browser would, so its own checks and limits still run.
async function askAuth({ request, env, auth }: Visit, path: string, body: Record<string, unknown>) {
	const headers = new Headers({
		"Content-Type": "application/json",
		Accept: "application/json",
		Origin: new URL(env.BETTER_AUTH_URL).origin,
	});
	for (const name of ["cookie", "user-agent", "cf-connecting-ip"]) {
		const value = request.headers.get(name);
		if (value) headers.set(name, value);
	}
	const response = await auth.handler(
		new Request(`${env.BETTER_AUTH_URL}/api/auth${path}`, {
			method: "POST",
			headers,
			body: JSON.stringify(body),
		}),
	);
	const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	return {
		ok: response.ok,
		answer: answer ?? {},
		cookies: response.headers.getSetCookie(),
		error:
			response.status === 429
				? "Too many tries. Wait a minute, then try again."
				: String(answer?.message ?? answer?.error_description ?? "That didn't work. Try again."),
	};
}

function goTo(address: string, cookies: string[] = []): Response {
	const headers = new Headers({ Location: address, "Cache-Control": "no-store" });
	for (const cookie of cookies) headers.append("Set-Cookie", cookie);
	return new Response(null, { status: 303, headers });
}

// The app's sign-in request travels along in the page's address, sealed with a signature.
// Our own "new" switch isn't part of what was sealed, so it is taken out first.
function oauthQuery(url: URL): string | undefined {
	if (!url.searchParams.has("sig")) return undefined;
	const sealed = new URLSearchParams(url.search);
	sealed.delete("new");
	return sealed.toString();
}

// After a sign-in that didn't start from an app, go only to one of our own pages.
function nextPage(url: URL): string {
	const next = url.searchParams.get("next") ?? "";
	return /^\/invite\?id=[\w-]+$/.test(next) ? next : "/team";
}

const field = async (request: Request) => {
	const form = await request.formData();
	return (name: string) => String(form.get(name) ?? "").trim();
};

function signInPage(url: URL, error?: string): Response {
	const creating = url.searchParams.get("new") === "1";
	const other = new URL(url);
	if (creating) other.searchParams.delete("new");
	else other.searchParams.set("new", "1");
	return page(
		creating ? "Create your account" : "Sign in to Stockroom",
		html`${error && html`<p class="error" role="alert">${error}</p>`}
<form method="post">
${creating && html`<label for="name">Your name</label><input id="name" name="name" autocomplete="name" maxlength="60" required>`}
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Password${creating && " (at least 12 characters)"}</label>
<input id="password" name="password" type="password" autocomplete="${creating ? "new-password" : "current-password"}" required>
<button>${creating ? "Create account" : "Sign in"}</button></form>
<p class="small"><a href="${other.pathname + other.search}">${creating ? "I already have an account" : "Create an account"}</a></p>`,
		error ? 400 : 200,
	);
}

async function signIn(visit: Visit): Promise<Response> {
	const { request, url } = visit;
	if (request.method === "GET") return signInPage(url);

	const form = await request.formData();
	const email = String(form.get("email") ?? "").trim();
	const password = String(form.get("password") ?? "");
	const oauth_query = oauthQuery(url);
	const creating = url.searchParams.get("new") === "1";
	const { ok, answer, cookies, error } = creating
		? await askAuth(visit, "/sign-up/email", {
				name: String(form.get("name") ?? "").trim().slice(0, 60),
				email,
				password,
				oauth_query,
			})
		: await askAuth(visit, "/sign-in/email", { email, password, oauth_query });
	if (!ok) return signInPage(url, error);
	// In an app's sign-in, Better Auth says which page comes next.
	const next = oauth_query && typeof answer.url === "string" ? answer.url : nextPage(url);
	return goTo(next, cookies);
}

type User = { id: string; name: string; email: string };

const whoAmI = (user: User, url: URL) => html`<form method="post" action="/sign-out${url.search}">
<p class="small">Signed in as ${user.email}.</p><button class="quiet">Use another account</button></form>`;

async function chooseCompany(visit: Visit, user: User): Promise<Response> {
	const { request, url, env } = visit;
	if (request.method === "GET") {
		const companies = await companiesOf(env.AUTH_DB, user.id);
		return page(
			"Choose a company",
			html`<p>Which company's notes should this app use?</p>
${companies.map((c) => html`<form method="post"><button name="company" value="${c.id}">${c.name} (your role: ${ROLE_NAMES[c.role]})</button></form>`)}
${whoAmI(user, url)}`,
		);
	}
	const get = await field(request);
	// Better Auth refuses a company this person isn't in.
	const chosen = await askAuth(visit, "/organization/set-active", { organizationId: get("company") });
	if (!chosen.ok) return page("Choose a company", html`<p class="error">${chosen.error}</p>`, 403);
	const { ok, answer, cookies, error } = await askAuth(visit, "/oauth2/continue", {
		postLogin: true,
		oauth_query: oauthQuery(url),
	});
	if (!ok) return expired(error);
	return goTo(String(answer.url), [...chosen.cookies, ...cookies]);
}

const expired = (error: string) =>
	page(
		"Please start again",
		html`<p class="error">${error}</p><p>Go back to Claude or ChatGPT and connect again.</p>`,
		400,
	);

const SCOPE_TEXT: Record<string, string> = {
	"notes:read": "Read your own notes, and the list of people in the company if you are its admin",
	"notes:write": "Save and delete your own notes, ask for new tags, and decide on them if your role allows it",
	offline_access: "Stay connected until you disconnect it",
};

async function consent(visit: Visit, user: User, activeCompany: string): Promise<Response> {
	const { request, url, env } = visit;
	if (request.method === "GET") {
		const company = (await companiesOf(env.AUTH_DB, user.id)).find((c) => c.id === activeCompany);
		const client = await env.AUTH_DB.prepare("SELECT name FROM oauthClient WHERE clientId = ?")
			.bind(url.searchParams.get("client_id") ?? "")
			.first<{ name: string | null }>();
		const returnTo = URL.parse(url.searchParams.get("redirect_uri") ?? "");
		if (!company || !client || !returnTo) return expired("This request isn't complete.");
		const scopes = (url.searchParams.get("scope") ?? "").split(" ").filter(Boolean);
		// An app chooses its own name, so the page also shows where the answer really goes.
		return page(
			`Allow ${client.name ?? "this app"}?`,
			html`<p>It wants to work for you in <strong>${company.name}</strong> and will be able to:</p>
<ul>${scopes.map((s) => html`<li>${SCOPE_TEXT[s] ?? s}</li>`)}</ul>
<p>After this you go back to <strong>${returnTo.host}</strong>. Allow it only if you started this and know that address.</p>
<form method="post"><input type="hidden" name="company" value="${company.id}">
<button name="answer" value="allow">Allow</button>
<button name="answer" value="deny" class="quiet">Don't allow</button></form>
${whoAmI(user, url)}`,
		);
	}
	const get = await field(request);
	// The consent must be for the company this page showed, even if another tab changed it.
	const chosen = await askAuth(visit, "/organization/set-active", { organizationId: get("company") });
	if (!chosen.ok) return expired(chosen.error);
	const { ok, answer, cookies, error } = await askAuth(visit, "/oauth2/consent", {
		accept: get("answer") === "allow",
		oauth_query: oauthQuery(url),
	});
	return ok ? goTo(String(answer.url), [...chosen.cookies, ...cookies]) : expired(error);
}

const roleChoices = (chosen: Role) =>
	roles.map((r) => html`<option value="${r}"${r === chosen && html` selected`}>${ROLE_NAMES[r]}</option>`);

// The admin's part of the page: the people in the company, their roles, and invitations.
async function adminTools(db: D1Database, company: Company, me: User) {
	const people = await membersOf(db, company.id);
	return html`${people.map(
		(p) => html`<form method="post" class="person"><input type="hidden" name="company" value="${company.id}">
<input type="hidden" name="member" value="${p.id}">
<label for="role-${p.id}"><strong>${p.name}</strong>${p.email === me.email && " (you)"}<br><span class="small">${p.email}</span></label>
<select id="role-${p.id}" name="role">${roleChoices(p.role)}</select>
<button name="do" value="role" class="quiet">Save role</button>
${p.email !== me.email && html`<button name="do" value="remove" class="quiet">Remove from company</button>`}</form>`,
	)}
<h2>Invite a colleague</h2>
<form method="post"><input type="hidden" name="company" value="${company.id}">
<label for="email-${company.id}">Email</label>
<input id="email-${company.id}" name="email" type="email" required>
<label for="new-role-${company.id}">Role</label>
<select id="new-role-${company.id}" name="role">${roleChoices("member")}</select>
<button name="do" value="invite">Make an invitation link</button></form>`;
}

// Better Auth checks that the person is an admin of that company before it changes anything.
async function changeTeam(visit: Visit) {
	const get = await field(visit.request);
	const organizationId = get("company");
	const role = toRole(get("role"));
	let done: Awaited<ReturnType<typeof askAuth>>;
	let message = html`<p>Saved. It counts from the person's next request.</p>`;
	if (get("do") === "invite") {
		done = await askAuth(visit, "/organization/invite-member", { organizationId, email: get("email"), role });
		message = html`<p>Send this link to ${get("email")}. It works only for that email address, for 2 days.</p>
<p class="link">${`${visit.env.BETTER_AUTH_URL}/invite?id=${String(done.answer.id)}`}</p>`;
	} else if (get("do") === "remove") {
		done = await askAuth(visit, "/organization/remove-member", { organizationId, memberIdOrEmail: get("member") });
	} else {
		done = await askAuth(visit, "/organization/update-member-role", { organizationId, memberId: get("member"), role });
	}
	return done.ok ? message : html`<p class="error" role="alert">${done.error}</p>`;
}

async function team(visit: Visit, user: User): Promise<Response> {
	const { request, url, env } = visit;
	const result = request.method === "POST" && (await changeTeam(visit));
	const companies = await companiesOf(env.AUTH_DB, user.id);
	const sections = await Promise.all(
		companies.map(
			async (c) => html`<h2>${c.name}</h2><p>Your role: ${ROLE_NAMES[c.role]}</p>
${c.role === "admin" && (await adminTools(env.AUTH_DB, c, user))}`,
		),
	);
	return page("Your companies", html`${result}${sections}${whoAmI(user, new URL("/", url))}`);
}

async function invite(visit: Visit, user: User): Promise<Response> {
	const { request, url } = visit;
	if (request.method === "GET") {
		return page(
			"Join a company",
			html`<p>You were invited to a company on Stockroom.</p>
<form method="post"><button>Accept the invitation</button></form>${whoAmI(user, url)}`,
		);
	}
	// Better Auth checks that the invitation is open and was made for this email address.
	const { ok, error } = await askAuth(visit, "/organization/accept-invitation", {
		invitationId: url.searchParams.get("id") ?? "",
	});
	return ok ? goTo("/team") : page("Join a company", html`<p class="error">${error}</p>${whoAmI(user, url)}`, 403);
}

const PAGES = ["/sign-in", "/sign-out", "/company", "/consent", "/team", "/invite"];

// Returns null when the address isn't one of our pages.
export async function handlePage(request: Request, env: AuthEnv, auth: Auth): Promise<Response | null> {
	const url = new URL(request.url);
	if (!PAGES.includes(url.pathname)) return null;
	if (request.method !== "GET" && request.method !== "POST") {
		return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
	}
	// A form on another website could try to press our buttons for a signed-in person.
	const ours = new URL(env.BETTER_AUTH_URL).origin;
	if (request.method === "POST" && request.headers.get("Origin") !== ours) {
		return page("Not allowed", html`<p>This form was sent from another website.</p>`, 403);
	}

	const visit: Visit = { request, url, env, auth };
	if (url.pathname === "/sign-in") return signIn(visit);

	const session = await auth.api.getSession({ headers: request.headers });
	if (url.pathname === "/sign-out") {
		const { cookies } = await askAuth(visit, "/sign-out", {});
		const back = url.searchParams.get("id");
		const query = oauthQuery(url) ?? (back ? `next=${encodeURIComponent(`/invite?id=${back}`)}` : "");
		return goTo(`/sign-in?${query}`, cookies);
	}
	if (!session) {
		const next = url.pathname === "/invite" ? `next=${encodeURIComponent(url.pathname + url.search)}` : "";
		return goTo(`/sign-in?${oauthQuery(url) ?? next}`);
	}
	const { user } = session;
	switch (url.pathname) {
		case "/company":
			return chooseCompany(visit, user);
		case "/consent":
			return consent(visit, user, String(session.session.activeOrganizationId ?? ""));
		case "/invite":
			return invite(visit, user);
		default:
			return team(visit, user);
	}
}
