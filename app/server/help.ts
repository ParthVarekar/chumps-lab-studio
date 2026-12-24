/**
 * The user guide inside the app (Help > User Guide): the same Markdown files as in docs/, made into pages when somebody opens them, so there is no
 * second copy to keep up to date. A section "For developers" is left out, and links to files that don't belong to the guide become plain text.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getResourcesDir } from '../shared/app-paths';

export const PAGES: [file: string, title: string][] = [
	['buyer/README', 'Welcome'], ['guide/getting-started', 'Getting started'], ['guide/recording', 'Record'], ['guide/auto-edit', 'Auto Edit'], ['guide/review', 'Go through an edit'], ['guide/styles', 'Styles'], ['guide/vertical', 'Vertical and square'],
	['guide/ai-and-settings', 'AI and settings'],
	['guide/editor-guide', 'The editor'], ['guide/quick-effects', 'Quick Effects'], ['guide/film-scenes', 'Film scenes'], ['reference/shortcuts', 'Keyboard shortcuts'], ['reference/effects', 'All effects'], ['guide/otio', 'Premiere and Resolve'],
	['guide/offline-mode', 'Strict Offline Mode'], ['buyer/system-requirements', 'What your PC needs'], ['buyer/faq', 'Questions and answers'], ['buyer/troubleshooting', 'Troubleshooting'],
];
/** Pictures and texts; the build copies them to <resources>/docs. */
export const docsDir = () => path.join(getResourcesDir(), 'docs');
/** The pictures the pages show, as paths inside docs. The build copies exactly these. */
export const pictures = (): string[] => [...new Set(PAGES.flatMap(([page]) => [...readFileSync(path.join(docsDir(), `${page}.md`), 'utf8').matchAll(/!\[[^\]]*\]\(([^)#]+)\)/g)].map((m) => path.posix.join(path.posix.dirname(page), m[1]))))];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

function inline(text: string, page: string): string {
	const code: string[] = [];
	const target = (href: string) => {
		if (/^https?:/.test(href)) return `<a href="${esc(href)}" target="_blank" rel="noreferrer">`;
		const [file, anchor] = href.split('#'), to = file ? path.posix.join(path.posix.dirname(page), file).replace(/\.md$/, '') : page;
		return PAGES.some(([p]) => p === to) ? `<a href="/help/${to}${anchor ? `#${esc(anchor)}` : ''}">` : null;
	};
	return esc(text.replace(/`([^`]+)`/g, (_m, c: string) => `\0${code.push(c) - 1}\0`))
		.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, src: string) => `<img src="/help/${path.posix.join(path.posix.dirname(page), src)}" alt="${alt}" loading="lazy">`)
		.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, href: string) => { const a = target(href); return a ? `${a}${label}</a>` : label; })
		.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\w)/g, '$1<i>$2</i>').replace(/&lt;br&gt;/g, '<br>')
		.replace(/\0(\d+)\0/g, (_m, n: string) => `<code>${esc(code[Number(n)])}</code>`);
}

export function markdown(source: string, page: string): string {
	const lines = source.replace(/\r/g, '').split('\n'), out: string[] = [], put = (s: string) => inline(s, page);
	let i = 0;
	const list = (indent: number): string => {
		const ordered = /^\s*\d+\./.test(lines[i]), items: string[] = [];
		while (i < lines.length) {
			const m = /^(\s*)(?:[-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
			if (!m || m[1].length < indent) break;
			if (m[1].length > indent) { items.push(`${items.pop() ?? ''}${list(m[1].length)}`); continue; }
			let text = m[2]; i++;
			while (i < lines.length && /^\s+\S/.test(lines[i]) && !/^\s*(?:[-*]|\d+\.)\s/.test(lines[i])) text += ` ${lines[i++].trim()}`;
			items.push(put(text));
			if (!lines[i]?.trim() && /^\s*(?:[-*]|\d+\.)\s/.test(lines[i + 1] ?? '')) i++;
		}
		return `<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${x}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
	};
	const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => put(c.trim().replace(/\\\|/g, '|')));
	while (i < lines.length) {
		const l = lines[i], h = /^(#{1,4})\s+(.*)$/.exec(l);
		if (h && h[1].length === 2 && /^For developers/i.test(h[2])) { i++; while (i < lines.length && !/^## /.test(lines[i])) i++; continue; }
		if (!l.trim()) i++;
		else if (h) { out.push(`<h${h[1].length} id="${slug(h[2])}">${put(h[2])}</h${h[1].length}>`); i++; }
		else if (/^```/.test(l)) { const code: string[] = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; out.push(`<pre>${esc(code.join('\n'))}</pre>`); }
		else if (/^\s*\|/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) { const head = cells(l), rows: string[] = []; i += 2; while (/^\s*\|/.test(lines[i] ?? '')) rows.push(`<tr>${cells(lines[i++]).map((c) => `<td>${c}</td>`).join('')}</tr>`); out.push(`<div class="t"><table>${head.some(Boolean) ? `<tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr>` : ''}${rows.join('')}</table></div>`); }
		else if (/^\s*(?:[-*]|\d+\.)\s/.test(l)) out.push(list(/^\s*/.exec(l)![0].length));
		else if (/^>/.test(l)) { let q = ''; while (/^>/.test(lines[i] ?? '')) q += ` ${lines[i++].replace(/^>\s?/, '')}`; if (!/^ Generated by/.test(q)) out.push(`<blockquote>${put(q.trim())}</blockquote>`); }
		else if (/^(---+|<!--.*-->)$/.test(l.trim())) i++;
		else { let p = ''; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*\||\s*(?:[-*]|\d+\.)\s)/.test(lines[i])) p += ` ${lines[i++].trim()}`; if (!p) p = lines[i++]; p = p.trim().split(/(?<=\.)\s+/).filter((x) => !/`(app|engine)\//.test(x)).join(' '); if (p) out.push(`<p>${put(p)}</p>`); } // (what is generated from the code says where)
	}
	return out.join('\n');
}

const CSS = `body{margin:0;background:#141414;color:#cfcfcf;font:15px/1.6 system-ui,'Segoe UI',sans-serif;display:grid;grid-template-columns:230px minmax(0,1fr);min-height:100vh}nav{background:#1b1b1b;border-right:1px solid #0d0d0d;padding:22px 12px;position:sticky;top:0;height:100vh;box-sizing:border-box;overflow:auto}nav b{display:block;color:#fff;padding:0 10px 12px}nav a{display:block;color:#a9a9a9;text-decoration:none;padding:5px 10px;border-radius:5px;font-size:14px}nav a:hover{background:#262626;color:#fff}nav a.on{background:#2d8ceb;color:#fff}main{max-width:860px;padding:26px 44px 90px}h1,h2,h3{color:#fff;line-height:1.25}h1{font-size:28px}h2{font-size:20px;margin-top:38px;border-top:1px solid #2b2b2b;padding-top:22px}h3{font-size:16px;margin-top:26px}a{color:#4aa3ff}img{max-width:100%;border-radius:6px;border:1px solid #2b2b2b}code{background:#262626;border-radius:4px;padding:1px 5px;font:13px ui-monospace,Consolas,monospace;color:#e6e6e6}pre{background:#1b1b1b;border:1px solid #2b2b2b;border-radius:6px;padding:12px;overflow:auto;font:13px/1.5 ui-monospace,Consolas,monospace}.t{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px;margin:10px 0}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #2b2b2b;padding:7px 10px 7px 0}th{color:#fff}blockquote{margin:22px 0 6px;border-left:3px solid #e0a040;background:#1f1c17;color:#f3e3c3;padding:8px 14px;border-radius:0 5px 5px 0}li{margin:4px 0}@media(max-width:760px){body{display:block}nav{position:static;height:auto;padding:12px}nav b{padding:0 8px 6px}nav a{display:inline-block;padding:3px 8px;font-size:13px}main{padding:20px}}@media print{nav{display:none}body{display:block;background:#fff;color:#000}h1,h2,h3{color:#000}}`;
/** A page or a picture of the guide; null: there is no such thing. */
export function help(pathname: string): { type: string; body: string | Buffer } | null {
	const page = pathname.replace(/^\/help\/?/, '').replace(/\/$/, '') || PAGES[0][0], at = PAGES.find(([p]) => p === page);
	if (/^assets\/[\w-]+\.(jpg|png|webp)$/.test(page)) { const f = path.join(docsDir(), page); return existsSync(f) ? { type: `image/${page.endsWith('jpg') ? 'jpeg' : page.split('.').pop()}`, body: readFileSync(f) } : null; }
	const file = path.join(docsDir(), `${page}.md`);
	if (!at || !existsSync(file)) return null;
	return { type: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${at[1]} - Chumps Lab Studio</title><style>${CSS}</style><nav><b>Chumps Lab Studio</b>${PAGES.map(([p, t]) => `<a href="/help/${p}"${p === page ? ' class="on"' : ''}>${t}</a>`).join('')}</nav><main>${markdown(readFileSync(file, 'utf8'), page)}</main></html>` };
}
