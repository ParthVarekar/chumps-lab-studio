// The sound tools in the editor: match by sound, beats and cuts, a voice that is set by listening, um and uh out of the transcript.
//   node ../node_modules/tsx/dist/cli.mjs test/sound-ui.mts [--port 4173] [--shot file.png]     (from app/, with the editor running; makes projects/_qa-sound)
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps, type SeqOp } from '../shared/seqops';

const args = process.argv.slice(2), value = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined), port = value('--port') ?? process.env.CLS_WEB_PORT ?? '4173', DIR = 'D:/ChumpsLabStudio/projects/_qa-sound', sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
// A talk of 40 s, a camera that began 2.35 s later and hums, and a song of 120 beats a minute.
const RATE = 48000, wav = (name: string, x: Float32Array) => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2)); writeFileSync(`${DIR}/media/${name}.wav`, b); };
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const talk = new Float32Array(40 * RATE); for (let t = 0.3; t < 39.4;) { const len = 0.09 + rnd() * 0.2, f = 100 + rnd() * 50, loud = 0.2 + rnd() * 0.4, a = Math.round(t * RATE), n = Math.round(len * RATE); for (let i = 0; i < n; i++) { let v = 0; for (let h = 1; h < 14; h++) v += Math.sin((2 * Math.PI * f * h * i) / RATE + h) / h; talk[a + i] += loud * 0.3 * v * Math.sin((Math.PI * i) / n) ** 0.6; } t += len + (rnd() < 0.15 ? 0.3 + rnd() * 0.7 : 0.03 + rnd() * 0.06); }
const FROM = Math.round(2.35 * RATE); wav('talk', talk); wav('camera', Float32Array.from({ length: 30 * RATE }, (_, i) => talk[i + FROM] * 0.4 + 0.004 * Math.sin((2 * Math.PI * 50 * i) / RATE) + 0.003 * Math.sin((2 * Math.PI * 100 * i) / RATE) + 0.002 * Math.sin((2 * Math.PI * 150 * i) / RATE) + (rnd() - 0.5) * 0.006));
wav('song', Float32Array.from({ length: 20 * RATE }, (_, i) => { const s = (i / RATE) % 0.5; return 0.6 * Math.exp(-s * 18) * Math.sin(2 * Math.PI * 60 * s) + (Math.floor(i / RATE / 0.5) % 2 ? 0.2 * Math.exp(-s * 30) * (rnd() - 0.5) : 0); }));
for (const n of ['talk', 'camera']) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30', '-i', `${DIR}/media/${n}.wav`, '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${DIR}/media/${n}.mp4`]);
let p = emptyProject('_qa-sound', 1280, 720, 30); for (const [id, file, d] of [['talk', 'talk.mp4', 40], ['camera', 'camera.mp4', 30], ['song', 'song.wav', 20]] as const) p.items.push({ id, name: file, kind: id === 'song' ? 'audio' : 'video', binId: null, path: `media/${file}`, duration: d, width: 640, height: 360, fps: 30, hasAudio: true, hasVideo: id !== 'song', inPoint: null, outPoint: null, markers: [], created: 0 } as never);
p = applySeqOps(p, [{ op: 'place', itemId: 'talk', at: 1 }, { op: 'place', itemId: 'camera', at: 12, video: 'V2', audio: 'A2' }] as SeqOp[]).project;
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-sound' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, defaultViewport: { width: 1600, height: 950 } });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text().slice(0, 300)); });
	await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' }); await page.waitForFunction('window.__ed?.getState().project', { timeout: 30000 }); await sleep(600);
	const js = <T,>(code: string) => page.evaluate(`(async () => { const S = () => window.__ed.getState(), seq = () => S().project.sequences[0], tracks = () => [...seq().videoTracks, ...seq().audioTracks], clip = (item) => tracks().flatMap((t) => t.clips).filter((c) => c.itemId === item); ${code} })()`) as Promise<T>, until = (code: string, ms = 15000) => page.waitForFunction(`(() => { const S = () => window.__ed.getState(), seq = () => S().project.sequences[0], tracks = () => [...seq().videoTracks, ...seq().audioTracks], clip = (item) => tracks().flatMap((t) => t.clips).filter((c) => c.itemId === item); ${code} })()`, { timeout: ms }).then(() => true, () => false);
	/** With the mouse, as somebody would. */
	const press = async (css: string, text: string) => { const at = (await page.evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(css)})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!e || e.classList.contains('disabled')) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`)) as { x: number; y: number } | null; if (at) await page.mouse.click(at.x, at.y); await sleep(220); return !!at; };
	const menu = async (name: string, entry: string) => { await press('.mb-item', name); const ok = await press('.ctx-item', entry); if (!ok) { await page.keyboard.press('Escape'); await sleep(100); } return ok; };

	await js(`S().set({ selection: [...clip('talk'), ...clip('camera')].map((c) => c.id) });`);
	check(await menu('Clip', 'Match by Sound'), 'the menu has Match by Sound');
	check(await until(`return /lie on each other/.test(S().status)`), 'the two are matched', await js('return S().status'));
	const at = await js<{ start: number; srcIn: number; kinds: number }>(`const c = clip('camera'); return { start: c[0].start, srcIn: c[0].srcIn, kinds: new Set(c.map((x) => x.start + ' ' + x.srcIn)).size };`);
	check(Math.abs(at.start - at.srcIn - 3.35) < 0.002 && at.kinds === 1, 'to the thousandth of a second, picture and sound together', at);

	await js(`await S().run([{ op: 'delete', ids: [...clip('talk'), ...clip('camera')].map((c) => c.id) }, { op: 'place', itemId: 'talk', at: 0, srcIn: 3, srcOut: 6.2, audio: null }, { op: 'place', itemId: 'camera', at: 3.2, srcIn: 3, srcOut: 8.6, audio: null }, { op: 'place', itemId: 'song', at: 0, audio: 'A3' }], 'song'); S().set({ selection: clip('song').map((c) => c.id) });`);
	await menu('Sequence', 'Mark the Beats'); check(await until(`return /^120 beats a minute/.test(S().status)`), 'the beats are marked', await js('return S().status'));
	const beats = await js<number[]>(`return seq().markers.filter((m) => m.comment.startsWith('beat')).map((m) => m.at)`); check(beats.length >= 36 && beats.every((b) => Math.abs(b / 0.5 - Math.round(b / 0.5)) * 0.5 < 0.012), 'where they are', beats.slice(0, 6));
	await js('S().set({ selection: [] })'); await menu('Sequence', 'Move Cuts to the Beat'); await sleep(500);
	check(Math.abs((await js<number>(`return seq().videoTracks[0].clips[1].start`)) - 3) < 0.034, 'the cut goes to the beat', await js('return [seq().videoTracks[0].clips.map((c) => c.start), S().status]'));
	await menu('Sequence', 'Take the Beats Away'); check(await until('return !seq().markers.length'), 'and the marks go again');

	await js(`await S().run([{ op: 'place', itemId: 'camera', at: 20, audio: 'A1' }], 'voice'); const c = seq().audioTracks[0].clips.find((x) => x.itemId === 'camera'); await S().run([{ op: 'set_clip', id: c.id, audioType: 'dialogue', alone: true }], 'voice'); S().set({ selection: [c.id] }); S().show('essentialSound');`);
	await page.waitForSelector('[data-testid=voice-set]', { timeout: 10000 }); await page.click('[data-testid=voice-set]');
	check(await until(`const e = seq().audioTracks[0].clips.find((x) => x.itemId === 'camera').effects.map((q) => q.type); return e.includes('dehum') && e.includes('denoise') && e.includes('compressor')`), 'the voice gets what it needs', await js('return S().status'));
	await sleep(300); check(/no mains hum/.test(await page.evaluate('document.querySelector(".es-panel").innerText') as string), 'and it says what', await page.evaluate('document.querySelector(".es-panel").innerText.slice(-300)'));

	// The transcript: the words of a recording that lies on the timeline.
	await js(`const w = 'so um this is the the loop and uh it runs'.split(' ').map((text, i) => ({ text, start: 20.5 + i * 0.4, end: 20.8 + i * 0.4 })); S().set({ words: w }); S().show('text');`); await page.waitForSelector('.txt-word', { timeout: 10000 });
	const before = await js<number>('return Math.max(...tracks().flatMap((t) => t.clips.map((c) => c.start + c.duration)))');
	await page.click('.txt-bar .mbtn[title=More]'); await sleep(200); await press('.ctx-item', 'Find Um');
	await page.waitForSelector('[data-testid=fillers-cut]', { timeout: 5000 }); await page.click('[data-testid=fillers] [aria-expanded]'); await sleep(200);
	if (value('--shot')) await page.screenshot({ path: value('--shot') as `${string}.png` });
	check(/Cut out 3/.test(await page.$eval('[data-testid=fillers-cut]', (e) => e.textContent ?? '')), 'um, uh and a doubled word are found', await page.$eval('[data-testid=fillers]', (e) => (e as HTMLElement).innerText));
	await page.click('[data-testid=fillers-cut]'); await sleep(800); const after = await js<number>('return Math.max(...tracks().flatMap((t) => t.clips.map((c) => c.start + c.duration)))');
	check(before - after > 0.9 && before - after < 1.6, 'and cut out', { before, after });
	check(!errors.length, 'no error on the page', errors);
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`); }
await browser.close(); rmSync(DIR, { recursive: true, force: true });
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
