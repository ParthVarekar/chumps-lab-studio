/**
 * Builds the extended ~2:50 product-tour sequence (`Launch Extended 16x9`) inside the existing
 * `D:\ChumpsLabStudio\projects\launch-chumps-lab-studio` project through `POST /api/v2/ops`
 * (`X-Studio: 1`, `dryRun` first, `author: 'ai'`, descriptive notes).
 * Keeps existing `Launch 16x9` (86.8s) and `Launch Vertical 9x16` (42.0s) completely untouched.
 * Zero LLM calls.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-ext-edit.mts
 */
import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
	ChumpsLabWordmark,
	EditingHoursClock,
	FeatureTourCounters,
	LocalStackDiagram,
	OpsCommandPulse,
	OtioHandoffDiagram,
	StrictOfflineShield,
} from './launch-ext-elements.mts';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-chumps-lab-studio';
const CACHE_ASSETS = 'D:/ChumpsLabStudio/cache/launch-assets';
const CACHE_EXT_FOOTAGE = 'D:/ChumpsLabStudio/cache/launch-footage-ext';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

interface WordTok {
	text: string;
	start: number;
	end: number;
}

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

/** Dry-run first, assert every op passes, then commit as one undo step with author:'ai'. */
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

/** Split merged ASR number tokens ("for21", "Browse206cc0") and normalize product names for captions. */
function normalizeExtendedWords(rawPath: string): WordTok[] {
	const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
	const arr = (Array.isArray(raw) ? raw : raw.words) as WordTok[];
	const out: WordTok[] = [];

	const pushSplit = (parts: string[], start: number, end: number) => {
		const dt = Math.max(0.05, end - start) / parts.length;
		parts.forEach((p, idx) => {
			out.push({ text: p, start: +(start + idx * dt).toFixed(2), end: +(start + (idx + 1) * dt).toFixed(2) });
		});
	};

	for (let i = 0; i < arr.length; i++) {
		const w = arr[i];
		const prev = arr[i - 1]?.text ?? '';
		const next = arr[i + 1]?.text ?? '';

		// Merge ASR two-word slips ("count"+"or" -> "counter,", "vector"+"scope," -> "Vectorscope,")
		if (w.text.toLowerCase() === 'count' && next.toLowerCase().startsWith('or')) {
			out.push({ text: 'counter,', start: +w.start.toFixed(2), end: +arr[i + 1].end.toFixed(2) });
			i++;
			continue;
		}
		if (w.text.toLowerCase() === 'vector' && next.toLowerCase().startsWith('scope')) {
			const punct = next.endsWith(',') ? ',' : '';
			out.push({ text: `Vectorscope${punct}`, start: +w.start.toFixed(2), end: +arr[i + 1].end.toFixed(2) });
			i++;
			continue;
		}

		// Split Parakeet glued digits
		if (w.text === 'workspaces,15') { pushSplit(['workspaces,', '15'], w.start, w.end); continue; }
		if (w.text === 'tools,34') { pushSplit(['tools,', '34'], w.start, w.end); continue; }
		if (w.text === 'effects,21') { pushSplit(['effects,', '21'], w.start, w.end); continue; }
		if (w.text === 'for21') { pushSplit(['for', '21'], w.start, w.end); continue; }
		if (w.text === 'Browse206cc0') { pushSplit(['Browse', '206', 'CC0'], w.start, w.end); continue; }
		if (w.text === 'through51') { pushSplit(['through', '51'], w.start, w.end); continue; }
		if (w.text === 'minus14') { pushSplit(['minus', '14'], w.start, w.end); continue; }

		let t = w.text
			.replace(/\bQuen\b/g, 'Qwen')
			.replace(/\bKwen\b/g, 'Qwen')
			.replace(/\bParakey\b/g, 'Parakeet')
			.replace(/\blumetry\b/gi, 'Lumetri')
			.replace(/\bluffs\b/gi, 'LUFS')
			.replace(/\bLUFs\b/g, 'LUFS')
			.replace(/\bChump's\b/g, 'Chumps')
			.replace(/\bpremier\b/g, 'Premiere')
			.replace(/\bPremier's\b/g, "Premiere's")
			.replace(/\bH264\b/g, 'H.264');

		if (t === 'style' && prev.toLowerCase() === 'premier') t = 'style'; // keep clean after "Premiere-style" -> handled below
		if (t === 'Premiere' && next.toLowerCase() === 'style') t = 'Premiere-style';
		if (t === 'style' && prev.toLowerCase() === 'premier') continue;
		if (t.toLowerCase() === 'roll,' && prev.toLowerCase() === 'by') t = 'role,';
		if (t.toLowerCase() === 'plan' && prev === 'AI') t = 'planned';
		if (t === 'Sync' && next === 'Audio') t = 'synced';
		if (t === 'Audio' && prev === 'Sync') t = 'audio';
		if (t === 'strict' && next === 'offline') t = 'Strict';
		if (t === 'offline' && next.startsWith('mode')) t = 'Offline';
		if (t === 'mode,' && prev === 'offline') t = 'Mode,';

		out.push({ text: t, start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
	}
	return out;
}

function comp(
	component: string,
	props: Record<string, unknown>,
	box: { x: number; y: number; w: number; h: number; rotation?: number },
	space: 'stage' | 'screen' = 'screen',
	enterPreset = 'pop',
	enterFrames = 7,
) {
	return {
		component,
		props,
		box: { rotation: 0, ...box },
		space,
		enter: { preset: enterPreset, direction: 'center', durationFrames: enterFrames },
		exit: { preset: 'fade', durationFrames: 5 },
	};
}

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

async function main() {
	// 1. Copy the 7 new feature clips + extended VO + extended music bed into project media/
	const mediaDir = path.join(DIR, 'media');
	const newClips = [
		'09-trim-shortcuts.mp4',
		'10-combos-sfx.mp4',
		'11-color-scopes.mp4',
		'12-audio-ducking.mp4',
		'13-text-captions.mp4',
		'14-otio-export.mp4',
		'15-about-hardware.mp4',
	];
	for (const f of newClips) {
		const src = `${CACHE_EXT_FOOTAGE}/${f}`;
		if (!existsSync(src)) throw new Error(`Missing recorded clip: ${src}`);
		cpSync(src, path.join(mediaDir, f));
	}
	cpSync(`${CACHE_ASSETS}/vo-extended/narration.wav`, path.join(mediaDir, 'narration-extended.wav'));
	cpSync(`${CACHE_ASSETS}/launch-music-extended.wav`, path.join(mediaDir, 'launch-music-extended.wav'));

	const impPaths = [
		...newClips.map((f) => `media/${f}`),
		'media/narration-extended.wav',
		'media/launch-music-extended.wav',
	];
	await req('POST', '/api/v2/import', { dir: DIR, paths: impPaths });

	const opened = await req<any>('POST', '/api/v2/open', { dir: DIR, reload: true });
	const proj = opened.project;
	const itemByName = (nm: string) => {
		const found = proj.items.find((i: any) => i.name === nm);
		if (!found) throw new Error(`Missing project item: ${nm}`);
		return found as { id: string; duration: number; name: string };
	};

	// Safe video placement helper respecting real item duration (adjusting srcIn or slight speed >= 0.72 if needed)
	const vidOp = (track: string, at: number, duration: number, itemName: string, clipName: string, opts: { srcIn?: number; effects?: Record<string, unknown>[] } = {}) => {
		const it = itemByName(itemName);
		const wantIn = opts.srcIn ?? 0;
		const avail = Math.max(0.5, it.duration - wantIn - 0.04);
		let srcIn = wantIn;
		let speed = 1;
		if (duration > avail) {
			if (it.duration - 0.04 >= duration) {
				srcIn = 0;
			} else {
				srcIn = wantIn;
				speed = Math.max(0.68, +((avail / duration)).toFixed(3));
			}
		}
		return {
			op: 'add_clip',
			track,
			at: +at.toFixed(3),
			duration: +duration.toFixed(3),
			srcIn: +srcIn.toFixed(3),
			...(speed !== 1 ? { speed } : {}),
			itemId: it.id,
			name: clipName,
			...(opts.effects ? { effects: opts.effects } : {}),
		};
	};

	// Remove previous Launch Extended 16x9 if re-running, WITHOUT ever touching seq1 or seq2!
	const oldExt = proj.sequences.find((s: any) => s.name === 'Launch Extended 16x9');
	if (oldExt) {
		await commitBatch([{ op: 'delete_sequence', id: oldExt.id }], 'Replace previous Launch Extended 16x9 sequence before rebuild');
	}

	const newSeqRes = await commitBatch(
		[{ op: 'new_sequence', name: 'Launch Extended 16x9', width: 1920, height: 1080, fps: 30, activate: true }],
		'Create Launch Extended 16x9 sequence (keeping existing cuts untouched)',
	);
	const extSeq = newSeqRes.notes[0].id as string;

	// Locate existing SFX items from project items (reuse already-imported CC0 library files)
	const sfxByRole: Record<string, { itemId: string; duration: number; name: string }> = {};
	const wantedRoles = ['riser', 'impact', 'whoosh_short', 'whoosh', 'whoosh_out', 'tock', 'knock', 'pop', 'bloom', 'chime', 'blip', 'mouse_click', 'confirm'];
	for (const role of wantedRoles) {
		const item = proj.items.find((i: any) => i.kind === 'audio' && typeof i.path === 'string' && i.path.startsWith('media/sfx/') && i.path.includes(role === 'whoosh' ? '/whoosh-' : role === 'whoosh_short' ? 'whoosh_short' : role));
		if (item) sfxByRole[role] = { itemId: item.id, duration: item.duration, name: item.name };
	}
	const sfxOp = (role: string, at: number, track: 'A3' | 'A4' = 'A3', db = -11) => {
		const s = sfxByRole[role] ?? sfxByRole.pop;
		if (!s) throw new Error(`Missing SFX item for role ${role}`);
		return {
			op: 'add_clip',
			track,
			at: +at.toFixed(3),
			duration: +s.duration.toFixed(3),
			srcIn: 0,
			itemId: s.itemId,
			name: s.name,
			audioType: 'sfx',
			effects: [{ type: 'volume', params: { level: db } }],
		};
	};

	const voExt = itemByName('narration-extended.wav');
	const musExt = itemByName('launch-music-extended.wav');

	// Batch 1: Tracks, metadata, beat markers, narration & music bed
	const setupOps: Record<string, unknown>[] = [
		{ op: 'set_sequence', name: 'Launch Extended 16x9', width: 1920, height: 1080, fps: 30, look: 'footage-first', loudness: -14 },
		{ op: 'add_track', kind: 'video', count: 5 }, // V2..V6
		{ op: 'add_track', kind: 'audio', count: 3 }, // A2..A4
		{ op: 'add_marker', at: 0.0, name: 'Hook', color: 'yellow' },
		{ op: 'add_marker', at: 4.0, name: 'Problem', color: 'red' },
		{ op: 'add_marker', at: 13.0, name: 'Reveal & Scope', color: 'blue' },
		{ op: 'add_marker', at: 28.2, name: 'Trim & Shortcuts', color: 'cyan' },
		{ op: 'add_marker', at: 42.0, name: 'Combos & 206 SFX', color: 'green' },
		{ op: 'add_marker', at: 62.4, name: 'Color & Scopes', color: 'purple' },
		{ op: 'add_marker', at: 79.4, name: 'Audio & Ducking', color: 'orange' },
		{ op: 'add_marker', at: 88.6, name: 'Text & Captions', color: 'yellow' },
		{ op: 'add_marker', at: 104.6, name: 'Real AI Proof', color: 'blue' },
		{ op: 'add_marker', at: 118.2, name: 'Local & Offline Mode', color: 'green' },
		{ op: 'add_marker', at: 140.0, name: 'Export & OTIO', color: 'purple' },
		{ op: 'add_marker', at: 156.4, name: 'Meta & CTA', color: 'white' },
		{
			op: 'add_clip',
			track: 'A1',
			at: 0,
			duration: +voExt.duration.toFixed(3),
			srcIn: 0,
			itemId: voExt.id,
			name: 'Extended Narration (Kokoro)',
			audioType: 'dialogue',
			effects: [{ type: 'highpass', params: { cutoff: 80 } }, { type: 'compressor', params: { threshold: -18, ratio: 2.5, attack: 6, release: 110, makeup: 1.5 } }],
		},
		{
			op: 'add_clip',
			track: 'A2',
			at: 0,
			duration: 170.5,
			srcIn: 0,
			itemId: musExt.id,
			name: 'Extended CC0 Music Bed',
			audioType: 'music',
		},
		{ op: 'set_track', id: 'A2', volume: -16 },
	];
	await commitBatch(setupOps, 'Setup Launch Extended 16x9 tracks, beat markers, narration, and CC0 music bed', extSeq);

	// Batch 2: Beats 1–3 (Hook, Problem, Product Reveal & Capability Counters) [0.00 -> 28.20s]
	const b2: Record<string, unknown>[] = [
		vidOp('V1', 0.0, 2.35, 'showcase-raw.mp4', 'Hook · Raw Recording', { srcIn: 14.3 }),
		{ op: 'add_clip', track: 'V5', at: 0.10, duration: 2.15, name: 'Hook Tag · Raw', component: comp('Header', { text: 'RAW SCREEN RECORDING', variant: 'header', align: 'left', color: 'white' }, { x: 4, y: 5, w: 38, h: 6 }, 'screen', 'fade', 4) },
		vidOp('V1', 2.35, 1.65, 'showcase-edited.mp4', 'Hook · Edited Snap', { srcIn: 16.65 }),
		{ op: 'add_clip', track: 'V3', at: 2.32, duration: 0.24, name: 'Hook Flash', component: comp('Flash', { color: 'white', intensity: 0.8 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V4', at: 2.32, duration: 0.35, name: 'Hook Glitch', component: comp('Glitch', { intensity: 0.65 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V5', at: 2.38, duration: 1.57, name: 'Hook Title', component: comp('SlideTitle', { text: "UNTIL THEY AREN'T.", direction: 'left', color: 'accent', blurAmount: 20, inFrames: 7, uppercase: true, align: 'center' }, { x: 10, y: 22, w: 80, h: 16 }, 'screen', 'cut', 0) },
		sfxOp('riser', 1.68, 'A3', -12),
		sfxOp('impact', 2.33, 'A4', -9),
		sfxOp('whoosh_short', 2.30, 'A3', -10),

		// 4.00 -> 13.00 Problem
		vidOp('V1', 4.00, 4.50, 'showcase-raw.mp4', 'Problem · Raw Grind', { srcIn: 4.0, effects: [{ type: 'lumetri', params: { exposure: -0.75, contrast: 15, vignette: -1.4 } }] }),
		{ op: 'add_clip', track: 'V3', at: 4.25, duration: 2.60, name: 'Grind Callout', component: comp('TiltedLabel', { text: 'HOURS OF GRIND', angle: -18, color: 'white', outlineColor: 'black', uppercase: true }, { x: 6, y: 24, w: 40, h: 18 }, 'stage', 'pop', 5) },
		{ op: 'add_clip', track: 'V5', at: 4.15, duration: 8.55, name: 'Generated · EditingHoursClock', component: comp('Generated', { spec: EditingHoursClock.spec, params: EditingHoursClock.params }, { x: 51, y: 18, w: 43, h: 48 }, 'screen', 'cut', 0) },
		vidOp('V1', 8.50, 4.50, '02-timeline-edit.mp4', 'Problem · Timeline Grind', { srcIn: 0.4 }),
		{ op: 'add_clip', track: 'V4', at: 7.50, duration: 5.20, name: 'Strike Manual Edits', component: comp('StrikeReplace', { oldText: 'HOURS OF MANUAL EDITS', newText: 'ONE STUDIO WORKFLOW', strikeColor: '#FF453A', newColor: 'accent', color: 'white', delay: 0.55 }, { x: 5, y: 24, w: 43, h: 28 }, 'screen', 'pop', 5) },
		sfxOp('tock', 4.35, 'A3', -12),
		sfxOp('tock', 5.80, 'A3', -12),
		sfxOp('tock', 7.20, 'A3', -12),
		sfxOp('whoosh_short', 8.45, 'A4', -11),
		sfxOp('pop', 8.95, 'A3', -11),

		// 13.00 -> 28.20 Product Reveal + Home + FeatureTourCounters
		{ op: 'add_clip', track: 'V1', at: 13.00, duration: 3.30, itemId: 'matte_dark', name: 'Reveal Backdrop' },
		{ op: 'add_clip', track: 'V5', at: 13.05, duration: 3.15, name: 'Generated · ChumpsLabWordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 14, y: 20, w: 72, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('riser', 12.40, 'A3', -12),
		sfxOp('bloom', 13.08, 'A4', -11),
		sfxOp('chime', 14.00, 'A3', -12),
		vidOp('V1', 16.30, 4.10, '01-home.mp4', 'Reveal · Home Screen', { srcIn: 0.4 }),
		{ op: 'add_clip', track: 'V5', at: 16.45, duration: 3.80, name: 'LowerThird · Studio', component: comp('LowerThird', { title: 'Chumps Lab Studio', subtitle: 'Premiere-style editing + AI pipeline', color: 'accent' }, { x: 4, y: 66, w: 48, h: 14 }, 'screen', 'slide', 7) },
		vidOp('V1', 20.40, 7.80, '02-timeline-edit.mp4', 'Reveal · Scope Backdrop', { srcIn: 0.5, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.9 } }] }),
		{ op: 'add_clip', track: 'V4', at: 20.55, duration: 7.45, name: 'Header · Built Like Premiere', component: comp('Header', { text: 'PREMIERE WORKSPACES · EFFECTS · COMMAND LAYER', variant: 'header', align: 'center', color: 'accent' }, { x: 12, y: 7, w: 76, h: 6 }, 'screen', 'fade', 5) },
		{ op: 'add_clip', track: 'V5', at: 20.60, duration: 7.40, name: 'Generated · FeatureTourCounters', component: comp('Generated', { spec: FeatureTourCounters.spec, params: FeatureTourCounters.params }, { x: 11, y: 17, w: 78, h: 52 }, 'screen', 'cut', 0) },
		sfxOp('blip', 20.70, 'A3', -11),
		sfxOp('confirm', 24.40, 'A3', -11),
	];
	const b2Res = await commitBatch(b2, 'Beats 1-3: Hook, Problem clock, Wordmark reveal, and FeatureTourCounters', extSeq);
	const probTlClipId = b2Res.notes.find((n: any) => n.ok && String(n.message).includes('Problem · Timeline'))?.id;
	if (probTlClipId) {
		await commitBatch([{ op: 'set_transition', id: probTlClipId, side: 'in', type: 'whip', duration: 0.35, align: 'center', params: { direction: 'left' } }], 'Add whip transition into Problem timeline', extSeq);
	}

	// Batch 3: Beats 4–5 (Trim Tools / Shortcuts & Combos / 206 SFX / Effect Controls) [28.20 -> 62.40s]
	const b3: Record<string, unknown>[] = [
		// 28.20 -> 32.40 Multi-track timeline + zoom on tracks/tools
		vidOp('V1', 28.20, 4.20, '02-timeline-edit.mp4', 'Edit · Multi-Track Timeline', { srcIn: 2.0 }),
		{ op: 'add_clip', track: 'V4', at: 28.45, duration: 3.60, itemId: 'adj1', name: 'Zoom · Timeline Tracks', effects: [{ type: 'zoom', params: { to: [0.34, 0.48, 0.58, 0.46], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 28.40, duration: 3.80, name: 'Header · Premiere Timeline', component: comp('Header', { text: 'MULTI-TRACK TIMELINE & TOOLS', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 50, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('whoosh_short', 28.40, 'A3', -11),

		// 32.40 -> 42.00 Trim tools, Two-up Trim Mode & F1 Keyboard Shortcuts
		vidOp('V1', 32.40, 9.60, '09-trim-shortcuts.mp4', 'Feature · Trim Tools & F1 Shortcuts', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V5', at: 32.60, duration: 9.20, name: 'Header · Trim & Shortcuts', component: comp('Header', { text: 'RIPPLE · ROLL · SLIP · SLIDE · TRIM MODE · F1 MAP', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 66, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('blip', 33.80, 'A3', -11),
		sfxOp('pop', 38.20, 'A3', -11),

		// 42.00 -> 47.40 Quick Effects live zoom-frame preview
		vidOp('V1', 42.00, 5.40, '03-combo-place.mp4', 'Quick Effects · Zoom Preview', { srcIn: 1.5 }),
		{ op: 'add_clip', track: 'V4', at: 42.40, duration: 4.50, itemId: 'adj1', name: 'Zoom · Combo Preview', effects: [{ type: 'zoom', params: { to: [0.46, 0.12, 0.44, 0.46], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 42.25, duration: 4.90, name: 'Header · Combo Preview', component: comp('Header', { text: '21 QUICK EFFECTS COMBOS · MOTION + SOUND', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 62, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('whoosh', 42.35, 'A3', -11),
		sfxOp('mouse_click', 44.50, 'A4', -9),

		// 47.40 -> 56.80 Combos placement + 206 CC0 Sounds by role
		vidOp('V1', 47.40, 9.40, '10-combos-sfx.mp4', 'Quick Effects · Spotlight Combo & 206 SFX', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V5', at: 47.60, duration: 9.00, name: 'Header · 206 CC0 Sounds', component: comp('Header', { text: 'ONE UNDO STEP · 206 CC0 SOUNDS ACROSS 42 ROLES', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 68, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('knock', 49.50, 'A3', -11),
		sfxOp('pop', 54.40, 'A3', -11),

		// 56.80 -> 62.40 Effect Controls live tweaks
		vidOp('V1', 56.80, 5.60, '04-effect-controls-color.mp4', 'Effect Controls · Color & Timing', { srcIn: 0.2 }),
		{ op: 'add_clip', track: 'V4', at: 57.10, duration: 4.80, itemId: 'adj1', name: 'Zoom · Effect Controls', effects: [{ type: 'zoom', params: { to: [0.02, 0.08, 0.72, 0.50], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 57.05, duration: 5.10, name: 'Header · Effect Controls', component: comp('Header', { text: 'EDIT COLOUR, TIMING & TEXT IN EFFECT CONTROLS', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 68, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('blip', 58.20, 'A3', -11),
	];
	await commitBatch(b3, 'Beats 4-5: Trim tools/F1 shortcuts, Combos + 206 SFX, and Effect Controls', extSeq);

	// Batch 4: Beats 6–8 (Color & Scopes, Audio & Ducking, Text Cut & 3 Caption Styles) [62.40 -> 104.60s]
	const b4: Record<string, unknown>[] = [
		// 62.40 -> 79.40 Color workspace, Lumetri + 4 Live Scopes + Copy/Paste Grade
		vidOp('V1', 62.40, 11.40, '11-color-scopes.mp4', 'Color · Lumetri & Live Scopes', { srcIn: 0 }),
		vidOp('V1', 73.80, 5.60, '11-color-scopes.mp4', 'Color · Live Scopes & Clip Grid Zoom', { srcIn: 6.2 }),
		{ op: 'add_clip', track: 'V4', at: 74.00, duration: 5.00, itemId: 'adj1', name: 'Zoom · Scopes & Color Grid', effects: [{ type: 'zoom', params: { to: [0.0, 0.05, 0.62, 0.60], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 62.60, duration: 7.40, name: 'Header · Lumetri Color', component: comp('Header', { text: 'COLOR WORKSPACE · LUMETRI LOOKS, CURVES & WHEELS', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 70, h: 6 }, 'screen', 'fade', 5) },
		{ op: 'add_clip', track: 'V5', at: 70.10, duration: 9.00, name: 'Header · Live Scopes & Grid', component: comp('Header', { text: 'WAVEFORM · PARADE · VECTORSCOPE · HISTOGRAM · CLIP GRID', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 74, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('whoosh_short', 62.50, 'A3', -11),
		sfxOp('blip', 70.30, 'A3', -11),
		sfxOp('confirm', 77.20, 'A3', -11),

		// 79.40 -> 88.60 Audio workspace, Track Mixer, -14 LUFS & Essential Sound Ducking
		vidOp('V1', 79.40, 9.20, '12-audio-ducking.mp4', 'Audio · Mixer & Essential Sound Ducking', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V5', at: 79.60, duration: 8.80, name: 'Header · Audio Ducking', component: comp('Header', { text: 'AUDIO MIXER · -14 LUFS · ESSENTIAL SOUND AUTO-DUCKING', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 74, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('bloom', 79.70, 'A3', -12),

		// 88.60 -> 97.60 Text-based editing (Extract deleted words) & Create Captions
		vidOp('V1', 88.60, 9.00, '13-text-captions.mp4', 'Text · Delete Words to Cut & SRT', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V5', at: 88.80, duration: 8.50, name: 'Header · Text Editing', component: comp('Header', { text: 'TEXT PANEL · DELETE WORDS TO CUT VIDEO · EXPORT SRT', variant: 'header', align: 'left', color: 'accent' }, { x: 4, y: 4, w: 72, h: 6 }, 'screen', 'fade', 5) },
		sfxOp('mouse_click', 92.20, 'A4', -10),
		sfxOp('confirm', 95.80, 'A3', -11),

		// 97.60 -> 104.60 Live 3-Style Captions Showcase over crisp Program playback
		vidOp('V1', 97.60, 7.00, '05-program-playback.mp4', 'Captions · Three Styles Live', { srcIn: 1.5 }),
		{ op: 'add_clip', track: 'V5', at: 97.70, duration: 1.85, name: 'Badge · Pop Words', component: comp('ToastCard', { kind: 'info', title: 'Caption Style: Pop', subtitle: 'Word-by-word punch over edits', color: '#FFD60A', background: '#12161f' }, { x: 58, y: 8, w: 38, h: 12 }, 'screen', 'pop', 5) },
		{ op: 'add_clip', track: 'V5', at: 99.60, duration: 1.50, name: 'Badge · Subtitle Line', component: comp('ToastCard', { kind: 'info', title: 'Caption Style: Line', subtitle: 'Clean grouped subtitle lines', color: '#64d2ff', background: '#12161f' }, { x: 58, y: 8, w: 38, h: 12 }, 'screen', 'pop', 5) },
		{ op: 'add_clip', track: 'V5', at: 101.15, duration: 3.35, name: 'Badge · Karaoke', component: comp('ToastCard', { kind: 'success', title: 'Caption Style: Karaoke', subtitle: 'Active word highlight + .srt', color: '#30D158', background: '#12161f' }, { x: 58, y: 8, w: 38, h: 12 }, 'screen', 'pop', 5) },
	];
	await commitBatch(b4, 'Beats 6-8: Color/Scopes, Audio/Essential Sound, Text cut & 3 Caption styles', extSeq);

	// Batch 5: Beats 9–12 (Real Proof, Local + Strict Offline + Ops, Export + OTIO, Meta & CTA) [104.60 -> 170.50s]
	const wipeKfs = buildCropWipeKeyframes(85, 12, 1.4, 14);
	const b5: Record<string, unknown>[] = [
		// 104.60 -> 106.00 Chapter Opener
		{ op: 'add_clip', track: 'V5', at: 104.60, duration: 1.40, name: 'Chapter · Real Proof', component: comp('ChapterCard', { number: '01', title: 'REAL AI OUTPUT', subtitle: 'Raw recording vs. AI-planned showcase', color: 'accent', background: '#0c0f16' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 104.00, 'A3', -12),
		sfxOp('impact', 104.62, 'A4', -9),

		// 106.00 -> 113.00 Pixel-aligned Split-Screen Wipe
		vidOp('V1', 106.00, 7.00, 'showcase-edited.mp4', 'Proof · Showcase Edited', { srcIn: 4.8 }),
		vidOp('V2', 106.00, 7.00, 'showcase-raw.mp4', 'Proof · Showcase Raw (Wiped)', {
			srcIn: 4.8,
			effects: [{ type: 'crop', params: { left: 0, top: 0, right: { kf: wipeKfs }, bottom: 0, feather: 0 } }],
		}),
		{ op: 'add_clip', track: 'V5', at: 106.00, duration: 7.00, name: 'Proof · Before/After Divider', component: comp('BeforeAfter', { beforeLabel: 'RAW RECORDING', afterLabel: 'AI-PLANNED EDIT', startPct: 85, endPct: 12, sweepDuration: 1.4, color: 'accent', dimBefore: 0.15 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('whoosh_out', 106.10, 'A3', -10),

		// 113.00 -> 118.20 Full Showcase Edited (blur, colour wipe, highlight & arrow)
		vidOp('V1', 113.00, 5.20, 'showcase-edited.mp4', 'Proof · Showcase Full', { srcIn: 11.8 }),
		{ op: 'add_clip', track: 'V5', at: 113.10, duration: 5.00, name: 'Header · Real Showcase', component: comp('Header', { text: 'GENUINE AI-PLANNED EDIT · SHOWCASE', variant: 'header', align: 'right', color: 'accent' }, { x: 50, y: 4, w: 46, h: 6 }, 'screen', 'fade', 4) },

		// 118.20 -> 125.60 Local Stack Diagram + About & Hardware
		vidOp('V1', 118.20, 7.40, '15-about-hardware.mp4', 'Local · Hardware Backdrop', { srcIn: 0, effects: [{ type: 'gaussian_blur', params: { blurriness: 8, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.75 } }] }),
		{ op: 'add_clip', track: 'V5', at: 118.35, duration: 7.10, name: 'Generated · LocalStackDiagram', component: comp('Generated', { spec: LocalStackDiagram.spec, params: LocalStackDiagram.params }, { x: 12, y: 18, w: 76, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('blip', 118.50, 'A3', -11),
		sfxOp('confirm', 122.00, 'A3', -11),

		// 125.60 -> 133.20 Strict Offline Mode (CLS_OFFLINE=1) Shield
		vidOp('V1', 125.60, 7.60, '01-home.mp4', 'Offline · Blurred Backdrop', { srcIn: 1.0, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 125.75, duration: 7.30, name: 'Generated · StrictOfflineShield', component: comp('Generated', { spec: StrictOfflineShield.spec, params: StrictOfflineShield.params }, { x: 12, y: 16, w: 76, h: 52 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 125.80, 'A3', -11),
		sfxOp('confirm', 129.80, 'A3', -11),

		// 133.20 -> 140.00 Unified Typed Ops Diagram
		vidOp('V1', 133.20, 6.80, '02-timeline-edit.mp4', 'Ops · Command Layer Backdrop', { srcIn: 2.8, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 133.35, duration: 6.50, name: 'Generated · OpsCommandPulse', component: comp('Generated', { spec: OpsCommandPulse.spec, params: OpsCommandPulse.params }, { x: 12, y: 18, w: 76, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('blip', 133.50, 'A3', -11),

		// 140.00 -> 146.80 GPU & CPU Export Dialog
		vidOp('V1', 140.00, 6.80, '07-export-dialog.mp4', 'Export · GPU & CPU Dialog', { srcIn: 0.4 }),
		{ op: 'add_clip', track: 'V4', at: 140.40, duration: 5.60, itemId: 'adj1', name: 'Zoom · Export Settings', effects: [{ type: 'zoom', params: { to: [0.02, 0.04, 0.36, 0.56], inFrames: 8, outFrames: 10 } }] },
		{ op: 'add_clip', track: 'V5', at: 140.60, duration: 5.60, name: 'Toast · Export', component: comp('ToastCard', { kind: 'info', title: 'Monitor-Matched Export', subtitle: 'GPU NVENC or CPU · -14 LUFS', color: '#FFD60A', background: '#12161f' }, { x: 54, y: 12, w: 42, h: 13 }, 'screen', 'slide', 6) },
		sfxOp('whoosh', 140.35, 'A3', -11),
		sfxOp('confirm', 144.00, 'A3', -11),

		// 146.80 -> 151.60 OpenTimelineIO UI click + confirmation message
		vidOp('V1', 146.80, 4.80, '14-otio-export.mp4', 'OTIO · Live Studio Export', { srcIn: 1.5 }),
		{ op: 'add_clip', track: 'V5', at: 147.00, duration: 4.40, name: 'Header · OTIO Handoff', component: comp('Header', { text: 'OPENTIMELINEIO (.OTIO) HANDOFF', variant: 'header', align: 'right', color: 'accent' }, { x: 48, y: 4, w: 48, h: 6 }, 'screen', 'fade', 4) },
		sfxOp('mouse_click', 148.20, 'A4', -10),

		// 151.60 -> 156.40 OtioHandoffDiagram
		vidOp('V1', 151.60, 4.80, '14-otio-export.mp4', 'OTIO · Diagram Backdrop', { srcIn: 2.0, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 151.75, duration: 4.50, name: 'Generated · OtioHandoffDiagram', component: comp('Generated', { spec: OtioHandoffDiagram.spec, params: OtioHandoffDiagram.params }, { x: 12, y: 18, w: 76, h: 48 }, 'screen', 'cut', 0) },
		sfxOp('confirm', 152.00, 'A3', -11),

		// 156.40 -> 162.10 Meta launch timeline shot
		vidOp('V1', 156.40, 5.70, '08-launch-timeline.mp4', 'Meta · Edited In Studio', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V5', at: 156.60, duration: 5.30, name: 'Title · Meta', component: comp('SlideTitle', { text: 'EDITED IN CHUMPS LAB STUDIO', direction: 'left', color: 'accent', blurAmount: 20, inFrames: 8, uppercase: true, align: 'center' }, { x: 8, y: 10, w: 84, h: 13 }, 'screen', 'cut', 0) },
		sfxOp('chime', 156.70, 'A3', -10),

		// 162.10 -> 170.50 CTA End Card with strict track separation (V3..V6)
		{ op: 'add_clip', track: 'V1', at: 162.10, duration: 8.40, itemId: 'matte_dark', name: 'CTA End Card Matte' },
		{ op: 'add_clip', track: 'V3', at: 162.20, duration: 8.30, name: 'CTA · Wordmark', component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 21, y: 9, w: 58, h: 35 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V4', at: 162.60, duration: 7.90, name: 'CTA · Tagline', component: comp('Title', { text: "Premiere's timeline. AI's first cut.", variant: 'title', align: 'center', color: 'white', uppercase: false }, { x: 8, y: 47, w: 84, h: 13 }, 'screen', 'pop', 7) },
		{ op: 'add_clip', track: 'V5', at: 163.40, duration: 7.10, name: 'CTA · Placeholder Link', component: comp('ToastCard', { kind: 'success', title: 'On Your Own Machine — GPU or CPU', subtitle: 'Download & docs: [link] · [date]', color: '#FFD60A', background: '#141a26' }, { x: 26, y: 67, w: 48, h: 14 }, 'screen', 'slide', 7) },
		{ op: 'add_clip', track: 'V6', at: 169.70, duration: 0.80, name: 'End Fade Out', component: comp('FadeBlack', { mode: 'out', color: 'black' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 161.50, 'A3', -12),
		sfxOp('impact', 162.12, 'A4', -9),
	];
	const b5Res = await commitBatch(b5, 'Beats 9-12: Real proof, Strict Offline shield, Ops, Export/OTIO, Meta & CTA', extSeq);
	const ctaMatteId = b5Res.notes.find((n: any) => n.ok && String(n.message).includes('CTA End Card Matte'))?.id;
	if (ctaMatteId) {
		await commitBatch([{ op: 'set_transition', id: ctaMatteId, side: 'in', type: 'cross_dissolve', duration: 0.35, align: 'center' }], 'Cross dissolve into CTA end card', extSeq);
	}

	// Batch 6: Word-level captions synced to Parakeet ASR, including live Pop / Line / Karaoke style showcase
	const words = normalizeExtendedWords(`${CACHE_ASSETS}/vo-extended/words.json`);
	const capPart1 = words.filter((w) => w.end <= 99.45);
	const capLineDemo = words.filter((w) => w.start >= 99.45 && w.end <= 101.00);
	const capKaraokeDemo = words.filter((w) => w.start >= 101.00 && w.end <= 104.55);
	const capProofTop = words.filter((w) => w.start >= 104.55 && w.end <= 118.15);
	const capPart2 = words.filter((w) => w.start >= 118.15 && w.end <= 162.05);

	const b6: Record<string, unknown>[] = [
		{ op: 'add_clip', track: 'V6', at: 0.05, duration: 99.40, name: 'Captions · Part 1 (Pop)', component: comp('Captions', { words: capPart1, style: 'pop', position: 'bottom', color: 'accent', size: 0.054, uppercase: true, maxWords: 5 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 99.45, duration: 1.55, name: 'Captions · Demo Line', component: comp('Captions', { words: capLineDemo, style: 'line', position: 'bottom', color: 'accent', size: 0.050, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 101.00, duration: 3.55, name: 'Captions · Demo Karaoke', component: comp('Captions', { words: capKaraokeDemo, style: 'karaoke', position: 'bottom', color: 'accent', size: 0.052, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 106.00, duration: 12.15, name: 'Captions · Proof (Top)', component: comp('Captions', { words: capProofTop, style: 'line', position: 'top', color: 'accent', size: 0.044, uppercase: false, maxWords: 7 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 118.20, duration: 43.85, name: 'Captions · Part 2 (Pop)', component: comp('Captions', { words: capPart2, style: 'pop', position: 'bottom', color: 'accent', size: 0.054, uppercase: true, maxWords: 5 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
	];
	await commitBatch(b6, 'Add synced word-level captions including live Pop / Line / Karaoke style demos', extSeq);

	console.log(`Built Launch Extended 16x9 (seq=${extSeq}, total=170.5s). Existing seq1 & seq2 left untouched.`);
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
