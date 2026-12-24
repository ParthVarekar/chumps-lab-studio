// Several cameras, a steady one and smaller files, with mouse and keys in the editor.
//   node ../node_modules/tsx/dist/cli.mjs test/extras-ui.mts [--port 4173] [--shot file.png]     (from app/, with the editor running; makes projects/_qa-extras)
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps, type SeqOp } from '../shared/seqops';

const args = process.argv.slice(2), value = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined), port = value('--port') ?? process.env.CLS_WEB_PORT ?? '4173', DIR = 'D:/ChumpsLabStudio/projects/_qa-extras', sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
// Two people talk in turns, 6 s each. Each has a camera beside them; the third sees both from afar. They began at different times.
const RATE = 48000, LONG = 24, wav = (name: string, x: Float32Array) => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2)); writeFileSync(`${DIR}/${name}.wav`, b); };
let seed = 9; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, voice = [new Float32Array(LONG * RATE), new Float32Array(LONG * RATE)];
for (let t = 0.2; t < LONG - 0.5;) { const who = Math.floor(t / 6) % 2, len = 0.09 + rnd() * 0.2, f = (who ? 180 : 105) + rnd() * 40, loud = 0.25 + rnd() * 0.3, a = Math.round(t * RATE), n = Math.round(len * RATE); for (let i = 0; i < n; i++) { let v = 0; for (let h = 1; h < 12; h++) v += Math.sin((2 * Math.PI * f * h * i) / RATE + h) / h; voice[who][a + i] += loud * 0.3 * v * Math.sin((Math.PI * i) / n) ** 0.6; } t += len + 0.03 + rnd() * 0.07; }
const FROM = [0, 1.37, 0.62], LOUD = [[1, 0.22], [0.2, 0.9], [0.3, 0.3]]; FROM.forEach((from, k) => { const a = Math.round(from * RATE); wav(`cam${k + 1}`, Float32Array.from({ length: (LONG - 3) * RATE }, (_, i) => voice[0][i + a] * LOUD[k][0] + voice[1][i + a] * LOUD[k][1] + (rnd() - 0.5) * 0.004)); });
await Promise.all(['red', 'green', 'blue'].map((color, k) => { spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30,colorize=hue=${k * 120}:saturation=0.8`, '-i', `${DIR}/cam${k + 1}.wav`, '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${DIR}/media/cam${k + 1}.mp4`]); return color; }));
let p = emptyProject('_qa-extras', 1280, 720, 30); for (const k of [1, 2, 3]) p.items.push({ id: `cam${k}`, name: `cam${k}.mp4`, kind: 'video', binId: null, path: `media/cam${k}.mp4`, duration: LONG - 3, width: 640, height: 360, fps: 30, hasAudio: true, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
p = applySeqOps(p, [1, 2, 3].map((k) => ({ op: 'place', itemId: `cam${k}`, at: (k - 1) * 21 }) as SeqOp)).project;
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-extras' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, defaultViewport: { width: 1600, height: 950 } });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text().slice(0, 300)); });
	await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' }); await page.waitForFunction('window.__ed?.getState().project', { timeout: 30000 }); await sleep(600);
	const head = `const S = () => window.__ed.getState(), seq = () => S().project.sequences[0], vids = () => seq().videoTracks.flatMap((t) => t.clips), seen = (t) => { const c = vids().find((c) => c.enabled && c.meta.camera && t >= c.start - 0.001 && t < c.start + c.duration); return c ? Number(c.meta.camera.split('/')[1]) : 0; };`;
	const js = <T,>(code: string) => page.evaluate(`(async () => { ${head} ${code} })()`) as Promise<T>, until = (code: string, ms = 20000) => page.waitForFunction(`(() => { ${head} ${code} })()`, { timeout: ms }).then(() => true, () => false);
	const press = async (css: string, text: string) => { const at = (await page.evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(css)})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!e || e.classList.contains('disabled')) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`)) as { x: number; y: number } | null; if (at) await page.mouse.click(at.x, at.y); await sleep(220); return !!at; }, menu = async (name: string, entry: string) => { await press('.mb-item', name); return press('.ctx-item', entry); };

	await js(`S().set({ selection: vids().map((c) => c.id) })`); check(await menu('Clip', 'Use as Cameras'), 'the menu makes cameras of the selected clips');
	check(await until(`return /^3 cameras\\. Press/.test(S().status)`), 'they are found by their sound', await js('return S().status'));
	const at = await js<{ k: string; zero: number; on: boolean; track: number }[]>(`return vids().map((c) => ({ k: c.itemId, zero: c.start - c.srcIn, on: c.enabled, track: seq().videoTracks.findIndex((t) => t.clips.includes(c)) })).sort((a, b) => a.k.localeCompare(b.k))`);
	check(at.length === 3 && FROM.every((f, i) => Math.abs(at[i].zero - at[0].zero - f) < 0.003) && new Set(at.map((a) => a.track)).size === 3, 'and lie over each other to the thousandth of a second', at); check(at.filter((a) => a.on).length === 1, 'one is seen');
	await page.waitForSelector('[data-testid=camera-3]', { timeout: 10000 }).catch(() => null); check(!!(await page.$('[data-testid=camera-3]')), 'the panel shows all three', await page.evaluate('document.querySelector(".cam-panel, .cam-none")?.innerText'));
	await js('S().seek(5)'); await sleep(500); await page.keyboard.press('Digit2'); check(await until('return seen(5.1) === 2 && seen(4.9) === 1'), 'the key 2 cuts to the second camera', await js('return [seen(4.9), seen(5.1)]'));
	await sleep(400); const times = await page.evaluate(`[...document.querySelectorAll('.cam-tile video')].map((v) => v.currentTime)`) as number[]; check(times.every((t, i) => Math.abs(t - (5 - at[0].zero - FROM[i])) < 0.05), 'all pictures show the moment of the playhead', times);
	if (value('--shot')) await page.screenshot({ path: value('--shot') as `${string}.png` });
	const boxes = await page.evaluate(`[...document.querySelectorAll('.cam-tile')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })`) as number[][]; check(boxes.length === 3 && boxes.every((a, i) => a[2] - a[0] > 90 && boxes.every((b, k) => k <= i || a[2] <= b[0] + 1 || b[2] <= a[0] + 1 || a[3] <= b[1] + 1 || b[3] <= a[1] + 1)), 'the pictures lie side by side', boxes);
	await page.click('[data-testid=camera-3]'); check(await until('return seen(5.1) === 3 && seen(4.9) === 1'), 'a click on a picture does the same');
	await js('S().seek(8); S().playPause(true)'); await sleep(900); await page.keyboard.press('Digit1'); await sleep(700); await js('S().playPause(false)'); const cut = await js<number>(`return vids().filter((c) => c.enabled && c.start > 8 && c.start < 11).map((c) => c.start)[0] ?? 0`); check(cut > 8.3 && cut < 10.5, 'also while it plays', cut);
	await js('S().seek(6)'); await sleep(200); await page.keyboard.down('Alt'); await page.keyboard.press('Digit2'); await page.keyboard.up('Alt'); check(await until('return seen(5.1) === 2 && seen(7) === 2'), 'Alt and a number change the whole piece');
	await page.click('[data-testid=cameras-sound]'); check(await until(`return /shots, whoever speaks/.test(S().status)`), 'the sound chooses', await js('return S().status')); const shots = await js<number[]>(`return [3, 9, 15].map(seen)`); check(shots.join() === '1,2,1', 'whoever speaks is seen', shots);

	await js(`const c = vids().filter((c) => c.enabled && c.meta.camera)[0]; S().set({ selection: [c.id] })`); await menu('Clip', 'Steady the Camera');
	check(await until(`return vids().some((c) => c.effects.some((e) => e.type === 'steady' && /^media\\/steady\\/.+json$/.test(e.params.file)))`, 40000), 'a clip is held still from the menu', await js('return S().status')); check((await page.evaluate(`fetch(window.__ed.getState().assetBase + '/' + window.__ed.getState().project.sequences[0].videoTracks.flatMap((t) => t.clips).flatMap((c) => c.effects).find((e) => e.type === 'steady').params.file).then((r) => r.json()).then((j) => j.path.length)`) as number) > 60, 'its shake was measured');

	// Cut in two, both halves are enlarged alike.
	const sizes = await js<number[]>(`const c = vids().find((c) => c.effects.some((e) => e.type === 'steady')); await S().run([{ op: 'razor', at: c.start + 1, ids: [c.id], alone: true }], 'cut'); const size = async (t) => { S().seek(t); await new Promise((r) => setTimeout(r, 700)); const m = [...document.querySelectorAll('.pro-app [style*="rotate("]')].map((e) => /scale\\(([\\d.]+)\\)/.exec(e.style.transform)).filter(Boolean); return m.length ? Number(m[0][1]) : 0; }; return [await size(c.start + 0.5), await size(c.start + 1.5)];`);
	check(sizes[0] > 1 && Math.abs(sizes[0] - sizes[1]) < 0.002, 'and cut in two, both pieces are as large as each other', sizes);

	await page.evaluate('window.__ed.setState({ exportOpen: true })'); await page.waitForSelector('[data-testid=export-kind]', { timeout: 10000 }); await page.select('[data-testid=export-kind]', 'hevc'); await sleep(200); check(/two thirds of the size/.test(await page.$eval('.ex-settings', (e) => (e as HTMLElement).innerText)) && /Quality/.test(await page.$eval('.ex-settings', (e) => (e as HTMLElement).innerText)), 'the export screen offers smaller files');
	check(!errors.length, 'no error on the page', errors);
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`); }
await browser.close(); rmSync(DIR, { recursive: true, force: true });
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
