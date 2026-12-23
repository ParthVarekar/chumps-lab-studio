// The Style panel in the real editor, with the mouse and the keyboard: say it, a proposal, a question, a change, browse, adjust, and undo.
//   node ../node_modules/tsx/dist/cli.mjs test/style-ui.mts [shots]     (from app/, with the editor running; works on a copy, projects/_qa-style-ui)
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { STYLE_CATALOGUE } from '../shared/style';
import { api, close, open, PROJECTS, sleep, VIEW } from '../../promo/scripts/lib.mjs';

const DIR = `${PROJECTS}/_qa-style-ui`, SHOTS = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/style-ui';
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(DIR)) cpSync(`${PROJECTS}/_qa-auto-ui`, DIR, { recursive: true });
await api('/api/v2/open', { dir: DIR, reload: true });
const page = await open(DIR, { ...VIEW, deviceScaleFactor: 1.5 }), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` as `${string}.png` });
const until = async (what: string, test: () => Promise<unknown>, ms = 45000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return; await sleep(120); } await shot('failed'); throw new Error(`waited for ${what}`); };
const press = async (sel: string) => {
	const b = await page.evaluate((s) => { const e = s.startsWith('text:') ? Array.from(document.querySelectorAll('.st-panel button, .st-panel .scrub, .modal button')).find((x) => x.textContent?.trim() === s.slice(5)) : document.querySelector(s); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
	if (!b) { await shot('failed'); throw new Error(`there is no ${sel}`); }
	await page.mouse.click(b.x, b.y); await sleep(150);
};
const text = (sel: string) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel), count = (sel: string) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
type Now = { preset: string; traits: string[]; knobs: { path: string; value: unknown }[]; look: string; rev: number };
const now = () => page.evaluate(() => { const st = (window as never as { __ed: { getState: () => { project: { style?: { inputs: Now }; sequences: { id: string; look: string }[]; activeSequence: string }; rev: number } } }).__ed.getState(), p = st.project; return { ...(p.style?.inputs ?? { preset: '', traits: [], knobs: [] }), look: p.sequences.find((q) => q.id === p.activeSequence)!.look, rev: st.rev } as Now; }) as Promise<Now>;
const undo = async () => { const r = (await now()).rev; await page.evaluate(() => { void (window as never as { __ed: { getState: () => { undo: () => void } } }).__ed.getState().undo(); }); await until('an undo', async () => (await now()).rev > r); };
const all = async () => { await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); };
const say = async (what: string) => { await press('[data-testid="style-say"]'); await page.keyboard.type(what); await page.keyboard.press('Enter'); };
const answered = async (n: number) => until('an answer', async () => (await count('.st-offer, .st-ask, .st-done:not(.dim)')) >= n && !(await count('.st-done.dim')));

await press('[data-testid="header-style-btn"]'); await until('the panel', () => count('.st-panel')); const start = await now();
// ---- say it: a proposal that respects "no memes", and nothing changes before it is used
await press('[data-testid="style-tab-say"]'); await say("it's for Shorts, make it fun, no memes"); await answered(1); await shot('1-proposal');
assert.equal(await count('.st-offer'), 1); assert.match(await text('.st-said'), /no memes/); assert.equal(await count('.st-offer .st-mini'), 2, 'two others to compare');
assert.equal((await now()).rev, start.rev, 'nothing changed yet');
await press('[data-testid="style-use"]'); await until('the style', async () => (await now()).rev > start.rev); const used = await now();
assert.ok(used.traits.includes('humor-no-memes')); assert.ok(used.look !== start.look, 'the look comes with it'); assert.equal(await text('[data-testid="style-use"]'), 'In use'); await sleep(500); await shot('2-used');
assert.ok((await text('[data-testid="header-style-btn"]')) === (await text('[data-testid="style-name"]')), 'the header names it');
// ---- a change of the style there is
await say('a bit calmer, fewer zooms'); await answered(2); await until('the change', async () => (await now()).traits.includes('energy-calmer')); const changed = await now();
assert.equal(changed.preset, used.preset); assert.deepEqual(changed.traits, ['humor-no-memes', 'camera-fewer-zooms', 'energy-calmer']); await shot('3-changed');
await undo(); assert.deepEqual((await now()).traits, used.traits, 'one undo each');
// ---- a vague wish gets a question, and its answer is applied
await say('make it good'); await answered(3); assert.equal(await count('.st-ask'), 1); assert.ok(await count('.st-ask .st-mini') >= 2); await shot('4-question');
await press('.st-ask .st-mini:nth-child(2)'); await until('the answer', async () => (await now()).preset !== used.preset); await undo();
// ---- browse
await press('[data-testid="style-tab-browse"]'); assert.equal(await count('.st-card'), 40); await sleep(700); await shot('5-browse');
await press('[data-testid="style-find"]'); await page.keyboard.type('chess'); await sleep(200); assert.ok((await count('.st-card')) >= 1 && (await count('.st-card')) < 6); await shot('6-found');
await all(); await page.keyboard.type('old computer tapes'); await sleep(200); assert.ok((await count('.st-card')) >= 1, 'the closest ones when no word fits'); await all(); await page.keyboard.press('Delete');
await press('[data-testid="style-doc-documentary"]'); await until('the documentary', async () => (await now()).preset === 'doc-documentary'); await sleep(600); await shot('7-documentary');
assert.equal((await now()).look, STYLE_CATALOGUE.presets['doc-documentary']!.look);
// ---- adjust: a trait, what it rules out, a setting, and back again
await press('[data-testid="style-tab-adjust"]'); await sleep(200); await shot('8-adjust');
const disabled = (id: string) => page.evaluate((i) => (document.querySelector(`[data-testid="trait-${i}"]`) as HTMLButtonElement).disabled, id), title = (id: string) => page.evaluate((i) => (document.querySelector(`[data-testid="trait-${i}"]`) as HTMLButtonElement).title, id);
assert.ok(await disabled('captions-top')); assert.match(await title('captions-top'), /captions first/);
await press('[data-testid="trait-captions-karaoke"]'); await until('karaoke', async () => (await now()).traits.includes('captions-karaoke')); assert.ok(!(await disabled('captions-top')));
assert.match(await title('captions-line'), /takes the place of: Captions that light up/); await press('[data-testid="trait-captions-line"]'); await until('the plain line', async () => (await now()).traits.join() === 'captions-line');
for (const t of ['energy-calmer', 'sound-music-off', 'transitions-hard-cuts']) { await press(`[data-testid="trait-${t}"]`); await until(t, async () => (await now()).traits.includes(t)); }
assert.ok(await disabled('color-warm-film')); assert.match(await title('color-warm-film'), /Four changes/); assert.ok(!(await disabled('energy-punchier')), 'one that replaces another still works');
await page.evaluate(() => { const row = Array.from(document.querySelectorAll('.st-knob')).find((x) => x.textContent?.startsWith('Zoom in takes'))!; row.scrollIntoView({ block: 'center' }); (row.querySelector('.scrub') as HTMLElement).setAttribute('data-me', '1'); });
await press('[data-me]'); await all(); await page.keyboard.type('9'); await page.keyboard.press('Enter'); await until('the setting', async () => (await now()).knobs.some((k) => k.path === 'camera.zoom.inFrames' && k.value === 9)); await sleep(300); await shot('9-settings');
await press('.st-reset'); await until('back', async () => !(await now()).knobs.length);
await press('.st-now .st-chip'); await until('a trait taken out at the top', async () => (await now()).traits.length === 3);
// ---- like that video: measured, offered, and the file is gone
await press('[data-testid="style-tab-say"]'); const offers = await count('.st-offer'), at = (await now()).rev, input = await page.$('[data-testid="style-file"]');
await (input as unknown as { uploadFile: (...f: string[]) => Promise<void> }).uploadFile(process.argv[3] ?? 'D:/ChumpsLabStudio/cache/auto/rocket-auto.mp4');
await until('the measuring', () => count('.st-probe progress')); await sleep(1200); await shot('11-measuring');
await until('what was measured', async () => (await count('.st-offer')) > offers, 90000); await sleep(400); await shot('12-measured');
assert.match(await text('[data-testid="style-measured"]'), /times a minute/); assert.equal((await now()).rev, at, 'nothing changed yet');
console.log(`   ${(await text('.st-offer:last-of-type .st-offer-head b'))}: ${(await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="style-measured"] dt')).map((d) => `${d.textContent} ${d.nextElementSibling?.textContent}`).join(' | ')))}`);
assert.equal(readdirSync('D:/ChumpsLabStudio/cache/reference').filter((f) => f.endsWith('.mp4')).length, 0, 'the video was thrown away');
// ---- everything back
for (let i = 0; i < 30 && (await now()).preset !== start.preset; i++) await undo();
assert.equal((await now()).look, start.look);
// ---- Auto Edit offers all styles, by family, and follows the chosen one
await press('[data-testid="style-edit-again"]'); await until('the dialog', () => count('.modal')); await sleep(500); await shot('10-auto-edit');
assert.ok((await count('.modal optgroup')) >= 10 && (await count('.modal optgroup option')) === 40); assert.ok(await count('[data-testid="auto-style-about"] img'));
await page.keyboard.press('Escape');
assert.deepEqual(errors, []);
console.log(`Style panel: all checks passed → ${SHOTS}`);
await close();
