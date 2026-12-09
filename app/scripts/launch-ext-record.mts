/**
 * Records 7 genuine 1920x1080 headless Chrome feature clips on port 4174
 * using a throwaway copy `_qa-launch-ext` of `showcase`.
 * Never records the real desktop; never calls any LLM route.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-ext-record.mts
 */
import puppeteer, { type CDPSession, type Page } from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const DIR = 'D:/ChumpsLabStudio/projects/_qa-launch-ext';
const MUS_SRC = 'D:/ChumpsLabStudio/cache/launch-assets/launch-music-bed.wav';
const OUT = 'D:/ChumpsLabStudio/cache/launch-footage-ext';
const FR = 'D:/ChumpsLabStudio/cache/launch-footage-ext/_frames';
const CHK = 'D:/ChumpsLabStudio/cache/launch-footage-ext/_check';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };
const ONLY_ARG = (process.argv[2] ?? '').trim();
const wantClip = (name: string) => !ONLY_ARG || ONLY_ARG.split(',').some((p) => name.startsWith(p.trim()));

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
	// Stage music WAV inside media/ so the Audio workspace demo has both Dialogue (A1) & Music (A2).
	if (existsSync(MUS_SRC)) cpSync(MUS_SRC, `${DIR}/media/launch-music-bed.wav`);
}

async function postApi<T = any>(pathname: string, body: unknown): Promise<T> {
	const r = await fetch(`${BASE}${pathname}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
	const data = (await r.json()) as any;
	if (!r.ok || data.error) throw new Error(`${pathname} failed (${r.status}): ${data.error ?? JSON.stringify(data)}`);
	return data as T;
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
	const midIdx = Math.floor(frames.length * 0.58);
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
	if (!ONLY_ARG) {
		rmSync(OUT, { recursive: true, force: true });
	}
	mkdirSync(OUT, { recursive: true });
	mkdirSync(FR, { recursive: true });
	mkdirSync(CHK, { recursive: true });

	copyProject();
	const opened = await postApi<any>('/api/v2/open', { dir: DIR, reload: true });
	await postApi('/api/v2/import', { dir: DIR, paths: ['media/launch-music-bed.wav'] });
	const afterImp = await postApi<any>('/api/v2/open', { dir: DIR, reload: true });
	const seq0 = afterImp.project.sequences[0];
	const musItem = afterImp.project.items.find((i: any) => i.name === 'launch-music-bed.wav');
	const a1Clip = seq0.audioTracks[0]?.clips[0];
	const v1Clip = seq0.videoTracks[0]?.clips[0];
	let musicClipId: string | null = null;
	if (musItem) {
		const prepOps: Record<string, unknown>[] = [];
		// Split V1 once at 4.2s with a cross_dissolve so two-up Trim Mode & OTIO handoff show a real cut + transition.
		if (v1Clip && v1Clip.duration > 8) {
			prepOps.push({ op: 'razor', seq: seq0.id, id: v1Clip.id, at: 4.2 });
		}
		if (a1Clip && a1Clip.meta?.audioType !== 'dialogue') {
			prepOps.push({ op: 'set_clip', seq: seq0.id, id: a1Clip.id, audioType: 'dialogue' });
		}
		if (seq0.audioTracks.length < 2) {
			prepOps.push({ op: 'add_track', seq: seq0.id, kind: 'audio', count: 1 });
		}
		prepOps.push({
			op: 'add_clip',
			seq: seq0.id,
			track: 'A2',
			at: 0,
			duration: 24,
			srcIn: 0,
			itemId: musItem.id,
			name: 'Music Bed (Demo)',
			audioType: 'music',
		});
		prepOps.push({ op: 'set_track', seq: seq0.id, id: 'A2', volume: -16 });
		await postApi('/api/v2/ops', { dir: DIR, author: 'ai', note: 'Stage split V1 cut and A2 music bed for extended tour capture', ops: prepOps });
		const afterPrep = await postApi<any>('/api/v2/open', { dir: DIR, reload: true });
		const sNow = afterPrep.project.sequences[0];
		const v1Tail = sNow.videoTracks[0]?.clips?.[1];
		if (v1Tail) {
			await postApi('/api/v2/ops', {
				dir: DIR,
				author: 'ai',
				note: 'Add cross dissolve at V1 cut for OTIO transition handoff demo',
				ops: [{ op: 'set_transition', seq: seq0.id, id: v1Tail.id, side: 'in', type: 'cross_dissolve', duration: 0.5, align: 'center' }],
			});
		}
		musicClipId = sNow.audioTracks.find((t: any) => t.id === 'A2')?.clips?.find((c: any) => c.name === 'Music Bed (Demo)')?.id ?? null;
	}
	void opened;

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

		async function rectOf(sel: string, text?: string) {
			return page.evaluate(
				(s, txt) => {
					const els = Array.from(document.querySelectorAll(s)) as HTMLElement[];
					const label = (e: HTMLElement) => ((e.querySelector('b') as HTMLElement | null)?.innerText ?? e.innerText ?? e.title ?? '').trim();
					const el = txt ? els.find((e) => label(e) === txt || label(e).startsWith(txt) || label(e).includes(txt) || (e.title && e.title.includes(txt))) : els[0];
					if (!el) return null;
					el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
					const r = el.getBoundingClientRect();
					return r.width > 1 && r.height > 1 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
				},
				sel,
				text,
			);
		}

		async function clickSel(sel: string, text?: string, ms = 340) {
			const r = await rectOf(sel, text);
			if (!r) throw new Error(`Element not found: ${sel} ${text ?? ''}`);
			await moveTo(r.x + r.w / 2, r.y + r.h / 2, ms);
			await page.mouse.down();
			await sleep(65);
			await page.mouse.up();
			await sleep(250);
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

		// ---- Open _qa-launch-ext in Editing workspace
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await page.waitForFunction(
			() => Array.from(document.querySelectorAll('[data-panel="program"] video')).some((v: any) => v.readyState >= 2 && v.videoWidth > 0),
			{ timeout: 15000 },
		).catch(() => undefined);
		await installOverlay(page);
		await page.evaluate(() => {
			const ed = (window as any).__ed.getState();
			ed.set({ zoom: 40 });
			const v1 = ed.project?.sequences?.[0]?.videoTracks?.[0]?.clips;
			const editPt = v1 && v1.length > 1 ? v1[1].start : 4.2;
			ed.seek(editPt);
		});
		await sleep(800);

		// ---- 09: Trim tools, two-up Trim Mode & Keyboard Shortcuts (F1)
		if (wantClip('09')) await recordClip('09-trim-shortcuts', async () => {
			for (const lbl of ['Ripple Edit Tool (B)', 'Rolling Edit Tool (N)', 'Slip Tool (Y)', 'Slide Tool (U)', 'Razor Tool (C)', 'Selection Tool (V)']) {
				await clickSel('[data-panel="tools"] .tool-btn', lbl, 240);
				await sleep(160);
			}
			await page.evaluate(() => (window as any).__ed.setState({ trimMode: true, focus: 'program' }));
			await sleep(2200);
			await page.evaluate(() => (window as any).__ed.setState({ trimMode: false }));
			await sleep(250);
			await page.evaluate(() => (window as any).__ed.setState({ dialog: 'shortcuts' }));
			await page.waitForSelector('.dlg-kbd', { timeout: 6000 });
			await sleep(500);
			await clickSel('.dlg-kbd .dlg-key.mapped', 'B', 380);
			await sleep(1100);
			await clickSel('.dlg-mod', 'Ctrl', 320);
			await sleep(1100);
			await page.evaluate(() => (window as any).__ed.setState({ dialog: null }));
			await sleep(300);
		});

		// ---- 10: Quick Effects Combos + 206 CC0 Sounds by role
		if (wantClip('10')) {
		await clickSel('.hd-wtab', 'Effects', 340);
		await page.waitForSelector('[data-panel="effects"] .qe-tile', { timeout: 10000 });
		await page.evaluate(() => (window as any).__ed.getState().seek(6.5));
		await sleep(600);
		await recordClip('10-combos-sfx', async () => {
			await clickSel('[data-panel="effects"] .qe-tile', 'Zoom + Spotlight + SFX', 420);
			await page.waitForSelector('[data-panel="program"] .mon-overlay.drawing.picking', { timeout: 5000 });
			const stage = await rectOf('[data-panel="program"] .mon-stage');
			if (!stage) throw new Error('missing program mon-stage');
			await moveTo(stage.x + stage.w * 0.24, stage.y + stage.h * 0.22, 380);
			await page.mouse.down();
			await moveTo(stage.x + stage.w * 0.72, stage.y + stage.h * 0.66, 620);
			await sleep(1100);
			await page.mouse.up();
			await sleep(650);

			// Open Sounds folder in Quick Effects, scroll list into full view, audition roles, and add SFX at playhead
			const hasSounds = await rectOf('[data-panel="effects"] .qe-sound');
			if (!hasSounds) {
				await clickSel('[data-panel="effects"] .qe-sub', 'Sounds', 360);
				await sleep(350);
			}
			await page.evaluate(() => {
				const tree = document.querySelector('[data-panel="effects"] .fx-tree') as HTMLElement | null;
				if (tree) tree.scrollTop = tree.scrollHeight;
			});
			await sleep(250);
			for (const roleChip of ['whoosh', 'impact', 'chime']) {
				const r = await rectOf('[data-panel="effects"] .qe-chip', roleChip);
				if (r) {
					await moveTo(r.x + r.w / 2, r.y + r.h / 2, 260);
					await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
					await sleep(500);
				}
			}
			await clickSel('[data-panel="effects"] .qe-sound button[title="Add at the playhead"]', undefined, 360);
			await sleep(1000);
		});
		}

		// ---- 11: Color workspace (Lumetri + Live Scopes + Color Clip Grid)
		if (wantClip('11')) {
		await clickSel('.hd-mode', 'Color', 340);
		await page.waitForSelector('[data-panel="scopes"] .sc-canvas', { timeout: 10000 });
		await page.waitForSelector('[data-panel="colorGrid"] .cg-card', { timeout: 10000 });
		await sleep(600);
		await recordClip('11-color-scopes', async () => {
			// Pick V1 footage.mp4 tail card (00:00:04) so Lumetri grades the actual video clip (not a Header overlay!)
			// and seek to t=15.6s (clean VS Code + highlight, clear of the 13.2s yellow wipe).
			const tailCard = await page.evaluate(() => {
				const cards = Array.from(document.querySelectorAll('[data-panel="colorGrid"] .cg-card')) as HTMLElement[];
				const c = cards.find((x) => x.innerText.includes('V1') && x.innerText.includes('footage.mp4') && x.innerText.includes('00:00:04'))
					?? cards.find((x) => x.innerText.includes('V1') && x.innerText.includes('footage.mp4'))
					?? cards[0];
				if (!c) return null;
				const r = c.getBoundingClientRect();
				return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
			});
			if (tailCard) {
				await moveTo(tailCard.x, tailCard.y, 380);
				await page.mouse.click(tailCard.x, tailCard.y);
			} else {
				await clickSel('[data-panel="colorGrid"] .cg-card', undefined, 380);
			}
			await page.evaluate(() => (window as any).__ed.getState().seek(15.6));
			await sleep(450);
			// Enable Histogram scope so all 4 live scopes appear
			await clickSel('[data-panel="scopes"] .sc-chip', 'Histogram', 320);
			await sleep(400);
			// Add Lumetri if not already present on selected card
			const addBtn = await page.evaluate(() => {
				const b = Array.from(document.querySelectorAll('[data-panel="colorGrid"] button')).find((x) => x.textContent?.includes('+ Lumetri')) as HTMLButtonElement | undefined;
				if (!b || b.disabled) return null;
				const r = b.getBoundingClientRect();
				return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
			});
			if (addBtn) {
				await moveTo(addBtn.x, addBtn.y, 340);
				await page.mouse.click(addBtn.x, addBtn.y);
				await sleep(500);
			}
			// Step real Lumetri parameters through Effect Controls / store so picture & scopes shift live
			const lumSteps: Record<string, unknown>[] = [
				{ look: 'Warm Film', intensity: 100, temperature: 18, saturation: 118, exposure: 0.2 },
				{ look: 'Teal & Orange', intensity: 115, temperature: -12, contrast: 24, saturation: 124 },
				{ look: 'Cool Teal', intensity: 100, temperature: -22, saturation: 105, exposure: -0.15 },
				{ look: 'None', intensity: 100, temperature: 12, contrast: 18, saturation: 115, exposure: 0.1 },
			];
			for (const patch of lumSteps) {
				await page.evaluate((p) => {
					const ed = (window as any).__ed.getState();
					const seq = ed.project.sequences.find((s: any) => s.id === ed.project.activeSequence);
					const clipId = ed.selection[0];
					let lumId: string | undefined;
					for (const tr of seq.videoTracks) {
						const c = tr.clips.find((x: any) => x.id === clipId);
						if (c) lumId = c.effects.find((e: any) => e.type === 'lumetri')?.id;
					}
					if (!lumId) return;
					const ops = Object.entries(p).map(([param, value]) => ({ op: 'set_param', id: clipId, effect: lumId, param, value }));
					void ed.run(ops, 'Lumetri Grade Step');
				}, patch);
				await sleep(1100);
			}
			// Copy Grade -> next card -> Paste Grade
			await clickSel('[data-panel="colorGrid"] button', 'Copy Grade', 340);
			await sleep(450);
			const secondCard = await page.evaluate(() => {
				const cards = Array.from(document.querySelectorAll('[data-panel="colorGrid"] .cg-card')) as HTMLElement[];
				const c = cards[1] ?? cards[0];
				if (!c) return null;
				const r = c.getBoundingClientRect();
				return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
			});
			if (secondCard) {
				await moveTo(secondCard.x, secondCard.y, 340);
				await page.mouse.click(secondCard.x, secondCard.y);
				await sleep(450);
			}
			await clickSel('[data-panel="colorGrid"] button', 'Paste Grade', 340);
			await sleep(1200);
		});
		}

		// ---- 12: Audio workspace (Track Mixer + Audio Meters + Essential Sound auto-ducking)
		if (wantClip('12')) {
		await clickSel('.hd-wtab', 'Audio', 340);
		await page.waitForSelector('[data-panel="essentialSound"]', { timeout: 10000 });
		if (musicClipId) {
			await page.evaluate((id) => {
				const ed = (window as any).__ed.getState();
				ed.select([id], false, true);
				ed.seek(1.5);
			}, musicClipId);
			await page.waitForSelector('[data-panel="essentialSound"] .es-panel', { timeout: 10000 });
		}
		await sleep(600);
		await recordClip('12-audio-ducking', async () => {
			await clickSel('[data-panel="essentialSound"] button', 'Generate Keyframes', 400);
			await page.waitForFunction(
				() => (document.querySelector('[data-panel="essentialSound"] .es-msg')?.textContent ?? '').includes('Generated ducking'),
				{ timeout: 15000 },
			).catch(() => undefined);
			await sleep(900);
			const mix = await rectOf('[data-panel="mixer"] .mix-strip');
			if (mix) await moveTo(mix.x + mix.w * 0.5, mix.y + mix.h * 0.45, 420);
			await page.evaluate(() => (window as any).__ed.getState().playPause(true));
			await sleep(3400);
			await page.evaluate(() => (window as any).__ed.getState().playPause(false));
			await sleep(400);
		});
		}

		// ---- 13: Text-based Transcript cut + Create Captions & Export SRT
		if (wantClip('13')) {
		await clickSel('.hd-wtab', 'Captions and Graphics', 340);
		await page.waitForSelector('[data-panel="text"] .txt-word', { timeout: 10000 });
		await page.evaluate(() => (window as any).__ed.getState().seek(4.5));
		await sleep(650);
		await recordClip('13-text-captions', async () => {
			const wStart = await page.evaluate(() => {
				const ws = Array.from(document.querySelectorAll('[data-panel="text"] .txt-word')) as HTMLElement[];
				const a = ws[8];
				const b = ws[12];
				if (!a || !b) return null;
				const ra = a.getBoundingClientRect();
				const rb = b.getBoundingClientRect();
				return { ax: ra.x + ra.width / 2, ay: ra.y + ra.height / 2, bx: rb.x + rb.width / 2, by: rb.y + rb.height / 2 };
			});
			if (wStart) {
				await moveTo(wStart.ax, wStart.ay, 340);
				await page.mouse.click(wStart.ax, wStart.ay);
				await sleep(220);
				await page.keyboard.down('Shift');
				await moveTo(wStart.bx, wStart.by, 340);
				await page.mouse.click(wStart.bx, wStart.by);
				await page.keyboard.up('Shift');
				await sleep(700);
			}
			await clickSel('[data-panel="text"] button', 'Extract Selection', 340);
			await page.waitForSelector('[data-panel="text"] .txt-confirm', { timeout: 5000 }).catch(() => undefined);
			await sleep(1100);
			await clickSel('[data-panel="text"] .txt-confirm button', 'Extract', 340);
			await sleep(950);

			await clickSel('[data-panel="text"] .txt-tab', 'Captions', 340);
			await sleep(450);
			await clickSel('[data-panel="text"] button', 'Create captions', 340);
			await sleep(600);
			await clickSel('[data-panel="text"] .txt-gen button.primary', 'Generate', 340);
			await sleep(1800);
		});
		}

		// ---- 14: Export mode + real OpenTimelineIO (.otio) handoff
		if (wantClip('14')) {
		await clickSel('.hd-btn.primary', 'Export', 360);
		await page.waitForSelector('.export-mode', { timeout: 8000 });
		await sleep(700);
		await recordClip('14-otio-export', async () => {
			const hw = await rectOf('.ex-hw-box');
			if (hw) {
				await moveTo(hw.x + hw.w * 0.5, hw.y + hw.h * 0.5, 420);
				await sleep(650);
			}
			await clickSel('.ex-dest button', 'OpenTimelineIO', 420);
			await page.waitForFunction(
				() => (document.querySelector('.ex-preview .dim.ex-small')?.textContent ?? '').includes('Saved renders'),
				{ timeout: 15000 },
			);
			await sleep(3200);
		});
		}

		// ---- 15: About & Hardware dialog
		if (wantClip('15')) {
		await page.evaluate(() => (window as any).__ed.setState({ exportOpen: false }));
		await sleep(400);
		await clickSel('.hd-wtab', 'Editing', 320);
		await sleep(400);
		await page.evaluate(() => (window as any).__ed.setState({ dialog: 'about' }));
		await page.waitForSelector('.dlg-about', { timeout: 6000 });
		await sleep(500);
		await recordClip('15-about-hardware', async () => {
			const ab = await rectOf('.dlg-about .dlg-grid');
			if (ab) {
				await moveTo(ab.x + ab.w * 0.35, ab.y + ab.h * 0.25, 600);
				await sleep(1200);
				await moveTo(ab.x + ab.w * 0.55, ab.y + ab.h * 0.72, 900);
				await sleep(1800);
			} else {
				await sleep(3800);
			}
		});
		await page.evaluate(() => (window as any).__ed.setState({ dialog: null }));
		}

		await cdp.send('Page.stopScreencast');
	} finally {
		await browser.close().catch(() => undefined);
		rmSync(DIR, { recursive: true, force: true });
	}
}

void main()
	.then(() => {
		console.log(`All 7 extended feature clips recorded into ${OUT}`);
		process.exit(0);
	})
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
