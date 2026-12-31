import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

it("serves only the /mcp path", async () => {
	const response = await exports.default.fetch("https://example.com/");
	expect(response.status).toBe(404);
});
