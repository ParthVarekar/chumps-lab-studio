// The licence in the editor's windows, as a customer meets it: start screen, export page, entering a key, About. Its own server on its own port,
// its own settings, and a stand-in for the shop (test/lib/polar.ts). From app/, after `npx vite build`:
//   node ../node_modules/tsx/dist/cli.mjs test/licence-ui.mts [folder for pictures]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { requireRemotionBrowser } from '../../engine/scripts/lib/hw';
import { writeStudio } from '../server/studio';
import { applySeqOps } from '../shared/seqops';
import { fakePolar, sellerConfig } from './lib/polar';

const STUDIO = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio', SHOTS = process.argv[2] ?? path.join(STUDIO, 'cache', 'licence-ui'), CONFIG = path.join(STUDIO, 'tmp', '_qa-licence-ui'), DIR = path.join(STUDIO, 'projects', '_qa-licence');
rmSync(CONFIG, { recursive: true, force: true }); mkdirSync(SHOTS, { recursive: true }); rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
let project = emptyProject('Licence test', 1280, 720, 30);
project = applySeqOps(project, [{ op: 'add_item', item: { id: 'bg', name: 'Grey', kind: 'color', color: '#3b6ea5' } }, { op: 'add_clip', track: 'V1', itemId: 'bg', at: 0, duration: 1 }] as never).project; writeStudio(DIR, project);
const port = await new Promise<number>((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
const shop = await fakePolar(), KEY = 'STUDIO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA', key = shop.key(KEY), base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'server/main.ts'], { stdio: 'ignore', windowsHide: true, env: { ...process.env, CLS_WEB_PORT: String(port), CLS_CONFIG_DIR: CONFIG, CLS_STUDIO_ROOT: STUDIO, CLS_DISABLE_FIRST_RUN: '1', CLS_LICENCE_CONFIG: JSON.stringify(sellerConfig(shop, { trialExports: 1 })) } });
let passed = 0; const ok = (c: unknown, what: string) => { assert.ok(c, what); passed++; }, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: requireRemotionBrowser(), args: ['--no-sandbox'], defaultViewport: { width: 1500, height: 900, deviceScaleFactor: 1.5 } });
try {
	for (let i = 0; ; i++) { if (await fetch(`${base}/api/v2/licence`, { headers: { 'X-Studio': '1' } }).then((r) => r.ok, () => false)) break; assert.ok(i < 100, 'the server starts'); await sleep(300); }
	const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
	const at = (id: string) => `[data-testid="${id}"]`, text = (id: string) => page.$eval(at(id), (e) => (e as HTMLElement).innerText).catch(() => ''), shot = (n: string) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) as `${string}.png` });
	const until = async (what: string, test: () => Promise<unknown>, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(100); } await shot('failed'); throw new Error(`waited for: ${what}`); };
	const menu = async (label: RegExp) => { await page.evaluate(() => { const e = Array.from(document.querySelectorAll('.mb-item')).find((x) => x.textContent === 'Help')!; e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }); await sleep(250); const items = await page.$$eval('.ctx-label', (e) => e.map((x) => (x as HTMLElement).innerText)); return { items, hit: items.some((x) => label.test(x)) }; };

	// The start screen says what is left, and leads to the window.
	await page.goto(base); await until('the trial on the start screen', async () => /Trial: 1 of 1/.test(await text('home-licence-btn'))); await shot('1-start'); passed++;
	await page.click(at('home-licence-btn')); await until('the window', () => page.$(at('licence-dialog'))); await sleep(300); await shot('2-trial');
	ok(/1 of 1 free exports left/.test(await text('licence-dialog')) && /Polar/.test(await text('licence-dialog')), 'it says what is left, and what is sent where');
	ok(await page.$eval(at('licence-activate'), (b) => (b as HTMLButtonElement).disabled), 'without a key there is nothing to activate');
	await page.keyboard.press('Escape'); await until('it to close', async () => !(await page.$(at('licence-dialog'))));

	// The export page says how the next video will look, before and after.
	await page.goto(`${base}/?project=${encodeURIComponent(DIR)}`); await until('the project', () => page.evaluate(() => !!(window as any).__ed?.getState().project)); await sleep(500);
	ok((await menu(/^Licence…/)).hit, 'Help has it'); await page.keyboard.press('Escape');
	await page.evaluate(() => (window as any).__ed.setState({ exportOpen: true })); await until('the line', async () => /free export 1 of 1/.test(await text('licence-line'))); await shot('3-export-free'); passed++;
	const exportNow = async () => { await page.evaluate(() => (Array.from(document.querySelectorAll('.ex-foot button')) as HTMLButtonElement[]).find((b) => b.innerText === 'Export')!.click()); await until('the export', () => page.$('.ex-done'), 60000); };
	await exportNow(); await until('the new line', async () => /again is free/.test(await text('licence-line'))); passed++;
	// Another video: a second sequence.
	await page.evaluate(async () => { const ed = (window as any).__ed; await ed.getState().run([{ op: 'new_sequence', name: 'Second', activate: true }]); await ed.getState().run([{ op: 'add_clip', track: 'V1', itemId: 'bg', at: 0, duration: 1 }]); ed.setState({ exporting: null }); });
	await sleep(300); const line = await text('licence-line'); ok(/used up: this video gets “Made with/.test(line), `the next video gets the mark, and it says so before (${line})`); await shot('4-export-marked');

	// Entering a key: first a wrong one, then the right one.
	await page.click(`${at('licence-line')} button`); await until('the window', () => page.$(at('licence-dialog'))); await sleep(200);
	await page.type(at('licence-key'), 'STUDIO-WRONG-KEY'); await page.click(at('licence-activate')); await until('the answer', async () => /not known/.test(await text('licence-error'))); await sleep(150); await shot('5-wrong-key'); passed++;
	await page.click(at('licence-key'), { count: 3 }); await page.type(at('licence-key'), KEY); await page.click(at('licence-device'), { count: 3 }); await page.type(at('licence-device'), 'Studio laptop'); await page.keyboard.press('Enter');
	await until('being licensed', () => page.$(`${at('licence-dialog')}[data-state="licensed"]`)); await sleep(200); await shot('6-licensed');
	ok(/\*\*\*\*-E304DA/.test(await text('licence-dialog')) && !(await page.content()).includes('1C285B2D'), 'the key is shown only by its end'); assert.deepEqual([...key.activations.values()], ['Studio laptop']); passed++;
	await page.keyboard.press('Escape'); await until('the line to go', async () => !(await page.$(at('licence-line')))); passed++; await sleep(200); await shot('7-export-licensed');

	// Giving it back needs two clicks.
	await page.evaluate(() => (window as any).__ed.setState({ exportOpen: false, dialog: 'licence' })); await until('the window', () => page.$(at('licence-remove'))); await page.click(at('licence-remove')); await sleep(150);
	ok(key.activations.size === 1 && /yes, really/.test(await text('licence-remove')), 'one click asks'); await page.click(at('licence-remove')); await until('it to be gone', () => page.$(`${at('licence-dialog')}[data-state="over"]`)); ok(key.activations.size === 0, 'the second gives the place back'); await sleep(150); await shot('8-over');

	// About.
	await page.evaluate(() => (window as any).__ed.setState({ dialog: 'about' })); await until('About', async () => /Video encoder/.test(await text('about')) && /Listening/.test(await text('about')), 30000); await sleep(200); await shot('9-about');
	ok(!/Premiere|Remotion|Dockview|undefined|null/.test(await text('about')), 'About is written for customers');
	assert.deepEqual(errors, []);
	console.log(`licence-ui: ${passed} checks passed, pictures in ${SHOTS}`);
} finally {
	await browser.close().catch(() => undefined); if (server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); await shop.close(); rmSync(CONFIG, { recursive: true, force: true }); if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
}
process.exit(0);
