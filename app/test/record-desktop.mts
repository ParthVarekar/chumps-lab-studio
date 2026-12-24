// Recording in the desktop app: its own choice of screens and windows, the small bar, and that the bar is not in the picture.
// It films the real screen and hears the real microphone for five seconds, looks only at technical facts, and deletes the recording at once.
//   node ../node_modules/tsx/dist/cli.mjs test/record-desktop.mts [--app <folder of a finished build>] [--voice <a WAV with somebody speaking, instead of the microphone>]     (from app/, after `npx vite build`; makes projects/_qa-record3)
import puppeteer, { type Page } from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { resolveSidecarRunner } from '../server/packs';
import { killTree } from '../server/run';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-record3', voice = process.argv.includes('--voice') ? process.argv[process.argv.indexOf('--voice') + 1] : null, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), built = process.argv.includes('--app') ? process.argv[process.argv.indexOf('--app') + 1] : null, electron = built ? `${built}/Chumps Lab Studio.exe` : (createRequire(import.meta.url)('electron') as unknown as string);
rmSync('D:/ChumpsLabStudio/tmp/record-desktop-config', { recursive: true, force: true }); // (as on the first start)
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-record3' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(emptyProject('_qa-record3', 1280, 720, 30)));
const child = spawn(electron, [...(built ? [] : ['.']), '--remote-debugging-port=9333', ...(voice ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${voice}`] : []), '--user-data-dir=D:/ChumpsLabStudio/tmp/record-desktop-config/profile'], { env: { ...process.env, CLS_WEB_PORT: '4197', CLS_CONFIG_DIR: 'D:/ChumpsLabStudio/tmp/record-desktop-config' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let said = '';
for (const s of [child.stdout, child.stderr]) s!.on('data', (d: Buffer) => { said = (said + d).slice(-4000); });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	let browser: Awaited<ReturnType<typeof puppeteer.connect>> | null = null;
	for (let i = 0; i < 80 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', defaultViewport: null }).catch(() => null); }
	if (!browser) throw new Error(`the app did not start: ${said.slice(-600)}`);
	let page: Page | undefined; for (let i = 0; i < 60 && !page; i++) { page = (await browser.pages()).find((p) => /localhost|127\.0\.0\.1/.test(p.url())); await sleep(500); }
	const errors: string[] = []; page!.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
	await page!.goto(`${new URL(page!.url()).origin}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page!.waitForSelector('[data-testid=header-record-btn]', { timeout: 30000 }); await page!.click('[data-testid=header-record-btn]');
	await page!.waitForSelector('[data-testid=record-start]:not([disabled])', { timeout: 15000 }); await sleep(800);
	check(await page!.$eval('[data-testid=record-mic]', (e) => !!(e as HTMLSelectElement).value), 'a microphone is chosen by itself'); check(await page!.$eval('[data-testid=record-zoom-by]', (e) => (e as HTMLSelectElement).value) === 'keys', 'zooms come from the shortcut');
	// Another shortcut, pressed as somebody would press it. (Keys that no program uses, in case it does not work.)
	await page!.click('[data-testid=record-zoom-keys]'); await page!.keyboard.press('KeyL'); await sleep(200); check(/Hold Ctrl or Alt/.test(await page!.$eval('.rec-keys', (e) => (e as HTMLElement).innerText)), 'a letter alone is no shortcut');
	await page!.keyboard.down('Control'); await page!.keyboard.down('Alt'); await page!.keyboard.press('F9'); await page!.keyboard.up('Alt'); await page!.keyboard.up('Control'); await sleep(500); check(/^Ctrl\+Alt\+F9$/.test((await page!.$eval('.rec-keys', (e) => e.textContent ?? '')).replace(/\s/g, '')), 'the shortcut can be changed', await page!.$eval('.rec-keys', (e) => (e as HTMLElement).innerText));
	await page!.click('[data-testid=record-start]');
	await page!.waitForSelector('[data-testid=record-sources] button', { timeout: 20000 });
	const choices = await page!.$$eval('[data-testid=record-sources] section', (s) => s.map((x) => [x.querySelector('h4')!.textContent, x.querySelectorAll('button').length, [...x.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length]));
	check(choices.length >= 1 && /Screen/.test(String(choices[0][0])) && Number(choices[0][2]) >= 1, 'the screens are shown with their pictures', choices);
	await page!.evaluate('document.querySelector("[data-testid=record-sources] button").click()');
	let bar: Page | undefined; for (let i = 0; i < 40 && !bar; i++) { await sleep(250); for (const p of await browser.pages()) if (p.url().startsWith('data:') && await p.evaluate('!!document.getElementById("time")').catch(() => false)) bar = p; }
	check(!!bar, 'the small bar is there');
	const full = (await bar!.evaluate(`(() => { const e = (id) => document.getElementById(id), was = e('time').textContent; e('time').textContent = '1:02:03'; e('zoom').className = 'on'; e('mute').className = 'on'; const r = [...document.body.children].map((x) => x.getBoundingClientRect()).filter((x) => x.width); e('time').textContent = was; e('zoom').className = ''; e('mute').className = ''; return { dot: r[0].width, right: r.at(-1).right, inner: innerWidth, high: Math.max(...r.map((x) => x.height)) }; })()`)) as { dot: number; right: number; inner: number; high: number }; check(full.dot === 11 && full.right <= full.inner && full.high <= 32, 'everything has room in it, also after an hour with zoom and a dead microphone', full);
	await bar!.evaluate('window.__top = 0; setInterval(() => { window.__top = Math.max(window.__top, parseFloat(document.getElementById("voice").firstElementChild.style.width) || 0); }, 30); 1');
	for (let i = 0; i < 40 && !/0:0[23]/.test(await bar!.$eval('#time', (e) => e.textContent ?? '')); i++) await sleep(200);
	check(/0:0[23]/.test(await bar!.$eval('#time', (e) => e.textContent ?? '')), 'its time runs');
	const py = resolveSidecarRunner(); spawnSync(py.command, [...py.baseArgs, '-c', 'import ctypes,time; u=ctypes.windll.user32; [u.keybd_event(k,0,0,0) for k in (0x11,0x12,0x78)]; time.sleep(0.09); [u.keybd_event(k,0,2,0) for k in (0x78,0x12,0x11)]'], { cwd: py.cwd || undefined }); await sleep(500);
	const over = (await browser.pages()).find((p) => p.url().startsWith('data:') && p !== bar), seen = over ? await over.evaluate(`(() => { const f = document.getElementById('f'), r = f.getBoundingClientRect(); return { on: f.className, x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth }; })()`) as { on: string; x: number; y: number; w: number } : null;
	check(seen?.on === 'on' && Math.abs(seen.w - 0.5) < 0.01, 'the shortcut shows what will be enlarged', seen); check(await bar!.$eval('#zoom', (e) => e.className) === 'on', 'and the bar says so'); await sleep(1500);
	// What is recorded is on the disk while it is recorded. (Without any sound the file waited for it to the end, and a PC that went down took everything with it.)
	const raw = readdirSync(`${DIR}/cache`).filter((f) => f.startsWith('recording-')).map((f) => statSync(`${DIR}/cache/${f}/screen.mp4`).size); check(raw.length === 1 && raw[0] > 20000, 'it is saved while it runs', raw);
	const top = Number(await bar!.evaluate('window.__top'));
	const place = (await bar!.evaluate('({ x: screenX * devicePixelRatio, y: screenY * devicePixelRatio, w: outerWidth * devicePixelRatio, h: outerHeight * devicePixelRatio })')) as { x: number; y: number; w: number; h: number };
	await bar!.click('#stop').catch(() => undefined); // (the bar is gone before the click is answered)
	await page!.waitForFunction('window.__ed.getState().project.sequences[0].videoTracks.some((t) => t.clips.length)', { timeout: 40000 });
	const got = (await page!.evaluate('(() => { const p = window.__ed.getState().project, i = p.items.find((x) => x.kind === "video"), c = p.sequences[0].videoTracks[0].clips[0]; return { item: i, fx: c.effects.map((e) => e.type), size: [p.sequences[0].width, p.sequences[0].height], srcIn: c.srcIn, d: c.duration, screen: [screen.width * devicePixelRatio, screen.height * devicePixelRatio] }; })()')) as { item: { path: string; width: number; height: number; fps: number; duration: number; pointer?: string }; fx: string[]; size: number[]; srcIn: number; d: number; screen: number[] };
	check(Math.abs(got.item.width - got.screen[0]) < 3 && Math.abs(got.item.height - got.screen[1]) < 3, 'as many pixels as the screen has', { is: [got.item.width, got.item.height], screen: got.screen });
	check(got.item.fps === 30 && got.item.duration > 2, 'an even 30 pictures a second', got.item);
	const zooms = (await page!.evaluate('window.__ed.getState().project.sequences[0].videoTracks.flatMap((t) => t.clips).filter((c) => /shortcut/.test(c.name)).map((c) => ({ start: c.start, d: c.duration, to: c.effects.find((e) => e.type === "zoom").params.to }))')) as { start: number; d: number; to: number[] }[];
	check(zooms.length === 1 && zooms[0].start > 1.5 && zooms[0].start < 5 && !!seen && Math.abs(zooms[0].to[0] - seen.x) < 0.02 && Math.abs(zooms[0].to[1] - seen.y) < 0.02, 'the zoom lies on the timeline, on the very same place', { zooms, seen });
	const loud = spawnSync('ffmpeg', ['-hide_banner', '-i', `${DIR}/${got.item.path}`, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr, level = Number(/mean_volume: (-?[\d.]+)/.exec(loud)?.[1] ?? -91); check(level > -75, `the microphone is on the recording (${level} dB on average, in a quiet room)`, loud.slice(-300));
	const peak = Number(/max_volume: (-?[\d.]+)/.exec(loud)?.[1] ?? -91); check(peak > -40 ? top > 0 : peak < -56 ? top === 0 : true, `the bar showed what the microphone heard (${top} % at ${peak} dB)`, { top, peak });
	if (voice) { // What was said is what is heard: the words on the timeline.
		const r = (await page!.evaluate(`fetch('/api/v2/transcribe', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: window.__ed.getState().dir }) }).then((r) => r.json())`)) as { count?: number; error?: string }, words = existsSync(`${DIR}/words.json`) ? (JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')) as { words?: { text: string }[] } | { text: string }[]) : [], text = (Array.isArray(words) ? words : words.words ?? []).map((w) => w.text).join(' ');
		check((r.count ?? 0) > 5, `it can be written down: “${text}”`, r); const gain = Number(await page!.evaluate('window.__ed.getState().project.sequences[0].audioTracks.flatMap((t) => t.clips)[0]?.effects.find((e) => e.type === "volume")?.params.gain ?? 0')); check(gain > -13 && gain < 13, `a voice of normal loudness stays about as it is (${gain} dB)`);
	}
	const sizes = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,start_time,duration', '-of', 'csv=p=0', `${DIR}/${got.item.path}`], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).map((l) => l.split(',')), film = sizes.find((x) => x[0] === 'video'), tone = sizes.find((x) => x[0] === 'audio');
	check(!!film && !!tone && Math.abs(Number(film[1]) - Number(tone[1])) < 0.03 && Math.abs(Number(film[2]) - Number(tone[2])) < 0.15, 'picture and sound are equally long', sizes);
	if (seen && zooms[0]) { const f = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(got.srcIn + zooms[0].start + 1), '-i', `${DIR}/${got.item.path}`, '-frames:v', '1', '-vf', `crop=${Math.round(got.item.width * 0.3)}:2:${Math.round(got.item.width * (seen.x + 0.12))}:${Math.round(got.item.height * seen.y) + 1},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout; check(f.length === 3 && !(f[0] > 225 && Math.abs(f[1] - 178) < 28 && f[2] < 80), 'the frame is not in the recording', [...f]); }
	const way = got.item.pointer ? (JSON.parse(readFileSync(`${DIR}/${got.item.pointer}`, 'utf8')) as { path: number[][] }) : null;
	check(got.fx.includes('pointer') && !!way?.path.length && way.path.every((p) => p[1] > -1 && p[1] < 2), 'the way of the pointer was noted', way?.path.length);
	const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', '1.5', '-i', `${DIR}/${got.item.path}`, '-frames:v', '1', '-vf', `crop=${Math.round(place.w * 0.3)}:${Math.round(place.h * 0.2)}:${Math.round(place.x + place.w * 0.3)}:${Math.round(place.y + place.h * 0.1)},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout;
	check(r.length === 3 && !(Math.abs(r[0] - 246) < 5 && Math.abs(r[1] - 246) < 5 && Math.abs(r[2] - 242) < 5), 'the bar is not in the picture', [...r]);
	check(!errors.length, 'no error on the page', errors);
	void browser.disconnect();
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`, said.slice(-500)); }
killTree(child.pid);
// (Until it is really gone: another start would only wake the one that is closing.)
await Promise.race([new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(0); else child.once('exit', r); }), sleep(8000)]); await sleep(1200);
rmSync(DIR, { recursive: true, force: true }); check(!existsSync(DIR), 'the recording is deleted');
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
