// Going through an Auto Edit piece by piece, with mouse and keyboard in the real editor: keep, take back, lock, scope, apply, one undo.
//   node ../node_modules/tsx/dist/cli.mjs test/review-ui.mts [shots]     (from app/, with the editor running; works on projects/_qa-review-ui, a copy of _qa-auto2)
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { api, close, open, PROJECTS, sleep, VIEW } from '../../promo/scripts/lib.mjs';

const FROM = `${PROJECTS}/_qa-auto2`, DIR = `${PROJECTS}/_qa-review-ui`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/review-ui';
if (!existsSync(DIR)) cpSync(FROM, DIR, { recursive: true, filter: (f) => !/history|renders|[\\/]cache/.test(f) });
copyFileSync(`${FROM}/studio.raw.json`, `${DIR}/studio.json`);
mkdirSync(SHOTS, { recursive: true });
await api('/api/v2/open', { dir: DIR, reload: true });
const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 }), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const until = async (what: string, test: () => Promise<unknown>, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(120); } await shot('failed'); throw new Error(`waited in vain for: ${what}`); };
const has = (selector: string) => page.evaluate((s) => !!document.querySelector(s), selector);
const press = async (selector: string, nth = 0) => {
	const b = await page.evaluate((s, n) => { const e = document.querySelectorAll(s)[n] as HTMLElement | undefined; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector, nth);
	assert.ok(b, `there is no ${selector}`);
	await page.mouse.click(b.x, b.y); await sleep(200);
};
const state = () => page.evaluate(() => {
	// (No named function in here: the page does not have tsx's helper for them.)
	const st = (window as any).__ed.getState(), [saved, shown] = [st.project, st.review?.shown.project ?? st.project].map((p: any) => { const s = p.sequences.find((q: any) => q.id === p.activeSequence), all = [...s.videoTracks, ...s.audioTracks].flatMap((t: any) => t.clips); return { clips: all.length, length: Math.max(...all.map((c: any) => c.start + c.duration)), locked: all.filter((c: any) => c.meta.locked).length, audio: JSON.stringify(s.audioTracks), look: s.look, camera: all.filter((c: any) => c.name.startsWith('Camera')).length }; });
	return { saved, shown, review: st.review ? { items: st.review.list.items.length, decided: st.review.decided, focus: st.review.focus, aside: st.review.aside.size } : null, time: st.time, playing: st.playing, status: st.status, history: st.historyAll.map((h: any) => h.note), at: st.historyIndex, selection: st.selection, canUndo: st.canUndo };
});
const rows = (kind: string) => page.evaluate((k) => (Array.from(document.querySelectorAll(`[data-testid="review-row"][data-kind="${k}"]`)) as HTMLElement[]).map((e) => ({ id: e.dataset.id!, state: e.dataset.state!, text: e.innerText.replace(/\s+/g, ' ') })), kind);

// An Auto Edit, then "Go through the edits".
const raw = await state();
await press('[data-testid="header-auto-btn"]'); await until('the dialog', () => has('[data-testid="auto-start"]')); await sleep(250);
await page.select('[data-testid="auto-style"]', 'pro-product-demo');
await page.evaluate(() => (document.querySelector('[data-testid=auto-mind-off]') as HTMLInputElement).click()); // (the rules choose: no model is needed for this)
await press('[data-testid="auto-start"]');
await until('the edit', () => has('[data-testid="auto-review"]'), 120000);
const made = await state();
await press('[data-testid="auto-review"]'); await until('the review', () => has('[data-testid="review-row"]')); await sleep(900); await shot('1-list');
let s = await state();
assert.ok(s.review && s.review.items > 25, 'every edit is in the list'); assert.ok(await has('[data-testid="review-bar"]'), 'the bar says that a review is open');
assert.deepEqual(s.shown, s.saved, 'at first it shows the edit as it is');
const total = s.review!.items;

// The mouse: a zoom goes, its sound with it. The same button again brings it back.
await press('[data-testid="review-kind-camera"]'); const zooms = await rows('camera');
assert.ok(zooms.length > 5);
await press(`[data-id="${zooms[1].id}"] .rv-go`); await sleep(500); await shot('2-one-zoom');
s = await state(); assert.equal(s.review!.focus, zooms[1].id); assert.ok(s.selection.length >= 1, 'its clips are selected on the timeline');
await press(`[data-id="${zooms[1].id}"] [data-testid="review-reject"]`); await sleep(300);
s = await state(); assert.equal(s.shown.camera, s.saved.camera - 1, 'the zoom is gone on screen'); assert.ok(s.shown.clips <= s.saved.clips - 2, 'and its sound'); assert.equal(s.saved.clips, made.saved.clips, 'nothing is saved yet');
await press(`[data-id="${zooms[1].id}"] [data-testid="review-reject"]`); s = await state(); assert.equal(s.shown.clips, s.saved.clips, 'the same button again brings it back');

// The keyboard, from the top: keep, take back, lock, each goes on to the next.
await press('[data-testid="review-kind-all"]'); await press('[data-testid="review-list"] .rv-go'); await page.evaluate(() => (document.querySelector('[data-testid="review-panel"]') as HTMLElement).focus());
const order = await page.evaluate(() => (Array.from(document.querySelectorAll('[data-testid="review-row"]')) as HTMLElement[]).map((e) => e.dataset.id!));
await page.keyboard.press('a'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('r'); await sleep(300);
s = await state(); assert.equal(s.review!.decided[order[0]], 'keep'); assert.equal(s.review!.decided[order[1]], 'reject'); assert.equal(s.review!.focus, order[2], 'the next one is shown');
await press(`[data-id="${order[1]}"] [data-testid="review-reject"]`);

// Cuts: the time comes back, and the playhead stays on its moment.
const cuts = [...await rows('cut'), ...await rows('speed')]; assert.ok(cuts.length >= 3, `cuts and faster parts (${cuts.length})`);
for (const c of cuts) await press(`[data-id="${c.id}"] [data-testid="review-reject"]`);
await sleep(300); s = await state(); assert.ok(Math.abs(s.shown.length - raw.saved.length) < 0.4, `all the time is back (${s.shown.length.toFixed(2)} of ${raw.saved.length.toFixed(2)} s)`); await shot('3-time-back');
// Playing an edit starts before it and stops after it.
const word = (await rows('picture'))[0]; await press(`[data-id="${word.id}"] .rv-act`); await until('it to play', async () => (await state()).playing, 6000); const from = (await state()).time; await until('it to stop by itself', async () => !(await state()).playing, 20000); s = await state(); assert.ok(s.time > from + 0.8 && s.time < from + 14, `played ${(s.time - from).toFixed(1)} s`);

// Nothing else can change meanwhile, and Ctrl+Z does not either.
await page.evaluate(() => (window as any).__ed.getState().run([{ op: 'add_marker', at: 1, name: 'x' }])); await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(200);
s = await state(); assert.ok(s.review && /being reviewed/.test(s.status), 'the editor says that a review is open');

// "Keep audio tracks" leaves them exactly as they were; then off again.
await press('[data-testid="review-audio"]'); await sleep(300); s = await state(); assert.equal(s.shown.audio, raw.saved.audio, 'the audio tracks are as before the edit'); assert.ok(s.review!.aside > 3); await shot('4-keep-audio'); await press('[data-testid="review-audio"]');

// A lock, then apply: one undo step instead of the edit.
await press('[data-testid="review-kind-camera"]'); await press(`[data-id="${zooms[0].id}"] [data-testid="review-lock"]`); await sleep(200); await shot('5-before-apply');
await press('[data-testid="review-apply"]'); await until('saving', async () => !(await state()).review, 60000); await sleep(800); await shot('6-applied');
s = await state(); assert.ok(Math.abs(s.saved.length - raw.saved.length) < 0.4, 'what was shown is saved'); assert.ok(s.saved.locked >= 1, 'the locked zoom is locked'); assert.equal(s.saved.camera, made.saved.camera, 'the zooms stay'); assert.equal(s.history.length, made.history.length, 'it takes the place of the edit in the history'); assert.match(s.history.at(-1)!, new RegExp(`${total - cuts.length} of ${total} edits`));
await page.evaluate(() => (window as any).__ed.getState().undo()); await until('one undo', async () => (await state()).saved.clips === raw.saved.clips); s = await state(); assert.equal(s.saved.audio, raw.saved.audio); assert.equal(s.saved.look, raw.saved.look, 'one undo takes all of it back');
await page.evaluate(() => (window as any).__ed.getState().redo()); await sleep(500);

// From the menu, and closing without a change.
await page.evaluate(() => { (window as any).__ed.setState({ selection: [] }); }); await press('.mb-item', 1); await sleep(150); await page.evaluate(() => { const m = (Array.from(document.querySelectorAll('.ctx-item')) as HTMLElement[]).find((e) => /Review the Last Edit/.test(e.innerText)); m?.click(); }); await until('the review from the menu', () => has('[data-testid="review-bar"]')); s = await state(); const clips = s.saved.clips;
await press('[data-testid="review-close"]'); await until('closing', async () => !(await has('[data-testid="review-bar"]'))); assert.equal((await state()).saved.clips, clips, 'closing changes nothing');

// What the assistant proposes is not saved yet: "Review each", take one back, apply. (Its answer comes from here, so no model is needed.)
const now = await api('/api/v2/open', { dir: DIR }), ops = [{ op: 'add_marker', at: 3, name: 'One' }, { op: 'add_marker', at: 9, name: 'Two' }, { op: 'extract', from: 30, to: 32 }];
await page.setRequestInterception(true);
page.on('request', (q) => { if (q.url().endsWith('/api/v2/assistant')) void q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: 'Two markers and a cut', ops, notes: [], rev: now.rev, summaries: ['Marker', 'Marker', 'Cut'], via: 'test' }) }); else void q.continue(); });
await page.evaluate(() => (window as any).__ed.getState().show('assistant')); await until('the assistant', () => has('.assistant-panel textarea')); await sleep(300); await press('.assistant-panel textarea'); await page.keyboard.type('Two markers and a cut'); await page.keyboard.press('Enter');
await until('the proposal', () => has('[data-testid="assistant-review"]')); await press('[data-testid="assistant-review"]'); await until('its review', () => has('[data-testid="review-bar"]')); await sleep(300);
s = await state(); assert.equal(s.review!.items, 3); assert.ok(Math.abs(s.saved.length - s.shown.length - 2) < 0.1, 'the proposal is shown, and nothing is saved'); await shot('7-proposal');
const two = (await rows('change')).find((x) => /Two/.test(x.text))!; await press(`[data-id="${two.id}"] [data-testid="review-reject"]`); const length = s.saved.length, steps = s.history.length;
await press('[data-testid="review-apply"]'); await until('saving', async () => !(await state()).review); await sleep(400); s = await state();
assert.ok(Math.abs(length - s.saved.length - 2) < 0.1, 'the cut is saved'); assert.equal(s.history.length, steps + 1, 'as one new step');
assert.deepEqual(await page.evaluate(() => { const st = (window as any).__ed.getState(), q = st.project.sequences.find((x: any) => x.id === st.project.activeSequence); return q.markers.map((m: any) => m.name).filter((n: string) => n === 'One' || n === 'Two'); }), ['One'], 'without the marker that was taken back');
await page.evaluate(() => (window as any).__ed.getState().show('assistant')); await sleep(300);
assert.ok(await page.evaluate(() => /Done\./.test((document.querySelector('.as-msgs') as HTMLElement).innerText)), 'the assistant knows that it was applied');
assert.deepEqual(errors, []);
console.log(`Going through an edit: all checks passed (${total} edits, ${cuts.length} of them cuts and faster parts) → ${SHOTS}`);
await close();
