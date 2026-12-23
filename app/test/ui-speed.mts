// How smooth the editor is: start, playback, scrolling, zooming, dragging and scrubbing, in numbers that can be compared before and after a change.
//   node ../node_modules/tsx/dist/cli.mjs test/ui-speed.mts [project-dir] [--port 4173] [--json out.json]     (from app/, with the editor running)
// "work" is the time the page's main thread is busy per second; "slow frames" are the ones that took longer than 25 ms (a dropped frame at 60 Hz).
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2), opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const project = args[0] && !args[0].startsWith('--') ? args[0] : 'D:/ChumpsLabStudio/projects/_qa-showcase-10m', port = opt('--port', process.env.CLS_WEB_PORT ?? '4173');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1600, height: 950 } });
const page = await browser.newPage(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
page.on('pageerror', (e) => console.log('[page error]', String(e).slice(0, 200)));
const cdp = await page.createCDPSession(); await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const out: Record<string, number> = {}, say = (name: string, v: number, unit: string) => { out[name] = v; console.log(`${name.padEnd(46)} ${String(Math.round(v * 10) / 10).padStart(8)} ${unit}`); };

const t0 = performance.now();
await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(project)}`, { waitUntil: 'load' });
await page.waitForSelector('.tl-clip', { timeout: 60000 }); say('open: first clip on the timeline', performance.now() - t0, 'ms');
await page.waitForFunction(() => [...document.querySelectorAll('[data-panel="program"] video')].some((v) => (v as HTMLVideoElement).readyState >= 2), { timeout: 30000 }).catch(() => undefined); say('open: first picture', performance.now() - t0, 'ms');
await sleep(4000);

/** Runs something in the page and reports how the frames went meanwhile. */
const during = async (name: string, what: string) => {
	const a = await metrics();
	const f = await page.evaluate(`(async () => { const gaps = []; let last = performance.now(), on = true; const tick = (n) => { gaps.push(n - last); last = n; if (on) requestAnimationFrame(tick); }; requestAnimationFrame((n) => { last = n; requestAnimationFrame(tick); }); const wait = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r)), st = () => window.__ed.getState(); await (async () => { ${what} })(); on = false; return gaps; })()`) as number[];
	const b = await metrics(), secs = f.reduce((x, y) => x + y, 0) / 1000, sorted = [...f].sort((x, y) => x - y);
	say(`${name}: work`, ((b.TaskDuration - a.TaskDuration) / Math.max(0.1, secs)) * 1000, 'ms a second'); say(`${name}: of that scripts`, ((b.ScriptDuration - a.ScriptDuration) / Math.max(0.1, secs)) * 1000, 'ms a second');
	say(`${name}: slow frames`, (f.filter((g) => g > 25).length / Math.max(1, f.length)) * 100, '%'); say(`${name}: 95 % of frames under`, sorted[Math.floor(sorted.length * 0.95)] ?? 0, 'ms');
};
const PLAY = 'st().seek(20); await wait(900); st().playPause(true); await wait(5000); st().playPause(false); await wait(200);';
await during('play (Editing)', PLAY);
const ws = (n: string) => page.evaluate((x) => { ([...document.querySelectorAll('.hd-wtab, [data-ws]')].find((e) => (e as HTMLElement).dataset.ws === x || e.textContent?.trim() === x) as HTMLElement | undefined)?.click(); }, n);
await ws('Captions and Graphics'); await sleep(1500); await during('play (transcript open)', PLAY);
await ws('Audio'); await sleep(1500); await during('play (mixer open)', PLAY);
await ws('Editing'); await sleep(1500);
await during('scroll the timeline', 'const w = document.querySelector(".tl-body"); const r = w.getBoundingClientRect(); for (let i = 0; i < 150; i++) { w.dispatchEvent(new WheelEvent("wheel", { deltaY: i < 75 ? 60 : -60, shiftKey: true, bubbles: true, cancelable: true, clientX: r.left + 500, clientY: r.top + 60 })); await frame(); }');
await during('zoom the timeline', 'const w = document.querySelector(".tl-body"); const r = w.getBoundingClientRect(); for (let i = 0; i < 100; i++) { w.dispatchEvent(new WheelEvent("wheel", { deltaY: i < 50 ? 100 : -100, altKey: true, bubbles: true, cancelable: true, clientX: r.left + 500, clientY: r.top + 60 })); await frame(); }');
await during('scrub the ruler', 'const l = document.querySelector(".tl-lanes"), r = l.getBoundingClientRect(), y = document.querySelector(".tl-body").getBoundingClientRect().top + 10; const ev = (t, x) => l.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y })); l.setPointerCapture = () => {}; ev("pointerdown", r.left + 50); for (let i = 0; i < 120; i++) { ev("pointermove", r.left + 50 + i * 5); await frame(); } ev("pointerup", r.left + 650);');
await during('drag a clip', 'const c = [...document.querySelectorAll(".tl-row.video .tl-clip")].find((e) => { const b = e.getBoundingClientRect(); return b.width > 40 && b.left > 700 && b.right < 1450; }) ?? document.querySelector(".tl-clip"); const b = c.getBoundingClientRect(), l = document.querySelector(".tl-lanes"), y = b.top + b.height / 2, x = b.left + b.width / 2; l.setPointerCapture = () => {}; const ev = (t, q, n) => l.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, button: 0, buttons: n, clientX: q, clientY: y })); ev("pointerdown", x, 1); for (let i = 0; i < 100; i++) { ev("pointermove", x + Math.sin(i / 16) * 120, 1); await frame(); } ev("pointermove", x, 1); ev("pointerup", x, 0); await wait(300); await st().undo();');
const m = await metrics(); say('memory: scripts', m.JSHeapUsedSize / 1e6, 'MB'); say('page: elements', m.Nodes, '');
const file = opt('--json', ''); if (file) writeFileSync(file, JSON.stringify(out, null, 1));
await browser.close(); process.exit(0);
