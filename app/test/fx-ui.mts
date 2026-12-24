// The effect tiles and colour tables in the editor: a click puts one on, a second click takes it off, a .cube file changes the colours,
// and the video keeps playing (it must not be loaded again) while a light comes and goes.
//   node ../node_modules/tsx/dist/cli.mjs test/fx-ui.mts [--port 4173] [--shot file.png]     (from app/, with the editor running; makes projects/_qa-fx)
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps } from '../shared/seqops';

const args = process.argv.slice(2), value = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined), port = value('--port') ?? process.env.CLS_WEB_PORT ?? '4173', DIR = 'D:/ChumpsLabStudio/projects/_qa-fx', sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
for (const [name, src] of [['a', 'testsrc2=s=1280x720:r=30'], ['b', 'smptehdbars=s=1280x720:r=30']]) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', '8', '-i', src, '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', `${DIR}/media/${name}.mp4`]);
const p = emptyProject('_qa-fx', 1280, 720, 30); for (const id of ['a', 'b']) p.items.push({ id, name: `${id}.mp4`, kind: 'video', binId: null, path: `media/${id}.mp4`, duration: 8, width: 1280, height: 720, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
const made = applySeqOps(p, [{ op: 'place', itemId: 'a', at: 0, srcIn: 0, srcOut: 6, audio: null }, { op: 'place', itemId: 'b', at: 6, srcIn: 1, srcOut: 7, audio: null }]).project;
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-fx' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(made));
let cube = 'TITLE "Red gone"\nLUT_3D_SIZE 5\n'; for (let b = 0; b < 5; b++) for (let g = 0; g < 5; g++) for (let r = 0; r < 5; r++) cube += `0 ${g / 4} ${b / 4}\n`;
writeFileSync(`${DIR}/Red gone.cube`, cube); writeFileSync(`${DIR}/broken.cube`, 'this is no table');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, defaultViewport: { width: 1600, height: 950 } });
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
try {
	const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text().slice(0, 300)); });
	await page.goto(`http://localhost:${port}/?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page.waitForFunction('window.__ed?.getState().project', { timeout: 30000 });
	const fx = (n = 0) => page.evaluate(`window.__ed.getState().project.sequences[0].videoTracks[0].clips[${n}].effects.filter((e) => !['motion', 'opacity'].includes(e.type)).map((e) => e.type)`) as Promise<string[]>, until = (js: string, ms = 8000) => page.waitForFunction(js, { timeout: ms }).then(() => true, () => false);
	const tile = async (id: string) => { await page.waitForSelector(`[data-testid="${id}"]`, { timeout: 15000 }); await page.$eval(`[data-testid="${id}"]`, (e) => { e.scrollIntoView({ block: 'center' }); (e as HTMLElement).click(); }); await sleep(250); };
	await sleep(600); await page.evaluate('window.__ed.getState().show("effects")'); await page.waitForSelector('.qe-sub', { timeout: 15000 });
	await page.evaluate('document.querySelector("[data-testid=fx-frame]") ?? [...document.querySelectorAll(".qe-sub")].find((e) => /Light, lens/.test(e.textContent))?.click()');
	check(await until('document.querySelectorAll("[data-testid^=fx-] img.qe-shot").length >= 17'), 'each tile shows its film', await page.evaluate('document.querySelectorAll("[data-testid^=fx-]").length'));
	await tile('fx-frame'); check((await fx()).join() === 'frame', 'a click puts it on the picture at the playhead', await fx());
	check(await page.evaluate('window.__ed.getState().selection.length === 1') as boolean, 'the clip is selected, so its values can be changed');
	await page.evaluate('window.__ed.getState().seek(1)'); await sleep(900); if (value('--shot')) await page.screenshot({ path: value('--shot') as `${string}.png` });
	await tile('fx-frame-blur'); check((await fx()).join() === 'frame', 'another version replaces it', await fx());
	await tile('fx-frame-blur'); check(!(await fx()).length, 'a second click takes it off', await fx());

	// A light that comes and goes, and a video that plays on: the same element from the beginning to the end.
	await tile('fx-light_sweep'); await tile('fx-rgb_split'); check((await fx()).join() === 'light_sweep,rgb_split', 'several on one clip', await fx());
	await page.evaluate('window.__ed.getState().seek(0)'); await sleep(700);
	const first = await page.evaluate('(() => { const v = [...document.querySelectorAll("video")].filter((x) => /a\\.mp4/.test(x.src)); v.forEach((x, i) => (x.mark = 1 + i)); return v.length; })()');
	await page.evaluate('window.__ed.getState().playPause(true)'); await sleep(4200); await page.evaluate('window.__ed.getState().playPause(false)');
	const after = await page.evaluate('(() => { const v = [...document.querySelectorAll("video")].filter((x) => /a\\.mp4/.test(x.src)); return { marked: v.filter((x) => x.mark).length, all: v.length, t: window.__ed.getState().time }; })()') as { marked: number; all: number; t: number };
	check(!!first && after.marked === first && after.t > 1.5, 'the video is never loaded again while it plays', { first, after });

	// A colour table.
	await page.evaluate('(() => { const s = window.__ed.getState(), c = s.project.sequences[0].videoTracks[0].clips; s.set({ selection: [c[1].id] }); return s.run([{ op: "add_effect", ids: [c[1].id], type: "lut" }], "table"); })()');
	await page.evaluate('window.__ed.getState().seek(8)');
	await page.evaluate('window.__ed.getState().show("effectControls")'); const input = await page.waitForSelector('[data-testid=lut-file]', { timeout: 15000 }).catch(() => null);
	check(!!input, 'the panel asks for a file');
	if (input) {
		await (input as import('puppeteer-core').ElementHandle<HTMLInputElement>).uploadFile(`${DIR}/broken.cube`);
		check(await until('/not a colour table/.test(window.__ed.getState().status ?? "")'), 'a wrong file is refused in words', await page.evaluate('window.__ed.getState().status'));
		await (input as import('puppeteer-core').ElementHandle<HTMLInputElement>).uploadFile(`${DIR}/Red gone.cube`);
		check(await until('(() => { const e = window.__ed.getState().project.sequences[0].videoTracks[0].clips[1].effects.find((x) => x.type === "lut"); return e && e.params.file === "Red gone" && e.params.table.length > 20; })()'), 'the right one is taken in');
		await sleep(900); const png = Buffer.from(await page.screenshot({ type: 'png' })), box = await page.evaluate('(() => { const v = [...document.querySelectorAll("video")].find((x) => /b\\.mp4/.test(x.src)).getBoundingClientRect(); return [v.left, v.top, v.width, v.height].map(Math.round); })()') as number[];
		writeFileSync(`${DIR}/seen.png`, png);
		const mean = spawnSync('ffmpeg', ['-v', 'error', '-i', `${DIR}/seen.png`, '-vf', `crop=${box[2] - 8}:${Math.round(box[3] * 0.5)}:${box[0] + 4}:${box[1] + 4},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout;
		check(mean.length === 3 && mean[0] < 6 && mean[1] > 60 && mean[2] > 40, 'and the picture has its colours', [...mean]);
	}
	// The export screen: other kinds of files, and the chapters. Then the picture at the playhead as a file.
	await page.evaluate('window.__ed.getState().run([{ op: "add_marker", at: 0, name: "Bars" }, { op: "add_marker", at: 1, name: "too soon" }], "markers")');
	await page.evaluate('window.__ed.setState({ exportOpen: true })'); await page.waitForSelector('[data-testid=export-kind]', { timeout: 10000 });
	check(!!(await page.$('[data-testid=export-chapters]')), 'the export screen has a place for chapters');
	await page.select('[data-testid=export-kind]', 'gif'); await sleep(200); check(!!(await page.$('[data-testid=export-gif]')) && !(await page.$('[data-testid=export-chapters]')) && !(await page.evaluate('/Loudness/.test(document.querySelector(".ex-settings").innerText)')), 'a GIF asks for its size, not for loudness');
	if (value('--shot2')) await page.screenshot({ path: value('--shot2') as `${string}.png` });
	await page.select('[data-testid=export-kind]', 'mp3'); await sleep(200); check(!(await page.$('[data-testid=export-gif]')) && await page.evaluate('/Loudness/.test(document.querySelector(".ex-settings").innerText) && !/Quality/.test(document.querySelector(".ex-settings").innerText)') as boolean, 'the sound alone asks for loudness, not for quality');
	await page.keyboard.press('Escape'); await sleep(300); await page.evaluate('document.activeElement?.blur?.()');
	await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('KeyE'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
	check(await until('/\\.png$/.test(window.__ed.getState().exporting?.output ?? "")', 60000), 'Ctrl+Shift+E saves the picture at the playhead', await page.evaluate('window.__ed.getState().exporting'));
	check(/picture in its folder/.test(await page.$eval('[data-testid=export-reveal]', (e) => e.textContent ?? '').catch(() => '')), 'and offers to show it');
	check(!errors.length, 'no error on the page', errors);
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`); }
await browser.close(); rmSync(DIR, { recursive: true, force: true });
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
