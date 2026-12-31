// Settings for one connection to Postgres. The Worker, the migration script and the tests share them.
export function connectionSettings(address: string | undefined) {
	const url = URL.parse(address ?? "");
	if (!url?.protocol.startsWith("postgres")) {
		// Never print the address itself: it has a password in it.
		throw new Error("DATABASE_URL is missing, or it isn't a postgresql:// address.");
	}
	// Outside this computer, always encrypt, and check that we really reached Neon.
	if (url.hostname !== "localhost") url.searchParams.set("sslmode", "verify-full");
	return { connectionString: url.href, connectionTimeoutMillis: 10_000 };
}
