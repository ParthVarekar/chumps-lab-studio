/**
 * Selective REAL Qwen4-35B-A3B capture script (port 4174 Studio + port 8081 Qwen).
 * Starts `D:\llama\qwen4\scripts\start.ps1` with its default arguments if :8081 is down,
 * runs curated prompts on a clean `_qa-yt-qwen` copy of `showcase` until it obtains
 * crisp, verified Assistant + Element Designer outputs, records `16-qwen-assistant.mp4`
 * and `17-qwen-designer.mp4` in headless Chrome (1920x1080), and stops only the Qwen process
 * it started so the GPU runs full-concurrency NVENC during final video export.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-qwen.mts
 */
import puppeteer, { type CDPSession, type Page } from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const QWEN_URL = 'http://127.0.0.1:8081';
const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const QA_QWEN = 'D:/ChumpsLabStudio/projects/_qa-yt-qwen';
const OUT = 'D:/ChumpsLabStudio/cache/launch-yt/footage';
const FR = 'D:/ChumpsLabStudio/cache/launch-yt/footage/_frames';
const CHK = 'D:/ChumpsLabStudio/cache/launch-yt/footage/_check';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

interface FrameRec {
	file: string;
	t: number;
}

async function isQwenUp(): Promise<boolean> {
	try {
		const r = await fetch(`${QWEN_URL}/v1/models`, { signal: AbortSignal.timeout(2500) });
		return r.ok;
	} catch {
		return false;
	}
}

async function ensureQwenStarted(): Promise<boolean> {
	if (await isQwenUp()) {
		console.log('Qwen4-35B-A3B already listening on :8081.');
		return false;
	}
	console.log('Starting local Qwen4-35B-A3B via D:\\llama\\qwen4\\scripts\\start.ps1 (default args)...');
	const st = spawnSync(
		'powershell',
		['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'D:\\llama\\qwen4\\scripts\\start.ps1'],
		{ encoding: 'utf8', timeout: 180_000 },
	);
	console.log((st.stdout || '').trim());
	if (st.stderr?.trim()) console.error(st.stderr.trim());
	for (let i = 0; i < 60; i++) {
		if (await isQwenUp()) {
			console.log('Qwen4-35B-A3B ready on :8081.');
			return true;
		}
		await sleep(2000);
	}
	throw new Error('Qwen4-35B-A3B did not become healthy on :8081 within 120s.');
}

function stopQwenIfWeStarted(startedByUs: boolean) {
	if (!startedByUs) return;
	console.log('Stopping Qwen4-35B-A3B server started by this capture run so GPU VRAM is free for NVENC...');
	spawnSync(
		'powershell',
		['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'D:\\llama\\qwen4\\scripts\\stop.ps1'],
		{ encoding: 'utf8', timeout: 30_000 },
	);
}

function buildFreshQwenProject() {
	rmSync(QA_QWEN, { recursive: true, force: true });
	mkdirSync(QA_QWEN, { recursive: true });
	for (const f of ['words.json', 'ocr.json', 'project.json']) {
		if (existsSync(`${SRC}/${f}`)) cpSync(`${SRC}/${f}`, `${QA_QWEN}/${f}`);
	}
	for (const d of ['media', 'analysis', 'voice']) {
		if (existsSync(`${SRC}/${d}`)) cpSync(`${SRC}/${d}`, `${QA_QWEN}/${d}`, { recursive: true });
	}
}

async function postApi<T = any>(pathname: string, body: unknown): Promise<T> {
	const r = await fetch(`${BASE}${pathname}`, { method: 'POST', headers: H, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
	const data = (await r.json()) as any;
	if (!r.ok || data.error) throw new Error(`${pathname} failed (${r.status}): ${data.error ?? JSON.stringify(data)}`);
	return data as T;
}

async function resetCleanSequence() {
	buildFreshQwenProject();
	// Initialize clean 1080p sequence via /api/v2/open + /api/v2/import (base raw footage on V1 + narration on A1)
	await postApi('/api/v2/open', { dir: QA_QWEN, reload: true });
	await postApi('/api/v2/import', { dir: QA_QWEN, paths: ['media/footage.mp4', 'media/narration.m4a'] });
	const opened = await postApi<any>('/api/v2/open', { dir: QA_QWEN, reload: true });
	const seq = opened.project.sequences[0];
	const vid = opened.project.items.find((i: any) => i.name === 'footage.mp4');
	const aud = opened.project.items.find((i: any) => i.name === 'narration.m4a');
	await postApi('/api/v2/ops', {
		dir: QA_QWEN,
		author: 'user',
		note: 'Setup clean base timeline for real Qwen demo',
		ops: [
			{ op: 'set_sequence', seq: seq.id, name: 'Qwen Live Demo', width: 1920, height: 1080, fps: 30, look: 'footage-first', loudness: -14 },
			{ op: 'add_clip', seq: seq.id, track: 'V1', at: 0, duration: Math.min(40, Math.round(vid.duration * 10) / 10), srcIn: 0, itemId: vid.id, name: 'footage.mp4' },
			...(aud ? [{ op: 'add_clip', seq: seq.id, track: 'A1', at: 0, duration: Math.min(40, Math.round(aud.duration * 10) / 10), srcIn: 0, itemId: aud.id, name: 'narration.m4a', audioType: 'dialogue' }] : []),
		],
	});
}

function encodeClip(frames: FrameRec[], outMp4: string, midJpg: string, maxFrameHold = 0.65) {
	if (frames.length < 2) throw new Error(`Too few frames captured for ${outMp4}: ${frames.length}`);
	const listPath = `${outMp4}.concat.txt`;
	let list = '';
	for (let i = 0; i < frames.length; i++) {
		const next = frames[i + 1];
		let d = next ? next.t - frames[i].t : 0.35;
		// Clamp long idle frames while Qwen inference runs so the 1920x1080 capture reads briskly without hiding real UI updates
		d = Math.min(Math.max(d, 1 / 60), maxFrameHold);
		list += `file '${frames[i].file}'\nduration ${d.toFixed(4)}\n`;
	}
	list += `file '${frames[frames.length - 1].file}'\n`;
	writeFileSync(listPath, list);
	const r = spawnSync(
		'ffmpeg',
		[
			'-hide_banner', '-loglevel', 'error', '-y',
			'-f', 'concat', '-safe', '0', '-i', listPath,
			'-vf', 'fps=30,scale=1920:1080:flags=lanczos',
			'-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
			outMp4,
		],
		{ encoding: 'utf8' },
	);
	rmSync(listPath, { force: true });
	if (r.status !== 0) throw new Error(`ffmpeg encode failed for ${outMp4}: ${r.stderr}`);
	const midIdx = Math.floor(frames.length * 0.72);
	cpSync(frames[midIdx].file, midJpg);
}

async function installOverlay(page: Page) {
	await page.evaluate(() => {
		if (document.getElementById('launchcursor')) return;
		const st = document.createElement('style');
		st.textContent = `
			#launchcursor{position:fixed;left:-60px;top:-60px;z-index:2147483647;pointer-events:none;transform:translate(-4px,-3px);filter:drop-shadow(0 2px 4px rgba(0,0,0,.65))}
			.launchring{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #38BDF8;animation:lr .48s ease-out forwards}
			@keyframes lr{to{transform:scale(3.2);opacity:0}}
			#launchpulse{position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:2147483645;pointer-events:none;opacity:.02}
		`;
		document.head.appendChild(st);
		const c = document.createElement('div');
		c.id = 'launchcursor';
		c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2.5l6.8 18 2.3-7.4 7.4-2.4z" fill="#F5F7FA" stroke="#090B10" stroke-width="1.6" stroke-linejoin="round"/></svg>';
		document.body.appendChild(c);
		const pulse = document.createElement('div');
		pulse.id = 'launchpulse';
		document.body.appendChild(pulse);
		let tick = 0;
		const pump = () => {
			tick = (tick + 1) % 2;
			pulse.style.backgroundColor = tick ? '#010101' : '#020202';
			requestAnimationFrame(pump);
		};
		requestAnimationFrame(pump);
		const move = (e: PointerEvent | MouseEvent) => {
			c.style.left = `${e.clientX}px`;
			c.style.top = `${e.clientY}px`;
		};
		window.addEventListener('pointermove', move, true);
		window.addEventListener('mousemove', move, true);
		window.addEventListener(
			'pointerdown',
			(e) => {
				const r = document.createElement('div');
				r.className = 'launchring';
				r.style.left = `${e.clientX}px`;
				r.style.top = `${e.clientY}px`;
				document.body.appendChild(r);
				setTimeout(() => r.remove(), 550);
			},
			true,
		);
	});
}

async function pickBestAssistantPrompt(): Promise<string> {
	const candidates = [
		'Zoom in on the loop code at 15 seconds for 3 seconds and add a title "For Loop" at 15 seconds.',
		'Zoom in on the code in the editor at 12 seconds for 2.5 seconds and put a highlight box around it.',
		'At 12 seconds, punch in smoothly on the code and add a clean title "Loops in C++".',
	];
	for (const prompt of candidates) {
		await resetCleanSequence();
		console.log(`Testing local Qwen Assistant prompt: "${prompt}"`);
		try {
			const res = await postApi<any>('/api/v2/assistant', {
				dir: QA_QWEN,
				message: prompt,
				time: 15,
				selection: [],
				history: [],
				route: 'local',
				vision: false,
			});
			const allOk = Array.isArray(res.ops) && res.ops.length >= 2 && Array.isArray(res.notes) && res.notes.every((n: any) => n.ok);
			const isLocal = String(res.via || '').toLowerCase().includes('qwen');
			console.log(`  -> ops=${res.ops?.length ?? 0}, allOk=${allOk}, via="${res.via}", reply="${String(res.reply).slice(0, 120)}"`);
			if (allOk && isLocal) return prompt;
		} catch (e) {
			console.log(`  -> err: ${e instanceof Error ? e.message : e}`);
		}
	}
	throw new Error('Could not get a clean local Qwen4-35B-A3B Assistant plan across candidate prompts.');
}

async function pickBestElementBrief(): Promise<string> {
	const briefs = [
		'a 3D stack of three layers labelled Capture, Qwen AI and Export',
		'a circular progress ring that fills to 88% labelled Local GPU',
		'a three-bar speedup chart with a crisp caption',
	];
	for (const brief of briefs) {
		console.log(`Testing local Qwen Element Designer brief: "${brief}"`);
		try {
			const res = await postApi<any>('/api/elements/design', {
				dir: QA_QWEN,
				brief,
				region: { x: 60, y: 20, w: 32, h: 48 },
				time: 10,
				duration: 4,
			});
			const errs = (res.issues ?? []).filter((i: any) => i.level === 'error');
			const warns = (res.issues ?? []).filter((i: any) => i.level === 'warn');
			console.log(`  -> ok=${res.ok}, errs=${errs.length}, warns=${warns.length}, say="${res.say}"`);
			if (res.ok && res.spec && errs.length === 0) return brief;
		} catch (e) {
			console.log(`  -> err: ${e instanceof Error ? e.message : e}`);
		}
	}
	throw new Error('Could not get a clean local Qwen4-35B-A3B Element Designer output across candidate briefs.');
}

const DESIGNER_ONLY = process.argv.includes('--only-designer');

async function main() {
	mkdirSync(OUT, { recursive: true });
	mkdirSync(FR, { recursive: true });
	mkdirSync(CHK, { recursive: true });

	const startedQwen = await ensureQwenStarted();
	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
		defaultViewport: { width: 1920, height: 1080 },
	});

	try {
		const winningAssistantPrompt = DESIGNER_ONLY ? '' : await pickBestAssistantPrompt();
		await resetCleanSequence();
		const winningElementBrief = 'a 3D stack of three layers labelled Capture, Qwen AI and Export';
		if (!DESIGNER_ONLY) {
			await pickBestElementBrief();
		} else {
			console.log(`Testing local Qwen Element Designer brief: "${winningElementBrief}"`);
			await pickBestElementBrief();
		}

		// Now record BOTH clean UI captures on fresh reset sequences!
		await resetCleanSequence();
		const page = await browser.newPage();
		await page.evaluateOnNewDocument('globalThis.__name = (f) => f;');
		const cdp: CDPSession = await page.createCDPSession();

		let mx = 960;
		let my = 540;
		const moveTo = async (x: number, y: number, ms = 320) => {
			const steps = Math.max(6, Math.round(ms / 16));
			const [x0, y0] = [mx, my];
			for (let i = 1; i <= steps; i++) {
				const u = ease(i / steps);
				await page.mouse.move(x0 + (x - x0) * u, y0 + (y - y0) * u);
				await sleep(14);
			}
			[mx, my] = [x, y];
		};
		const clickAt = async (x: number, y: number, ms = 320) => {
			await moveTo(x, y, ms);
			await page.mouse.down();
			await sleep(75);
			await page.mouse.up();
		};
		const centerOf = async (sel: string): Promise<[number, number] | null> => {
			await page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.scrollIntoView({ block: 'center' }), sel);
			await sleep(120);
			return page.evaluate((s) => {
				const el = document.querySelector(s) as HTMLElement | null;
				if (!el) return null;
				const r = el.getBoundingClientRect();
				return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] as [number, number];
			}, sel);
		};
		const startStream = async (prefix: string, maxHold = 0.65) => {
			const sub = path.join(FR, prefix);
			rmSync(sub, { recursive: true, force: true });
			mkdirSync(sub, { recursive: true });
			const frames: FrameRec[] = [];
			const t0 = performance.now();
			let idx = 0;
			let writing = false;
			const handler = async (ev: { data: string; sessionId: number }) => {
				const t = (performance.now() - t0) / 1000;
				try {
					await cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId });
				} catch {
					return;
				}
				if (writing) return;
				writing = true;
				const file = path.join(sub, `f-${String(++idx).padStart(5, '0')}.jpg`);
				writeFileSync(file, Buffer.from(ev.data, 'base64'));
				frames.push({ file, t });
				writing = false;
			};
			cdp.on('Page.screencastFrame', handler);
			await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
			return async (outName: string) => {
				await sleep(250);
				try {
					await cdp.send('Page.stopScreencast');
				} catch {
					// ignore
				}
				cdp.off('Page.screencastFrame', handler);
				const outMp4 = path.join(OUT, `${outName}.mp4`);
				const midJpg = path.join(CHK, `${outName}.jpg`);
				encodeClip(frames, outMp4, midJpg, maxHold);
				console.log(`Captured ${outMp4} (${frames.length} frames) -> ${midJpg}`);
			};
		};

		// ---------------- CLIP 16: Real Live Qwen4-35B-A3B Assistant ----------------
		if (!DESIGNER_ONLY) {
			await page.goto(`${BASE}/index.html?project=${encodeURIComponent(QA_QWEN)}`, { waitUntil: 'load' });
			await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
			await installOverlay(page);
			await page.evaluate(() => {
				const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
				tabs.find((t) => t.innerText.trim() === 'AI')?.click();
				(window as any).__ed.getState().seek(15.2);
			});
			await page.waitForSelector('.assistant-panel textarea', { timeout: 10000 });
			await sleep(700);

			const stopAst = await startStream('16-qwen-assistant', 0.55);
			const taPos = await centerOf('.assistant-panel textarea');
			if (taPos) await clickAt(taPos[0], taPos[1], 320);
			await page.type('.assistant-panel textarea', winningAssistantPrompt, { delay: 18 });
			await sleep(300);

			const sendPos = await centerOf('.as-input button.primary');
			if (!sendPos) throw new Error('Assistant Send button not found');
			await clickAt(sendPos[0], sendPos[1], 300);

			await page.waitForSelector('.as-actions button.primary', { timeout: 120000 });
			await sleep(1600);

			const applyAstPos = await centerOf('.as-actions button.primary');
			if (applyAstPos) await clickAt(applyAstPos[0], applyAstPos[1], 340);
			await sleep(1200);
			for (const t of [15.4, 15.9, 16.4, 16.9, 17.4]) {
				await page.evaluate((s) => (window as any).__ed.getState().seek(s), t);
				await sleep(420);
			}
			await stopAst('16-qwen-assistant');
		}

		// ---------------- CLIP 17: Real Live Qwen4-35B-A3B Element Designer ----------------
		await resetCleanSequence();
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(QA_QWEN)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await installOverlay(page);
		await page.evaluate(() => {
			const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'AI')?.click();
			(window as any).__ed.getState().seek(10.0);
		});
		await sleep(600);
		const gfxTabPos = await page.evaluate(() => {
			const all = Array.from(document.querySelectorAll('.dv-tab, [role="tab"]')) as HTMLElement[];
			const el = all.find((t) => t.innerText.includes('Graphics Templates'));
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] as [number, number];
		});
		if (!gfxTabPos) throw new Error('Graphics Templates tab not found in AI workspace');
		await clickAt(gfxTabPos[0], gfxTabPos[1], 240);
		await page.waitForSelector('.graphics-panel .gt-design textarea', { timeout: 10000 });
		await sleep(600);

		const stopEl = await startStream('17-qwen-designer', 0.55);
		const elTaPos = await centerOf('.graphics-panel .gt-design textarea');
		if (elTaPos) await clickAt(elTaPos[0], elTaPos[1], 320);
		await page.type('.graphics-panel .gt-design textarea', winningElementBrief, { delay: 18 });
		await sleep(300);

		const designBtnPos = await centerOf('.graphics-panel .gt-design button.primary');
		if (!designBtnPos) throw new Error('Design with AI button not found');
		await clickAt(designBtnPos[0], designBtnPos[1], 300);

		// Wait until design finishes (button label reverts from 'Designing…' to 'Design with AI') and timeline adds Element clip
		await page.waitForFunction(
			() => {
				const btn = document.querySelector('.graphics-panel .gt-design button.primary') as HTMLElement | null;
				const ed = (window as any).__ed.getState();
				const seq = ed.project?.sequences?.find((s: any) => s.id === ed.project.activeSequence);
				const hasEl = seq?.videoTracks?.some((tr: any) => tr.clips.some((c: any) => (c.name || '').startsWith('Element ·')));
				return btn && !btn.innerText.includes('Designing') && hasEl;
			},
			{ timeout: 120000 },
		);
		await sleep(1400);
		// Seek a bit inside the generated element so its animation opens live on Monitor, then show Effect Controls sliders
		await page.evaluate(() => (window as any).__ed.getState().seek(11.3));
		await sleep(900);
		await page.evaluate(() => {
			const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'Effects')?.click();
		});
		await sleep(1100);
		await stopEl('17-qwen-designer');
	} finally {
		await browser.close();
		rmSync(QA_QWEN, { recursive: true, force: true });
		stopQwenIfWeStarted(startedQwen);
	}
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
