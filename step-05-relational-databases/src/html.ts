// Small helpers for the web pages people see when they sign in.

// Names and addresses are typed by strangers, so nothing they typed may act as page code.
export function escapeHtml(text: string): string {
	const codes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
	return text.replace(/[&<>"']/g, (c) => codes[c] ?? c);
}

// Escapes every ${value} by itself. Nested html`...` pieces are already safe, so they stay as is.
class Html {
	constructor(readonly text: string) {}
}
type Value = string | Html | Html[] | false | null | undefined;

export function html(parts: TemplateStringsArray, ...values: Value[]): Html {
	const show = (value: Value): string => {
		if (!value) return "";
		if (value instanceof Html) return value.text;
		return Array.isArray(value) ? value.map((v) => v.text).join("") : escapeHtml(value);
	};
	return new Html(parts.reduce((text, part, i) => text + show(values[i - 1]) + part));
}

const STYLE = `
body{font:16px/1.5 system-ui,sans-serif;background:#f4f5f7;color:#1c2330;margin:0;padding:2rem 1rem}
main{max-width:24rem;margin:auto;background:#fff;padding:1.5rem;border-radius:12px;border:1px solid #dde1e8}
h1{font-size:1.35rem;margin:0 0 .75rem}h2{font-size:1.05rem;margin:1.5rem 0 .5rem}
label{display:block;margin:.75rem 0 .25rem}
input,select{width:100%;box-sizing:border-box;padding:.6rem;font:inherit;border:1px solid #8a93a3;border-radius:8px}
button{width:100%;margin-top:1rem;padding:.65rem;font:inherit;font-weight:600;border:1px solid #1f5fbf;border-radius:8px;background:#1f5fbf;color:#fff;cursor:pointer}
button.quiet{background:#fff;color:#1f5fbf}
.error{background:#fdecec;border:1px solid #d9534f;padding:.6rem;border-radius:8px}
.link{word-break:break-all;background:#eef3fb;padding:.6rem;border-radius:8px}
.person{border-top:1px solid #dde1e8;margin-top:1rem;padding-top:.5rem}
.small{color:#55607a;font-size:.9rem}`;

export function page(title: string, body: Html, status = 200): Response {
	const document = html`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} - Stockroom</title>
<style>${new Html(STYLE)}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
	return new Response(document.text, {
		status,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			// No scripts at all, and no other site may show our pages inside its own.
			// form-action is left out: it would stop Chrome from going back to Claude after "Allow".
			"Content-Security-Policy":
				"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
			// Other sites never learn our addresses. "no-referrer" would also hide where our own
			// forms come from, and then the check in pages.ts would refuse them.
			"Referrer-Policy": "same-origin",
			"X-Content-Type-Options": "nosniff",
			"Cache-Control": "no-store",
			// After one visit, the browser uses https by itself.
			"Strict-Transport-Security": "max-age=31536000",
		},
	});
}
