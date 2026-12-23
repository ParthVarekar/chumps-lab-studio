// Pictures of every screen of the editor, to judge the look and compare before and after a change.
//   node ../node_modules/tsx/dist/cli.mjs test/ui-tour.mts <folder> [--only home,panels,dialogs] [--w 1600] [--h 950] [--dpr 1]     (from app/, with the editor running)
// Works on projects/_qa-ui, a copy of `showcase`. Prints everything the page logs as an error on the way.
import puppeteer, { type Page } from 'puppeteer-core';
import { cpSync, existsSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2), opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = args[0] && !args[0].startsWith('--') ? args[0] : 'D:/ChumpsLabStudio/cache/ui-tour', only = opt('--only', '').split(',').filter(Boolean);
const W = Number(opt('--w', '1600')), H = Number(opt('--h', '950')), PORT = opt('--port', '4173'), BASE = `http://localhost:${PORT}`;
const SRC = 'D:/ChumpsLabStudio/projects/showcase', DIR = 'D:/ChumpsLabStudio/projects/_qa-ui';
if (!existsSync(DIR)) cpSync(SRC, DIR, { recursive: true, filter: (f) => !/history|renders|[\\/]cache/.test(f) });
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: W, height: H, deviceScaleFactor: Number(opt('--dpr', '1')) } });
const seen = new Set<string>();
const watch = (page: Page) => {
	const say = (what: string, text: string) => { const line = `[${what}] ${text.slice(0, 300)}`; if (!seen.has(line)) { seen.add(line); console.log(line); } };
	page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') say(m.type(), m.text()); });
	page.on('pageerror', (e) => say('page error', String(e)));
	page.on('response', (r) => { if (r.status() >= 400) say('http', `${r.status()} ${r.url()}`); });
};
const fresh = async (path = '/index.html') => { const page = await browser.newPage(); watch(page); await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 }); return page; };
const shot = async (page: Page, name: string, sel?: string) => {
	const file = `${OUT}/${name}.png` as `${string}.png`, el = sel ? await page.$(sel) : null;
	if (el) await el.screenshot({ path: file }).catch(() => page.screenshot({ path: file })); else await page.screenshot({ path: file });
	console.log('wrote', name);
};
const set = (page: Page, state: object) => page.evaluate((s) => { (window as any).__ed.setState(s); }, state as any);
const want = (group: string) => !only.length || only.includes(group);
const guard = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`COULD NOT: ${name}: ${(e as Error).message.slice(0, 200)}`); } };

if (want('home')) await guard('home', async () => {
	const page = await fresh(); await page.waitForSelector('.home'); await sleep(1200); await shot(page, 'home-projects'); await page.close();
	const none = await browser.newPage(); watch(none); await none.setRequestInterception(true);
	none.on('request', (r) => { if (/\/api\/v2\/projects$/.test(r.url())) void r.respond({ status: 200, contentType: 'application/json', body: '[]' }); else void r.continue(); });
	await none.goto(`${BASE}/index.html`, { waitUntil: 'load' }); await none.waitForSelector('.home'); await sleep(2500); await shot(none, 'home-first'); await none.close();
});

const page = await fresh(`/index.html?project=${encodeURIComponent(DIR)}`);
await page.waitForSelector('.pro-app .tl-clip', { timeout: 30000 }); await sleep(2500);
const ws = async (name: string) => { await page.evaluate((n) => { (document.querySelector(`.hd-wtab[data-ws="${n}"]`) as HTMLElement).click(); }, name); await sleep(900); };
await page.evaluate(() => { const s = (window as any).__ed.getState(); s.seek(12.1); }); await sleep(700);

if (want('workspaces')) for (const n of ['Editing', 'Assembly', 'Effects', 'Color', 'Audio', 'Captions and Graphics', 'AI']) await guard(n, async () => { await ws(n); if (n === 'Color') await sleep(1200); await shot(page, `ws-${n.toLowerCase().replace(/ /g, '-')}`); });
await ws('Editing');

if (want('panels')) for (const id of ['project', 'effects', 'style', 'pacing', 'info', 'markers', 'history', 'graphics', 'review', 'effectControls', 'properties', 'text', 'source', 'essentialSound', 'mixer', 'scopes', 'colorGrid', 'inspector', 'assistant']) await guard(id, async () => {
	await page.evaluate((i) => { const s = (window as any).__ed.getState(), p = s.project, q = p.sequences.find((x: any) => x.id === p.activeSequence), sound = i === 'essentialSound', c = (sound ? q.audioTracks : q.videoTracks)[0].clips[0]; (window as any).__ed.setState({ selection: [c.id] }); s.show(i); }, id); await sleep(900);
	await shot(page, `panel-${id}`, `[data-panel="${id}"]`);
});

if (want('dialogs')) for (const d of ['new-sequence', 'sequence-settings', 'speed', 'gain', 'marker', 'add-tracks', 'new-bin', 'new-item', 'shortcuts', 'about', 'settings', 'first-run', 'notices', 'music', 'reframe', 'auto-edit', 'film']) await guard(d, async () => {
	await page.evaluate((x) => { const s = (window as any).__ed.getState(), p = s.project, q = p.sequences.find((y: any) => y.id === p.activeSequence); (window as any).__ed.setState({ selection: [q.videoTracks[0].clips[0].id], selectedMarker: q.markers?.[0]?.id ?? null, dialog: x }); }, d); await sleep(1100);
	await shot(page, `dialog-${d}`); await set(page, { dialog: null }); await sleep(120);
});
if (want('dialogs')) await guard('licence', async () => { await page.evaluate(() => { const lic = { state: 'trial', left: 2, of: 3, mark: 'Made with Chumps Lab Studio', next: 'counts', device: 'My PC', buyUrl: 'x', accountUrl: 'x' }; const f = window.fetch; window.fetch = (u: any, i?: any) => (String(u).includes('/api/v2/licence') ? Promise.resolve(new Response(JSON.stringify(lic), { headers: { 'Content-Type': 'application/json' } })) : f(u, i)); (window as any).__ed.setState({ licence: lic, dialog: 'licence' }); }); await sleep(500); await shot(page, 'dialog-licence'); await set(page, { dialog: null, licence: null }); });

if (want('menus')) for (const m of ['File', 'Edit', 'Clip', 'Sequence', 'Graphics', 'View', 'Window', 'Help']) await guard(m, async () => {
	const b = await page.evaluate((t) => { const e = [...document.querySelectorAll('.mb-item')].find((x) => x.textContent === t)!.getBoundingClientRect(); return { x: e.left + 8, y: e.top + 10 }; }, m);
	await page.mouse.click(b.x, b.y); await sleep(250); await shot(page, `menu-${m.toLowerCase().replace(/ /g, '-')}`); await page.keyboard.press('Escape'); await sleep(120);
});
if (want('menus')) await guard('clip menu', async () => { const b = await page.evaluate(() => { const e = document.querySelector('.tl-clip')!.getBoundingClientRect(); return { x: e.left + 60, y: e.top + 20 }; }); await page.mouse.click(b.x, b.y, { button: 'right' }); await sleep(300); await shot(page, 'menu-context-clip'); await page.keyboard.press('Escape'); });

if (want('export')) await guard('export', async () => {
	await set(page, { exportOpen: true }); await sleep(1500); await shot(page, 'export');
	await page.evaluate(() => { ([...document.querySelectorAll('.ex-tab')].at(-1) as HTMLElement | undefined)?.click(); }); await sleep(600); await shot(page, 'export-inspector'); await set(page, { exportOpen: false }); await sleep(200);
	await page.evaluate(() => { ([...document.querySelectorAll('.hd-btn')].find((e) => (e as HTMLElement).dataset.testid === 'header-quick-btn') as HTMLElement).click(); }); await sleep(400); await shot(page, 'quick-export');
});
await browser.close();
process.exit(0);
