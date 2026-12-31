// Questions we ask the sign-in database about companies and their people.
// Better Auth writes these tables. We only read them here.

// What each role may do beyond a person's own notes:
// admin: everything here: invite and remove people, give out roles, see the member list,
// and decide on requested tags.
// tags_manager: decide on requested tags.
// member: nothing more.
export const roles = ["admin", "tags_manager", "member"] as const;
export type Role = (typeof roles)[number];
export const ROLE_NAMES: Record<Role, string> = {
	admin: "Company admin",
	tags_manager: "Tags manager",
	member: "Member",
};

// A role we don't know gets the smallest set of rights.
export const toRole = (stored: string): Role => roles.find((role) => role === stored) ?? "member";

export const canDecideTags = (role: Role) => role === "admin" || role === "tags_manager";

export interface Company {
	id: string;
	name: string;
	role: Role;
}

export async function companiesOf(db: D1Database, userId: string): Promise<Company[]> {
	const { results } = await db
		.prepare(
			`SELECT o.id, o.name, m.role FROM member m JOIN organization o ON o.id = m.organizationId
			 WHERE m.userId = ? ORDER BY m.createdAt, o.id`,
		)
		.bind(userId)
		.all<{ id: string; name: string; role: string }>();
	return results.map((row) => ({ ...row, role: toRole(row.role) }));
}

// The role this person has in this company right now, or null if they aren't in it.
export async function roleIn(db: D1Database, orgId: string, userId: string): Promise<Role | null> {
	const row = await db
		.prepare("SELECT role FROM member WHERE organizationId = ? AND userId = ?")
		.bind(orgId, userId)
		.first<{ role: string }>();
	return row ? toRole(row.role) : null;
}

export const MAX_MEMBERS = 100;

export async function membersOf(db: D1Database, orgId: string) {
	const { results } = await db
		.prepare(
			`SELECT m.id, u.name, u.email, m.role FROM member m JOIN user u ON u.id = m.userId
			 WHERE m.organizationId = ? ORDER BY u.name, u.id LIMIT ?`,
		)
		.bind(orgId, MAX_MEMBERS)
		.all<{ id: string; name: string; email: string; role: string }>();
	return results.map((row) => ({ ...row, role: toRole(row.role) }));
}
