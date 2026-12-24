// The user guide in the app, and the documents for buyers: every page opens, every link and picture is there, nothing for developers is left in, and
// every message the troubleshooting page quotes is one the program really says. From app/: node ../node_modules/tsx/dist/cli.mjs test/help.test.mts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { help, PAGES, pictures } from '../server/help';

let passed = 0; const ok = (c: unknown, what: string) => { assert.ok(c, what); passed++; };
const ids = new Map<string, Set<string>>(), html = (p: string) => String(help(`/help/${p}`)?.body ?? '');
for (const [p] of PAGES) { const h = html(p); ok(h.length > 1500, `${p} opens`); ids.set(p, new Set([...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))); }
for (const [p] of PAGES) {
	const h = html(p), main = h.slice(h.indexOf('<main>')), text = main.replace(/<[^>]+>/g, ' ');
	for (const [, to, anchor] of main.matchAll(/href="\/help\/([^"#]+)(?:#([^"]+))?"/g)) ok(ids.has(to) && (!anchor || ids.get(to)!.has(anchor)), `${p} links to ${to}${anchor ? `#${anchor}` : ''}`);
	for (const [, src] of main.matchAll(/<img src="([^"]+)"/g)) ok(help(src)?.body.length, `${p} shows ${src}`);
	const dev = /node app\/|tsx|CLS_[A-Z]|D:\\|\.tsx?\b|\.mts|sidecar|localhost|\bnpm\b|OpenRouter free|\*\*|\]\(/.exec(text); ok(!dev, `${p}: "${dev?.[0]}" is not for customers: …${dev ? text.slice(Math.max(0, dev.index - 60), dev.index + 40) : ''}`);
}
for (const f of pictures()) ok(f.startsWith('assets/') && statSync(path.join('../docs', f)).size > 1000, `${f} is there, for the build to copy`);
ok(help('/help/../package') === null && help('/help/assets/../../.env') === null && help('/help/dev/architecture') === null, 'nothing else can be read');
// The quoted messages, against the source code (texts there are broken up by variables, so the quotes hold the fixed part).
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const x = path.join(d, f); return statSync(x).isDirectory() ? (f === 'node_modules' ? [] : files(x)) : /\.(ts|tsx|cjs)$/.test(f) ? [x] : []; });
const plain = (s: string) => s.replace(/\\'/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').toLowerCase(), code = plain(['server', 'shared', 'src/pro', 'electron', '../engine/scripts/lib'].flatMap(files).map((f) => readFileSync(f, 'utf8')).join('\n'));
const quotes = [...readFileSync('../docs/buyer/troubleshooting.md', 'utf8').matchAll(/^> (.+)$/gm)].map((m) => m[1].trim());
ok(quotes.length >= 15, `${quotes.length} messages are explained`);
for (const q of quotes) ok(code.includes(plain(q)), `the program really says: ${q}`);
console.log(`help: ${passed} checks passed (${PAGES.length} pages, ${quotes.length} messages)`);
