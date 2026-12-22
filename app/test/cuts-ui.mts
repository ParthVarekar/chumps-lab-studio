// Cuts, looks, the films on the tiles and pictures on words, used with the mouse in the real editor.
//   node ../node_modules/tsx/dist/cli.mjs test/cuts-ui.mts      (from app/, with the editor running; works on projects/_qa-cuts-ui, a copy of rocket-countdown)
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import type { Page } from 'puppeteer-core';
import { api, box, close, open, ops, PROJECTS, px, seek, sleep, VIEW, workspace } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-cuts-ui`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/cuts-ui';
if (!existsSync(DIR)) cpSync(`${PROJECTS}/rocket-countdown`, DIR, { recursive: true });
mkdirSync(SHOTS, { recursive: true });
type C = { id: string; start: number; duration: number; name: string; component?: { component: string; props: Record<string, any> }; audioType?: string };
const { project } = await api('/api/v2/open', { dir: DIR, reload: true }), s0 = project.sequences.find((s: any) => s.id === project.activeSequence);
const ids = [...s0.videoTracks, ...s0.audioTracks].flatMap((t: any) => t.clips.map((c: C) => c.id));
if (ids.length) await ops(DIR, [{ op: 'delete', ids }], 'Start over');
await ops(DIR, [{ op: 'place', itemId: 'i1', at: 0, video: 'V1', audio: 'A1' }], 'Place the recording');

const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const clips = (p: Page = page): Promise<C[]> => p.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence); return [...s.videoTracks, ...s.audioTracks].flatMap((t: any) => t.clips); });
const scenes = async () => (await clips()).filter((c) => c.component?.props?.source);
const until = async (what: string, test: () => Promise<unknown>, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(150); } throw new Error(`waited in vain for: ${what} (status: ${await page.evaluate(() => (window as any).__ed.getState().status)})`); };
const tile = async (id: string) => { await page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`)?.scrollIntoView({ block: 'center' }), id); await sleep(200); const b = await box(page, `[data-testid="${id}"]`); assert.ok(b, `tile ${id} is in the panel`); await page.mouse.click(...px(b)); };
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const monitor = () => page.evaluate(() => { const v = (Array.from(document.querySelectorAll('.mon-overlay')) as HTMLElement[]).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 100).sort((a, b) => b.width - a.width)[0]; return { x: v.left, y: v.top, w: v.width, h: v.height }; });
const draw = async (x0: number, y0: number, x1: number, y1: number) => { await until('the drawing layer', () => page.evaluate(() => !!document.querySelector('.mon-overlay.picking'))); const m = await monitor(); await page.mouse.move(m.x + m.w * x0, m.y + m.h * y0); await page.mouse.down(); await page.mouse.move(m.x + m.w * x1, m.y + m.h * y1, { steps: 8 }); await page.mouse.up(); };

await ops(DIR, [{ op: 'set_sequence', look: 'launch' }], 'Launch look');
await workspace(page, 'Captions and Graphics'); await sleep(600);
// 1. A picture on the word: half a second before it, from the transcript bar
const word = async (re: string) => { const w = await page.evaluate((r) => { const e = (Array.from(document.querySelectorAll('.txt-word')) as HTMLElement[]).find((x) => new RegExp(r, 'i').test(x.innerText)); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, re); assert.ok(w, `the word ${re} is there`); await page.mouse.click(w[0], w[1]); await sleep(150); await page.mouse.move(w[0] - 3, w[1]); await page.mouse.down(); await page.mouse.move(w[0] + 3, w[1], { steps: 3 }); await page.mouse.up(); };
await word('^rocket');
await until('pictures for the word', () => page.evaluate(() => document.querySelectorAll('[data-testid="word-pictures"] button:not(.file)').length > 0)); await shot('1-pictures');
const said = await page.evaluate(() => { const st = (window as any).__ed.getState(); return (st.words as { text: string; start: number }[]).find((w) => /^rocket/i.test(w.text))!.start; });
await page.evaluate(() => (document.querySelector('[data-testid="word-pictures"] button:not(.file)') as HTMLElement).click());
await until('the picture', async () => (await clips()).some((c) => /^Picture/.test(c.name)));
const pic = (await clips()).find((c) => /^Picture/.test(c.name))!;
assert.ok(pic.start <= said - 0.2 && pic.start >= said - 0.55, `it is there before the word (${pic.start} for ${said})`);
await seek(page, said + 0.3); await sleep(900); await shot('2-picture-on-word');
// 2. One click changes the look of everything
await workspace(page, 'Effects'); await until('the panel', () => page.evaluate(() => !!document.querySelector('[data-testid="look-launch"]')));
const look = () => page.evaluate(() => { const st = (window as any).__ed.getState(); return st.project.sequences.find((q: any) => q.id === st.project.activeSequence).look as string; });
for (const l of ['terminal-noir', 'launch']) { await page.click(`[data-testid="look-${l}"]`); await until(`the ${l} look`, async () => (await look()) === l); }
// 3. A tile plays under the pointer
await page.evaluate(() => document.querySelector('[data-testid="cut-dive"]')?.scrollIntoView({ block: 'center' })); await sleep(250);
const film = () => page.evaluate(() => { const i = document.querySelector('[data-testid="cut-dive"] img') as HTMLImageElement; return [i?.getAttribute('src') ?? '', i?.naturalWidth ?? 0] as const; });
const rest = await film(), spot = (await box(page, '[data-testid="cut-dive"]'))!;
await page.mouse.move(...px(spot, 0.5, 0.3)); await sleep(500);
const moving = await film();
assert.ok(rest[1] > 0 && moving[1] > 0 && rest[0] !== moving[0] && /still/.test(rest[0]) && !/still/.test(moving[0]), `a still, then its film (${rest} → ${moving})`); await shot('3-tiles');
// 4. A cut tile goes on the nearest cut, with its sound; another one replaces both
await ops(DIR, [{ op: 'place', itemId: 'i1', at: 0, srcIn: 0, srcOut: 6, video: 'V1', audio: 'A1' }, { op: 'place', itemId: 'i1', at: 6, srcIn: 12, srcOut: 22, video: 'V1', audio: 'A1' }], 'Two shots');
const incoming = () => page.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence); const c = s.videoTracks[0].clips.find((x: any) => Math.abs(x.start - 6) < 0.02); return { type: c?.tIn?.type as string | undefined, sounds: s.audioTracks.flatMap((t: any) => t.clips).filter((x: any) => x.meta.reason === 'cut sound').length as number }; });
await until('the two shots', async () => (await clips()).filter((c) => Math.abs(c.start - 6) < 0.02).length > 0);
await page.evaluate(() => (window as any).__ed.setState({ selection: [] })); await seek(page, 5.4); await sleep(300);
await tile('cut-razor_slice'); await until('the razor cut', async () => (await incoming()).type === 'razor_slice');
await until('its sound', async () => (await incoming()).sounds === 1);
await seek(page, 5.93); await sleep(1200); await shot('4-razor');
await tile('cut-colour_block'); await until('the other cut', async () => (await incoming()).type === 'colour_block');
assert.equal((await incoming()).sounds, 1, 'one sound per cut');
const bins = await page.evaluate(() => { const p = (window as any).__ed.getState().project; return p.items.filter((i: any) => /media\/film\/fx-/.test(i.path ?? '')).every((i: any) => p.bins.find((b: any) => b.id === i.binId)?.name === 'Scene sounds') as boolean; });
assert.ok(bins, 'the sounds of the scenes are filed away');
assert.deepEqual(errors, []);
console.log(`Cuts, looks and pictures in the editor: all checks passed → ${SHOTS}`);
await close();
