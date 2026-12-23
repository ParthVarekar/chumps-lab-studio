// Does the editor do what a hand expects? Real mouse and keys in a real browser, on a small sequence made for it.
//   node ../node_modules/tsx/dist/cli.mjs test/ui-work.mts [--port 4173] [--half 1|2]     (from app/, with the editor running; works on projects/_qa-ui, a copy of `showcase`)
// Each check stands for a mistake that was in the editor once (December 2026): a drag that ran away, a cut that could not be grabbed, a key that only
// worked on American keyboards, words that were lost.
import puppeteer from 'puppeteer-core';
import { cpSync, existsSync } from 'node:fs';

const args = process.argv.slice(2), port = args.includes('--port') ? args[args.indexOf('--port') + 1] : process.env.CLS_WEB_PORT ?? '4173', half = args.includes('--half') ? Number(args[args.indexOf('--half') + 1]) : 0, DIR = `D:/ChumpsLabStudio/projects/_qa-ui${half === 2 ? '-2' : ''}`, only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
if (!existsSync(DIR)) cpSync('D:/ChumpsLabStudio/projects/showcase', DIR, { recursive: true, filter: (f) => !/history|renders|[\\/]cache/.test(f) });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1600, height: 950 } });
const page = await browser.newPage(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
page.on('dialog', (d) => { errors.push(`a system dialog: ${d.message()}`); void d.dismiss(); });
let good = 0, bad = 0, parts = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
const part = async (name: string, f: () => Promise<void>) => { if (only && !name.includes(only)) return; if (half && (++parts > 6 ? 2 : 1) !== half) return; try { await f(); } catch (e) { check(false, name, (e as Error).message.slice(0, 200)); } };
const near = (a: number, b: number, by = 0.05) => Math.abs(a - b) <= by;

await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
await page.waitForSelector('.tl-lanes', { timeout: 30000 });
// tsx would otherwise put helpers into page code that do not exist there, so the page's side is text.
const js = <T,>(code: string) => page.evaluate(`(async () => { const st = () => window.__ed.getState(), seq = () => { const p = st().project; return p.sequences.find((s) => s.id === p.activeSequence); }, clips = (t) => seq().videoTracks.concat(seq().audioTracks).find((x) => x.id === t).clips, wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${code} })()`) as Promise<T>;
const settle = () => js('for (let i = 0; i < 60 && st().ghost; i++) await wait(50); await wait(30);');
/** A fresh sequence: three clips of 4 s next to each other on V1 (from 2 s), sound below them, one clip on V2, playhead at 0. */
const fresh = async () => {
	await js(`const it = st().project.items.find((i) => i.kind === 'video' && i.path), voice = st().project.items.find((i) => /narration\\.m4a$/.test(i.path ?? '')); st().set({ dialog: null, selection: [], tool: 'select', snap: true, linkedSelection: true, scrollX: 0, trimMode: false });
		await st().run([{ op: 'new_sequence', name: 'Hands ' + Date.now(), width: 1920, height: 1080, fps: 30, activate: true }], 'test');
		const V = seq().videoTracks.map((t) => t.id), A = seq().audioTracks.map((t) => t.id); const add = (track, at, dur, src) => ({ op: 'add_clip', track, itemId: it.id, at, duration: dur, srcIn: src });
		await st().run([add(V[0], 2, 4, 5), add(V[0], 6, 4, 20), add(V[0], 10, 4, 40), add(V[1], 3, 2, 60), { ...add(A[0], 2, 4, 5), itemId: voice.id }], 'test clips'); await st().run([{ op: 'link', ids: [clips(V[0])[0].id, clips(A[0])[0].id], linked: true }], 'link');
		st().set({ zoom: 60, scrollX: 0, history: [], historyAll: [], historyIndex: -1 }); st().seek(0); await wait(250);`);
};
const box = (n: number, track = 'V1') => js<{ x: number; y: number; w: number; h: number; id: string }>(`const c = clips('${track}')[${n}], r = document.querySelector('[data-clip="' + c.id + '"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, id: c.id };`);
const starts = (track = 'V1') => js<number[]>(`return clips('${track}').map((c) => +c.start.toFixed(3));`);
const drag = async (x: number, y: number, dx: number, dy = 0, o: { steps?: number; hold?: boolean } = {}) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx * 0.3, y + dy * 0.3, { steps: 3 }); await page.mouse.move(x + dx, y + dy, { steps: o.steps ?? 6 }); if (!o.hold) { await page.mouse.up(); await settle(); } };
const key = (k: string, code: string, mods = '') => js(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${code}', bubbles: true, cancelable: true, ${mods} })); await wait(120);`);

await part('timeline: dragging', async () => {
	await fresh();
	const c = await box(0, 'V2');
	await drag(c.x + c.w / 2, c.y + 10, 90);
	check(near((await starts('V2'))[0], 4.5), 'a clip goes exactly as far as the mouse', await starts('V2'));
	check((await js<number>('return st().history.length;')) === 1, 'and that is one step to undo', await js('return st().history.map((h) => h.note);'));
	const b = await box(0, 'V2');
	await drag(b.x + b.w / 2, b.y + 10, 86);
	check(near((await starts('V2'))[0], 6, 0.001), 'its start snaps to the cut below it', await starts('V2'));
	const e = await box(0, 'V2');
	await page.mouse.move(e.x + 40, e.y + 10); await page.mouse.down(); await page.mouse.move(e.x + 160, e.y + 10, { steps: 5 }); await sleep(60);
	const during = await js<number>(`return st().ghost ? st().ghost.sequences.find((s) => s.id === st().ghost.activeSequence).videoTracks[1].clips[0].start : -1;`);
	await page.keyboard.press('Escape'); await page.mouse.up(); await settle();
	check(during > 7 && near((await starts('V2'))[0], 6, 0.001), 'Escape in the middle of a drag takes it back', { during, now: await starts('V2') });
	const h = await js<number>('return st().history.length;');
	await page.mouse.click(e.x + 30, e.y + 10); await settle();
	check((await js<number>('return st().history.length;')) === h, 'a click changes nothing');
});

await part('timeline: edges', async () => {
	await fresh();
	const b = await box(1);
	await drag(b.x + 3, b.y + 20, 60);
	const s = await js<number[][]>(`return clips('V1').map((c) => [c.start, c.duration]);`);
	check(near(s[1][0], 7) && near(s[1][1], 3) && near(s[0][1], 4), 'right of a cut, the second clip is trimmed', s);
	const a = await box(0);
	await drag(a.x + a.w - 3, a.y + 20, -60);
	const t = await js<number[][]>(`return clips('V1').map((c) => [c.start, c.duration]);`);
	check(near(t[0][1], 3) && near(t[1][0], 7), 'left of it, the first one', t);
	check(near(await js<number>(`return clips('A1')[0].duration;`), 3), 'and its sound with it');
});

await part('timeline: scrolling while dragging', async () => {
	await fresh();
	const c = await box(0, 'V2'), lanes = await js<{ r: number }>(`const r = document.querySelector('.tl-lanes').getBoundingClientRect(); return { r: r.right };`);
	await page.mouse.move(c.x + 30, c.y + 10); await page.mouse.down(); await page.mouse.move(lanes.r - 60, c.y + 10, { steps: 6 }); await page.mouse.move(lanes.r - 8, c.y + 10, { steps: 3 }); await sleep(900);
	const x = await js<number>('return st().scrollX;'); await page.mouse.up(); await settle();
	const at = await js<{ start: number; under: number }>(`const z = st().zoom, c = clips('V2')[0], r = document.querySelector('.tl-lanes').getBoundingClientRect(); return { start: c.start, under: (${lanes.r - 8} - r.left + st().scrollX) / z - ${30 / 60} };`);
	check(x > 100, 'held at the edge, the timeline goes on moving', x);
	check(near(at.start, at.under, 0.2), 'and the clip is where the mouse let it go', at);
});

await part('timeline: selecting', async () => {
	await fresh();
	await js(`await st().run([{ op: 'set_track', id: 'V2', locked: true }], 'lock');`);
	const c = await box(0), d = await box(2);
	await page.mouse.move(c.x - 30, c.y - 60); await page.mouse.down(); await page.mouse.move(d.x + d.w + 30, d.y + 30, { steps: 8 }); await page.mouse.up(); await sleep(80);
	const sel = await js<string[]>('return st().selection;'), locked = await js<string>(`return clips('V2')[0].id;`);
	check(sel.length === 3 && !sel.includes(locked), 'a frame around clips leaves locked tracks alone', sel);
	await js(`st().set({ focus: 'timeline', selection: [] });`); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await sleep(80);
	check(!(await js<string[]>('return st().selection;')).includes(locked), 'so does Select All');
	await page.keyboard.press('Delete'); await settle();
	check((await js<number>(`return clips('V2').length;`)) === 1 && (await js<number>(`return clips('V1').length;`)) === 0, 'Delete removes what is selected and nothing else');
});

await part('timeline: zoom', async () => {
	await fresh();
	const r = await js<{ x: number; y: number }>(`const b = document.querySelector('.tl-body').getBoundingClientRect(), l = document.querySelector('.tl-lanes').getBoundingClientRect(); return { x: l.left + 400, y: b.top + 80 };`), at = () => js<number>(`const l = document.querySelector('.tl-lanes').getBoundingClientRect(); return (${r.x} - l.left + st().scrollX) / st().zoom;`), before = await at();
	await page.mouse.move(r.x, r.y); await page.keyboard.down('Control'); for (let i = 0; i < 5; i++) await page.mouse.wheel({ deltaY: -100 }); await page.keyboard.up('Control'); await sleep(150);
	check((await js<number>('return st().zoom;')) > 100, 'Ctrl and the wheel zoom', await js('return st().zoom;'));
	check(near(await at(), before, 0.15), 'and what is under the mouse stays there', [before, await at()]);
	check((await js<number>('return window.visualViewport.scale * 100;')) === 100, 'the page itself is not zoomed');
});

await part('monitor: things in the picture', async () => {
	await fresh();
	const stage = await js<{ x: number; y: number; w: number; h: number }>(`const r = document.querySelector('[data-panel="program"] .mon-stage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height };`);
	await js(`const n = await st().run([{ op: 'add_clip', track: 'V2', at: 0, duration: 2.9, name: 'Square', graphic: { layers: [{ id: 'sq', type: 'rect', name: 'Square', x: 400, y: 300, w: 400, h: 300, fill: '#ffb224', radius: 0, opacity: 1 }] } }], 'square'); st().set({ selection: [] }); st().seek(1); await wait(300);`);
	const k = stage.w / 1920, cx = stage.x + 600 * k, cy = stage.y + 450 * k, layer = () => js<{ x: number; y: number; w: number; h: number }>(`return (({ x, y, w, h }) => ({ x, y, w, h }))(clips('V2')[0].graphic.layers[0]);`);
	await page.mouse.click(cx, cy); await sleep(150);
	check((await js<string[]>('return st().selection;')).length === 1, 'a click on something in the picture selects it');
	await drag(cx, cy, 100, 40, { steps: 12 });
	const l = await layer();
	check(near(l.x, 400 + 100 / k, 6) && near(l.y, 300 + 40 / k, 6), 'dragged, it goes as far as the mouse and no further', { l, wanted: [400 + 100 / k, 300 + 40 / k] });
	const hx = stage.x + (l.x + l.w) * k, hy = stage.y + (l.y + l.h) * k;
	await drag(hx, hy, 50, 30);
	const m = await layer();
	check(near(m.w, l.w + 50 / k, 8) && near(m.h, l.h + 30 / k, 8) && near(m.x, l.x, 1), 'its corner makes it larger, the other corner stays', { l, m });
	await js(`st().set({ tool: 'type', selection: [] });`); await page.mouse.click(stage.x + stage.w * 0.7, stage.y + stage.h * 0.25); await page.waitForSelector('.db-text', { timeout: 4000 });
	await page.keyboard.type('Hello hands'); await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); await settle();
	const texts = await js<string[]>(`return seq().videoTracks.flatMap((t) => t.clips).flatMap((c) => c.graphic?.layers ?? []).filter((l) => l.type === 'text').map((l) => l.text + (l.hidden ? ' (hidden)' : ''));`);
	check(texts.length === 1 && texts[0] === 'Hello hands', 'the type tool writes into the picture', texts);
	await sleep(200); const t = await js<{ x: number; y: number } | null>(`const r = document.querySelector('[data-layer]:not([data-layer="sq"])')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;`);
	await page.mouse.click(t!.x, t!.y, { count: 2 }); await page.waitForSelector('.db-text', { timeout: 4000 }); await page.keyboard.type(' nobody wants'); await page.keyboard.press('Escape'); await settle();
	check((await js<string[]>(`return seq().videoTracks.flatMap((t) => t.clips).flatMap((c) => c.graphic?.layers ?? []).filter((l) => l.type === 'text').map((l) => l.text);`))[0] === 'Hello hands', 'Escape takes back what was typed');
});

await part('keys', async () => {
	await fresh();
	const c = await box(0, 'V2'); await drag(c.x + c.w / 2, c.y + 10, 90);
	await js('document.activeElement?.blur();');
	await key('z', 'KeyY', 'ctrlKey: true'); await settle();
	check(near((await starts('V2'))[0], 3), 'Ctrl+Z is the key with the Z on it (German keyboard)', await starts('V2'));
	await key('y', 'KeyZ', 'ctrlKey: true'); await settle();
	check(near((await starts('V2'))[0], 4.5), 'and Ctrl+Y the one with the Y', await starts('V2'));
	await js(`st().set({ playing: false }); return 0;`); { const r = await js<{ x: number; y: number }>(`const b = document.querySelector('.tl-zoom input').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };`); await page.mouse.click(r.x, r.y); await sleep(80); } await page.keyboard.press('Space'); await sleep(350);
	check(await js<boolean>('return st().playing;'), 'Space plays although a slider was used last'); await js('st().playPause(false); await wait(150);');
	await js(`const p = st(); for (let i = 0; i < 6; i++) void p.run([{ op: 'move', ids: [clips('V2')[0].id], delta: 1 / 30, trackDelta: 0, mode: 'overwrite', alone: true }], 'nudge ' + i); void p.undo(); await wait(900);`); await settle();
	check(near((await starts('V2'))[0], 4.5 + 5 / 30, 0.002), 'six quick edits and an undo arrive in order', await starts('V2'));
});

await part('copy and paste', async () => {
	await fresh();
	await js(`while (seq().videoTracks.length < 3) await st().run([{ op: 'add_track', kind: 'video' }], 't'); await st().run([{ op: 'add_clip', track: seq().videoTracks[2].id, at: 3, duration: 1, name: 'top', graphic: { layers: [] } }], 't'); st().set({ targets: [seq().videoTracks[1].id, 'A1'], selection: [clips('V1')[0].id, clips('V2')[0].id, seq().videoTracks[2].clips[0].id], focus: 'timeline' }); document.activeElement?.blur();`);
	const tracks = await js<number>('return seq().videoTracks.length;');
	await page.keyboard.down('Control'); await page.keyboard.press('c'); await page.keyboard.up('Control'); await js('st().seek(20); await wait(80);'); await page.keyboard.down('Control'); await page.keyboard.press('v'); await page.keyboard.up('Control'); await settle(); await sleep(200);
	const got = await js<number[]>(`return seq().videoTracks.map((t) => t.clips.filter((c) => c.start >= 19).length);`);
	check(got.reduce((a, b) => a + b, 0) === 3 && got.length === tracks + 1, 'pasted higher up, clips get the tracks they need instead of covering each other', got);
});

await part('sound', async () => {
	await fresh();
	await js(`st().show('meters'); st().seek(2.2); await wait(300); st().playPause(true); await wait(1500);`);
	const level = () => js<number>(`const m = [...document.querySelectorAll('[data-panel="meters"] .mtr-fill')].map((e) => 100 - parseFloat(e.style.clipPath.slice(6))); return Math.max(...m);`), loud = await level();
	await js('st().playPause(false); await wait(3200);');
	check(loud > 5 && (await level()) < 1, 'the meters move while it plays and sink when it stops', [loud, await level()]);
	check((await js<string>(`return document.querySelector('[data-panel="meters"] .mtr-readout').textContent;`)) === '–', 'and then show no number');
});

await part('transcript', async () => {
	await js(`const p = st().project, s = p.sequences.find((q) => !q.name.startsWith('Hands')); await st().run([{ op: 'activate_sequence', id: s.id }], 'back'); st().show('text'); await wait(500);`);
	const w = await js<{ a: { x: number; y: number }; b: { x: number; y: number }; long: number; n: number }>(`const e = [...document.querySelectorAll('.txt-word')], m = (x) => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }; return { a: m(e[2]), b: m(e[4]), long: Math.max(...seq().audioTracks.flatMap((t) => t.clips.map((c) => c.start + c.duration))), n: e.length };`);
	await page.mouse.move(w.a.x, w.a.y); await page.mouse.down(); await page.mouse.move(w.b.x, w.b.y, { steps: 6 }); await page.mouse.up(); await sleep(150);
	check((await js<number>(`return document.querySelectorAll('.txt-word.sel').length;`)) === 3, 'three words are selected by dragging', await js(`return document.querySelectorAll('.txt-word.sel').length;`));
	await page.keyboard.press('Delete'); await settle(); await sleep(250);
	const after = await js<{ n: number; note: string }>(`return { n: document.querySelectorAll('.txt-word').length, note: st().history.at(-1)?.note ?? '' };`);
	check(after.n <= w.n - 3, 'Delete cuts them out of the video', { before: w.n, ...after });
	await js(`await st().undo(); await wait(300);`);
	check((await js<number>(`return document.querySelectorAll('.txt-word').length;`)) === w.n, 'and undo brings them back');
	await js(`st().seek(9); await wait(200); st().playPause(true); await wait(1200);`); // (from 8 s on somebody talks without a pause)
	check((await js<number>(`return document.querySelectorAll('.txt-word.now').length;`)) <= 1 && (await js<boolean>(`for (let i = 0; i < 30; i++) { if (document.querySelector('.txt-word.now')) return true; await wait(50); } return false;`)), 'the word that is spoken lights up'); await js('st().playPause(false);');
});

await part('signs while working', async () => {
	await fresh();
	const c = await box(0, 'V2'); await page.mouse.move(c.x + 60, c.y + 10); await page.mouse.down(); await page.mouse.move(c.x + 120, c.y + 10, { steps: 4 }); await sleep(80);
	const sign = await js<{ text: string; paper: string; far: number }>(`const e = document.querySelector('.tl-dragtip'), r = e.getBoundingClientRect(); return { text: e.textContent, paper: getComputedStyle(e).backgroundColor, far: Math.abs(r.x - ${Math.round(c.x + 120)}) + Math.abs(r.y - ${Math.round(c.y + 10)}) };`);
	check(/^\+00:01:00/.test(sign.text) && sign.paper === 'rgb(246, 246, 242)' && sign.far < 90, 'a drag says how far it is, beside the mouse', sign); await page.keyboard.press('Escape'); await page.mouse.up(); await settle();
	const b = await box(1); await page.mouse.click(b.x + b.w - 3, b.y + 20); await sleep(120);
	check(await js<boolean>(`const e = document.querySelector('.clip-edge.out'); return !!e && getComputedStyle(e).borderRightWidth === '3px' && getComputedStyle(e).position === 'absolute';`), 'the edge that was clicked is marked'); await page.keyboard.press('Escape');
});

await part('sound, picture, search', async () => {
	await js(`document.querySelector('.hd-wtab[data-ws="Audio"]').click(); await wait(900);`);
	const f = await js<{ x: number; y: number; id: string; was: number }>(`const e = document.querySelector('.mix-strip [role="slider"], .mix-strip input[type="range"]'), r = e.getBoundingClientRect(), t = seq().audioTracks[0]; return { x: r.x + r.width / 2, y: r.y + r.height / 2, id: t.id, was: t.volume };`);
	await js(`document.querySelector('.mix-strip [role="slider"], .mix-strip input[type="range"]').focus(); st().set({ history: [], historyAll: [], historyIndex: -1 });`); await page.keyboard.press('ArrowDown'); await settle(); await sleep(700); await settle();
	const now = await js<{ v: number; steps: number }>(`return { v: seq().audioTracks[0].volume, steps: st().history.length };`); check(now.v < f.was && now.steps === 1, 'a fader goes down with the arrow key, as one step', { ...f, ...now }); await js('await st().undo();');
	await js(`document.querySelector('.hd-wtab[data-ws="Editing"]').click(); await wait(900);`); const size = () => js<number>(`return Math.round([...document.querySelectorAll('[data-panel="program"] .mon-stage *')].reduce((m, e) => Math.max(m, e.getBoundingClientRect().width), 0));`);
	const fit = await size(); await page.select('[data-panel="program"] .mon-zoom', '0.25'); await sleep(350); const small = await size(); await page.select('[data-panel="program"] .mon-zoom', 'fit'); await sleep(350);
	check(small < fit * 0.9 && Math.abs((await size()) - fit) <= 1, 'the picture can be made smaller and fitted again', { fit, small });
	await js(`st().show('effects'); await wait(400);`); await page.keyboard.down('Control'); await page.keyboard.press('f'); await page.keyboard.up('Control'); await sleep(500);
	check(await js<boolean>(`return !!document.activeElement?.closest('.pp-search');`), 'Ctrl+F finds a file even when another panel is in front'); await js('document.activeElement.blur();');
});

await part('recordings: bringing in and listening', async () => {
	const { spawnSync } = await import('node:child_process'), { mkdtempSync, rmSync } = await import('node:fs'), { ffmpegPath } = await import('@cls/engine/scripts/lib/ffmpeg'), tmp = mkdtempSync('D:/ChumpsLabStudio/tmp/ui-work-'), file = `${tmp}/from obs ${Date.now()}.mkv`;
	try {
		spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=60:d=3', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=3', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file], { windowsHide: true });
		await js(`st().show('project'); window.__told = []; const off = window.__ed.subscribe((s, p) => { if (s.uploads !== p.uploads) for (const u of s.uploads) window.__told.push(u.making !== undefined ? 'making' : u.pct < 100 ? 'copying' : 'looking'); }); window.__off = off; await wait(300);`);
		const before = await js<number>('return st().project.items.length;'); await ((await page.$('[data-panel="project"] input[type="file"]')) as unknown as { uploadFile: (f: string) => Promise<void> }).uploadFile(file);
		await js(`for (let i = 0; i < 200 && (st().project.items.length === ${before} || st().uploads.length); i++) await wait(50); window.__off();`);
		const it = await js<{ path: string; fps: number; id: string; told: string[]; left: number }>(`const it = st().project.items.at(-1); return { id: it.id, path: it.path, fps: it.fps, told: [...new Set(window.__told)], left: st().uploads.length };`);
		check(/^media\/from obs \d+\.mp4$/.test(it.path) && it.fps === 60 && it.told.includes('making') && it.left === 0, 'an MKV comes in as a file that plays, and the window says what it does', it);
		await js(`await st().run([{ op: 'remove_item', id: '${it.id}' }], 'clean up');`); rmSync(`${DIR}/${it.path}`, { force: true }); rmSync(`${DIR}/media/_thumbs/${it.path.slice(6)}.jpg`, { force: true });
	} finally { rmSync(tmp, { recursive: true, force: true }); }
	const ready = await js<boolean>(`const r = await fetch('/api/v2/packs', { headers: { 'X-Studio': '1' } }).then((x) => x.json()); return !!r.packs.find((p) => p.packId === 'speech')?.ready;`); if (!ready) { console.log('     (nothing on this PC can listen: that part is left out)'); return; }
	const said = await js<number>(`st().show('text'); await wait(400); return st().words.length;`); await js(`document.querySelector('[data-panel="text"] .txt-bar button[title="More"]').click(); await wait(150); [...document.querySelectorAll('.ctx-item')].find((x) => /Transcribe Again/.test(x.innerText)).click(); for (let i = 0; i < 100 && !document.querySelector('[data-testid="listening"]'); i++) await wait(50); await wait(700);`);
	const during = await js<string>(`return document.querySelector('[data-testid="listening"]')?.innerText ?? '';`); await js(`document.querySelector('[data-testid="listening"] button').click(); for (let i = 0; i < 100 && document.querySelector('[data-testid="listening"]'); i++) await wait(50);`);
	const end = await js<{ on: boolean; words: number; status: string }>(`return { on: !!document.querySelector('[data-testid="listening"]'), words: st().words.length, status: st().status };`);
	check(/Listening/.test(during) && !end.on && end.words === said && /^Stopped/.test(end.status), 'listening can be stopped, and the words that were there stay', { during, said, ...end });
});

await part('windows', async () => {
	await js(`st().set({ dialog: 'new-bin' }); await wait(200);`); await page.keyboard.type('A folder from the test'); await page.keyboard.press('Enter'); await settle(); await sleep(150);
	check(await js<boolean>(`return !document.querySelector('.modal') && st().project.bins.some((b) => b.name === 'A folder from the test');`), 'Enter in a window does what its button does');
	await js(`st().set({ dialog: 'settings' }); await wait(400);`); await page.keyboard.press('Escape'); await sleep(150);
	check(await js<boolean>(`return !document.querySelector('.modal');`), 'Escape closes a window');
	await js(`st().set({ dialog: 'about' }); await wait(300);`); for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
	check(await js<boolean>(`return !!document.activeElement.closest('.modal');`), 'Tab stays inside it'); await page.keyboard.press('Escape'); await sleep(100);
});

// what the test made goes again
await js(`const p = st().project; for (const s of p.sequences.filter((q) => q.name.startsWith('Hands'))) { const it = p.items.find((i) => i.sequenceId === s.id); if (it) await st().run([{ op: 'remove_item', id: it.id }], 'clean up'); } for (const b of st().project.bins.filter((x) => x.name === 'A folder from the test')) await st().run([{ op: 'remove_bin', id: b.id }], 'clean up');`).catch(() => undefined);
check(!errors.length, 'nothing went wrong on the way', errors.slice(0, 5));
await browser.close();
console.log(`\n${good} of ${good + bad} work`);
process.exit(bad ? 1 : 0);
