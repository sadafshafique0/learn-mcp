import type { JWTPayload } from "jose";
import { type AuthEnv, mcpResource } from "./auth.ts";
import { type Role, roleIn } from "./companies.ts";

// Who is calling. Every tool gets this, and no tool ever asks the AI for any of it.
export interface Caller {
	userId: string;
	orgId: string;
	role: Role;
	scopes: string[];
}

// Reads the person and company from a token that has already been checked, then looks the role
// up in the database. A removal or a new role counts on the very next request.
export async function callerFrom(claims: JWTPayload, db: D1Database): Promise<Caller | null> {
	const { sub, org, scope } = claims;
	if (typeof sub !== "string" || typeof org !== "string") return null;
	const role = await roleIn(db, org, sub);
	if (!role) return null;
	return { userId: sub, orgId: org, role, scopes: typeof scope === "string" ? scope.split(" ") : [] };
}

// Every key in the notebook starts with the company, so one company's keys never mix with another's.
export const companyPrefix = (caller: Pick<Caller, "orgId">) => `org:${caller.orgId}:`;
export const personPrefix = (caller: Pick<Caller, "orgId" | "userId">) =>
	`${companyPrefix(caller)}user:${caller.userId}:`;

// The token was fine, but the person has left the company. 401 makes the app sign in again.
export function noLongerAMember(env: AuthEnv): Response {
	const metadata = new URL("/.well-known/oauth-protected-resource/mcp", mcpResource(env));
	return Response.json(
		{
			jsonrpc: "2.0",
			error: { code: -32000, message: "You are no longer in this company. Sign in again." },
			id: null,
		},
		{
			status: 401,
			headers: {
				"WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"`,
			},
		},
	);
}
