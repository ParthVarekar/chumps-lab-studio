// The finished app as a customer gets it: started from its folder, on a PC without Node, Python, FFmpeg or git, with an empty
// profile and a user name that has a space and an umlaut. Import, edit, look, export, read the screen, music, command line, agent.
//   node ../node_modules/tsx/dist/cli.mjs test/packaged-smoke.test.mts [folder of the build] [shots]     (from app/; builds one first if there is none)
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { missingRuntime } from '../scripts/lib/pe.mjs';

const STUDIO = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', APP = path.resolve(import.meta.dirname, '..'), DIST = path.join(STUDIO, 'dist'), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newest = () => (existsSync(DIST) ? readdirSync(DIST).map((f) => path.join(DIST, f)).filter((d) => existsSync(path.join(d, 'build-info.json'))).sort((a, b) => statSync(path.join(b, 'build-info.json')).mtimeMs - statSync(path.join(a, 'build-info.json')).mtimeMs)[0] : undefined);
if (!process.argv[2] && !newest()) { console.log('building the app first'); const r = spawnSync(process.execPath, [path.join(APP, '../node_modules/tsx/dist/cli.mjs'), 'scripts/pack.mts'], { cwd: APP, stdio: 'inherit' }); assert.equal(r.status, 0, 'the build'); }
const BUILD = path.resolve(process.argv[2] ?? newest()!), SHOTS = path.resolve(process.argv[3] ?? path.join(STUDIO, 'cache/packaged')), EXE = path.join(BUILD, 'Chumps Lab Studio.exe'), info = JSON.parse(readFileSync(path.join(BUILD, 'build-info.json'), 'utf8')) as { version: string; forDistribution: boolean; mustNotBeDistributed?: string[]; python: string[] };
mkdirSync(SHOTS, { recursive: true }); mkdirSync(path.join(STUDIO, 'tmp'), { recursive: true });
let checks = 0;
const ok = (v: unknown, why: string) => { assert.ok(v, why); checks++; }, eq = (a: unknown, b: unknown, why: string) => { assert.deepEqual(a, b, why); checks++; };

// ------------------------------------------------------------------ a PC with nothing on it
const pc = mkdtempSync(path.join(STUDIO, 'tmp', 'clean-pc-')), home = path.join(pc, 'Users', 'Jörg Müller'), data = path.join(home, 'My Videos', 'Studio'), windows = process.env.SystemRoot ?? 'C:\\Windows';
for (const d of ['AppData/Local/Temp', 'AppData/Roaming', 'Desktop']) mkdirSync(path.join(home, d), { recursive: true });
const clean: Record<string, string> = {
	SystemRoot: windows, windir: windows, SystemDrive: 'C:', ComSpec: `${windows}\\System32\\cmd.exe`, PATHEXT: '.COM;.EXE;.BAT;.CMD', PATH: `${windows}\\System32;${windows}`, OS: 'Windows_NT', PROCESSOR_ARCHITECTURE: 'AMD64', NUMBER_OF_PROCESSORS: process.env.NUMBER_OF_PROCESSORS ?? '8',
	USERNAME: 'Jörg Müller', USERPROFILE: home, HOMEDRIVE: 'C:', HOMEPATH: home, APPDATA: path.join(home, 'AppData/Roaming'), LOCALAPPDATA: path.join(home, 'AppData/Local'), TEMP: path.join(home, 'AppData/Local/Temp'), TMP: path.join(home, 'AppData/Local/Temp'), ProgramData: 'C:\\ProgramData', ProgramFiles: 'C:\\Program Files',
	// (Windows would name the real Videos folder of this PC, and its own D:\\ChumpsLabStudio would be found.)
	CLS_DEFAULT_ROOT: path.join(home, 'Videos', 'Chumps Lab Studio'), CLS_LEGACY_ROOT: '', CLS_QWEN_URL: 'http://127.0.0.1:9', CLS_QWEN_START: path.join(pc, 'none.ps1'), // (this PC's own folder and model must stay out of it)
};
for (const tool of ['node', 'python', 'ffmpeg', 'git', 'uv']) { const r = spawnSync(`${windows}\\System32\\where.exe`, [tool], { env: clean, encoding: 'utf8' }); ok(r.status !== 0, `${tool} is not there`); }
const free = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
/** Every program that was started from the folder of the build, or that works in the clean PC. */
const alive = () => { const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${BUILD}\\*' } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`], { encoding: 'utf8', windowsHide: true }); return r.stdout.split(/\r?\n/).filter(Boolean); };

const api0 = (p: Page, route: string) => p.evaluate(async (r) => (await fetch(r, { headers: { 'X-Studio': '1' } })).json(), route) as Promise<any>;
let app: ChildProcess | null = null, browser: Browser | null = null;
try {
	eq(alive(), [], 'no copy of it runs yet');
	const debug = await free(), t0 = Date.now();
	// Windows doesn't draw a window that others cover completely, and the waiting below counts drawn pictures: somebody who works meanwhile would stop the test.
	app = spawn(EXE, ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', `--remote-debugging-port=${debug}`, `--user-data-dir=${path.join(home, 'AppData/Roaming/chumps-lab-studio')}`], { env: clean, cwd: path.join(home, 'Desktop'), stdio: 'ignore' });
	let page: Page | null = null, first = 0;
	for (let i = 0; i < 400 && !page; i++) { await sleep(i < 40 ? 100 : 250); if (!first && browser && (await browser.pages().catch(() => [])).length) first = Date.now() - t0; browser ??= await puppeteer.connect({ browserURL: `http://127.0.0.1:${debug}`, defaultViewport: null }).catch(() => null); page = (await browser?.pages().catch(() => []))?.find((p) => /^http:\/\/127\.0\.0\.1:\d+\/index\.html/.test(p.url())) ?? null; }
	ok(page, 'the window opens and shows the editor');
	// The first question: where to store everything? The app starts again, and from then on that is the place.
	await page!.waitForSelector('[data-testid="first-run-root-input"]', { timeout: 20000 }); await sleep(500); await page!.screenshot({ path: path.join(SHOTS, '0-first-start.png') as `${string}.png` });
	ok((await api0(page!, '/api/v2/settings')).paths.studioRoot === clean.CLS_DEFAULT_ROOT, 'without a choice it would be the Videos folder');
	await page!.click('[data-testid="first-run-root-input"]', { count: 3 }); await page!.keyboard.type(data); await page!.click('[data-testid="first-run-confirm-btn"]');
	await browser!.disconnect().catch(() => undefined); browser = null; page = null;
	for (let i = 0; i < 160 && !page; i++) { await sleep(250); browser ??= await puppeteer.connect({ browserURL: `http://127.0.0.1:${debug}`, defaultViewport: null }).catch(() => null); const p = (await browser?.pages().catch(() => []))?.find((x) => /index\.html/.test(x.url())); if (p && (await api0(p, '/api/v2/settings').catch(() => null))?.paths.studioRoot === path.resolve(data)) page = p; }
	ok(page, 'it starts again by itself and uses the folder that was chosen');
	const errors: string[] = []; page!.on('pageerror', (e) => errors.push(String(e)));
	await page!.waitForFunction(() => !!document.querySelector('[data-testid="home-drop"]'), { timeout: 20000 });
	console.log(`a window after ${(first / 1000).toFixed(1)} s, the editor in it after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
	eq(await page!.evaluate(() => !!document.querySelector('[data-testid="first-run-root-input"]')), false, 'and does not ask again');
	ok(await page!.evaluate(() => !!document.querySelector('[data-testid="home-first"]')), 'without a project it shows the way to the first video');
	{ const again = spawn(EXE, [`--user-data-dir=${path.join(home, 'AppData/Roaming/chumps-lab-studio')}`], { env: clean, stdio: 'ignore' }), t = Date.now(); await Promise.race([new Promise((r) => again.once('close', r)), sleep(20000)]); ok(again.exitCode !== null, `a second start does not open a second editor (${Date.now() - t} ms)`); }
	await page!.screenshot({ path: path.join(SHOTS, '1-start.png') as `${string}.png` });
	const origin = new URL(page!.url()).origin, head = { 'X-Studio': '1', 'Content-Type': 'application/json' };
	const api = async (route: string, body?: unknown) => { const r = await fetch(origin + route, { method: body === undefined ? 'GET' : 'POST', headers: head, body: body === undefined ? undefined : JSON.stringify(body) }), d = (await r.json()) as any; if (!r.ok) throw new Error(`${route}: ${d?.error ?? r.status}`); return d; };
	const job = async (route: string, body: object, ms = 240000) => { const { jobId } = await api(route, body); for (const t = Date.now(); Date.now() - t < ms;) { const j = await api(`${route}/status`, { jobId }); if (j.state !== 'running') return j; await sleep(400); } throw new Error(`${route} took too long`); };

	// ------------------------------------------------------------------ what it stands on
	const settings = await api('/api/v2/settings');
	eq([path.resolve(settings.paths.studioRoot), settings.paths.packaged], [path.resolve(data), true], 'its data goes into the folder of this user');
	const guide = await fetch(`${origin}/help`).then((r) => r.text()), shown = await fetch(`${origin}/help/assets/review.jpg`);
	ok(/Getting started/.test(guide) && shown.ok, 'the user guide opens, with its pictures');
	const notices = await api('/api/v2/notices').catch(() => null);
	ok(notices && JSON.stringify(notices).length > 5000, 'the notices are there');
	const packs = await api('/api/v2/packs'), by = (id: string) => packs.packs.find((p: any) => p.packId === id);
	eq([packs.runtime.source, by('ocr').ready, by('speech').ready], ['bundled', true, true], `it brings what listens and what reads the screen (${by('speech').message})`);
	eq(missingRuntime(BUILD, (d) => { const py = path.join(BUILD, 'resources/sidecar'); return d.startsWith(py) ? [py, path.join(py, 'Lib/site-packages/numpy.libs'), path.join(py, 'Lib/site-packages/shapely.libs')] : []; }), [], 'no program needs a library that a fresh Windows does not have');

	// ------------------------------------------------------------------ import, edit, look, export
	const made = await api('/api/projects/new', { name: 'Ä first video', width: 1280, height: 720, fps: 30 }), dir = made.dir as string, clip = path.join(STUDIO, 'projects/_qa-auto2/media/footage.mp4'), voice = path.join(STUDIO, 'qa-media/av-sync.mp4');
	ok(path.resolve(dir).startsWith(path.resolve(data)), `the project is in ${path.relative(pc, dir)}`);
	for (const [file, name] of [[clip, 'recording ü.mp4'], [voice, 'sync.mp4']]) { const r = await fetch(`${origin}/api/media/upload?${new URLSearchParams({ dir, name })}`, { method: 'POST', headers: { 'X-Studio': '1' }, body: readFileSync(file) }), d = (await r.json()) as any; ok(r.ok, `import ${name}: ${d?.error ?? ''}`); await api('/api/v2/import', { dir, paths: [d.path] }); }
	const project = (await api('/api/v2/open', { dir })).project, items = project.items as { id: string; name: string; duration: number }[], rec = items.find((i) => /recording/.test(i.name))!, sync = items.find((i) => /sync/.test(i.name))!;
	ok(rec?.duration > 60 && sync?.duration > 1, 'both files are read');
	const done = await api('/api/v2/ops', { dir, ops: [{ op: 'place', itemId: sync.id, at: 0, video: 'V1', audio: 'A1' }, { op: 'place', itemId: rec.id, at: 4, srcIn: 6, srcOut: 12, video: 'V1' }, { op: 'add_clip', track: 'V2', at: 0.4, duration: 3, name: 'Title', component: { component: 'Title', props: { text: 'It works' }, box: { x: 20, y: 30, w: 60, h: 20 }, enter: { preset: 'pop', direction: 'center', durationFrames: 8 } } }] });
	eq(done.notes.filter((n: any) => !n.ok).map((n: any) => n.message), [], 'an edit');
	const still = await api('/api/v2/frame', { dir, time: 1.5, width: 640 });
	writeFileSync(path.join(SHOTS, 'frame.jpg'), Buffer.from(String(still.dataUri).split(',')[1], 'base64'));
	ok(still.dataUri.startsWith('data:image/jpeg;base64,') && still.dataUri.length > 5000, `a rendered frame (${still.dataUri.length} characters)`);
	const file = path.join(home, 'Desktop', 'My film.mp4');
	{ let j = await api('/api/v2/export', { dir, seq: project.activeSequence, name: 'film', range: { from: 0, to: 6 }, scale: 0.5, crf: 26, preset: 'ultrafast', encoder: 'cpu', async: true }); const t = Date.now(); while (j.state === 'running' && Date.now() - t < 240000) { await sleep(500); j = await api(`/api/v2/export/${j.jobId}`); } eq(j.state, 'done', `an export (${j.message ?? ''})`); cpSync(j.output, file); console.log(`exported 6 s in ${((Date.now() - t) / 1000).toFixed(1)} s`); }
	const probe = JSON.parse(spawnSync(path.join(BUILD, 'resources/bin/ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration', '-of', 'json', file], { env: clean, encoding: 'utf8' }).stdout).streams as { codec_name: string; width?: number; duration: string }[];
	eq(probe.map((s) => s.codec_name).sort(), ['aac', 'h264'], 'picture and sound'); ok(Math.abs(Number(probe[0].duration) - 6) < 0.1, 'six seconds');

	// ------------------------------------------------------------------ the example, from its button
	await page!.click('[data-testid="home-example"]'); await page!.waitForSelector('[data-testid="auto-start"]', { timeout: 30000 }); await sleep(800); await page!.screenshot({ path: path.join(SHOTS, '2-example.png') as `${string}.png` });
	await page!.click('[data-testid="auto-start"]'); { const t = Date.now(); await page!.waitForSelector('[data-testid="auto-review"]', { timeout: 240000 }); console.log(`the example edited in ${((Date.now() - t) / 1000).toFixed(0)} s: listening, reading, editing, music`); }
	const example = await page!.evaluate(() => { const st = (window as any).__ed.getState(), s = st.project.sequences.find((q: any) => q.id === st.project.activeSequence); return { clips: [...s.videoTracks, ...s.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0), text: document.querySelector('.modal')!.textContent }; });
	ok(example.clips > 12 && /you said twice/.test(example.text!), `the sentence said twice is gone (${example.clips} clips)`); await sleep(600); await page!.screenshot({ path: path.join(SHOTS, '3-example-edited.png') as `${string}.png` });

	// ------------------------------------------------------------------ the Python part: reading the screen, music, speech
	const long = (await api('/api/projects/new', { name: 'Auto', width: 1920, height: 1080, fps: 30 })).dir as string;
	// Without its transcript: the app has to listen itself.
	for (const f of ['studio.raw.json', 'media', 'voice']) { const from = path.join(STUDIO, 'projects/_qa-auto2', f); if (existsSync(from)) cpSync(from, path.join(long, f.replace('.raw', '')), { recursive: true, filter: (s) => !/_thumbs|_proxies|score-/.test(s) }); }
	await api('/api/v2/open', { dir: long, reload: true });
	const t1 = Date.now(), auto = await job('/api/v2/auto-edit', { dir: long, style: 'launch-film', model: 'off' }, 420000);
	eq(auto.state, 'done', `Auto Edit with reading the screen and music (${auto.message ?? auto.step})`);
	ok(existsSync(path.join(long, 'ocr.json')) && auto.report.shots.length > 10, `${auto.report.shots.length} shots, the screen was read (${auto.log.join(' | ')})`);
	{ const heard = JSON.parse(readFileSync(path.join(long, 'words.json'), 'utf8')) as { model: string; words: { text: string }[] }; ok(/^whisper\.cpp base\.en/.test(heard.model) && heard.words.length > 150, `it listened by itself: ${heard.model}, ${heard.words.length} words`); }
	console.log(`Auto Edit of a recording of ${Math.round(auto.report.before.seconds)} s in ${((Date.now() - t1) / 1000).toFixed(0)} s, the first time, on the processor`);
	// With the speech pack installed, Parakeet listens instead.
	const model = path.join(STUDIO, 'models/parakeet-tdt-0.6b-v3-onnx');
	if (existsSync(model)) { mkdirSync(path.join(data, 'models'), { recursive: true }); symlinkSync(model, path.join(data, 'models/parakeet-tdt-0.6b-v3-onnx'), 'junction'); rmSync(path.join(long, 'words.json')); await api('/api/v2/open', { dir: long, reload: true }); const t = Date.now(), heard = await api('/api/v2/transcribe', { dir: long }); ok(!heard.error && heard.count > 100 && heard.engine === 'parakeet', `Parakeet listens: ${heard.error ?? heard.count}`); console.log(`transcribed in ${((Date.now() - t) / 1000).toFixed(0)} s`); }

	// ------------------------------------------------------------------ the window with a project
	{ const t = Date.now(); await page!.goto(`${origin}/index.html?project=${encodeURIComponent(long)}`, { timeout: 120000 }); await page!.waitForFunction(() => document.querySelectorAll('.tl-clip').length > 5, { timeout: 120000 }); console.log(`the edited project opens in ${((Date.now() - t) / 1000).toFixed(1)} s`); } await sleep(1500);
	await page!.evaluate(() => (window as any).__ed.getState().seek(2)); await sleep(1200); await page!.screenshot({ path: path.join(SHOTS, '4-edit.png') as `${string}.png` });
	eq(errors, [], 'no errors in the window');

	// ------------------------------------------------------------------ the command line and an agent
	const cls = spawnSync(`${windows}\\System32\\cmd.exe`, ['/d', '/c', path.join(BUILD, 'cls.cmd'), 'projects'], { env: { ...clean, CLS_WEB_PORT: new URL(origin).port }, encoding: 'utf8', windowsVerbatimArguments: false });
	eq(JSON.parse(cls.stdout).projects.length, 3, 'cls.cmd lists the three projects');
	const agent = spawn(EXE, [path.join(BUILD, 'resources/dist-server/cls.cjs'), 'mcp'], { env: { ...clean, ELECTRON_RUN_AS_NODE: '1', CLS_PACKAGED: '1', CLS_RESOURCES_DIR: path.join(BUILD, 'resources') } }), lines = createInterface({ input: agent.stdout }), next = () => new Promise<any>((r) => lines.once('line', (l) => r(JSON.parse(l))));
	agent.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })}\n`); eq((await next()).result.serverInfo.version, info.version, 'the agent’s server answers with the version of the app');
	const ended = new Promise((r) => agent.once('close', r)); agent.stdin.end(); await ended;

	// ------------------------------------------------------------------ closing
	await page!.close().catch(() => undefined);
	for (let i = 0; i < 40 && alive().length; i++) await sleep(250);
	eq(alive(), [], 'closing the window ends everything it started');
	ok(readdirSync(path.join(home, 'AppData/Local/Temp')).length < 6, `it leaves nothing behind in the temp folder: ${readdirSync(path.join(home, 'AppData/Local/Temp')).join(', ')}`);
	if (info.forDistribution) ok(!info.mustNotBeDistributed, 'nothing that must not be passed on'); else ok(info.mustNotBeDistributed?.length && /TESTING ON THIS PC ONLY/.test(readFileSync(path.join(BUILD, 'README.txt'), 'utf8')), 'the test build says that it must not be passed on');
	console.log(`packaged-smoke: ${checks} checks passed on ${path.basename(BUILD)} → ${SHOTS}`);
} catch (e) {
	console.error(e); process.exitCode = 1;
	const logs = path.join(data, 'logs'); if (existsSync(logs)) for (const f of readdirSync(logs)) console.error(`--- ${f}\n${readFileSync(path.join(logs, f), 'utf8').slice(-1500)}`);
} finally {
	await browser?.disconnect().catch(() => undefined);
	if (app?.pid) spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { windowsHide: true });
	for (const p of alive()) spawnSync('taskkill', ['/PID', p.split(' ')[0], '/F'], { windowsHide: true });
	for (let i = 0; i < 20 && alive().length; i++) await sleep(250);
	// The model is only linked. The link goes first, and nothing is cleared away as long as one is left.
	const link = path.join(data, 'models/parakeet-tdt-0.6b-v3-onnx');
	if (lstatSync(link, { throwIfNoEntry: false })) { assert.ok(lstatSync(link).isSymbolicLink(), 'a link'); unlinkSync(link); }
	assert.ok(!lstatSync(link, { throwIfNoEntry: false }), 'the link is gone');
	rmSync(pc, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
	if (existsSync(path.join(STUDIO, 'models'))) assert.ok(existsSync(path.join(STUDIO, 'models/parakeet-tdt-0.6b-v3-onnx/config.json')), 'the model of this PC is untouched');
}
