// Recording in the editor: a tab as the screen, the browser's pretend microphone and camera, a real server. Pause, stop, and what
// lies on the timeline afterwards. (A tab, because a test has no business filming somebody's desktop.)
//   node ../node_modules/tsx/dist/cli.mjs test/record-ui.mts [--port 4173]     (from app/, with the editor running; makes projects/_qa-record)
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';

const args = process.argv.slice(2), port = args.includes('--port') ? args[args.indexOf('--port') + 1] : process.env.CLS_WEB_PORT ?? '4173', DIR = 'D:/ChumpsLabStudio/projects/_qa-record', sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-record' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(emptyProject('_qa-record', 1280, 720, 30)));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, defaultViewport: { width: 1600, height: 950 }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-tab-capture-source-by-title=Stage of the recorder test', '--autoplay-policy=no-user-gesture-required'] });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	// What is filmed: a page on which the time runs and a colour changes each second.
	const stage = await browser.newPage(); await stage.setContent(`<title>Stage of the recorder test</title><body style="margin:0;font:700 160px Arial;display:grid;place-items:center;height:100vh"><b id=t></b><script>const go=()=>{const s=performance.now()/1000;document.getElementById('t').textContent=s.toFixed(2);document.body.style.background=['#fff','#ffb224'][Math.floor(s)%2];requestAnimationFrame(go)};go()</script>`);
	const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text().slice(0, 300)); });
	await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page.waitForSelector('[data-testid=header-record-btn]', { timeout: 30000 });
	await page.click('[data-testid=header-record-btn]');
	await page.waitForSelector('[data-testid=record-mic] option:nth-child(2)', { timeout: 15000 });
	check(await page.$eval('[data-testid=record-mic]', (s) => !!(s as HTMLSelectElement).value), 'a microphone is chosen by itself');
	await page.select('[data-testid=record-camera]', await page.$eval('[data-testid=record-camera] option:nth-child(2)', (o) => (o as HTMLOptionElement).value));
	await page.waitForFunction('document.querySelector(".rec-cam")?.videoWidth > 0', { timeout: 10000 }); check(true, 'the camera shows its picture');
	await page.click('[data-testid=record-start]');
	await page.waitForSelector('[data-testid=record-bar], [data-testid=record-error]', { timeout: 20000 }).catch(() => undefined);
	if (!(await page.$('[data-testid=record-bar]'))) throw new Error(`it did not start: ${await page.evaluate('document.querySelector(".modal")?.innerText.slice(0, 400)')} ${errors.join(' | ')}`);
	await sleep(3000);
	const early = await page.$eval('[data-testid=record-time]', (e) => e.textContent); check(/^0:0[23]$/.test(early ?? ''), 'the time runs', early);
	await page.click('[data-testid=record-pause]'); const at = Date.now(); await sleep(2000); const held = await page.$eval('[data-testid=record-time]', (e) => e.textContent); await page.click('[data-testid=record-pause]'); const paused = (Date.now() - at) / 1000;
	check(Number(held?.slice(-2)) - Number(early?.slice(-2)) <= 1, 'a pause stops it', { early, held });
	await sleep(3000);
	await page.click('[data-testid=record-stop]');
	await page.waitForFunction('!document.querySelector("[data-testid=record-bar]") && window.__ed.getState().project.sequences[0].videoTracks.some((t) => t.clips.length)', { timeout: 40000 });
	const got = (await page.evaluate('(() => { const p = window.__ed.getState().project, s = p.sequences.find((q) => q.id === p.activeSequence); return { items: p.items.map((i) => ({ name: i.name, kind: i.kind, d: i.duration, w: i.width, h: i.height, fps: i.fps, a: i.hasAudio, path: i.path })), size: [s.width, s.height, s.fps], video: s.videoTracks.map((t) => t.clips.map((c) => ({ item: c.itemId, start: c.start, d: c.duration, link: c.linkId, fx: c.effects.map((e) => e.type) }))), audio: s.audioTracks.map((t) => t.clips.length) }; })()')) as { items: { name: string; kind: string; d: number; w: number; h: number; fps: number; a: boolean; path: string }[]; size: number[]; video: { item: string; start: number; d: number; link?: string; fx: string[] }[][]; audio: number[] };
	console.log(JSON.stringify(got));
	const screen = got.items.find((i) => i.kind === 'video' && !/camera/.test(i.name))!, camera = got.items.find((i) => /camera/.test(i.name))!;
	check(!!screen && screen.a && Math.abs(screen.d - 6.3) < 1.1, `the recording has picture and sound and leaves the pause of ${paused.toFixed(1)} s out`, screen);
	check(!!camera && Math.abs(camera.d - screen.d) < 0.15, 'the camera is exactly as long', camera);
	check(screen?.fps === 30 && got.size[0] === (screen.w & ~1) && got.size[2] === 30, 'the sequence has its size and speed', got.size);
	check(got.video[0].length === 1 && got.video.flat().some((c) => c.fx.includes('mask')) && new Set(got.video.flat().map((c) => c.link)).size === 1, 'the camera sits in a round corner of its own, tied to the screen', got.video);
	const file = `${DIR}/${screen.path}`, probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(/\s+/).map((l) => parseFloat(l)).filter((n) => !Number.isNaN(n)), steps = probe.slice(1).map((t, i) => t - probe[i]);
	check(probe.length > 150 && Math.max(...steps) < 0.035 && Math.min(...steps) > 0.032, 'every picture has its even place in time', { n: probe.length, max: Math.max(...steps), min: Math.min(...steps) });
	const loud = /max_volume: (-?[\d.]+)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1]; check(Number(loud) > -40, 'the microphone can be heard', loud);
	check(!existsSync(`${DIR}/cache`) || !readdirSync(`${DIR}/cache`).some((f) => f.startsWith('recording-')), 'nothing is left lying around');
	await page.click('[data-testid=header-record-btn]'); await page.waitForSelector('[data-testid=record-start]:not([disabled])'); await page.click('[data-testid=record-start]'); await page.waitForSelector('[data-testid=record-bar]', { timeout: 20000 }); await sleep(800);
	await page.click('[data-testid=record-discard]'); await sleep(900);
	check(!(await page.$('[data-testid=record-bar]')) && !readdirSync(`${DIR}/cache`).some((f) => f.startsWith('recording-')) && readdirSync(`${DIR}/media`).filter((f) => /\.mp4$/.test(f)).length === 2, 'a recording that is thrown away is gone', readdirSync(`${DIR}/media`));
	// The start screen in windows of all sizes: nothing lies on its buttons.
	{
		const start = await browser.newPage(), hidden: string[] = [];
		for (const [w, h] of [[1600, 950], [1000, 620], [680, 830], [420, 760]]) {
			await start.setViewport({ width: w, height: h }); await start.goto(`http://localhost:${port}/`, { waitUntil: 'load' }); await start.waitForSelector('[data-testid=home-record]', { timeout: 20000 }); await sleep(400);
			for (const id of ['home-drop', 'home-record']) if (!(await start.evaluate(`(() => { const b = document.querySelector('[data-testid=${id}]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); })()`))) hidden.push(`${id} at ${w} x ${h}`);
		}
		await start.close(); check(!hidden.length, 'nothing lies on the buttons of the start screen, however small the window', hidden);
	}

	// The power went off in the middle of a recording.
	const lost = `${DIR}/cache/recording-lost9`, whole = `${DIR}/whole.mp4`; mkdirSync(lost, { recursive: true });
	spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', '8', '-i', 'testsrc2=s=1280x720:r=30', '-f', 'lavfi', '-t', '8', '-i', 'sine=300', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', whole]);
	const all = readFileSync(whole); writeFileSync(`${lost}/screen.mp4`, all.subarray(0, Math.round(all.length * 0.6))); writeFileSync(`${lost}/about.json`, JSON.stringify({ started: Date.now() / 1000 - 3600 })); rmSync(whole);
	await page.reload({ waitUntil: 'load' }); await page.waitForSelector('[data-testid=record-rescue]', { timeout: 20000 }); await page.click('[data-testid=record-rescue]');
	await page.waitForFunction('window.__ed.getState().project.items.some((i) => /saved/.test(i.name)) && !document.querySelector("[data-testid=record-left]")', { timeout: 30000 });
	const saved = (await page.evaluate('(() => { const p = window.__ed.getState().project, i = p.items.find((x) => /saved/.test(x.name)); return { d: i.duration, on: p.sequences[0].videoTracks[0].clips.filter((c) => c.itemId === i.id).length }; })()')) as { d: number; on: number };
	check(saved.d > 3 && saved.d < 7 && saved.on === 1, 'a recording that was cut off can be saved', saved);
	check(!errors.length, 'no error on the page', errors);
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 300)}`); }
await browser.close();
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
