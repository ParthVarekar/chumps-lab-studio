// Recording in the desktop app: its own choice of screens and windows, the small bar, and that the bar is not in the picture.
// It films the real screen for three seconds, looks only at technical facts, and deletes the recording at once.
//   node ../node_modules/tsx/dist/cli.mjs test/record-desktop.mts     (from app/, after `npx vite build`; makes projects/_qa-record3)
import puppeteer, { type Page } from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { killTree } from '../server/run';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-record3', sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), electron = createRequire(import.meta.url)('electron') as unknown as string;
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-record3' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(emptyProject('_qa-record3', 1280, 720, 30)));
const child = spawn(electron, ['.', '--remote-debugging-port=9333'], { env: { ...process.env, CLS_WEB_PORT: '4197', CLS_CONFIG_DIR: 'D:/ChumpsLabStudio/tmp/record-desktop-config' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let said = '';
for (const s of [child.stdout, child.stderr]) s!.on('data', (d: Buffer) => { said = (said + d).slice(-4000); });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	let browser: Awaited<ReturnType<typeof puppeteer.connect>> | null = null;
	for (let i = 0; i < 80 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', defaultViewport: null }).catch(() => null); }
	if (!browser) throw new Error(`the app did not start: ${said.slice(-600)}`);
	let page: Page | undefined; for (let i = 0; i < 60 && !page; i++) { page = (await browser.pages()).find((p) => /localhost|127\.0\.0\.1/.test(p.url())); await sleep(500); }
	const errors: string[] = []; page!.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
	await page!.goto(`${new URL(page!.url()).origin}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page!.waitForSelector('[data-testid=header-record-btn]', { timeout: 30000 }); await page!.click('[data-testid=header-record-btn]');
	await page!.waitForSelector('[data-testid=record-start]:not([disabled])', { timeout: 15000 }); await sleep(800);
	await page!.evaluate('(() => { const s = document.querySelector("[data-testid=record-mic]"); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set; set.call(s, ""); s.dispatchEvent(new Event("change", { bubbles: true })); })()');
	await page!.click('[data-testid=record-start]');
	await page!.waitForSelector('[data-testid=record-sources] button', { timeout: 20000 });
	const choices = await page!.$$eval('[data-testid=record-sources] section', (s) => s.map((x) => [x.querySelector('h4')!.textContent, x.querySelectorAll('button').length, [...x.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length]));
	check(choices.length >= 1 && /Screen/.test(String(choices[0][0])) && Number(choices[0][2]) >= 1, 'the screens are shown with their pictures', choices);
	await page!.evaluate('document.querySelector("[data-testid=record-sources] button").click()');
	let bar: Page | undefined; for (let i = 0; i < 40 && !bar; i++) { await sleep(250); bar = (await browser.pages()).find((p) => p.url().startsWith('data:')); }
	check(!!bar, 'the small bar is there');
	for (let i = 0; i < 40 && !/0:0[23]/.test(await bar!.$eval('#time', (e) => e.textContent ?? '')); i++) await sleep(200);
	check(/0:0[23]/.test(await bar!.$eval('#time', (e) => e.textContent ?? '')), 'its time runs'); await sleep(600);
	const place = (await bar!.evaluate('({ x: screenX * devicePixelRatio, y: screenY * devicePixelRatio, w: outerWidth * devicePixelRatio, h: outerHeight * devicePixelRatio })')) as { x: number; y: number; w: number; h: number };
	await bar!.click('#stop').catch(() => undefined); // (the bar is gone before the click is answered)
	await page!.waitForFunction('window.__ed.getState().project.sequences[0].videoTracks.some((t) => t.clips.length)', { timeout: 40000 });
	const got = (await page!.evaluate('(() => { const p = window.__ed.getState().project, i = p.items.find((x) => x.kind === "video"), c = p.sequences[0].videoTracks[0].clips[0]; return { item: i, fx: c.effects.map((e) => e.type), size: [p.sequences[0].width, p.sequences[0].height], srcIn: c.srcIn, d: c.duration, screen: [screen.width * devicePixelRatio, screen.height * devicePixelRatio] }; })()')) as { item: { path: string; width: number; height: number; fps: number; duration: number; pointer?: string }; fx: string[]; size: number[]; srcIn: number; d: number; screen: number[] };
	check(Math.abs(got.item.width - got.screen[0]) < 3 && Math.abs(got.item.height - got.screen[1]) < 3, 'as many pixels as the screen has', { is: [got.item.width, got.item.height], screen: got.screen });
	check(got.item.fps === 30 && got.item.duration > 2, 'an even 30 pictures a second', got.item);
	const way = got.item.pointer ? (JSON.parse(readFileSync(`${DIR}/${got.item.pointer}`, 'utf8')) as { path: number[][] }) : null;
	check(got.fx.includes('pointer') && !!way?.path.length && way.path.every((p) => p[1] > -1 && p[1] < 2), 'the way of the pointer was noted', way?.path.length);
	const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', '1.5', '-i', `${DIR}/${got.item.path}`, '-frames:v', '1', '-vf', `crop=${Math.round(place.w * 0.3)}:${Math.round(place.h * 0.2)}:${Math.round(place.x + place.w * 0.3)}:${Math.round(place.y + place.h * 0.1)},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout;
	check(r.length === 3 && !(Math.abs(r[0] - 246) < 5 && Math.abs(r[1] - 246) < 5 && Math.abs(r[2] - 242) < 5), 'the bar is not in the picture', [...r]);
	check(!errors.length, 'no error on the page', errors);
	void browser.disconnect();
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`, said.slice(-500)); }
killTree(child.pid);
await sleep(700);
rmSync(DIR, { recursive: true, force: true }); check(!existsSync(DIR), 'the recording is deleted');
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
