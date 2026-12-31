import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { adminAc, memberAc } from "better-auth/plugins/organization/access";
import { fetchClientMetadata, isAllowedClientUrl } from "./client-metadata.ts";
import { companiesOf, MAX_MEMBERS, roleIn } from "./companies.ts";

export interface AuthEnv {
	AUTH_DB: D1Database;
	BETTER_AUTH_URL: string;
	BETTER_AUTH_SECRET: string;
}

// What an app may ask for. offline_access lets it stay connected without a new sign-in.
export const SCOPES = ["offline_access", "notes:read", "notes:write"];

// The address a token is made for. A token made for any other server is refused.
export const mcpResource = (env: Pick<AuthEnv, "BETTER_AUTH_URL">) => `${env.BETTER_AUTH_URL}/mcp`;

export function authOptions(env: AuthEnv) {
	// Without a real key anyone could make their own tokens, so stop instead of guessing one.
	if ((env.BETTER_AUTH_SECRET ?? "").length < 32) {
		throw new Error("BETTER_AUTH_SECRET is missing or too short.");
	}
	const db = env.AUTH_DB;
	return {
		appName: "Stockroom",
		baseURL: env.BETTER_AUTH_URL,
		secret: env.BETTER_AUTH_SECRET,
		database: db,
		// Turned off because the MCP plugin makes the tokens.
		disabledPaths: ["/token"],
		emailAndPassword: { enabled: true, minPasswordLength: 12 },
		// Slows down password guessing. It counts in D1, because a Worker's memory isn't shared.
		rateLimit: { enabled: true, storage: "database" },
		advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
		databaseHooks: {
			session: {
				create: {
					// Runs at every sign-in. The first time, the person gets a company of their own.
					before: async (session, ctx) => {
						if (!ctx) return;
						let [company] = await companiesOf(db, session.userId);
						if (!company) {
							const user = await ctx.context.internalAdapter.findUserById(session.userId);
							// The ID comes from the user, so a retry can't make a second company.
							const id = `personal-${session.userId}`;
							const name = `${user?.name ?? "My"}'s company`;
							const now = new Date().toISOString();
							// batch saves both rows or neither.
							await db.batch([
								db
									.prepare("INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)")
									.bind(id, name, id, now),
								db
									.prepare(
										"INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'admin', ?)",
									)
									.bind(id, id, session.userId, now),
							]);
							company = { id, name, role: "admin" };
						}
						return { data: { ...session, activeOrganizationId: company.id } };
					},
				},
			},
		},
		plugins: [
			// Signs the tokens, and publishes the public half of the key so they can be checked.
			jwt({ disableSettingJwtHeader: true }),
			// Companies, members, roles and invitations.
			organization({
				// Inside Better Auth, only an admin may invite. Our own tools check the other rights.
				roles: { admin: adminAc, tags_manager: memberAc, member: memberAc },
				creatorRole: "admin",
				allowUserToCreateOrganization: false,
				membershipLimit: MAX_MEMBERS,
				cancelPendingInvitationsOnReInvite: true,
			}),
			// The OAuth server: it runs the sign-in and gives out the tokens.
			mcp({
				loginPage: "/sign-in",
				consentPage: "/consent",
				resource: mcpResource(env),
				scopes: SCOPES,
				accessTokenExpiresIn: 600,
				// A renewal token works once. Using it again looks like theft and ends the connection.
				refreshTokenReuseInterval: 0,
				// We build Better Auth on every request, so remember that the resource is saved.
				resourceSeedScope: "process",
				// The older way for an app to introduce itself, kept only as the fallback.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: "infer",
				postLogin: {
					page: "/company",
					// Ask which company when there is a choice, or when the last one no longer fits.
					shouldRedirect: async ({ user, session, isContinuation }) => {
						const companies = await companiesOf(db, user.id);
						const isMember = companies.some((c) => c.id === session.activeOrganizationId);
						return !isMember || (companies.length > 1 && !isContinuation);
					},
					// The consent is for one company, and the token will carry that company.
					consentReferenceId: async ({ user, session }) => {
						const orgId = String(session.activeOrganizationId ?? "");
						if (!(await roleIn(db, orgId, user.id))) {
							throw new APIError("FORBIDDEN", { message: "Choose a company you belong to." });
						}
						return orgId;
					},
				},
				// Runs for every new token, renewals too, so a removed person can't renew.
				customAccessTokenClaims: async ({ user, referenceId }) => {
					if (!user || !referenceId || !(await roleIn(db, referenceId, user.id))) {
						throw new APIError("BAD_REQUEST", {
							error: "invalid_grant",
							error_description: "This person is no longer in the company.",
						});
					}
					return { org: referenceId };
				},
			}),
			// The preferred way for an app to introduce itself: its ID is a web address.
			cimd({
				metadataProfile: "mcp-2026-07-28",
				fetchClientMetadataResource: fetchClientMetadata,
				isMetadataDocumentUrlAllowed: isAllowedClientUrl,
			}),
		],
	} satisfies BetterAuthOptions;
}

// Built for each request: a Worker can't share one database connection between requests.
export const createAuth = (env: AuthEnv) => betterAuth(authOptions(env));
export type Auth = ReturnType<typeof createAuth>;
