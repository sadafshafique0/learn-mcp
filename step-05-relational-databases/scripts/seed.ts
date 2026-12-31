import { copyDemoSales } from "../db/seed.ts";
import { withDatabase } from "./connect.ts";

// Use: npm run db:seed -- personal-abc123
await withDatabase(async (client) => {
	const orgId = process.argv[2]?.trim();
	if (!orgId || orgId === "demo") throw new Error("Give the company's ID: npm run db:seed -- <company ID>");
	const orders = await copyDemoSales(client, orgId);
	console.log(orders ? `Copied ${orders} orders into ${orgId}.` : `${orgId} already has sales, so nothing was copied.`);
});
