import type { AskDatabase } from "./db.ts";

// Reads the design from Postgres itself, so the description can never be out of date.
// The number of rows is for the signed-in person's company only.
const DESCRIBE = `
SELECT n.nspname || '.' || t.relname AS name,
	obj_description(t.oid, 'pg_class') AS about,
	(SELECT json_agg(json_build_object(
			'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'required', a.attnotnull
		) ORDER BY a.attnum)
		FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
	(SELECT json_agg(pg_get_constraintdef(k.oid) ORDER BY array_position('{p,u,f,c}', k.contype::text), k.conname)
		FROM pg_constraint k WHERE k.conrelid = t.oid AND k.contype IN ('p', 'u', 'f', 'c')) AS rules,
	(SELECT r.rows FROM (
		SELECT 'customers' AS t, count(*)::int AS rows FROM sales.customers WHERE org_id = $1
		UNION ALL SELECT 'customer_cities', count(*)::int FROM sales.customer_cities WHERE org_id = $1
		UNION ALL SELECT 'categories', count(*)::int FROM sales.categories WHERE org_id = $1
		UNION ALL SELECT 'products', count(*)::int FROM sales.products WHERE org_id = $1
		UNION ALL SELECT 'orders', count(*)::int FROM sales.orders WHERE org_id = $1
		UNION ALL SELECT 'order_items', count(*)::int FROM sales.order_items WHERE org_id = $1
		UNION ALL SELECT 'flat_sales', count(*)::int FROM staging.flat_sales WHERE org_id = $1
	) r WHERE r.t = t.relname) AS rows
FROM pg_class t JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE t.relkind = 'r' AND n.nspname IN ('sales', 'staging')
ORDER BY n.nspname, t.relname`;

export type Table = {
	name: string;
	about: string;
	columns: { name: string; type: string; required: boolean }[];
	rules: string[];
	rows: number;
};

export const describeTables = (ask: AskDatabase) => ask<Table>(DESCRIBE);
