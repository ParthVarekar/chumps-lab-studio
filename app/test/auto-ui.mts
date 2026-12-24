// Auto Edit from its button, with the mouse in the real editor: settings, progress, report, one undo.
//   node ../node_modules/tsx/dist/cli.mjs test/auto-ui.mts [shots]     (from app/, with the editor running; works on projects/_qa-auto-ui, a copy of rocket-countdown)
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { api, close, open, PROJECTS, sleep, VIEW } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-auto-ui`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/auto-ui';
if (!existsSync(DIR)) cpSync(`${PROJECTS}/rocket-countdown`, DIR, { recursive: true });
copyFileSync(`${PROJECTS}/rocket-countdown/studio.json`, `${DIR}/studio.json`);
mkdirSync(SHOTS, { recursive: true });
await api('/api/v2/open', { dir: DIR, reload: true });
const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 }), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const until = async (what: string, test: () => Promise<unknown>, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(150); } await shot('failed'); throw new Error(`waited in vain for: ${what}`); };
const press = async (selector: string, nth = 0) => { const b = await page.evaluate((s, n) => { const e = document.querySelectorAll(s)[n] as HTMLElement | undefined; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector, nth); assert.ok(b, `${selector} is there`); await page.mouse.click(b.x, b.y); };
const state = () => page.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence); return { clips: [...s.videoTracks, ...s.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0), look: s.look as string, style: st.project.style?.inputs.preset as string | undefined, time: st.time as number, undo: st.canUndo as boolean }; });

const raw = await state();
await press('[data-testid="header-auto-btn"]'); await until('the dialog', () => page.evaluate(() => !!document.querySelector('[data-testid="auto-start"]'))); await sleep(250); await shot('1-settings');
await page.select('[data-testid="auto-style"]', 'launch-film');
// Who chooses the lines: three ways, none of which is ever taken away because another is missing. (Here none: the others are tried in minds.test.mts.)
await until('who is there', () => page.evaluate(() => !/…$/.test(document.querySelector('[data-testid=auto-mind-mine]')!.closest('label')!.textContent ?? '…')), 15000);
assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll('.ae-mind-row b'), (b) => b.textContent)).then((l) => [l[0], l[1], /^My (AI plan|online AI)$/.test(l[2] ?? '')]), ['No model', 'Qwen', true]);
await press('[data-testid="auto-mind-off"]'); assert.ok(await page.evaluate(() => (document.querySelector('[data-testid=auto-mind-off]') as HTMLInputElement).checked && !(document.querySelector('[data-testid=auto-start]') as HTMLButtonElement).disabled)); await shot('1b-no-model');
await press('[data-testid="auto-start"]');
await until('the edit', () => page.evaluate(() => !!document.querySelector('[data-testid="auto-shots"]')), 90000); await sleep(400); await shot('2-report');
const done = await state(); assert.match(await page.evaluate(() => (document.querySelector('.modal') as HTMLElement).innerText), /Fixed rules chose the lines that matter, no model\./); assert.equal(await page.evaluate(() => localStorage.getItem('cls.auto.mind')?.replace(/"/g, '')), 'off', 'the choice is remembered');
assert.ok(done.clips > raw.clips + 5, `clips were made (${raw.clips} → ${done.clips})`); assert.equal(done.look, 'launch'); assert.equal(done.style, 'launch-film');
await press('[data-testid="auto-shots"] button', 2); await sleep(500); assert.ok((await state()).time > 1, 'a shot in the list moves the playhead');
await press('.modal-foot .btn.primary'); await until('the dialog to close', () => page.evaluate(() => !document.querySelector('.modal'))); await sleep(900); await shot('3-timeline');
await page.evaluate(() => (window as any).__ed.getState().undo()); await until('one undo', async () => (await state()).clips === raw.clips);
assert.equal((await state()).look, raw.look, 'the look comes back too');
await page.evaluate(() => (window as any).__ed.getState().redo()); await until('redo', async () => (await state()).clips === done.clips);
// Again: its own clips are replaced, not doubled. Then stopped half-way: nothing changes.
const start = async () => { const r = await api('/api/v2/auto-edit', { dir: DIR, style: 'current', model: 'off' }); for (;;) { const j = await api('/api/v2/auto-edit/status', { jobId: r.jobId }); if (j.state !== 'running') return j; await sleep(100); } };
const again = await start(); assert.equal(again.state, 'done'); await sleep(500);
assert.ok(Math.abs((await state()).clips - done.clips) <= 4, `a second run replaces the first (${done.clips} → ${(await state()).clips})`);
const before = (await state()).clips, r = await api('/api/v2/auto-edit', { dir: DIR, style: 'current', model: 'off' }); await api('/api/v2/auto-edit/cancel', { jobId: r.jobId });
for (;;) { const j = await api('/api/v2/auto-edit/status', { jobId: r.jobId }); if (j.state !== 'running') { assert.ok(['cancelled', 'done'].includes(j.state)); break; } await sleep(50); }
assert.ok(Math.abs((await state()).clips - before) <= 4);
assert.deepEqual(errors, []);
console.log(`Auto Edit in the editor: all checks passed → ${SHOTS}`);
await close();
