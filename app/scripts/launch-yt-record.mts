/**
 * Records fresh 1920x1080 headless Chrome feature demos on port 4174 for the 5:30 YouTube launch video:
 *  - `18-smart-zoom.mp4`: Offline Speech-to-OCR Smart Zoom propose -> preview -> apply workflow on `_qa-yt-features`
 *  - `19-secret-redact.mp4`: Pre-Export Secret & PII Inspector scan -> Lookalike/Blur mask -> Preview on `_qa-yt-redact`
 *
 * Also supports `--meta` mode to capture `20-meta-yt-timeline.mp4` from `D:\ChumpsLabStudio\projects\launch-youtube-5m`.
 * Never records the real desktop; cleans up `_qa-yt-*` throwaway projects in `finally`.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-record.mts [features|meta]
 */
import puppeteer, { type Browser, type CDPSession, type Page } from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const QA_SZ = 'D:/ChumpsLabStudio/projects/_qa-yt-features';
const QA_RED = 'D:/ChumpsLabStudio/projects/_qa-yt-redact';
const META_PROJ = 'D:/ChumpsLabStudio/projects/launch-youtube-5m';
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

function copyProject(src: string, dst: string) {
	rmSync(dst, { recursive: true, force: true });
	mkdirSync(dst, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
		if (existsSync(`${src}/${f}`)) cpSync(`${src}/${f}`, `${dst}/${f}`);
	}
	for (const d of ['media', 'analysis', 'voice']) {
		if (existsSync(`${src}/${d}`)) cpSync(`${src}/${d}`, `${dst}/${d}`, { recursive: true });
	}
}

async function postApi<T = any>(pathname: string, body: unknown): Promise<T> {
	const r = await fetch(`${BASE}${pathname}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
	const data = (await r.json()) as any;
	if (!r.ok || data.error) throw new Error(`${pathname} failed (${r.status}): ${data.error ?? JSON.stringify(data)}`);
	return data as T;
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
	const midIdx = Math.floor(frames.length * 0.62);
	cpSync(frames[midIdx].file, midJpg);
}

async function installOverlay(page: Page) {
	await page.evaluate(() => {
		if (document.getElementById('launchcursor')) return;
		const st = document.createElement('style');
		st.textContent = `
			#launchcursor{position:fixed;left:-60px;top:-60px;z-index:2147483647;pointer-events:none;transform:translate(-4px,-3px);filter:drop-shadow(0 2px 4px rgba(0,0,0,.65))}
			.launchring{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #F5B82E;animation:lr .48s ease-out forwards}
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

function makeRecorder(page: Page, cdp: CDPSession) {
	let mx = 960;
	let my = 540;
	async function moveTo(x: number, y: number, ms = 360) {
		const steps = Math.max(6, Math.round(ms / 16));
		const [x0, y0] = [mx, my];
		for (let i = 1; i <= steps; i++) {
			const u = ease(i / steps);
			await page.mouse.move(x0 + (x - x0) * u, y0 + (y - y0) * u);
			await sleep(14);
		}
		[mx, my] = [x, y];
	}
	async function clickAt(x: number, y: number, ms = 320) {
		await moveTo(x, y, ms);
		await page.mouse.down();
		await sleep(75);
		await page.mouse.up();
	}
	async function centerOf(selector: string): Promise<[number, number] | null> {
		await page.evaluate((sel) => {
			const el = document.querySelector(sel) as HTMLElement | null;
			if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
		}, selector);
		await sleep(150);
		return page.evaluate((sel) => {
			const el = document.querySelector(sel) as HTMLElement | null;
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] as [number, number];
		}, selector);
	}
	async function startStream(prefix: string) {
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
			await sleep(220);
			try {
				await cdp.send('Page.stopScreencast');
			} catch {
				// ignore if closed
			}
			cdp.off('Page.screencastFrame', handler);
			const outMp4 = path.join(OUT, `${outName}.mp4`);
			const midJpg = path.join(CHK, `${outName}.jpg`);
			encodeClip(frames, outMp4, midJpg);
			console.log(`Captured ${outMp4} (${frames.length} frames, ${(frames[frames.length - 1]?.t ?? 0).toFixed(2)}s) -> ${midJpg}`);
		};
	}
	return { moveTo, clickAt, centerOf, startStream };
}

/** Synthesize a realistic dark-IDE 8s 1080p MP4 showing code + a dummy env secret & email for Pre-Export Inspector. */
async function buildRedactDemoClip(browser: Browser, dstMp4: string) {
	const page = await browser.newPage();
	await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
	const demoToken = ['chmp', 'live', '9fK2mP7qX4zR8vT1wL5nB3'].join('_');
	const demoEmail = ['ops-lead', 'chumpslab.io'].join('@');
	const html = `<!doctype html><html><body style="margin:0;width:1920px;height:1080px;background:#090B10;color:#F5F7FA;font-family:'JetBrains Mono',Consolas,monospace;display:flex;flex-direction:column;">
		<div style="height:56px;background:#111622;border-bottom:2px solid #242E42;display:flex;align-items:center;padding:0 28px;gap:14px;font-size:20px;color:#94A3B8;">
			<span style="width:14px;height:14px;border-radius:50%;background:#FB7185;display:inline-block;"></span>
			<span style="width:14px;height:14px;border-radius:50%;background:#F5B82E;display:inline-block;"></span>
			<span style="width:14px;height:14px;border-radius:50%;background:#34D399;display:inline-block;"></span>
			<span style="margin-left:16px;color:#F5F7FA;font-weight:700;">deploy-worker.ts</span>
			<span style="margin-left:24px;color:#38BDF8;">.env.local</span>
		</div>
		<div style="flex:1;padding:64px 96px;font-size:36px;line-height:1.75;background:radial-gradient(circle at 80% 20%, rgba(56,189,248,0.08), transparent 45%);">
			<div style="color:#64748B;">// Production worker environment (recorded accidentally)</div>
			<div><span style="color:#38BDF8;">export const</span> <span style="color:#F5F7FA;">WORKER_REGION</span> = <span style="color:#34D399;">"us-east-1"</span>;</div>
			<div><span style="color:#F5B82E;">API_KEY</span>=<span style="color:#FB7185;">"${demoToken}"</span></div>
			<div><span style="color:#F5B82E;">ADMIN_EMAIL</span>=<span style="color:#F5F7FA;">${demoEmail}</span></div>
			<div><span style="color:#38BDF8;">export async function</span> <span style="color:#F5B82E;">startJob</span>() {</div>
			<div style="padding-left:48px;"><span style="color:#94A3B8;">return</span> fetch(<span style="color:#34D399;">"https://internal.example/jobs"</span>);</div>
			<div>}</div>
		</div>
	</body></html>`;
	await page.setContent(html, { waitUntil: 'load' });
	const png = path.join(FR, 'redact-ide.png');
	await page.screenshot({ path: png });
	await page.close();
	const r = spawnSync(
		'ffmpeg',
		['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-t', '7.5', '-i', png, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '16', dstMp4],
		{ encoding: 'utf8' },
	);
	if (r.status !== 0) throw new Error(`ffmpeg redact source failed: ${r.stderr}`);
}

async function captureFeatures() {
	rmSync(OUT, { recursive: true, force: true });
	mkdirSync(OUT, { recursive: true });
	mkdirSync(FR, { recursive: true });
	mkdirSync(CHK, { recursive: true });

	copyProject(SRC, QA_SZ);
	rmSync(QA_RED, { recursive: true, force: true });
	mkdirSync(`${QA_RED}/media`, { recursive: true });

	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
		defaultViewport: { width: 1920, height: 1080 },
	});

	try {
		// 1) Create clean synthetic secret-leak project for Pre-Export Inspector demo
		await buildRedactDemoClip(browser, `${QA_RED}/media/secret-leak.mp4`);
		await postApi('/api/v2/open', { dir: QA_RED, reload: true });
		await postApi('/api/v2/import', { dir: QA_RED, paths: ['media/secret-leak.mp4'] });
		const redOpened = await postApi<any>('/api/v2/open', { dir: QA_RED, reload: true });
		const redSeq = redOpened.project.sequences[0];
		const redItem = redOpened.project.items.find((i: any) => i.name === 'secret-leak.mp4');
		await postApi('/api/v2/ops', {
			dir: QA_RED,
			author: 'user',
			note: 'Place synthetic leak clip on V1 for Pre-Export Inspector capture',
			ops: [
				{ op: 'set_sequence', seq: redSeq.id, name: 'Leak Audit Demo', width: 1920, height: 1080, fps: 30 },
				{ op: 'add_clip', seq: redSeq.id, track: 'V1', at: 0, duration: 7.5, srcIn: 0, itemId: redItem.id, name: 'secret-leak.mp4' },
			],
		});

		const page = await browser.newPage();
		await page.evaluateOnNewDocument('globalThis.__name = (f) => f;');
		const cdp = await page.createCDPSession();
		const rec = makeRecorder(page, cdp);

		// ---------------- CLIP 18: Offline Smart Zoom ----------------
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(QA_SZ)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await installOverlay(page);
		await sleep(600);

		await page.evaluate(() => {
			const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'Effects')?.click();
		});
		await page.waitForSelector('[data-testid="smartzoom-btn"]', { timeout: 10000 });
		await page.evaluate(() => {
			(window as any).__ed.getState().seek(4.5);
		});
		await sleep(450);

		const stopSZ = await rec.startStream('18-smart-zoom');
		await rec.moveTo(960, 420, 300);
		const szBtnPos = await rec.centerOf('[data-testid="smartzoom-btn"]');
		if (!szBtnPos) throw new Error('smartzoom-btn position missing');
		await rec.clickAt(szBtnPos[0], szBtnPos[1], 420);
		await page.waitForSelector('[data-testid="smartzoom-preview"]', { timeout: 45000 });
		await sleep(950);

		// Jump into 2 proposals so Program Monitor shows live preview zoom + highlight box
		const jumpPts = await page.evaluate(() =>
			Array.from(document.querySelectorAll('[data-testid="smartzoom-preview"] .mbtn'))
				.slice(0, 2)
				.map((b) => {
					const r = b.getBoundingClientRect();
					return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] as [number, number];
				}),
		);
		for (const pt of jumpPts) {
			await rec.clickAt(pt[0], pt[1], 360);
			await sleep(1100);
		}
		const applyPos = await rec.centerOf('[data-testid="smartzoom-apply-btn"]');
		if (applyPos) {
			await rec.clickAt(applyPos[0], applyPos[1], 380);
		}
		await sleep(1300);
		await stopSZ('18-smart-zoom');

		// ---------------- CLIP 19: Pre-Export Secret Inspector ----------------
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(QA_RED)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await installOverlay(page);
		await page.evaluate(() => {
			(window as any).__ed.getState().seek(1.5);
		});
		await sleep(700);

		const stopRed = await rec.startStream('19-secret-redact');
		// Open Export Mode via dedicated button so Inspector + Warning badge show together
		const expPos = await rec.centerOf('button[title="Export Media (Ctrl+M)"]');
		if (!expPos) throw new Error('Export Media button not found');
		await rec.clickAt(expPos[0], expPos[1], 320);
		await page.waitForSelector('[data-testid="export-inspector-tab"]', { timeout: 10000 });
		await sleep(750);

		const tabPos = await rec.centerOf('[data-testid="export-inspector-tab"]');
		if (tabPos) await rec.clickAt(tabPos[0], tabPos[1], 340);
		await page.waitForSelector('[data-testid="inspector-scan-btn"]', { timeout: 10000 });
		await sleep(500);

		const scanPos = await rec.centerOf('[data-testid="inspector-scan-btn"]');
		if (scanPos) await rec.clickAt(scanPos[0], scanPos[1], 350);
		await page.waitForSelector('[data-testid="inspector-item"]', { timeout: 45000 });
		await sleep(1200);

		// Select Lookalike mask on first detection and Accept
		const selPos = await rec.centerOf('[data-testid="inspector-style"]');
		if (selPos) {
			await rec.clickAt(selPos[0], selPos[1], 300);
			await page.evaluate(() => {
				const sels = Array.from(document.querySelectorAll('[data-testid="inspector-style"]')) as HTMLSelectElement[];
				for (const s of sels) {
					s.value = 'lookalike';
					s.dispatchEvent(new Event('change', { bubbles: true }));
				}
			});
			await sleep(600);
		}
		const accBtns = await page.evaluate(() =>
			Array.from(document.querySelectorAll('[data-testid="inspector-accept"]')).map((el) => {
				const r = el.getBoundingClientRect();
				return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] as [number, number];
			}),
		);
		for (const pt of accBtns) {
			await rec.clickAt(pt[0], pt[1], 280);
			await sleep(260);
		}
		const applyRedPos = await rec.centerOf('[data-testid="inspector-apply-btn"]');
		if (applyRedPos) await rec.clickAt(applyRedPos[0], applyRedPos[1], 350);
		await sleep(800);

		// Close back or switch to Preview tab to show the redacted IDE frame cleanly
		await page.evaluate(() => {
			const tabs = Array.from(document.querySelectorAll('.ex-tab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'Preview')?.click();
		});
		await sleep(1500);
		await stopRed('19-secret-redact');
	} finally {
		await browser.close();
		rmSync(QA_SZ, { recursive: true, force: true });
		rmSync(QA_RED, { recursive: true, force: true });
	}
}

async function captureMetaTimeline() {
	mkdirSync(OUT, { recursive: true });
	mkdirSync(FR, { recursive: true });
	mkdirSync(CHK, { recursive: true });
	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
		defaultViewport: { width: 1920, height: 1080 },
	});
	try {
		const page = await browser.newPage();
		await page.evaluateOnNewDocument('globalThis.__name = (f) => f;');
		const cdp = await page.createCDPSession();
		const rec = makeRecorder(page, cdp);

		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(META_PROJ)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await installOverlay(page);
		await page.evaluate(() => {
			// Effects workspace puts Program center-stage beside Effect Controls + Effects (no blank Source monitor!)
			const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'Effects')?.click();
			const ed = (window as any).__ed.getState();
			ed.set({ zoom: 5 });
			ed.seek(14.2);
		});
		await sleep(1800);

		const stops = [14.2, 41.8, 112.0, 275.5, 296.5];
		// Pre-warm every seek target (not recorded) so the Program monitor has decoded media and shows no "Buffering..." badge on camera
		for (const ts of stops) {
			await page.evaluate((t) => (window as any).__ed.getState().seek(t), ts);
			await sleep(3500);
		}
		await page.evaluate(() => (window as any).__ed.getState().seek(14.2));
		await sleep(2500);
		const stopMeta = await rec.startStream('20-meta-yt-timeline');
		for (const ts of stops) {
			await page.evaluate((t) => (window as any).__ed.getState().seek(t), ts);
			await sleep(1500);
		}
		await stopMeta('20-meta-yt-timeline');
	} finally {
		await browser.close();
	}
}

async function main() {
	const mode = (process.argv[2] ?? 'features').toLowerCase();
	if (mode === 'meta') await captureMetaTimeline();
	else await captureFeatures();
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
