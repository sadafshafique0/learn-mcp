import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { type Auth, createAuth, mcpResource, SCOPES } from "./auth.ts";
import { type Caller, callerFrom, noLongerAMember } from "./caller.ts";
import { handlePage } from "./pages.ts";
import { createServer } from "./server.ts";
import { companyTags } from "./tags.ts";

// The handler is created once, when the Worker starts. It holds no request data:
// the caller travels with each request, as authInfo.
const handleMcp = createMcpHandler(
	async ({ authInfo }) => {
		const caller = authInfo?.extra?.caller as Caller | undefined;
		// Can't happen while the check below is in place. If it ever does, refuse.
		if (!caller) throw new Error("No signed-in caller.");
		return createServer(caller, await companyTags(caller));
	},
	{ route: "/mcp" },
);

// The locked door. No valid token means 401, plus the address where an app finds the sign-in.
function handleSignedIn(request: Request, env: Env, auth: Auth): Promise<Response> {
	const guarded = requireMcpAuth(
		auth,
		async (req, claims) => {
			const caller = await callerFrom(claims, env.AUTH_DB);
			if (!caller) return noLongerAMember(env);
			const clientId = String(claims.azp ?? "");
			// The tools never need the token itself, so it stops here.
			return handleMcp.fetch(req, {
				authInfo: { token: "", clientId, scopes: caller.scopes, extra: { caller } },
			});
		},
		{ resource: mcpResource(env), requiredScopes: ["notes:read"], challengeScopes: SCOPES },
	);
	return guarded(request);
}

// The only Better Auth addresses the outside world can reach. Our own pages use the others.
const PUBLIC_AUTH_PATHS = new Set([
	"/api/auth/oauth2/authorize",
	"/api/auth/oauth2/token",
	"/api/auth/oauth2/register",
	"/api/auth/oauth2/revoke",
	"/api/auth/jwks",
]);

export default {
	async fetch(request, env) {
		const { pathname, protocol, href } = new URL(request.url);
		// On plain http, anyone on the same Wi-Fi could read a password or a token on its way.
		if (protocol === "http:" && env.BETTER_AUTH_URL.startsWith("https:")) {
			if (request.method !== "GET") return new Response("Use https.", { status: 403 });
			return Response.redirect(href.replace("http:", "https:"), 308);
		}
		const auth = createAuth(env);
		if (pathname === "/mcp") {
			// A browser asks "may I?" before it sends a token, so this one question needs none.
			if (request.method === "OPTIONS") return handleMcp.fetch(request);
			return handleSignedIn(request, env, auth);
		}
		if (PUBLIC_AUTH_PATHS.has(pathname) || pathname.includes("/.well-known/")) {
			return auth.handler(request);
		}
		return (await handlePage(request, env, auth)) ?? new Response("Not Found", { status: 404 });
	},
} satisfies ExportedHandler<Env>;
