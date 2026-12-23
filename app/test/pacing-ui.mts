// The Pacing panel, used with the mouse in the real editor.
//   node ../node_modules/tsx/dist/cli.mjs test/pacing-ui.mts [shots]     (from app/, with the editor running; works on projects/_qa-pacing-ui, a copy of rocket-countdown)
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { api, close, open, ops, PROJECTS, seek, sleep, VIEW } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-pacing-ui`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/pacing-ui';
if (!existsSync(DIR)) cpSync(`${PROJECTS}/rocket-countdown`, DIR, { recursive: true });
mkdirSync(SHOTS, { recursive: true });
type C = { id: string; start: number; duration: number; name: string; speed: number; component?: { component: string; props: Record<string, any> } };
const { project } = await api('/api/v2/open', { dir: DIR, reload: true }), s0 = project.sequences.find((s: any) => s.id === project.activeSequence);
const ids = [...s0.videoTracks, ...s0.audioTracks].flatMap((t: any) => t.clips.map((c: C) => c.id));
if (ids.length) await ops(DIR, [{ op: 'delete', ids }], 'Start over');
await ops(DIR, [{ op: 'place', itemId: 'i1', at: 0, video: 'V1', audio: 'A1' }, { op: 'set_sequence', look: 'launch' }], 'Place the recording');

const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 }), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.evaluate(() => { localStorage.setItem('cls.pacing.target', 'normal'); localStorage.setItem('cls.pacing.carries', '0'); });
await page.reload({ waitUntil: 'load' });
const clips = (): Promise<C[]> => page.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence); return s.videoTracks.flatMap((t: any) => t.clips); });
const until = async (what: string, test: () => Promise<unknown>, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(150); } await shot('failed'); throw new Error(`waited in vain for: ${what} (status: ${await page.evaluate(() => (window as any).__ed.getState().status)})`); };
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const rows = () => page.evaluate(() => (Array.from(document.querySelectorAll('[data-testid="pacing-row"]')) as HTMLElement[]).map((r) => r.innerText.replace(/\s+/g, ' ')));
const press = async (selector: string, nth = 0) => { const b = await page.evaluate((s, n) => { const e = document.querySelectorAll(s)[n] as HTMLElement | undefined; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector, nth); assert.ok(b, `${selector} is there`); await page.mouse.click(b.x, b.y); };

await until('the project', () => page.evaluate(() => !!(window as any).__ed?.getState().project && document.querySelectorAll('.dv-default-tab').length > 5)); await sleep(500);
// 1. The panel opens from its tab and finds the flat stretches of a raw recording
await page.evaluate(() => { const t = (Array.from(document.querySelectorAll('.dv-default-tab')) as HTMLElement[]).find((e) => e.textContent?.trim() === 'Pacing'); t?.setAttribute('data-testid', 'pacing-tab'); });
await press('[data-testid="pacing-tab"]');
await until('the panel', async () => (await rows()).length > 0);
await until('the recording to be read', () => page.evaluate(() => !/Reading the recording/.test(document.querySelector('[data-testid="pacing-panel"]')?.textContent ?? '')));
const before = await rows(); await sleep(400); await shot('1-raw');
assert.ok(before.length >= 1 && before.every((r) => /\d:\d\d/.test(r)), before.join(' | '));
// 2. A click on the graph moves the playhead, a row does too
const g = await page.evaluate(() => { const r = document.querySelector('[data-testid="pacing-graph"]')!.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
await page.mouse.click(g.x + g.w * 0.5, g.y + g.h / 2); await sleep(250);
const time = () => page.evaluate(() => (window as any).__ed.getState().time as number), length = Math.max(...(await clips()).map((c) => c.start + c.duration));
assert.ok(Math.abs((await time()) - length / 2) < 0.6, `the playhead is in the middle (${await time()} of ${length})`);
await press('.pc-where'); await sleep(200); assert.ok((await time()) < 0.2, 'and back at the first stretch');
// 3. One click fixes a stretch: something lands in it, and one undo takes it away again
const count = (await clips()).length, label = await page.evaluate(() => (document.querySelector('[data-testid="pacing-fix"]') as HTMLElement).innerText);
await press('[data-testid="pacing-fix"]');
await until('the fix', async () => (await clips()).length > count);
await sleep(900); await shot('2-one-fix');
const made = (await clips()).filter((c) => c.component);
assert.equal(made.length, 1, `${label} made one graphic`); assert.ok((await rows()).join() !== before.join(), 'the list follows');
await page.evaluate(() => (window as any).__ed.getState().undo()); await until('undo', async () => (await clips()).length === count);
await page.evaluate(() => (window as any).__ed.getState().redo()); await until('redo', async () => (await clips()).length > count);
// 4. Fix after fix until nothing is flat any more (without drawing boxes)
let clicks = 1;
for (; clicks < 14; clicks++) {
	const todo = await page.evaluate(() => (Array.from(document.querySelectorAll('[data-testid="pacing-row"]')) as HTMLElement[]).map((r) => (r.querySelector('[data-testid="pacing-fix"]') as HTMLElement | null)?.innerText ?? ''));
	const n = todo.findIndex((l) => l && l !== 'Camera to a place');
	if (n < 0) break;
	const was = JSON.stringify(await clips());
	await press('[data-testid="pacing-fix"]', n); await until(`fix ${clicks + 1}: ${todo[n]}`, async () => JSON.stringify(await clips()) !== was); await sleep(500);
}
const left = await rows(); await seek(page, 6); await sleep(900); await shot('3-all-fixes');
const nums = await page.evaluate(() => (document.querySelector('.pc-nums') as HTMLElement).innerText.replace(/\s+/g, ' '));
console.log(`${clicks} clicks: ${nums}\n  left: ${left.join(' | ') || 'nothing'}`);
// 5. Another idea: the button changes to the next suggestion; the targets change the limit
await press('.pc-seg button', 2); await sleep(300); const dense = (await rows()).length; assert.ok(dense >= left.length, 'a denser target finds more');
if (await page.evaluate(() => !!document.querySelector('[aria-label="Another idea"]'))) { const a = await page.evaluate(() => (document.querySelector('[data-testid="pacing-fix"]') as HTMLElement).innerText); await press('[aria-label="Another idea"]'); await sleep(200); assert.notEqual(await page.evaluate(() => (document.querySelector('[data-testid="pacing-fix"]') as HTMLElement).innerText), a, 'another idea'); }
await shot('4-dense');
await press('.pc-seg button', 1);
assert.deepEqual(errors, []);
console.log(`Pacing in the editor: all checks passed → ${SHOTS}`);
await close();
