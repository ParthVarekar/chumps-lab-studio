/**
 * Records genuine 1920x1080 headless Chrome footage of Chumps Lab Studio on port 4174
 * using a throwaway copy of `showcase` (`_qa-launch-showcase`).
 * Never records the real desktop.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-record.mts
 */
import puppeteer, { type CDPSession, type Page } from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const DIR = 'D:/ChumpsLabStudio/projects/_qa-launch-showcase';
const OUT = 'D:/ChumpsLabStudio/cache/launch-footage';
const FR = 'D:/ChumpsLabStudio/cache/launch-footage/_frames';
const CHK = 'D:/ChumpsLabStudio/cache/launch-footage/_check';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

function copyProject() {
	rmSync(DIR, { recursive: true, force: true });
	mkdirSync(DIR, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
		if (existsSync(`${SRC}/${f}`)) cpSync(`${SRC}/${f}`, `${DIR}/${f}`);
	}
	for (const d of ['media', 'analysis', 'voice']) {
		if (existsSync(`${SRC}/${d}`)) cpSync(`${SRC}/${d}`, `${DIR}/${d}`, { recursive: true });
	}
}

async function openProjectApi(dir: string) {
	const r = await fetch(`${BASE}/api/v2/open`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({ dir, reload: true }),
	});
	if (!r.ok) throw new Error(`/api/v2/open failed: ${r.status}`);
}

interface FrameRec {
	file: string;
	t: number;
}

function encodeClip(frames: FrameRec[], outMp4: string, midJpg: string) {
	if (frames.length < 2) throw new Error(`Too few frames captured for ${outMp4}: ${frames.length}`);
	const listPath = `${outMp4}.concat.txt`;
	let list = '';
	for (let i = 0; i < frames.length; i++) {
		const next = frames[i + 1];
		let d = next ? next.t - frames[i].t : 0.35;
		d = Math.min(Math.max(d, 1 / 60), 1.5);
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

	const midIdx = Math.floor(frames.length * 0.55);
	cpSync(frames[midIdx].file, midJpg);
}

async function installOverlay(page: Page) {
	await page.evaluate(() => {
		if (document.getElementById('launchcursor')) return;
		const st = document.createElement('style');
		st.textContent = `
			#launchcursor{position:fixed;left:-60px;top:-60px;z-index:2147483647;pointer-events:none;transform:translate(-4px,-3px);filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))}
			.launchring{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #FFD60A;animation:lr .48s ease-out forwards}
			@keyframes lr{to{transform:scale(3.2);opacity:0}}
			#launchpulse{position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:2147483645;pointer-events:none;opacity:.02}
		`;
		document.head.appendChild(st);
		const c = document.createElement('div');
		c.id = 'launchcursor';
		c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2.5l6.8 18 2.3-7.4 7.4-2.4z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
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

async function main() {
	rmSync(OUT, { recursive: true, force: true });
	mkdirSync(OUT, { recursive: true });
	mkdirSync(FR, { recursive: true });
	mkdirSync(CHK, { recursive: true });

	copyProject();
	await openProjectApi(DIR);

	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
		defaultViewport: { width: 1920, height: 1080 },
	});

	try {
		const page = await browser.newPage();
		await page.evaluateOnNewDocument('globalThis.__name = (f) => f;');
		const cdp: CDPSession = await page.createCDPSession();

		let mx = 960;
		let my = 540;
		async function moveTo(x: number, y: number, ms = 420) {
			const steps = Math.max(6, Math.round(ms / 16));
			const [x0, y0] = [mx, my];
			for (let i = 1; i <= steps; i++) {
				const u = ease(i / steps);
				await page.mouse.move(x0 + (x - x0) * u, y0 + (y - y0) * u);
				await sleep(14);
			}
			[mx, my] = [x, y];
		}

		async function rectOf(sel: string, text?: string) {
			return page.evaluate(
				(s, txt) => {
					const els = Array.from(document.querySelectorAll(s)) as HTMLElement[];
					const label = (e: HTMLElement) => ((e.querySelector('b') as HTMLElement | null)?.innerText ?? e.innerText ?? '').trim();
					const el = txt ? els.find((e) => label(e).startsWith(txt) || label(e).includes(txt) || e.title.includes(txt)) : els[0];
					if (!el) return null;
					el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
					const r = el.getBoundingClientRect();
					return r.width > 1 && r.height > 1 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
				},
				sel,
				text,
			);
		}

		async function clickSel(sel: string, text?: string, ms = 380) {
			const r = await rectOf(sel, text);
			if (!r) throw new Error(`Element not found: ${sel} ${text ?? ''}`);
			await moveTo(r.x + r.w / 2, r.y + r.h / 2, ms);
			await page.mouse.down();
			await sleep(70);
			await page.mouse.up();
			await sleep(280);
			return r;
		}

		let activeFrames: FrameRec[] = [];
		let recording = false;
		let frameSeq = 0;
		let clipTag = 'c0';

		cdp.on('Page.screencastFrame', (f: any) => {
			void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
			if (!recording) return;
			const file = `${FR}/${clipTag}_${String(frameSeq++).padStart(5, '0')}.jpg`;
			writeFileSync(file, Buffer.from(f.data, 'base64'));
			activeFrames.push({ file, t: f.metadata.timestamp });
		});
		await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

		async function recordClip(name: string, fn: () => Promise<void>) {
			clipTag = name;
			frameSeq = 0;
			activeFrames = [];
			recording = true;
			await sleep(120);
			await fn();
			await sleep(180);
			recording = false;
			await sleep(120);
			const outMp4 = `${OUT}/${name}.mp4`;
			const midJpg = `${CHK}/${name}.jpg`;
			encodeClip(activeFrames, outMp4, midJpg);
			console.log(`Recorded ${name}.mp4 (${activeFrames.length} raw frames)`);
		}

		// ---- 01: Home screen
		await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
		await page.waitForSelector('.home .home-new input', { timeout: 20000 });
		await installOverlay(page);
		await sleep(500);
		await recordClip('01-home', async () => {
			await clickSel('.home .home-new input', undefined, 450);
			await page.keyboard.type('My Tech Tutorial', { delay: 45 });
			await sleep(250);
			await moveTo(360, 320, 450);
			const proj = await rectOf('.home-proj', 'showcase');
			if (proj) {
				await moveTo(proj.x + proj.w * 0.4, proj.y + proj.h * 0.5, 550);
				await sleep(900);
			}
			const proj2 = await rectOf('.home-proj', 'raw-loop-kokoro');
			if (proj2) {
				await moveTo(proj2.x + proj2.w * 0.4, proj2.y + proj2.h * 0.5, 450);
				await sleep(900);
			}
		});

		// ---- Open _qa-launch-showcase in Editing workspace
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await page.waitForFunction(
			() => Array.from(document.querySelectorAll('[data-panel="program"] video')).some((v: any) => v.readyState >= 2 && v.videoWidth > 0),
			{ timeout: 15000 },
		).catch(() => undefined);
		await installOverlay(page);
		await page.evaluate(() => {
			const ed = (window as any).__ed.getState();
			ed.set({ zoom: 38 });
			ed.seek(4.6);
		});
		await sleep(900);

		// ---- 02: Timeline with real edit + tools
		await recordClip('02-timeline-edit', async () => {
			const rTl = await rectOf('[data-panel="timeline"] .tl-lanes');
			if (rTl) {
				await moveTo(rTl.x + rTl.w * 0.25, rTl.y + rTl.h * 0.35, 500);
				await sleep(300);
			}
			for (const t of [4.8, 8.8, 12.9, 15.8, 19.3]) {
				await page.evaluate((sec) => (window as any).__ed.getState().seek(sec), t);
				await sleep(750);
			}
			// Click Razor then Selection tool
			const razorBtn = await rectOf('[data-panel="tools"] .tool-btn', 'Razor');
			if (razorBtn) {
				await moveTo(razorBtn.x + razorBtn.w / 2, razorBtn.y + razorBtn.h / 2, 380);
				await page.mouse.click(razorBtn.x + razorBtn.w / 2, razorBtn.y + razorBtn.h / 2);
				await sleep(550);
			}
			const selBtn = await rectOf('[data-panel="tools"] .tool-btn', 'Selection');
			if (selBtn) {
				await moveTo(selBtn.x + selBtn.w / 2, selBtn.y + selBtn.h / 2, 350);
				await page.mouse.click(selBtn.x + selBtn.w / 2, selBtn.y + selBtn.h / 2);
				await sleep(600);
			}
		});

		// ---- 03: Placing a Combo (zoom-frame preview + result)
		await clickSel('.hd-wtab', 'Effects', 350);
		await page.waitForSelector('[data-panel="effects"] .qe-tile', { timeout: 10000 });
		await page.evaluate(() => (window as any).__ed.getState().seek(26.5));
		await sleep(800);
		await recordClip('03-combo-place', async () => {
			await clickSel('[data-panel="effects"] .qe-tile', 'Zoom + Highlight + SFX', 480);
			await page.waitForSelector('[data-panel="program"] .mon-overlay.drawing.picking', { timeout: 5000 });
			const stage = await rectOf('[data-panel="program"] .mon-stage');
			if (!stage) throw new Error('missing program mon-stage');
			const ax = stage.x + stage.w * 0.22;
			const ay = stage.y + stage.h * 0.24;
			const bx = stage.x + stage.w * 0.68;
			const by = stage.y + stage.h * 0.64;
			await moveTo(ax, ay, 420);
			await page.mouse.down();
			await moveTo(bx, by, 720);
			// Hold mid-drag so the dashed yellow zoom-frame preview + multiplier badge stays clearly visible!
			await sleep(1300);
			await page.mouse.up();
			await sleep(650);
			await page.evaluate(() => (window as any).__ed.getState().seek(26.35));
			await sleep(250);
			await page.evaluate(() => (window as any).__ed.getState().playPause(true));
			await sleep(2800);
			await page.evaluate(() => (window as any).__ed.getState().playPause(false));
			await sleep(450);
		});

		// ---- 04: Effect Controls editing a title's colour
		await page.evaluate(() => {
			const ed = (window as any).__ed.getState();
			ed.seek(19.2);
			ed.select(['b4v1'], false, true);
		});
		await page.waitForSelector('[data-panel="effectControls"] .cmp-chip', { timeout: 10000 });
		await sleep(650);
		await recordClip('04-effect-controls-color', async () => {
			const chips = await page.evaluate(() => {
				return Array.from(document.querySelectorAll('[data-panel="effectControls"] .cmp-chip'))
					.slice(0, 4)
					.map((el) => {
						const r = (el as HTMLElement).getBoundingClientRect();
						return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height };
					});
			});
			// Accent (yellow)
			if (chips[0]) {
				await moveTo(chips[0].left + chips[0].width / 2, chips[0].top + chips[0].height / 2, 480);
				await page.mouse.click(chips[0].left + chips[0].width / 2, chips[0].top + chips[0].height / 2);
				await sleep(1300);
			}
			// Accent 2 (red)
			if (chips[1]) {
				await moveTo(chips[1].left + chips[1].width / 2, chips[1].top + chips[1].height / 2, 420);
				await page.mouse.click(chips[1].left + chips[1].width / 2, chips[1].top + chips[1].height / 2);
				await sleep(1500);
			}
			// Back to Accent (yellow)
			if (chips[0]) {
				await moveTo(chips[0].left + chips[0].width / 2, chips[0].top + chips[0].height / 2, 420);
				await page.mouse.click(chips[0].left + chips[0].width / 2, chips[0].top + chips[0].height / 2);
				await sleep(1200);
			}
		});

		// ---- 05: Program Monitor playback in Editing workspace
		await clickSel('.hd-wtab', 'Editing', 350);
		await sleep(700);
		await page.evaluate(() => {
			const ed = (window as any).__ed.getState();
			ed.select([], false, true);
			ed.seek(12.6);
		});
		await sleep(700);
		await recordClip('05-program-playback', async () => {
			const playBtn = await rectOf('[data-panel="program"] .mbtn', 'Play-Stop');
			if (playBtn) await moveTo(playBtn.x + playBtn.w / 2, playBtn.y + playBtn.h / 2, 350);
			await page.evaluate(() => (window as any).__ed.getState().playPause(true));
			await sleep(6200);
			await page.evaluate(() => (window as any).__ed.getState().playPause(false));
			await sleep(450);
		});

		// ---- 06: Captions & Graphics workspace (Text panel Transcript -> Captions)
		await clickSel('.hd-wtab', 'Captions and Graphics', 350);
		await page.waitForSelector('[data-panel="text"] .txt-word', { timeout: 10000 });
		await page.evaluate(() => (window as any).__ed.getState().seek(4.5));
		await sleep(700);
		await recordClip('06-captions-text', async () => {
			const w0 = await rectOf('[data-panel="text"] .txt-word');
			if (w0) await moveTo(w0.x + 20, w0.y + 8, 400);
			await sleep(700);
			await clickSel('[data-panel="text"] .txt-tab', 'Captions', 420);
			await sleep(450);
			await clickSel('[data-panel="text"] button', 'Create captions', 420);
			await sleep(350);
			await clickSel('[data-panel="text"] button', 'Generate', 420);
			await sleep(1400);
		});

		// ---- 07: Export dialog (Ctrl+M)
		await clickSel('.hd-btn.primary', 'Export', 400);
		await page.waitForSelector('.export-mode', { timeout: 8000 });
		await sleep(700);
		await recordClip('07-export-dialog', async () => {
			const hw = await rectOf('.ex-hw-box');
			if (hw) {
				await moveTo(hw.x + hw.w * 0.5, hw.y + hw.h * 0.5, 500);
				await sleep(900);
			}
			const encSel = await page.evaluate(() => {
				const selects = Array.from(document.querySelectorAll('.ex-settings select')) as HTMLSelectElement[];
				const enc = selects.find((s) => Array.from(s.options).some((o) => o.value === 'cpu'));
				if (!enc) return null;
				const r = enc.getBoundingClientRect();
				return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
			});
			if (encSel) {
				await moveTo(encSel.x, encSel.y, 450);
				await sleep(600);
				await page.evaluate(() => {
					const selects = Array.from(document.querySelectorAll('.ex-settings select')) as HTMLSelectElement[];
					const enc = selects.find((s) => Array.from(s.options).some((o) => o.value === 'cpu'));
					if (enc) {
						const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
						setter.call(enc, 'cpu');
						enc.dispatchEvent(new Event('change', { bubbles: true }));
					}
				});
				await sleep(1200);
				await page.evaluate(() => {
					const selects = Array.from(document.querySelectorAll('.ex-settings select')) as HTMLSelectElement[];
					const enc = selects.find((s) => Array.from(s.options).some((o) => o.value === 'cpu'));
					if (enc) {
						const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
						setter.call(enc, 'auto');
						enc.dispatchEvent(new Event('change', { bubbles: true }));
					}
				});
				await sleep(1000);
			}
			const exBtn = await rectOf('.ex-foot .btn.primary');
			if (exBtn) {
				await moveTo(exBtn.x + exBtn.w / 2, exBtn.y + exBtn.h / 2, 480);
				await sleep(800);
			}
		});

		await cdp.send('Page.stopScreencast');
	} finally {
		await browser.close().catch(() => undefined);
		rmSync(DIR, { recursive: true, force: true });
	}
}

void main()
	.then(() => {
		console.log(`All 7 editor clips recorded into ${OUT}`);
		process.exit(0);
	})
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
