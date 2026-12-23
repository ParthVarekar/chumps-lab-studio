// A vertical version and music from the Sequence menu, with the mouse in the real editor: dialog, progress, result, one undo each.
//   node ../node_modules/tsx/dist/cli.mjs test/jobs-ui.mts [shots]     (from app/, with the editor running; works on projects/_qa-auto2, an edited landscape video)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { api, close, open, PROJECTS, sleep, VIEW } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-auto2`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/jobs-ui';
mkdirSync(SHOTS, { recursive: true });
await api('/api/v2/open', { dir: DIR, reload: true });
const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 }), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const until = async (what: string, test: () => Promise<unknown>, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(150); } await shot('failed'); throw new Error(`waited for ${what}`); };
const at = async (find: string) => { const b = await page.evaluate((f) => { const e = (f.startsWith('text:') ? Array.from(document.querySelectorAll('.mb-item, button, [class*=menu] *, [class*=ctx] *')).filter((x) => x.textContent?.trim().startsWith(f.slice(5))).sort((a, b) => a.textContent!.length - b.textContent!.length)[0] : document.querySelector(f)) as HTMLElement | undefined; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, find); if (!b) { await shot('failed'); throw new Error(`${find} is not there`); } return b; };
const press = async (find: string) => { const b = await at(find); await page.mouse.click(b.x, b.y); await sleep(160); };
const state = () => page.evaluate(() => { const p = (window as any).__ed.getState().project, s = p.sequences.find((q: any) => q.id === p.activeSequence); return { n: p.sequences.length, id: s.id, name: s.name, w: s.width, h: s.height, clips: s.videoTracks.flatMap((t: any) => t.clips).length, music: s.audioTracks.flatMap((t: any) => t.clips).filter((c: any) => /music|score/i.test(`${c.name} ${c.meta?.reason}`)).length }; });
const menu = async (item: string) => { await press('text:Sequence'); await press(`text:${item}`); await until('the dialog', () => page.evaluate(() => !!document.querySelector('.modal'))); await sleep(200); };

const raw = await state(); assert.ok(raw.w > raw.h, 'starts from a landscape video');
await menu('Make a Vertical Version'); await shot('1-shapes'); await press('[data-testid="reframe-tall"]'); await press('[data-testid="reframe-make"]');
await until('the vertical version', async () => (await state()).n === raw.n + 1, 120000); await sleep(900); await shot('2-vertical');
const made = await state(); assert.deepEqual([made.w, made.h], [1080, 1920]); assert.ok(made.clips > raw.clips * 0.6); assert.match(await page.evaluate(() => document.querySelector('[data-testid="reframe-state"]')?.textContent ?? ''), /is open/);
await page.keyboard.press('Escape'); await sleep(300); await page.evaluate(() => (window as any).__ed.getState().undo()); await until('one undo', async () => (await state()).n === raw.n); assert.equal((await state()).id, raw.id, 'back on the landscape version');
await menu('Make Music for This Video'); await press('text:Calm'); await shot('3-music'); await press('[data-testid="music-make"]');
await until('the music', async () => (await state()).music > raw.music, 120000); await sleep(500); await shot('4-music');
await page.keyboard.press('Escape'); await page.evaluate(() => (window as any).__ed.getState().undo()); await until('one undo', async () => (await state()).music === raw.music);
assert.deepEqual(errors, []);
console.log(`Vertical version and music in the editor: all checks passed → ${SHOTS}`);
await close();
