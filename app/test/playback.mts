// Playback feel: does Play start at once, does Pause/Play behave on every input, and does audio stay in sync without
// jumps? Runs the real editor in headless Chrome (headless pages count as visible, so the Player's frame loop runs at
// full speed; a hidden browser tab would throttle it). Needs the studio server on CLS_WEB_PORT (default 4173).
//   node ../node_modules/tsx/dist/cli.mjs test/playback.mts [project-dir]
// Checks (thresholds in brackets):
//   Program monitor: press Play → first new frame [< 90 ms after the first play], 1.8 s of playback ≈ 1.8 s
//   audio while playing: no backward jumps (heard as repeats), no audio element rebuilt on Play/Pause, drift [< 45 ms]
//   keys: Space after clicking the Play button toggles once; holding Space toggles once; quick taps end right
//   Source monitor: first new frame [< 90 ms], its audio element live (unmuted, playing)
import puppeteer from 'puppeteer-core';

const project = process.argv[2] ?? 'D:/ChumpsLabStudio/projects/showcase';
const port = Number(process.env.CLS_WEB_PORT ?? 4173);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1600, height: 900 } });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[page error]', String(e).slice(0, 200)));
await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(project)}`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 6000));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => { results.push({ name, ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(46)} ${detail}`); };

// Page code is passed as strings: tsx would otherwise inject helpers that don't exist inside the page.
// ------------------------------------------------------------------ Program monitor: start latency, audio jumps and rebuilds
const prog = await page.evaluate(`(async () => {
	const P = { created: 0, jumps: [] };
	const oc = document.createElement.bind(document);
	document.createElement = (t, o) => { const el = oc(t, o); if (String(t).toLowerCase() === 'audio') P.created++; return el; };
	const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
	Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { get() { return d.get.call(this); }, set(v) { if (this.tagName === 'AUDIO' && window.__ed.getState().playing) P.jumps.push(v - d.get.call(this)); d.set.call(this, v); }, configurable: true });
	const st = () => window.__ed.getState(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
	st().seek(30); await wait(800);
	const first = [], played = []; let createdOnPlay = 0;
	for (let i = 0; i < 6; i++) {
		const before = P.created; const a = performance.now(); const t0 = st().time; st().playPause(true); let f = 3000;
		await new Promise((r) => { const iv = setInterval(() => { if (st().time > t0 + 0.001) { f = performance.now() - a; clearInterval(iv); r(); } }, 2); setTimeout(() => { clearInterval(iv); r(); }, 3000); });
		await wait(Math.max(0, 150 - (performance.now() - a)));
		if (i > 0) createdOnPlay += P.created - before; // resuming must reuse the audio loaded while paused (clips entering later get new elements, rightly)
		await wait(1650); played.push(st().time - t0); st().playPause(false); await wait(400);
		first.push(Math.round(f));
	}
	const drift = []; st().playPause(true); for (let i = 0; i < 10; i++) { await wait(500); for (const x of (window.__audioPreview && window.__audioPreview.driftMs) || []) drift.push(x); } st().playPause(false); await wait(300);
	return { first, played, createdOnPlay, backward: P.jumps.filter((j) => j < -0.05).length, bigJumps: P.jumps.filter((j) => Math.abs(j) > 0.05).length, drift };
})()`) as { first: number[]; played: number[]; createdOnPlay: number; backward: number; bigJumps: number; drift: number[] };
const warm = prog.first.slice(1);
check('Program: Play → first frame (warm)', Math.max(...warm) < 90, `${warm.join(', ')} ms (first play after load: ${prog.first[0]} ms)`);
check('Program: plays in real time', prog.played.every((p) => Math.abs(p - 1.8) < 0.15), prog.played.map((p) => p.toFixed(2)).join(', ') + ' s in 1.8 s');
check('Audio: no jumps while playing (no repeats)', prog.backward === 0 && prog.bigJumps === 0, `${prog.backward} backward, ${prog.bigJumps} over 50 ms`);
check('Audio: not rebuilt on Play/Pause', prog.createdOnPlay === 0, `${prog.createdOnPlay} audio elements created in the 150 ms after resuming`);
check('Audio: in sync with the picture', prog.drift.length > 0 && prog.drift.every((x) => Math.abs(x) < 45), prog.drift.length ? `drift ${Math.min(...prog.drift)}…${Math.max(...prog.drift)} ms` : 'no drift samples');

// ------------------------------------------------------------------ keys and the Play button
const playing = () => page.evaluate('window.__ed.getState().playing') as Promise<boolean>;
await page.evaluate('window.__ed.getState().seek(40)'); await sleep(700);
const btn = await page.$('[data-panel="program"] .mon-buttons .play');
await btn!.click(); await sleep(500);
const a1 = await playing();
await page.keyboard.press('Space'); await sleep(450);
const a2 = await playing();
check('Click Play, then Space (button focused)', a1 && !a2, `after click: ${a1 ? 'playing' : 'paused'}, after Space: ${a2 ? 'playing' : 'paused'}`);
await page.keyboard.down('Space'); for (let i = 0; i < 8; i++) { await sleep(35); await page.keyboard.down('Space'); } await page.keyboard.up('Space'); await sleep(450);
const a3 = await playing();
await page.keyboard.press('Space'); await sleep(400);
const a4 = await playing();
check('Holding Space toggles once', a3 && !a4, `held: ${a3 ? 'playing' : 'paused'}, next tap: ${a4 ? 'playing' : 'paused'}`);
for (let i = 0; i < 5; i++) { await page.keyboard.press('Space'); await sleep(90); }
await sleep(500);
const a5 = await playing();
const audio = await page.evaluate('window.__audioPreview') as { playingClips: number };
check('5 quick taps from paused end playing', a5 && audio.playingClips > 0, `${a5 ? 'playing' : 'paused'}, ${audio.playingClips} audio clip(s) playing`);
await page.keyboard.press('Space'); await sleep(400);
const a6 = await playing();
const audio2 = await page.evaluate('window.__audioPreview') as { playingClips: number };
check('Pause leaves no audio playing', !a6 && audio2.playingClips === 0, `${a6 ? 'playing' : 'paused'}, ${audio2.playingClips} audio clip(s) playing`);

// ------------------------------------------------------------------ Source monitor
const src = await page.evaluate(`(async () => {
	const st = () => window.__ed.getState(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
	const it = st().project.items.find((i) => i.kind === 'video'); if (!it) return null;
	st().openSource(it.id); await wait(2500);
	const out = [];
	for (let i = 0; i < 4; i++) { st().seekSource(10 + i * 5); await wait(700); const a = performance.now(); const t0 = st().sourceTime; st().playPauseSource(true); let f = 3000;
		await new Promise((r) => { const iv = setInterval(() => { if (st().sourceTime > t0 + 0.001) { f = performance.now() - a; clearInterval(iv); r(); } }, 2); setTimeout(() => { clearInterval(iv); r(); }, 3000); });
		await wait(600); st().playPauseSource(false); await wait(300); out.push(Math.round(f)); }
	st().playPauseSource(true); await wait(700);
	const live = [...document.querySelectorAll('video')].some((v) => !v.paused && !v.muted && v.volume > 0);
	st().playPauseSource(false);
	return { out, live };
})()`) as { out: number[]; live: boolean } | null;
if (src) {
	const w = src.out.slice(1);
	check('Source: Play → first frame (warm)', Math.max(...w) < 90, `${w.join(', ')} ms`);
	check('Source: its sound plays (video unmuted, playing)', src.live, src.live ? 'live' : 'no unmuted playing video');
}

await browser.close();
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} pass`);
process.exit(bad.length ? 1 : 0);
