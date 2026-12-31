// Claude and ChatGPT introduce themselves with a web address (a Client ID Metadata Document).
// Our server opens that address to learn the app's name and where it may send people back to.
// A stranger could send any address, so we only ever open addresses on this short list.
const ALLOWED_HOSTS = new Set(["claude.ai", "chatgpt.com"]);

export function isAllowedClientUrl(address: string): boolean {
	const url = URL.parse(address);
	return url?.protocol === "https:" && url.port === "" && ALLOWED_HOSTS.has(url.hostname);
}

// Better Auth's own fetcher needs Node.js networking that Workers doesn't have, so this is ours.
// Better Auth limits the size of the answer and checks everything written in it.
export async function fetchClientMetadata(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const request = new Request(input, init);
	if (!isAllowedClientUrl(request.url)) throw new TypeError("This app's address isn't allowed.");

	const signals = [AbortSignal.timeout(5000), ...(init?.signal ? [init.signal] : [])];
	const response = await fetch(request, { redirect: "manual", signal: AbortSignal.any(signals) });

	// A redirect could lead somewhere that isn't on the list, so we refuse it.
	// 304 is not a redirect: it means "nothing changed since you last asked", so it goes through.
	if ([301, 302, 303, 307, 308].includes(response.status)) {
		throw new TypeError("The app's address sent us to another address.");
	}
	return response;
}
