// The film scenes in the real editor, used with the mouse: tiles, drawing on the picture, the controls, the transcript bar.
//   node ../node_modules/tsx/dist/cli.mjs test/scenes-ui.mts      (from app/, with the editor running; works on projects/_qa-scenes)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import type { Page } from 'puppeteer-core';
import { api, box, close, open, ops, PROJECTS, px, seek, sleep, VIEW, workspace } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-scenes`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/scenes-ui';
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

await workspace(page, 'Effects');
await until('the panel', () => page.evaluate(() => !!document.querySelector('[data-testid="sc-statement"]')));
// 1. A statement takes the sentence being said
await seek(page, 9.0); await sleep(400);
await tile('sc-statement');
await until('the statement', async () => (await scenes()).length === 1);
let [st] = await scenes();
assert.match(st.component!.props.text.replace(/[\n*]/g, ' '), /Here's the/);
assert.ok(st.component!.props.cues.length >= 3, 'its words wait for the voice');
await until('its controls', () => page.evaluate(() => !!document.querySelector('[data-testid="scene-editor"]')));
await sleep(700); await shot('1-statement');
// 2. The controls change it, in one step each
const area = (await page.$('[data-testid="scene-editor"] textarea'))!;
await area.click({ count: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type('Here is the *while loop.*'); await page.evaluate(() => (document.activeElement as HTMLElement).blur());
await until('the new words', async () => (await scenes())[0].component!.props.text.includes('while loop'));
await page.evaluate(() => (document.querySelector('[data-testid="scene-editor"] .sc-sw[title="iris"]') as HTMLElement).click());
await until('the new colour', async () => (await scenes())[0].component!.props.ground === 'iris');
[st] = await scenes();
assert.equal(st.component!.props.source.accent, 'iris');
// 3. Draw a place: the footage is framed and the camera goes there; a second box joins the same scene
await seek(page, 14.2); await sleep(500);
await tile('sc-go'); await draw(0.2, 0.18, 0.42, 0.3);
await until('the framed screen', async () => (await scenes()).some((c) => c.component!.component === 'FilmWindow'));
let win = (await scenes()).find((c) => c.component!.component === 'FilmWindow')!;
assert.equal(win.component!.props.camera.length, 2, 'start, then the place');
assert.ok(win.component!.props.camera[1].z > 1.3, 'the camera is close');
assert.ok(Math.abs(win.component!.props.slabs[0].media.from - win.start) < 0.1, 'the footage inside is in sync');
await seek(page, win.start + 2.4); await sleep(900); await shot('2-camera');
await tile('sc-mark'); await draw(0.3, 0.45, 0.6, 0.62);
await until('the outline', async () => ((await scenes()).find((c) => c.id === win.id)?.component!.props.marks ?? []).length === 1);
win = (await scenes()).find((c) => c.id === win.id)!;
const m = win.component!.props.marks[0].region, cam = win.component!.props.camera[1], slab = win.component!.props.slabs[0].r;
const back = ((slab.x + (m.x + m.w / 2) * slab.w - cam.x) * cam.z + 960) / 1920;
assert.ok(Math.abs(back - 0.45) < 0.04, `the outline sits where it was drawn on the zoomed picture (${back.toFixed(3)} of 0.45)`);
await seek(page, win.start + 3.6); await sleep(900); await shot('3-outline');
// 4. Chapters number themselves, and the roadmap knows them
for (const t of [24, 28]) { await seek(page, t); await sleep(300); const n = (await scenes()).length; await tile('sc-chapter'); await until(`chapter at ${t}`, async () => (await scenes()).length === n + 1); }
const cards = (await scenes()).filter((c) => c.component!.component === 'FilmChapter').sort((a, b) => a.start - b.start);
assert.deepEqual(cards.map((c) => [c.component!.props.to, c.component!.props.chapters.length]), [[0, 2], [1, 2]]);
// 5. Words picked in the transcript
await workspace(page, 'Captions and Graphics'); await sleep(600);
const picked = await page.evaluate(() => { const w = Array.from(document.querySelectorAll('.txt-word')) as HTMLElement[], i = w.findIndex((e) => /count/i.test(e.innerText)); return i < 0 ? null : [w[i - 2], w[i + 2]].map((e) => { const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); });
assert.ok(picked, 'the transcript is there');
await page.mouse.move(picked[0][0], picked[0][1]); await page.mouse.down(); await page.mouse.move(picked[1][0], picked[1][1], { steps: 6 }); await page.mouse.up(); await sleep(300);
await until('the bar', () => page.evaluate(() => !!document.querySelector('[data-testid="say-show"]'))); await shot('4-say-show');
const before = (await scenes()).length;
await page.evaluate(() => (Array.from(document.querySelectorAll('[data-testid="say-show"] button')) as HTMLElement[]).find((b) => b.innerText === 'Words over video')!.click());
await until('the words over the video', async () => (await scenes()).length === before + 1);
assert.ok((await scenes()).some((c) => c.component!.props.over));
const sounds = await page.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence), fx = new Set(st.project.items.filter((i: any) => /media\/film\/fx-/.test(i.path ?? '')).map((i: any) => i.id)); return s.audioTracks.flatMap((t: any) => t.clips).filter((c: any) => fx.has(c.itemId)).length as number; });
assert.deepEqual(errors, []);
console.log(`Scenes in the editor: all checks passed (${(await scenes()).length} scenes, ${sounds} sounds) → ${SHOTS}`);
await close();
