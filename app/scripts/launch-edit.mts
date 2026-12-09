/**
 * Builds the entire Chumps Lab Studio launch video project (`launch-chumps-lab-studio`)
 * through the editor's own HTTP command layer (`POST /api/v2/ops`, `X-Studio: 1`, `dryRun` first).
 * Zero LLM calls — Antigravity makes every editorial, graphic, and timing decision.
 *
 * Also captures `08-launch-timeline.mp4` (the launch project itself open in headless Chrome)
 * for the meta beat, and builds the 30-45 s 9:16 vertical cut in a second sequence.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-edit.mts
 */
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ChumpsLabWordmark, EditingHoursClock, LocalStackDiagram, OpsCommandPulse } from './launch-elements.mts';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const PROJ_NAME = 'launch-chumps-lab-studio';
const DIR = `D:\\ChumpsLabStudio\\projects\\${PROJ_NAME}`;
const CACHE_ASSETS = 'D:/ChumpsLabStudio/cache/launch-assets';
const CACHE_FOOTAGE = 'D:/ChumpsLabStudio/cache/launch-footage';
const SHOWCASE = 'D:/ChumpsLabStudio/projects/showcase';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

const frictionLog: string[] = [];

async function req<T = any>(method: 'GET' | 'POST', p: string, body?: unknown): Promise<T> {
	const r = await fetch(`${BASE}${p}`, {
		method,
		headers: H,
		...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
	});
	const txt = await r.text();
	let data: any;
	try {
		data = JSON.parse(txt);
	} catch {
		data = txt;
	}
	if (!r.ok || (data && typeof data === 'object' && data.error)) {
		throw new Error(`${method} ${p} failed (${r.status}): ${typeof data === 'object' ? data.error : txt}`);
	}
	return data as T;
}

/** Dry-run first, assert all ops ok, then commit with author:'ai' and descriptive note. */
async function commitBatch(ops: Record<string, unknown>[], note: string, seq?: string) {
	const tagged = seq ? ops.map((o) => (o.seq ? o : { ...o, seq })) : ops;
	const dry = await req<any>('POST', '/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: true });
	const badDry = (dry.notes ?? []).filter((n: any) => !n.ok);
	if (badDry.length) {
		throw new Error(`Dry-run failed for "${note}": ${badDry.map((n: any) => n.message).join(' | ')}`);
	}
	const res = await req<any>('POST', '/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: false });
	const bad = (res.notes ?? []).filter((n: any) => !n.ok);
	if (bad.length) {
		throw new Error(`Commit failed for "${note}": ${bad.map((n: any) => n.message).join(' | ')}`);
	}
	console.log(`[rev ${res.rev}] ${note} (${res.applied} ops)`);
	return res;
}

function normalizeWords(rawPath: string): { text: string; start: number; end: number }[] {
	const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
	const arr = (Array.isArray(raw) ? raw : raw.words) as { text: string; start: number; end: number }[];
	return arr.map((w) => {
		let t = w.text
			.replace(/\bQuen\b/g, 'Qwen')
			.replace(/\bKwen\b/g, 'Qwen')
			.replace(/\bChump's\b/g, 'Chumps')
			.replace(/\bLUFs\b/g, 'LUFS')
			.replace(/\bminus14\b/g, 'minus 14')
			.replace(/\bpremier\b/gi, 'Premiere')
			.replace(/\bPremier's\b/g, "Premiere's");
		return { text: t, start: +w.start.toFixed(2), end: +w.end.toFixed(2) };
	});
}

function comp(component: string, props: Record<string, unknown>, box: { x: number; y: number; w: number; h: number; rotation?: number }, space: 'stage' | 'screen' = 'screen', enterPreset = 'pop', enterFrames = 7) {
	return {
		component,
		props,
		box: { rotation: 0, ...box },
		space,
		enter: { preset: enterPreset, direction: 'center', durationFrames: enterFrames },
		exit: { preset: 'fade', durationFrames: 5 },
	};
}

/** Easing.inOut(Easing.cubic) matching BeforeAfter.tsx so crop tracks divider line exactly. */
const inOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

function buildCropWipeKeyframes(startPct: number, endPct: number, sweepDur: number, steps = 14) {
	const kfs: { t: number; v: number; i: 'linear' }[] = [];
	for (let i = 0; i <= steps; i++) {
		const u = i / steps;
		const t = +(u * sweepDur).toFixed(3);
		const split = startPct + (endPct - startPct) * inOutCubic(u);
		const cropRight = Math.max(0, Math.min(99, +(100 - split).toFixed(2)));
		kfs.push({ t, v: cropRight, i: 'linear' });
	}
	return kfs;
}

/** Record 6.5 s headless Chrome clip of launch-chumps-lab-studio itself open in Editing workspace. */
async function recordMetaTimelineClip(outMp4: string) {
	const frDir = 'D:/ChumpsLabStudio/cache/launch-footage/_meta_frames';
	rmSync(frDir, { recursive: true, force: true });
	mkdirSync(frDir, { recursive: true });
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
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
		const frames: { file: string; t: number }[] = [];
		let rec = false;
		let seqN = 0;
		cdp.on('Page.screencastFrame', (f: any) => {
			void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
			if (!rec) return;
			const file = `${frDir}/m${String(seqN++).padStart(5, '0')}.jpg`;
			writeFileSync(file, Buffer.from(f.data, 'base64'));
			frames.push({ file, t: f.metadata.timestamp });
		});
		await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await page.waitForFunction(
			() => Array.from(document.querySelectorAll('[data-panel="program"] video')).some((v: any) => v.readyState >= 2 && v.videoWidth > 0),
			{ timeout: 15000 },
		).catch(() => undefined);
		await page.evaluate(() => {
			const pulse = document.createElement('div');
			pulse.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:.02;pointer-events:none';
			document.body.appendChild(pulse);
			let k = 0;
			const loop = () => {
				k = (k + 1) % 2;
				pulse.style.background = k ? '#010101' : '#020202';
				requestAnimationFrame(loop);
			};
			requestAnimationFrame(loop);
			const ed = (window as any).__ed.getState();
			ed.set({ zoom: 22 });
			ed.seek(46.8);
		});
		await sleep(900);
		rec = true;
		await page.evaluate(() => (window as any).__ed.getState().playPause(true));
		await sleep(4800);
		await page.evaluate(() => (window as any).__ed.getState().playPause(false));
		await sleep(300);
		rec = false;
		await cdp.send('Page.stopScreencast');

		const listPath = `${outMp4}.concat.txt`;
		let list = '';
		for (let i = 0; i < frames.length; i++) {
			const next = frames[i + 1];
			let d = next ? next.t - frames[i].t : 0.3;
			d = Math.min(Math.max(d, 1 / 60), 1.0);
			list += `file '${frames[i].file}'\nduration ${d.toFixed(4)}\n`;
		}
		list += `file '${frames[frames.length - 1].file}'\n`;
		writeFileSync(listPath, list);
		const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fps=30,scale=1920:1080:flags=lanczos', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outMp4], { encoding: 'utf8' });
		rmSync(listPath, { force: true });
		if (r.status !== 0) throw new Error(`meta encode failed: ${r.stderr}`);
		console.log(`Recorded meta timeline clip (${frames.length} raw frames) -> ${outMp4}`);
	} finally {
		await browser.close().catch(() => undefined);
		rmSync(frDir, { recursive: true, force: true });
	}
}

async function main() {
	// Clean recreate for repeatable clean edit history
	rmSync(DIR, { recursive: true, force: true });

	await req('POST', '/api/projects/new', { name: PROJ_NAME, width: 1920, height: 1080, fps: 30, seconds: 87 });
	const opened = await req<any>('POST', '/api/v2/open', { dir: DIR, reload: true });
	console.log(`Opened project rev=${opened.rev}, seq=${opened.project.activeSequence}`);

	// Copy media assets into project media/
	const mediaDir = path.join(DIR, 'media');
	mkdirSync(mediaDir, { recursive: true });
	for (const f of ['01-home.mp4', '02-timeline-edit.mp4', '03-combo-place.mp4', '04-effect-controls-color.mp4', '05-program-playback.mp4', '06-captions-text.mp4', '07-export-dialog.mp4']) {
		cpSync(`${CACHE_FOOTAGE}/${f}`, path.join(mediaDir, f));
	}
	cpSync(`${SHOWCASE}/media/footage.mp4`, path.join(mediaDir, 'showcase-raw.mp4'));
	cpSync(`${SHOWCASE}/renders/edd-1080p-x264-veryfast-crf18.mp4`, path.join(mediaDir, 'showcase-edited.mp4'));
	cpSync(`${CACHE_ASSETS}/vo-16x9/narration.wav`, path.join(mediaDir, 'narration-16x9.wav'));
	cpSync(`${CACHE_ASSETS}/vo-vertical/narration.wav`, path.join(mediaDir, 'narration-vertical.wav'));
	cpSync(`${CACHE_ASSETS}/launch-music-bed.wav`, path.join(mediaDir, 'launch-music-bed.wav'));
	cpSync(`${CACHE_ASSETS}/launch-music-vertical.wav`, path.join(mediaDir, 'launch-music-vertical.wav'));

	const imp = await req<any>('POST', '/api/v2/import', { dir: DIR });
	console.log(`Imported ${imp.added} media items`);

	// Fetch real CC0 SFX from library
	const lib = await req<any>('GET', '/api/library');
	const sfxCatalog = lib.sfx as { id: string; role: string; duration: number }[];
	const pickRoles = ['riser', 'impact', 'whoosh_short', 'whoosh', 'whoosh_out', 'tock', 'knock', 'pop', 'bloom', 'chime', 'blip', 'mouse_click', 'confirm'];
	const sfxItems: Record<string, { itemId: string; path: string; duration: number; name: string }> = {};
	const addSfxItemOps: Record<string, unknown>[] = [];
	let sfxIdx = 1;
	for (const role of pickRoles) {
		const entry = sfxCatalog.find((s) => s.role === role);
		if (!entry) continue;
		const copied = await req<any>('POST', '/api/v2/library', { dir: DIR, kind: 'sfx', id: entry.id });
		const itemId = `sfx_${sfxIdx++}`;
		sfxItems[role] = { itemId, path: copied.path, duration: copied.duration, name: copied.name };
		addSfxItemOps.push({
			op: 'add_item',
			item: { id: itemId, name: copied.name, kind: 'audio', binId: null, path: copied.path, duration: copied.duration, hasAudio: true, hasVideo: false },
		});
	}
	frictionLog.push('POST /api/v2/library (sfx) copies WAV into media/sfx/ but does not register an Item in studio.json, and POST /api/v2/import ignores subdirectories like media/sfx/ — requiring explicit add_item ops.');

	const curProj = (await req<any>('POST', '/api/v2/open', { dir: DIR })).project;
	const itemByName = (nm: string) => curProj.items.find((i: any) => i.name === nm)?.id as string;
	const mainSeq = curProj.activeSequence as string;
	const starterClipId = curProj.sequences[0].videoTracks[0].clips[0]?.id as string;

	// Batch 1: Tracks, items (SFX + adjustment + matte), sequence metadata, beat markers
	const batch1: Record<string, unknown>[] = [
		...(starterClipId ? [{ op: 'delete', ids: [starterClipId] }] : []),
		{ op: 'set_sequence', name: 'Launch 16x9', width: 1920, height: 1080, fps: 30, look: 'footage-first', loudness: -14 },
		{ op: 'add_track', kind: 'video', count: 5 }, // V2..V6
		{ op: 'add_track', kind: 'audio', count: 3 }, // A2..A4
		{ op: 'add_item', item: { id: 'adj1', name: 'Adjustment Layer', kind: 'adjustment', width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: false, binId: null } },
		{ op: 'add_item', item: { id: 'matte_dark', name: 'Studio Dark Matte', kind: 'color', color: '#0c0f16', width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: false, binId: null } },
		...addSfxItemOps,
		{ op: 'add_marker', at: 0.0, name: 'Hook', color: 'yellow' },
		{ op: 'add_marker', at: 4.0, name: 'Problem', color: 'red' },
		{ op: 'add_marker', at: 12.15, name: 'Reveal', color: 'blue' },
		{ op: 'add_marker', at: 24.7, name: 'Local-First', color: 'green' },
		{ op: 'add_marker', at: 32.3, name: 'Quick Effects', color: 'cyan' },
		{ op: 'add_marker', at: 44.8, name: 'Real Proof', color: 'purple' },
		{ op: 'add_marker', at: 55.1, name: 'Captions & Ops', color: 'orange' },
		{ op: 'add_marker', at: 73.6, name: 'Meta & CTA', color: 'white' },
	];
	await commitBatch(batch1, 'Setup Launch 16x9 tracks, adjustment/matte/SFX items, and beat markers', mainSeq);

	// Batch 2: Audio foundation (narration on A1 + procedural CC0 music bed on A2)
	const voId = itemByName('narration-16x9.wav');
	const musId = itemByName('launch-music-bed.wav');
	const batch2: Record<string, unknown>[] = [
		{
			op: 'add_clip', track: 'A1', at: 0, duration: 85.65, srcIn: 0, itemId: voId, name: 'Narration (Kokoro)', audioType: 'dialogue',
			effects: [{ type: 'highpass', params: { cutoff: 80 } }, { type: 'compressor', params: { threshold: -18, ratio: 2.5, attack: 6, release: 110, makeup: 1.5 } }],
		},
		{
			op: 'add_clip', track: 'A2', at: 0, duration: 86.8, srcIn: 0, itemId: musId, name: 'Procedural CC0 Music Bed', audioType: 'music',
		},
	];
	const b2Res = await commitBatch(batch2, 'Place Kokoro dialogue on A1 and CC0 music bed on A2', mainSeq);
	const musicClipId = b2Res.notes[1].id as string;
	await commitBatch(
		[{ op: 'set_param', id: musicClipId, effect: 'volume', param: 'level', value: -20 }],
		'Set baseline music bed level (-20 dB) before Essential Sound auto-ducking',
		mainSeq,
	);

	// Helper to place an SFX clip cleanly
	const sfxOp = (role: string, at: number, track: 'A3' | 'A4' = 'A3', db = -10) => {
		const s = sfxItems[role];
		if (!s) throw new Error(`Missing SFX role ${role}`);
		return {
			op: 'add_clip', track, at: +at.toFixed(3), duration: +s.duration.toFixed(3), srcIn: 0, itemId: s.itemId, name: s.name, audioType: 'sfx',
			effects: [{ type: 'volume', params: { level: db } }],
		};
	};

	const rawId = itemByName('showcase-raw.mp4');
	const edId = itemByName('showcase-edited.mp4');
	const c01 = itemByName('01-home.mp4');
	const c02 = itemByName('02-timeline-edit.mp4');
	const c03 = itemByName('03-combo-place.mp4');
	const c04 = itemByName('04-effect-controls-color.mp4');
	const c05 = itemByName('05-program-playback.mp4');
	const c06 = itemByName('06-captions-text.mp4');
	const c07 = itemByName('07-export-dialog.mp4');

	// Batch 3: Beat 1 (Hook snap) & Beat 2 (Problem)
	const batch3: Record<string, unknown>[] = [
		// 0.00 -> 2.35 raw IDE recording
		{ op: 'add_clip', track: 'V1', at: 0, duration: 2.35, srcIn: 14.3, itemId: rawId, name: 'Hook · Raw Recording' },
		{ op: 'add_clip', track: 'V5', at: 0.1, duration: 2.15, name: 'Hook Tag · Raw', component: comp('Header', { text: 'RAW SCREEN RECORDING', variant: 'header', align: 'left', color: 'white' }, { x: 4, y: 5, w: 38, h: 6 }, 'screen', 'fade', 4) },
		// 2.35 -> 4.00 snap to edited showcase
		{ op: 'add_clip', track: 'V1', at: 2.35, duration: 1.65, srcIn: 16.65, itemId: edId, name: 'Hook · Edited Snap' },
		{ op: 'add_clip', track: 'V5', at: 2.32, duration: 0.24, name: 'Hook Flash', component: comp('Flash', { color: 'white', intensity: 0.8 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V5', at: 2.32, duration: 0.35, name: 'Hook Glitch', component: comp('Glitch', { intensity: 0.65 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V5', at: 2.40, duration: 1.55, name: 'Hook Title', component: comp('SlideTitle', { text: "UNTIL THEY AREN'T.", direction: 'left', color: 'accent', blurAmount: 20, inFrames: 7, uppercase: true, align: 'center' }, { x: 8, y: 9, w: 84, h: 14 }, 'screen', 'cut', 0) },
		sfxOp('riser', 1.68, 'A3', -12),
		sfxOp('impact', 2.33, 'A4', -9),
		sfxOp('whoosh_short', 2.30, 'A3', -10),
		// 4.00 -> 8.20 Problem: darkened raw + EditingHoursClock + TiltedLabel
		{
			op: 'add_clip', track: 'V1', at: 4.00, duration: 4.20, srcIn: 4.0, itemId: rawId, name: 'Problem · Raw Grind',
			effects: [{ type: 'lumetri', params: { exposure: -0.75, contrast: 15, vignette: -1.4 } }],
		},
		{ op: 'add_clip', track: 'V5', at: 4.15, duration: 7.70, name: 'Generated · EditingHoursClock', component: comp('Generated', { spec: EditingHoursClock.spec, params: EditingHoursClock.params }, { x: 52, y: 18, w: 42, h: 48 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V3', at: 4.25, duration: 2.40, name: 'Grind Callout', component: comp('TiltedLabel', { text: 'HOURS OF GRIND', angle: -18, color: 'white', outlineColor: 'black', uppercase: true }, { x: 6, y: 24, w: 40, h: 18 }, 'stage', 'pop', 5) },
		// 8.20 -> 12.15 Problem: timeline + StrikeReplace
		{ op: 'add_clip', track: 'V1', at: 8.20, duration: 3.95, srcIn: 0.4, itemId: c02, name: 'Problem · Timeline Grind' },
		{ op: 'add_clip', track: 'V5', at: 7.40, duration: 4.45, name: 'Strike Manual Edits', component: comp('StrikeReplace', { oldText: 'HOURS OF MANUAL EDITS', newText: 'ONE STUDIO WORKFLOW', strikeColor: '#FF453A', newColor: 'accent', color: 'white', delay: 0.55 }, { x: 5, y: 24, w: 43, h: 28 }, 'screen', 'pop', 5) },
		sfxOp('tock', 4.35, 'A3', -12),
		sfxOp('tock', 5.80, 'A3', -12),
		sfxOp('tock', 7.20, 'A3', -12),
		sfxOp('whoosh_short', 8.15, 'A4', -11),
		sfxOp('pop', 8.70, 'A3', -11),
	];
	const b3Res = await commitBatch(batch3, 'Beat 1-2: Hook raw-to-edited snap and Problem grind with EditingHoursClock', mainSeq);
	const problemTlId = b3Res.notes.find((n: any) => n.ok && String(n.message).includes('Problem · Timeline'))?.id;
	if (problemTlId) {
		await commitBatch([{ op: 'set_transition', id: problemTlId, side: 'in', type: 'whip', duration: 0.35, align: 'center', params: { direction: 'left' } }], 'Add whip transition into Problem timeline', mainSeq);
	}

	// Batch 4: Beat 3 (Product Reveal) & Beat 4 (Local-First)
	const batch4: Record<string, unknown>[] = [
		// 12.15 -> 15.60 Wordmark reveal
		{ op: 'add_clip', track: 'V1', at: 12.15, duration: 3.45, itemId: 'matte_dark', name: 'Reveal Backdrop' },
		{ op: 'add_clip', track: 'V5', at: 12.20, duration: 3.35, name: 'Generated · ChumpsLabWordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 14, y: 20, w: 72, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('riser', 11.55, 'A3', -12),
		sfxOp('bloom', 12.22, 'A4', -11),
		sfxOp('chime', 13.05, 'A3', -12),
		// 15.60 -> 19.20 Home screen
		{ op: 'add_clip', track: 'V1', at: 15.60, duration: 3.60, srcIn: 0.4, itemId: c01, name: 'Reveal · Home Screen' },
		{ op: 'add_clip', track: 'V5', at: 15.80, duration: 3.20, name: 'LowerThird · Studio', component: comp('LowerThird', { title: 'Chumps Lab Studio', subtitle: 'Premiere-style editing + AI pipeline', color: 'accent' }, { x: 4, y: 66, w: 48, h: 14 }, 'screen', 'slide', 7) },
		// 19.20 -> 24.70 Premiere timeline + zoom on tracks/tools
		{ op: 'add_clip', track: 'V1', at: 19.20, duration: 5.50, srcIn: 1.5, itemId: c02, name: 'Reveal · Premiere Workspace' },
		{ op: 'add_clip', track: 'V4', at: 19.60, duration: 4.20, itemId: 'adj1', name: 'Zoom · Timeline & Tools', effects: [{ type: 'zoom', params: { to: [0.34, 0.48, 0.58, 0.46], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 19.45, duration: 4.95, name: 'Header · Premiere UI', component: comp('Header', { text: 'PREMIERE PANELS, TOOLS & SHORTCUTS', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 54, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('whoosh_short', 19.55, 'A3', -11),
		// 24.70 -> 29.20 LocalStackDiagram over dimmed playback
		{
			op: 'add_clip', track: 'V1', at: 24.70, duration: 4.50, srcIn: 0.4, itemId: c05, name: 'Local · Blurred Backdrop',
			effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }],
		},
		{ op: 'add_clip', track: 'V5', at: 24.80, duration: 4.30, name: 'Generated · LocalStackDiagram', component: comp('Generated', { spec: LocalStackDiagram.spec, params: LocalStackDiagram.params }, { x: 12, y: 18, w: 76, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('blip', 25.00, 'A3', -11),
		sfxOp('confirm', 27.20, 'A3', -11),
		// 29.20 -> 32.30 Program playback + ToastCard
		{ op: 'add_clip', track: 'V1', at: 29.20, duration: 3.10, srcIn: 2.0, itemId: c05, name: 'Local · Program Playback' },
		{ op: 'add_clip', track: 'V5', at: 29.35, duration: 2.80, name: 'Toast · Zero Uploads', component: comp('ToastCard', { kind: 'success', title: 'Runs 100% Locally', subtitle: 'Qwen4-35B-A3B · Parakeet · Remotion', color: '#30D158', background: '#12161f' }, { x: 55, y: 8, w: 41, h: 13 }, 'screen', 'slide', 6) },
		sfxOp('pop', 29.40, 'A3', -11),
	];
	await commitBatch(batch4, 'Beat 3-4: ChumpsLabWordmark reveal, Premiere workspace, and LocalStackDiagram', mainSeq);

	// Batch 5: Beat 5 (Quick Effects Combos & Effect Controls)
	const batch5: Record<string, unknown>[] = [
		// 32.30 -> 40.30 Combo drag preview + result
		{ op: 'add_clip', track: 'V1', at: 32.30, duration: 8.00, srcIn: 0.5, itemId: c03, name: 'Quick Effects · Combo Place' },
		{ op: 'add_clip', track: 'V4', at: 33.40, duration: 4.40, itemId: 'adj1', name: 'Zoom · Combo Preview Box', effects: [{ type: 'zoom', params: { to: [0.46, 0.12, 0.44, 0.46], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 33.60, duration: 3.80, name: 'Header · Combo', component: comp('Header', { text: 'QUICK EFFECTS COMBO: ZOOM + HIGHLIGHT + SFX', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 66, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('whoosh', 33.35, 'A3', -11),
		sfxOp('mouse_click', 35.60, 'A4', -9),
		sfxOp('knock', 37.60, 'A3', -11),
		// 40.30 -> 44.80 Effect Controls live color edit
		{ op: 'add_clip', track: 'V1', at: 40.30, duration: 4.50, srcIn: 0.4, itemId: c04, name: 'Effect Controls · Color Tweak' },
		{ op: 'add_clip', track: 'V4', at: 40.50, duration: 3.90, itemId: 'adj1', name: 'Zoom · Effect Controls', effects: [{ type: 'zoom', params: { to: [0.02, 0.08, 0.72, 0.50], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 40.55, duration: 3.95, name: 'Header · Effect Controls', component: comp('Header', { text: 'EVERY SETTING EDITABLE IN EFFECT CONTROLS', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 62, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('blip', 41.30, 'A3', -11),
		sfxOp('pop', 42.60, 'A3', -11),
	];
	await commitBatch(batch5, 'Beat 5: Quick Effects Combo zoom-preview and Effect Controls colour editing', mainSeq);

	// Batch 6: Beat 6 (Real Proof: ChapterCard + Synced Split-Screen Wipe + Full Showcase)
	const wipeKfs = buildCropWipeKeyframes(85, 12, 1.4, 14);
	const batch6: Record<string, unknown>[] = [
		// 44.80 -> 46.20 Chapter opener
		{ op: 'add_clip', track: 'V5', at: 44.80, duration: 1.40, name: 'Chapter · Real Proof', component: comp('ChapterCard', { number: '01', title: 'REAL AI OUTPUT', subtitle: 'Raw recording vs. AI-planned showcase', color: 'accent', background: '#0c0f16' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 44.20, 'A3', -12),
		sfxOp('impact', 44.80, 'A4', -9),
		// 46.20 -> 51.60 True animated Before/After wipe (showcase-edited on V1, cropped showcase-raw on V2, BeforeAfter overlay on V5)
		{ op: 'add_clip', track: 'V1', at: 46.20, duration: 5.40, srcIn: 4.8, itemId: edId, name: 'Proof · Showcase Edited' },
		{
			op: 'add_clip', track: 'V2', at: 46.20, duration: 5.40, srcIn: 4.8, itemId: rawId, name: 'Proof · Showcase Raw (Wiped)',
			effects: [{ type: 'crop', params: { left: 0, top: 0, right: { kf: wipeKfs }, bottom: 0, feather: 0 } }],
		},
		{
			op: 'add_clip', track: 'V5', at: 46.20, duration: 5.40, name: 'Proof · Before/After Divider',
			component: comp('BeforeAfter', { beforeLabel: 'RAW RECORDING', afterLabel: 'AI-PLANNED EDIT', startPct: 85, endPct: 12, sweepDuration: 1.4, color: 'accent', dimBefore: 0.15 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0),
		},
		sfxOp('whoosh_out', 46.30, 'A3', -10),
		// 51.60 -> 55.10 Full showcase edited clip (colour wipe + highlight + arrow)
		{ op: 'add_clip', track: 'V1', at: 51.60, duration: 3.50, srcIn: 12.6, itemId: edId, name: 'Proof · Showcase Full' },
		{ op: 'add_clip', track: 'V5', at: 51.70, duration: 3.30, name: 'Header · Real Showcase', component: comp('Header', { text: 'GENUINE AI-PLANNED EDIT · SHOWCASE', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 12, w: 54, h: 6 }, 'screen', 'fade', 4) },
	];
	await commitBatch(batch6, 'Beat 6: Chapter card + synced split-screen Before/After wipe + showcase proof', mainSeq);

	// Batch 7: Beat 7 (Captions, OpsCommandPulse, Export Dialog)
	const batch7: Record<string, unknown>[] = [
		// 55.10 -> 62.10 Text panel Transcript & Captions
		{ op: 'add_clip', track: 'V1', at: 55.10, duration: 7.00, srcIn: 1.0, itemId: c06, name: 'Feature · Transcript & Captions' },
		{ op: 'add_clip', track: 'V4', at: 56.20, duration: 5.20, itemId: 'adj1', name: 'Zoom · Text Panel', effects: [{ type: 'zoom', params: { to: [0.01, 0.05, 0.54, 0.56], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 55.25, duration: 2.60, name: 'Title · Captions', component: comp('SlideTitle', { text: 'TRANSCRIPT & CAPTIONS', direction: 'right', color: 'accent', blurAmount: 20, inFrames: 8, uppercase: true, align: 'right' }, { x: 50, y: 10, w: 46, h: 14 }, 'screen', 'cut', 0) },
		sfxOp('blip', 56.20, 'A3', -11),
		sfxOp('pop', 58.60, 'A3', -11),
		// 62.10 -> 67.60 OpsCommandPulse over dimmed timeline
		{
			op: 'add_clip', track: 'V1', at: 62.10, duration: 5.50, srcIn: 2.8, itemId: c02, name: 'Feature · Command Layer Backdrop',
			effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }],
		},
		{ op: 'add_clip', track: 'V5', at: 62.20, duration: 5.30, name: 'Generated · OpsCommandPulse', component: comp('Generated', { spec: OpsCommandPulse.spec, params: OpsCommandPulse.params }, { x: 12, y: 18, w: 76, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 62.25, 'A3', -11),
		sfxOp('confirm', 64.90, 'A3', -11),
		// 67.60 -> 73.60 Export Dialog
		{ op: 'add_clip', track: 'V1', at: 67.60, duration: 6.00, srcIn: 0.4, itemId: c07, name: 'Feature · Export Dialog' },
		{ op: 'add_clip', track: 'V4', at: 68.30, duration: 4.50, itemId: 'adj1', name: 'Zoom · Export Settings', effects: [{ type: 'zoom', params: { to: [0.02, 0.04, 0.36, 0.56], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 68.60, duration: 4.50, name: 'Toast · Export', component: comp('ToastCard', { kind: 'info', title: 'Monitor-Matched Export', subtitle: 'GPU NVENC or CPU x264 · -14 LUFS', color: '#FFD60A', background: '#12161f' }, { x: 54, y: 12, w: 42, h: 13 }, 'screen', 'slide', 6) },
		sfxOp('whoosh', 68.25, 'A3', -11),
		sfxOp('confirm', 71.10, 'A3', -11),
	];
	await commitBatch(batch7, 'Beat 7: Transcript/Captions, OpsCommandPulse, and Export dialog', mainSeq);

	// Now record 08-launch-timeline.mp4 of THIS project open in headless Chrome!
	const metaPath = path.join(mediaDir, '08-launch-timeline.mp4');
	await recordMetaTimelineClip(metaPath);
	const impMeta = await req<any>('POST', '/api/v2/import', { dir: DIR, paths: ['media/08-launch-timeline.mp4'] });
	const c08 = impMeta.ids[0] as string;

	// Batch 8: Beat 8 (Meta Inception & End Card CTA)
	const batch8: Record<string, unknown>[] = [
		// 73.60 -> 79.30 Meta shot of launch-chumps-lab-studio itself
		{ op: 'add_clip', track: 'V1', at: 73.60, duration: 5.70, srcIn: 0.2, itemId: c08, name: 'Meta · This Launch Timeline' },
		{ op: 'add_clip', track: 'V5', at: 73.85, duration: 5.20, name: 'Title · Meta', component: comp('SlideTitle', { text: 'EDITED IN CHUMPS LAB STUDIO', direction: 'left', color: 'accent', blurAmount: 20, inFrames: 8, uppercase: true, align: 'center' }, { x: 8, y: 10, w: 84, h: 13 }, 'screen', 'cut', 0) },
		sfxOp('chime', 73.90, 'A3', -10),
		// 79.30 -> 86.80 End Card CTA
		{ op: 'add_clip', track: 'V1', at: 79.30, duration: 7.50, itemId: 'matte_dark', name: 'CTA End Card Matte' },
		{ op: 'add_clip', track: 'V5', at: 79.40, duration: 7.40, name: 'CTA · Wordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 21, y: 10, w: 58, h: 35 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V5', at: 79.80, duration: 7.00, name: 'CTA · Tagline', component: comp('Title', { text: "Premiere's timeline. AI's first cut.", variant: 'title', align: 'center', color: 'white', uppercase: false }, { x: 8, y: 48, w: 84, h: 13 }, 'screen', 'pop', 7) },
		{ op: 'add_clip', track: 'V5', at: 80.70, duration: 6.10, name: 'CTA · Placeholder Link', component: comp('ToastCard', { kind: 'success', title: 'On Your Own Machine — GPU or CPU', subtitle: 'Download & docs: [link] · [date]', color: '#FFD60A', background: '#141a26' }, { x: 26, y: 66, w: 48, h: 14 }, 'screen', 'slide', 7) },
		{ op: 'add_clip', track: 'V5', at: 86.00, duration: 0.80, name: 'End Fade Out', component: comp('FadeBlack', { mode: 'out', color: 'black' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 78.75, 'A3', -12),
		sfxOp('impact', 79.32, 'A4', -9),
	];
	const b8Res = await commitBatch(batch8, 'Beat 8: Meta inception shot of launch timeline + End Card CTA', mainSeq);
	const ctaMatteId = b8Res.notes.find((n: any) => n.ok && String(n.message).includes('CTA End Card Matte'))?.id;
	if (ctaMatteId) {
		await commitBatch([{ op: 'set_transition', id: ctaMatteId, side: 'in', type: 'cross_dissolve', duration: 0.35, align: 'center' }], 'Cross dissolve into CTA end card', mainSeq);
	}

	// Batch 9: Word-level captions synced to Parakeet ASR (top-placed during Before/After proof to avoid double captions)
	const words16 = normalizeWords(`${CACHE_ASSETS}/vo-16x9/words.json`);
	const segA = words16.filter((w) => w.end <= 44.8);
	const segB = words16.filter((w) => w.start >= 44.8 && w.end <= 55.1);
	const segC = words16.filter((w) => w.start >= 55.1 && w.end <= 79.3);
	const batch9: Record<string, unknown>[] = [
		{ op: 'add_clip', track: 'V6', at: 0.05, duration: 44.70, name: 'Captions · Part 1', component: comp('Captions', { words: segA, style: 'pop', position: 'bottom', color: 'accent', size: 0.055, uppercase: true, maxWords: 5 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 46.20, duration: 8.90, name: 'Captions · Proof (Top)', component: comp('Captions', { words: segB, style: 'line', position: 'top', color: 'accent', size: 0.044, uppercase: false, maxWords: 7 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 55.15, duration: 24.15, name: 'Captions · Part 2', component: comp('Captions', { words: segC, style: 'pop', position: 'bottom', color: 'accent', size: 0.055, uppercase: true, maxWords: 5 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
	];
	await commitBatch(batch9, 'Add synced word-level Captions avoiding showcase caption collision and CTA card', mainSeq);

	// =========================================================================
	// Stretch Goal: 9:16 Vertical Cut (30-45 s, second sequence)
	// =========================================================================
	const vSeqRes = await commitBatch([{ op: 'new_sequence', name: 'Launch Vertical 9x16', width: 1080, height: 1920, fps: 30, activate: false }], 'Create 9:16 Vertical sequence');
	const vSeqId = vSeqRes.notes[0].id as string;

	const voVertId = itemByName('narration-vertical.wav');
	const musVertId = itemByName('launch-music-vertical.wav');
	const wordsVert = normalizeWords(`${CACHE_ASSETS}/vo-vertical/words.json`);
	const vWipeKfs = buildCropWipeKeyframes(85, 12, 1.4, 14);

	const vertSetup: Record<string, unknown>[] = [
		{ op: 'set_sequence', seq: vSeqId, look: 'footage-first', loudness: -14 },
		{ op: 'add_track', seq: vSeqId, kind: 'video', count: 4 }, // V2..V5
		{ op: 'add_track', seq: vSeqId, kind: 'audio', count: 3 }, // A2..A4
		{ op: 'add_clip', seq: vSeqId, track: 'A1', at: 0, duration: 41.21, srcIn: 0, itemId: voVertId, name: 'Vertical Narration', audioType: 'dialogue', effects: [{ type: 'highpass', params: { cutoff: 80 } }, { type: 'compressor', params: { threshold: -18, ratio: 2.5, attack: 6, release: 110, makeup: 1.5 } }] },
		{ op: 'add_clip', seq: vSeqId, track: 'A2', at: 0, duration: 42.0, srcIn: 0, itemId: musVertId, name: 'Vertical Music Bed', audioType: 'music', effects: [{ type: 'volume', params: { level: -22 } }] },
		// Background matte across whole 42s
		{ op: 'add_clip', seq: vSeqId, track: 'V1', at: 0, duration: 42.0, itemId: 'matte_dark', name: 'Vertical Dark Backdrop' },
	];
	await commitBatch(vertSetup, 'Setup 9:16 vertical sequence tracks, audio, and dark backdrop', vSeqId);

	// Vertical clips placed in center 16:9 stage (or zoomed) with bold top headline and large bottom captions
	const vClips: Record<string, unknown>[] = [
		// 0.0 -> 2.1 raw, 2.1 -> 3.6 snap edited
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 0, duration: 2.10, srcIn: 14.3, itemId: rawId, name: 'V · Hook Raw' },
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 2.10, duration: 1.50, srcIn: 16.4, itemId: edId, name: 'V · Hook Edited' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 2.08, duration: 0.22, name: 'V · Flash', component: comp('Flash', { color: 'white', intensity: 0.8 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 0.15, duration: 1.90, name: 'V · Hook Tag', component: comp('SlideTitle', { text: 'RAW RECORDING', direction: 'left', color: 'white', blurAmount: 16, inFrames: 6, uppercase: true, align: 'center' }, { x: 6, y: 14, w: 88, h: 9 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 2.15, duration: 1.45, name: 'V · Hook Snap Title', component: comp('SlideTitle', { text: "UNTIL THEY AREN'T.", direction: 'left', color: 'accent', blurAmount: 16, inFrames: 6, uppercase: true, align: 'center' }, { x: 6, y: 14, w: 88, h: 9 }, 'screen', 'cut', 0) },
		// 3.6 -> 8.2 Problem
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 3.60, duration: 4.60, srcIn: 0.5, itemId: c02, name: 'V · Timeline Grind' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 3.70, duration: 4.40, name: 'V · Hours Clock', component: comp('Generated', { spec: EditingHoursClock.spec, params: EditingHoursClock.params }, { x: 10, y: 10, w: 80, h: 24 }, 'screen', 'cut', 0) },
		// 8.2 -> 15.6 Product reveal + local
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 8.20, duration: 3.20, srcIn: 0.4, itemId: c01, name: 'V · Home' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 8.25, duration: 3.10, name: 'V · Wordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 6, y: 11, w: 88, h: 17 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 11.40, duration: 4.20, srcIn: 0.5, itemId: c05, name: 'V · Local Playback' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 11.50, duration: 4.00, name: 'V · LocalStack', component: comp('Generated', { spec: LocalStackDiagram.spec, params: LocalStackDiagram.params }, { x: 6, y: 11, w: 88, h: 18 }, 'screen', 'cut', 0) },
		// 15.6 -> 23.8 Combo
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 15.60, duration: 8.20, srcIn: 0.4, itemId: c03, name: 'V · Combo Place' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 15.80, duration: 7.80, name: 'V · Combo Title', component: comp('SlideTitle', { text: 'ONE-CLICK COMBO + SFX', direction: 'left', color: 'accent', blurAmount: 16, inFrames: 7, uppercase: true, align: 'center' }, { x: 6, y: 14, w: 88, h: 8 }, 'screen', 'cut', 0) },
		// 23.8 -> 33.2 Proof Before/After
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 23.80, duration: 6.00, srcIn: 4.8, itemId: edId, name: 'V · Proof Edited' },
		{ op: 'add_clip', seq: vSeqId, track: 'V3', at: 23.80, duration: 6.00, srcIn: 4.8, itemId: rawId, name: 'V · Proof Raw Wiped', effects: [{ type: 'crop', params: { left: 0, top: 0, right: { kf: vWipeKfs }, bottom: 0, feather: 0 } }] },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 23.80, duration: 6.00, name: 'V · BeforeAfter', component: comp('BeforeAfter', { beforeLabel: 'RAW', afterLabel: 'AI-PLANNED', startPct: 85, endPct: 12, sweepDuration: 1.4, color: 'accent', dimBefore: 0.15 }, { x: 0, y: 34, w: 100, h: 32 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 29.80, duration: 3.40, srcIn: 12.6, itemId: edId, name: 'V · Proof Full' },
		// 33.2 -> 42.0 Export + CTA
		{ op: 'add_clip', seq: vSeqId, track: 'V2', at: 33.20, duration: 4.20, srcIn: 0.4, itemId: c07, name: 'V · Export' },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 37.40, duration: 4.60, name: 'V · End Wordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 6, y: 24, w: 88, h: 19 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 37.80, duration: 4.20, name: 'V · CTA Card', component: comp('ToastCard', { kind: 'success', title: 'Chumps Lab Studio', subtitle: 'Try it at [link] · [date]', color: '#FFD60A', background: '#141a26' }, { x: 10, y: 50, w: 80, h: 10 }, 'screen', 'slide', 6) },
		{ op: 'add_clip', seq: vSeqId, track: 'V4', at: 41.30, duration: 0.70, name: 'V · Fade Out', component: comp('FadeBlack', { mode: 'out', color: 'black' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		// Vertical captions in lower third (under center 16:9 footage band)
		{ op: 'add_clip', seq: vSeqId, track: 'V5', at: 0.05, duration: 37.30, name: 'V · Captions', component: comp('Captions', { words: wordsVert.filter((w) => w.end <= 37.35), style: 'pop', position: 'bottom', color: 'accent', size: 0.036, uppercase: true, maxWords: 4 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		// Vertical SFX accents
		{ op: 'add_clip', seq: vSeqId, track: 'A3', at: 2.08, duration: sfxItems.impact.duration, srcIn: 0, itemId: sfxItems.impact.itemId, name: 'V · impact', audioType: 'sfx', effects: [{ type: 'volume', params: { level: -9 } }] },
		{ op: 'add_clip', seq: vSeqId, track: 'A3', at: 15.60, duration: sfxItems.whoosh.duration, srcIn: 0, itemId: sfxItems.whoosh.itemId, name: 'V · whoosh', audioType: 'sfx', effects: [{ type: 'volume', params: { level: -11 } }] },
		{ op: 'add_clip', seq: vSeqId, track: 'A3', at: 23.80, duration: sfxItems.whoosh_out.duration, srcIn: 0, itemId: sfxItems.whoosh_out.itemId, name: 'V · whoosh_out', audioType: 'sfx', effects: [{ type: 'volume', params: { level: -10 } }] },
		{ op: 'add_clip', seq: vSeqId, track: 'A3', at: 37.40, duration: sfxItems.chime.duration, srcIn: 0, itemId: sfxItems.chime.itemId, name: 'V · chime', audioType: 'sfx', effects: [{ type: 'volume', params: { level: -10 } }] },
	];
	await commitBatch(vClips, 'Populate 9:16 vertical sequence edits, graphics, captions, and SFX', vSeqId);

	console.log('=== Friction log ===');
	for (const f of frictionLog) console.log('-', f);
	console.log(`Done building ${DIR}. mainSeq=${mainSeq}, vertSeq=${vSeqId}`);
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
