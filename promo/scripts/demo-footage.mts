// Two clean "screen recordings" for the product demos (no third-party screens, no real secrets):
//   countdown.mp4  a Python tutorial being typed, with its narration (used by Smart Zoom, the assistant, the transcript…)
//   leak.mp4       a config file and a terminal with a made-up API key and e-mail on screen (used by the Secret Inspector)
// Only frames where something changed are drawn; ffmpeg holds each one for its real duration.
//   node node_modules/tsx/dist/cli.mjs promo/scripts/demo-footage.mts [countdown|leak]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const OUT = 'D:/ChumpsLabStudio/promo/demo';
const only = process.argv[2];
const FPS = 30;
const C = { bg: '#191A2C', side: '#14152A', bar: '#111223', line: '#2A2C48', text: '#E9E9F5', dim: '#767AA3', kw: '#FF8AB5', fn: '#56B4FF', str: '#3BD9A8', num: '#FFB224', op: '#B9BCDD', caret: '#C9F24F' };
const FONTS = `@font-face{font-family:JBM;src:url(data:font/woff2;base64,${readFileSync('engine/public/fonts/jetbrains-mono-latin-500-normal.woff2').toString('base64')})}@font-face{font-family:Inter;font-weight:600;src:url(data:font/woff2;base64,${readFileSync('engine/public/fonts/inter-latin-600-normal.woff2').toString('base64')})}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A few Python tokens in the demo's own colours. */
function hl(line: string): string {
	const parts = line.split(/("[^"]*"?|#.*$|\b(?:from|import|while|return|def|for|in|if|else|True|False)\b|\b\d+\b|\b[A-Za-z_]+(?=\()|[=<>+\-*:()]+)/g);
	return parts.map((p) => {
		if (!p) return '';
		const c = p.startsWith('"') ? C.str : p.startsWith('#') ? C.dim : /^(from|import|while|return|def|for|in|if|else|True|False)$/.test(p) ? C.kw : /^\d+$/.test(p) ? C.num : /^[=<>+\-*:()]+$/.test(p) ? C.op : /^(print|sleep|connect|deploy)$/.test(p) ? C.fn : C.text;
		return `<span style="color:${c}">${esc(p)}</span>`;
	}).join('');
}

interface View { file: string; files: string[]; lines: string[]; caret?: [number, number]; blink?: boolean; term?: string[]; size?: number; termH?: number }
function html(v: View): string {
	const s = v.size ?? 27, lh = Math.round(s * 1.62);
	return `<style>${FONTS}*{box-sizing:border-box}body{margin:0;background:${C.bg};color:${C.text};font-family:Inter;font-weight:600}</style>
	<div style="width:1920px;height:1080px;display:flex;flex-direction:column">
		<div style="height:54px;background:${C.bar};border-bottom:1px solid ${C.line};display:flex;align-items:center;padding-left:22px;gap:10px;font-size:18px;color:${C.dim}">
			${['#FF6A4A', '#FFB224', '#3BD9A8'].map((c) => `<i style="width:14px;height:14px;border-radius:50%;background:${c}"></i>`).join('')}
			<span style="margin-left:240px;height:54px;padding:0 26px;background:${C.bg};border-right:1px solid ${C.line};border-top:3px solid ${C.caret};display:flex;align-items:center;color:${C.text}">${v.file}</span>
		</div>
		<div style="flex:1;display:flex;min-height:0">
			<div style="width:300px;background:${C.side};border-right:1px solid ${C.line};padding:22px 0;font-size:18px;color:${C.dim}">
				${v.files.map((f) => `<div style="height:38px;line-height:38px;padding-left:${f.startsWith(' ') ? 46 : 24}px;${f.trim() === v.file ? `background:#23254180;color:${C.text}` : ''}">${f.trim()}</div>`).join('')}
			</div>
			<div style="flex:1;display:flex;flex-direction:column;min-width:0">
				<div style="flex:1;padding:26px 0 0 0;font-family:JBM;font-size:${s}px;line-height:${lh}px;white-space:pre">${v.lines.map((l, i) => `<div style="height:${lh}px;display:flex"><span style="width:92px;text-align:right;padding-right:34px;color:#4A4D75">${i + 1}</span><span>${v.caret && v.caret[0] === i ? `${hl(l.slice(0, v.caret[1]))}<span style="display:inline-block;width:3px;height:${Math.round(s * 1.15)}px;margin:0 -1.5px -5px;background:${v.blink ? 'transparent' : C.caret}"></span>${hl(l.slice(v.caret[1]))}` : hl(l)}</span></div>`).join('')}</div>
				${v.term ? `<div style="height:${v.termH ?? 330}px;background:${C.bar};border-top:1px solid ${C.line};padding:16px 34px;font-family:JBM;font-size:${Math.round(s * 0.9)}px;line-height:${Math.round(s * 1.45)}px;white-space:pre;color:${C.op};overflow:hidden"><div style="font-family:Inter;font-size:17px;color:${C.dim};margin-bottom:8px">Terminal</div>${v.term.map((l) => `<div>${l.startsWith('$') ? `<span style="color:${C.caret}">$</span>${esc(l.slice(1))}` : esc(l) || '&nbsp;'}</div>`).join('')}</div>` : ''}
			</div>
		</div>
	</div>`;
}

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
async function render(name: string, states: { t: number; v: View }[], total: number, audio?: string) {
	const dir = `${OUT}/_frames-${name}`;
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const seen = new Map<string, string>();
	// One page: background tabs do not paint in headless Chrome.
	const page = await browser.newPage();
	await page.setViewport({ width: 1920, height: 1080 });
	const uniq = [...new Set(states.map((s) => html(s.v)))];
	await page.setContent(uniq[0], { waitUntil: 'load' });
	await page.evaluate('document.fonts.ready');
	for (const [i, h] of uniq.entries()) {
		const file = `${dir}/${String(i).padStart(4, '0')}.png`;
		await page.evaluate((x) => { document.body.innerHTML = x; }, h.replace(/^<style>.*?<\/style>/s, ''));
		await page.screenshot({ path: file as `${string}.png` });
		seen.set(h, file);
	}
	await page.close();
	const list = states.map((s, i) => `file '${seen.get(html(s.v))}'\nduration ${((states[i + 1]?.t ?? total) - s.t).toFixed(5)}`).join('\n') + `\nfile '${seen.get(html(states[states.length - 1].v))}'\n`;
	writeFileSync(`${dir}/list.txt`, list);
	const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, ...(audio ? ['-i', audio] : []), '-vf', `fps=${FPS},format=yuv420p`, '-t', total.toFixed(3), '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', ...(audio ? ['-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart', `${OUT}/${name}.mp4`], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(r.stderr);
	rmSync(dir, { recursive: true, force: true });
	console.log(`${name}.mp4: ${uniq.length} pictures, ${total.toFixed(2)} s`);
}

const q = (f: number) => Math.round(f * FPS) / FPS;
if (!only || only === 'countdown') {
	const voice = JSON.parse(readFileSync(`${OUT}/voice/voice.json`, 'utf8')).lines as Record<string, { file: string; duration: number; words: { text: string; start: number; end: number }[] }>;
	const gap: Record<string, number> = { d1: 0.7, d2: 3.8, d3: 2.2, d4: 0.5, d5: 0.6, d6: 3.4, d7: 1.4, d8: 0.5, d9: 1.7 };
	const start: Record<string, number> = {};
	let t = 0.6;
	for (const id of Object.keys(voice)) { start[id] = q(t); t += voice[id].duration + (gap[id] ?? 0.6); if (id === 'd8') t += 0.4; }
	const total = q(t);
	const files = ['rocket', '  countdown.py', '  engine.py', '  README.md'];
	const code = ['from time import sleep', '', 'count = 10', '', 'while count > 0:', '    print(count)', '    count = count - 1', '    sleep(1)', '', 'print("Liftoff!")'];
	const states: { t: number; v: View }[] = [];
	const done: string[] = [code[0], '', ''];
	const push = (tt: number, over: Partial<View> = {}) => states.push({ t: q(tt), v: { file: 'countdown.py', files, lines: [...done], ...over } });
	push(0, { caret: [2, 0] });
	const type = (at: number, line: number, text: string, cps = 17) => {
		while (done.length <= line) done.push('');
		for (let i = 1; i <= text.length; i++) { done[line] = text.slice(0, i); push(at + i / cps + ((i * 7) % 5) * 0.004, { caret: [line, i] }); }
	};
	const end = (id: string) => start[id] + voice[id].duration;
	type(start.d2 - 0.4, 2, code[2], 20);
	type(end('d2') + 2.5, 4, code[4], 16);
	type(end('d3') + 0.9, 5, code[5], 18);
	type(start.d6 + 1.0, 6, code[6], 22);
	type(end('d6') + 0.5, 7, code[7], 16);
	type(start.d7 - 1.3, 9, code[9], 16);
	const words = voice.d8.words, term: string[] = ['$ python countdown.py'];
	push(start.d8 + 0.25, { caret: [9, code[9].length], blink: true, term: ['$ '] });
	push(start.d8 + 0.55, { caret: [9, code[9].length], blink: true, term: [...term] });
	const beats = [words[3]?.start ?? 0.9, words[4]?.start ?? 1.3, words[5]?.start ?? 1.7].map((x) => start.d8 + x);
	for (let k = 0; k < 10; k++) { term.push(String(10 - k)); push(k < 3 ? beats[k] : beats[2] + (k - 2) * Math.min(0.14, (start.d9 - beats[2]) / 9), { caret: [9, code[9].length], blink: true, term: term.slice(-7) }); }
	term.push('Liftoff!'); push(start.d9 + 0.35, { caret: [9, code[9].length], blink: true, term: term.slice(-7) });
	states.sort((a, b) => a.t - b.t);
	const inputs = Object.keys(voice).flatMap((id) => ['-i', `${OUT}/voice/${voice[id].file}`]);
	const graph = Object.keys(voice).map((id, i) => `[${i}:a]aresample=48000,adelay=${Math.round(start[id] * 1000)}:all=1[a${i}]`).join(';') + `;${Object.keys(voice).map((_, i) => `[a${i}]`).join('')}amix=inputs=${Object.keys(voice).length}:normalize=0,apad,atrim=0:${total}[m]`;
	const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[m]', '-ac', '1', '-ar', '48000', `${OUT}/narration.wav`], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(r.stderr);
	await render('countdown', states, total, `${OUT}/narration.wav`);
	writeFileSync(`${OUT}/countdown.json`, JSON.stringify({ start, total }, null, 1));
}
if (!only || only === 'leak') {
	// Assembled from pieces so no secret-shaped string sits in the repository.
	const key = ['launch', 'live', '8fQ2vX7mL4tZ9b'].join('_'), mail = ['maya.rao', 'rocketworks.dev'].join('@');
	const v: View = {
		file: 'settings.py', files: ['launch-site', '  deploy.py', '  settings.py', '  pages.py', '  styles.css', '  README.md'],
		lines: ['# Settings for the launch page', 'REGION = "eu-west-1"', 'RETRIES = 3', 'TIMEOUT = 30', `API_KEY = "${key}"`, 'CACHE = True', '', 'def deploy(page):', '    site = connect(REGION, API_KEY)', '    site.upload(page)', '    print("Live in 3 seconds")'],
		term: ['$ git log -1', 'commit 4f1c9ab', `Author: Maya Rao <${mail}>`, '    Speed up the launch page', '$ python deploy.py', 'Live in 3 seconds'], size: 34, termH: 404,
	};
	const states: { t: number; v: View }[] = [];
	for (let i = 0; i < 18; i++) states.push({ t: i * 0.5, v: { ...v, caret: [10, 30], blink: i % 2 === 1 } });
	await render('leak', states, 9);
}
await browser.close();
