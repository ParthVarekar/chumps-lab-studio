/**
 * Builds the ~5:39 (`339.00 s`) high-retention YouTube Product Launch & Explainer (`Launch YouTube 5m`)
 * inside a brand-new project `D:\ChumpsLabStudio\projects\launch-youtube-5m` via `POST /api/v2/ops`
 * (`X-Studio: 1`, `dryRun: true` first, `author: 'ai'`).
 *
 * Obsidian Studio palette:
 *   Canvas #090B10 | Elevated #111622 | Bone #F5F7FA | Silver #94A3B8
 *   Amber #F5B82E  | Cyan #38BDF8     | Emerald #34D399 | Coral #FB7185
 *
 * Also supports `--meta` to place freshly captured `20-meta-yt-timeline.mp4` into Act 7 (317.6->326.2s).
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-edit.mts
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-edit.mts --meta
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
	ChumpsBrandMark,
	LocalEngine3D,
	OfflineVaultShield,
	OtioBridgeGraphic,
	TimeSinkComparison,
	TimelineStack3D,
	UnifiedOpsHub,
} from './launch-yt-elements.mts';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const PROJ_NAME = 'launch-youtube-5m';
const DIR = `D:\\ChumpsLabStudio\\projects\\${PROJ_NAME}`;
const SHOWCASE = 'D:/ChumpsLabStudio/projects/showcase';
const FOOTAGE_1 = 'D:/ChumpsLabStudio/cache/launch-footage';
const FOOTAGE_EXT = 'D:/ChumpsLabStudio/cache/launch-footage-ext';
const FOOTAGE_YT = 'D:/ChumpsLabStudio/cache/launch-yt/footage';
const CACHE_YT = 'D:/ChumpsLabStudio/cache/launch-yt';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

const META_ONLY = process.argv.includes('--meta');

// Tune these split offsets to skip slow thinking spinners cleanly while preserving real prompt -> result -> Apply flow
const QWEN_AST_RESULT_SRCIN = 24.4;
const QWEN_DES_RESULT_SRCIN = 41.2;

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

async function commitBatch(ops: Record<string, unknown>[], note: string, seq?: string) {
	const tagged = seq ? ops.map((o) => (o.seq || o.op === 'add_item' || o.op === 'set_item' || o.op === 'new_sequence' ? o : { ...o, seq })) : ops;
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

/** Normalize Parakeet ASR tokens & glued numbers into razor-clean YouTube captions. */
function normalizeYoutubeWords(rawPath: string): WordTok[] {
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
		const low = w.text.toLowerCase();

		// Multi-word fixes
		if (low === 'quen4' && next.toLowerCase() === 'thirty') {
			const endT = arr[i + 3]?.end ?? w.end;
			out.push({ text: 'Qwen4-35B', start: +w.start.toFixed(2), end: +endT.toFixed(2) });
			i += 3;
			continue;
		}
		if (low === 'open' && next.toLowerCase() === 'timeline' && (arr[i + 2]?.text ?? '').toUpperCase() === 'IO') {
			out.push({ text: 'OpenTimelineIO', start: +w.start.toFixed(2), end: +arr[i + 2].end.toFixed(2) });
			i += 2;
			continue;
		}
		if (low === 'vector' && next.toLowerCase().startsWith('scope')) {
			const punct = next.endsWith(',') ? ',' : '';
			out.push({ text: `Vectorscope${punct}`, start: +w.start.toFixed(2), end: +arr[i + 1].end.toFixed(2) });
			i++;
			continue;
		}
		if (low === 'fifty' && next.toLowerCase() === 'one') {
			out.push({ text: '51', start: +w.start.toFixed(2), end: +arr[i + 1].end.toFixed(2) });
			i++;
			continue;
		}
		if (w.text === "Chump's" && next.toLowerCase() === 'lab') {
			out.push({ text: 'Chumps Lab Studio.', start: +w.start.toFixed(2), end: +(arr[i + 2]?.end ?? w.end).toFixed(2) });
			i += 2;
			continue;
		}
		if (low === 'and' && next.toLowerCase() === 'essential') {
			out.push({ text: 'in', start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
			continue;
		}
		if (low === 'write' && next.toLowerCase() === 'and' && (arr[i + 2]?.text ?? '').toLowerCase() === 'effect') {
			out.push({ text: 'right', start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
			out.push({ text: 'in', start: +arr[i + 1].start.toFixed(2), end: +arr[i + 1].end.toFixed(2) });
			i++;
			continue;
		}
		if (low === 'and' && next.toLowerCase() === 'effect' && prev.toLowerCase() === 'keyframe') {
			out.push({ text: 'in', start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
			continue;
		}
		if (low === 'and' && next.toLowerCase() === 'graphics' && prev.toLowerCase() === 'graphic') {
			out.push({ text: 'in', start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
			continue;
		}

		// Split glued ASR numbers
		if (w.text === 'workspaces,15') { pushSplit(['workspaces,', '15'], w.start, w.end); continue; }
		if (w.text === 'tools,34') { pushSplit(['tools,', '34'], w.start, w.end); continue; }
		if (w.text === 'effects,14') { pushSplit(['effects,', '14'], w.start, w.end); continue; }
		if (w.text === 'and21') { pushSplit(['and', '21'], w.start, w.end); continue; }
		if (w.text === 'for21') { pushSplit(['for', '21'], w.start, w.end); continue; }
		if (w.text === 'browse206cc0') { pushSplit(['browse', '206', 'CC0'], w.start, w.end); continue; }
		if (w.text === 'across42') { pushSplit(['across', '42'], w.start, w.end); continue; }
		if (w.text === 'minus14') { pushSplit(['minus', '14'], w.start, w.end); continue; }
		if (w.text === 'Quen435B,' || w.text === 'Quen435B') {
			const punct = w.text.endsWith(',') ? ',' : '';
			out.push({ text: `Qwen4-35B${punct}`, start: +w.start.toFixed(2), end: +w.end.toFixed(2) });
			continue;
		}

		let t = w.text
			.replace(/\blect\b/gi, 'leaked')
			.replace(/\block\b(?=\s|$)/gi, (m) => (prev.toLowerCase() === 'and' ? 'locked' : m))
			.replace(/\bpremier\b/gi, 'Premiere')
			.replace(/\bPremier's\b/g, "Premiere's")
			.replace(/\blumetry\b/gi, 'Lumetri')
			.replace(/\bluffs\b/gi, 'LUFS')
			.replace(/\bLUFs\b/g, 'LUFS')
			.replace(/\bstumbl\b/gi, 'stumbled')
			.replace(/\blama\.cpp\b/gi, 'llama.cpp')
			.replace(/\blootback\b/gi, 'loopback')
			.replace(/\bdash\b/gi, prev.toLowerCase() === 'live' ? 'dashed' : 'dash')
			.replace(/\bDead\b/g, (m) => (prev.toLowerCase() === 'select' ? 'dead' : m))
			.replace(/\bAir\b/g, (m) => (prev.toLowerCase() === 'dead' ? 'air' : m))
			.replace(/\bcheck\b/gi, (m) => (prev.toLowerCase() === 'proposes' ? 'checked' : m))
			.replace(/\bgraphic\b/gi, (m) => (prev.toLowerCase() === 'vector' ? 'graphics' : m))
			.replace(/\bfinish\b/gi, (m) => (prev.toLowerCase() === 'left,' ? 'finished' : m))
			.replace(/\bdialog\b/gi, (m) => (prev.toLowerCase() === 'balance' ? 'dialogue' : m));

		if (t === 'for' && next.toLowerCase() === '21') continue; // safety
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

async function applyMetaTimelineClip() {
	const metaSrc = `${FOOTAGE_YT}/20-meta-yt-timeline.mp4`;
	if (!existsSync(metaSrc)) throw new Error(`Missing meta capture: ${metaSrc}`);
	cpSync(metaSrc, path.join(DIR, 'media', '20-meta-yt-timeline.mp4'));
	await req('POST', '/api/v2/import', { dir: DIR, paths: ['media/20-meta-yt-timeline.mp4'] });

	const opened = await req<any>('POST', '/api/v2/open', { dir: DIR, reload: true });
	const proj = opened.project;
	const ytSeq = proj.sequences.find((s: any) => s.name === 'Launch YouTube 5m');
	const metaItem = proj.items.find((i: any) => i.name === '20-meta-yt-timeline.mp4');
	if (!ytSeq || !metaItem) throw new Error('Sequence or 20-meta-yt-timeline.mp4 item missing');

	const placeholder = ytSeq.videoTracks[0]?.clips?.find((c: any) => c.name === 'Meta · Placeholder');
	if (!placeholder) throw new Error('Meta placeholder clip not found');
	const speed = metaItem.duration < placeholder.duration ? Math.max(0.65, +(metaItem.duration / placeholder.duration).toFixed(3)) : 1;

	await commitBatch(
		[
			{ op: 'delete', seq: ytSeq.id, ids: [placeholder.id] },
			{
				op: 'add_clip',
				seq: ytSeq.id,
				track: 'V1',
				at: placeholder.start,
				duration: placeholder.duration,
				srcIn: 0,
				...(speed !== 1 ? { speed } : {}),
				itemId: metaItem.id,
				name: 'Meta · Launch YouTube Timeline',
			},
		],
		'Splice real Launch YouTube 5m Studio timeline capture into Act 7 Meta reveal',
		ytSeq.id,
	);
}

async function main() {
	if (META_ONLY) {
		await applyMetaTimelineClip();
		return;
	}

	rmSync(DIR, { recursive: true, force: true });
	await req('POST', '/api/projects/new', { name: PROJ_NAME, width: 1920, height: 1080, fps: 30, seconds: 339 });
	await req('POST', '/api/v2/open', { dir: DIR, reload: true });

	const mediaDir = path.join(DIR, 'media');
	mkdirSync(mediaDir, { recursive: true });

	const clipCopies: [string, string][] = [
		[`${SHOWCASE}/media/footage.mp4`, 'showcase-raw.mp4'],
		[`${SHOWCASE}/renders/edd-1080p-x264-veryfast-crf18.mp4`, 'showcase-edited.mp4'],
		[`${FOOTAGE_1}/01-home.mp4`, '01-home.mp4'],
		[`${FOOTAGE_1}/02-timeline-edit.mp4`, '02-timeline-edit.mp4'],
		[`${FOOTAGE_1}/03-combo-place.mp4`, '03-combo-place.mp4'],
		[`${FOOTAGE_1}/04-effect-controls-color.mp4`, '04-effect-controls-color.mp4'],
		[`${FOOTAGE_1}/05-program-playback.mp4`, '05-program-playback.mp4'],
		[`${FOOTAGE_1}/07-export-dialog.mp4`, '07-export-dialog.mp4'],
		[`${FOOTAGE_EXT}/09-trim-shortcuts.mp4`, '09-trim-shortcuts.mp4'],
		[`${FOOTAGE_EXT}/10-combos-sfx.mp4`, '10-combos-sfx.mp4'],
		[`${FOOTAGE_EXT}/11-color-scopes.mp4`, '11-color-scopes.mp4'],
		[`${FOOTAGE_EXT}/12-audio-ducking.mp4`, '12-audio-ducking.mp4'],
		[`${FOOTAGE_EXT}/13-text-captions.mp4`, '13-text-captions.mp4'],
		[`${FOOTAGE_EXT}/14-otio-export.mp4`, '14-otio-export.mp4'],
		[`${FOOTAGE_EXT}/15-about-hardware.mp4`, '15-about-hardware.mp4'],
		[`${FOOTAGE_YT}/16-qwen-assistant.mp4`, '16-qwen-assistant.mp4'],
		[`${FOOTAGE_YT}/17-qwen-designer.mp4`, '17-qwen-designer.mp4'],
		[`${FOOTAGE_YT}/18-smart-zoom.mp4`, '18-smart-zoom.mp4'],
		[`${FOOTAGE_YT}/19-secret-redact.mp4`, '19-secret-redact.mp4'],
		[`${CACHE_YT}/vo/narration.wav`, 'narration-youtube.wav'],
		[`${CACHE_YT}/launch-yt-music.wav`, 'launch-yt-music.wav'],
	];
	for (const [src, dstName] of clipCopies) {
		if (!existsSync(src)) throw new Error(`Missing source asset: ${src}`);
		cpSync(src, path.join(mediaDir, dstName));
	}
	await req('POST', '/api/v2/import', { dir: DIR });

	// Stage CC0 SFX from library cleanly
	const lib = await req<any>('GET', '/api/library');
	const sfxCatalog = lib.sfx as { id: string; role: string; duration: number }[];
	const pickRoles = ['riser', 'impact', 'whoosh_short', 'whoosh', 'whoosh_out', 'tock', 'knock', 'pop', 'bloom', 'chime', 'blip', 'mouse_click', 'confirm'];
	const sfxByRole: Record<string, { itemId: string; duration: number; name: string }> = {};
	const addSfxOps: Record<string, unknown>[] = [];
	let sfxIdx = 1;
	for (const role of pickRoles) {
		const entry = sfxCatalog.find((s) => s.role === role);
		if (!entry) continue;
		const copied = await req<any>('POST', '/api/v2/library', { dir: DIR, kind: 'sfx', id: entry.id });
		const itemId = `sfx_${sfxIdx++}`;
		sfxByRole[role] = { itemId, duration: copied.duration, name: copied.name };
		addSfxOps.push({
			op: 'add_item',
			item: { id: itemId, name: copied.name, kind: 'audio', binId: null, path: copied.path, duration: copied.duration, hasAudio: true, hasVideo: false },
		});
	}

	const opened = await req<any>('POST', '/api/v2/open', { dir: DIR, reload: true });
	const proj = opened.project;
	const seqId = proj.activeSequence as string;
	const starterClipId = proj.sequences[0]?.videoTracks[0]?.clips[0]?.id as string | undefined;

	const itemByName = (nm: string) => {
		const found = proj.items.find((i: any) => i.name === nm);
		if (!found) throw new Error(`Missing project item: ${nm}`);
		return found as { id: string; duration: number; name: string };
	};

	const vidOp = (track: string, at: number, duration: number, itemName: string, clipName: string, opts: { srcIn?: number; speed?: number; effects?: Record<string, unknown>[] } = {}) => {
		const it = itemByName(itemName);
		const wantIn = Math.min(opts.srcIn ?? 0, Math.max(0, it.duration - 0.6));
		const avail = Math.max(0.4, it.duration - wantIn - 0.04);
		let speed = opts.speed ?? 1;
		if (duration * speed > avail) {
			speed = Math.max(0.25, +(avail / duration).toFixed(3));
		}
		return {
			op: 'add_clip',
			track,
			at: +at.toFixed(3),
			duration: +duration.toFixed(3),
			srcIn: +wantIn.toFixed(3),
			...(speed !== 1 ? { speed } : {}),
			itemId: it.id,
			name: clipName,
			...(opts.effects ? { effects: opts.effects } : {}),
		};
	};

	const sfxOp = (role: string, at: number, track: 'A3' | 'A4' = 'A3', db = -11) => {
		const s = sfxByRole[role] ?? sfxByRole.pop;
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

	const chapterToast = (at: number, duration: number, title: string, subtitle: string, accent = '#F5B82E', x = 58) => ({
		op: 'add_clip',
		track: 'V5',
		at: +at.toFixed(3),
		duration: +duration.toFixed(3),
		name: `Chapter · ${title}`,
		component: comp('ToastCard', { kind: 'info', title, subtitle, color: accent, background: '#090B10' }, { x, y: 6, w: 38, h: 11 }, 'screen', 'slide', 6),
	});

	const voItem = itemByName('narration-youtube.wav');
	const musItem = itemByName('launch-yt-music.wav');

	// Batch 1: Tracks, mattes, SFX items, sequence settings, YouTube chapter markers, narration & 5-movement music
	const setupOps: Record<string, unknown>[] = [
		...(starterClipId ? [{ op: 'delete', ids: [starterClipId] }] : []),
		...addSfxOps,
		{ op: 'add_item', item: { id: 'adj1', name: 'Adjustment Layer', kind: 'adjustment', width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: false, binId: null } },
		{ op: 'add_item', item: { id: 'matte_obs', name: 'Obsidian Matte', kind: 'color', color: '#090B10', width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: false, binId: null } },
		{ op: 'set_sequence', name: 'Launch YouTube 5m', width: 1920, height: 1080, fps: 30, look: 'footage-first', loudness: -14 },
		{ op: 'add_track', kind: 'video', count: 5 }, // V2..V6
		{ op: 'add_track', kind: 'audio', count: 3 }, // A2..A4
		{ op: 'add_marker', at: 0.0, name: 'The Hook & Open Loop', color: 'yellow' },
		{ op: 'add_marker', at: 32.2, name: 'Desktop NLE Architecture', color: 'cyan' },
		{ op: 'add_marker', at: 49.4, name: 'Premiere Tools & 206 SFX', color: 'blue' },
		{ op: 'add_marker', at: 97.6, name: 'Offline Smart Zoom', color: 'green' },
		{ op: 'add_marker', at: 123.8, name: 'Pre-Export Secret Inspector', color: 'red' },
		{ op: 'add_marker', at: 145.6, name: 'Text Cutting & Captions', color: 'yellow' },
		{ op: 'add_marker', at: 170.6, name: 'Local Qwen4-35B Live', color: 'cyan' },
		{ op: 'add_marker', at: 211.4, name: 'Raw vs Studio Proof', color: 'orange' },
		{ op: 'add_marker', at: 231.0, name: 'Color, Audio & Scopes', color: 'purple' },
		{ op: 'add_marker', at: 272.2, name: 'Strict Offline & OpenTimelineIO', color: 'green' },
		{ op: 'add_marker', at: 317.2, name: 'Edited Inside Studio + Get Started', color: 'white' },
		{
			op: 'add_clip',
			track: 'A1',
			at: 0,
			duration: +voItem.duration.toFixed(3),
			srcIn: 0,
			itemId: voItem.id,
			name: 'YouTube Narration (am_onyx)',
			audioType: 'dialogue',
			effects: [{ type: 'highpass', params: { cutoff: 80 } }, { type: 'compressor', params: { threshold: -18, ratio: 2.5, attack: 6, release: 110, makeup: 1.5 } }],
		},
		{
			op: 'add_clip',
			track: 'A2',
			at: 0,
			duration: 339.0,
			srcIn: 0,
			itemId: musItem.id,
			name: '5-Movement CC0 Underscore',
			audioType: 'music',
		},
		{ op: 'set_track', id: 'A2', volume: -16 },
	];
	await commitBatch(setupOps, 'Setup Launch YouTube 5m sequence, Obsidian matte, YouTube markers, VO, and 5-movement score', seqId);

	// Batch 2: Acts 1 & 2 (Hook, Open Loop, Grind Contrast, Obsidian Brand Mark & 3D Multi-Track Stack) [0.00 -> 49.40s]
	const b2: Record<string, unknown>[] = [
		vidOp('V1', 0.0, 2.85, 'showcase-raw.mp4', 'Hook · Raw Retention Killer', { srcIn: 14.3 }),
		chapterToast(0.15, 2.55, 'RAW CAPTURE', 'No zooms · No cuts · High drop-off', '#FB7185', 4),
		vidOp('V1', 2.85, 4.35, 'showcase-edited.mp4', 'Hook · Edited Snap', { srcIn: 16.6 }),
		{ op: 'add_clip', track: 'V3', at: 2.82, duration: 0.24, name: 'Hook Flash', component: comp('Flash', { color: '#F5B82E', intensity: 0.75 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V4', at: 2.82, duration: 0.35, name: 'Hook Glitch', component: comp('Glitch', { intensity: 0.6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V5', at: 2.95, duration: 3.40, name: 'Hook Title', component: comp('SlideTitle', { text: 'UNTIL YOU TRANSFORM IT.', direction: 'left', color: '#F5B82E', blurAmount: 20, inFrames: 7, uppercase: true, align: 'center' }, { x: 8, y: 20, w: 84, h: 14 }, 'screen', 'cut', 0) },
		sfxOp('riser', 2.15, 'A3', -12),
		sfxOp('impact', 2.83, 'A4', -9),
		sfxOp('whoosh_short', 2.83, 'A3', -10),

		// 7.20 -> 12.40 TimeSinkComparison over timeline grind
		vidOp('V1', 7.20, 5.20, '02-timeline-edit.mp4', 'Hook · Grind Timeline', { srcIn: 0.4, effects: [{ type: 'gaussian_blur', params: { blurriness: 10, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.9 } }] }),
		{ op: 'add_clip', track: 'V5', at: 7.30, duration: 4.95, name: 'Generated · TimeSinkComparison', component: comp('Generated', { spec: TimeSinkComparison.spec, params: TimeSinkComparison.params }, { x: 11, y: 18, w: 78, h: 52 }, 'screen', 'cut', 0) },
		sfxOp('tock', 8.0, 'A3', -12),
		sfxOp('tock', 9.8, 'A3', -12),
		sfxOp('pop', 11.2, 'A3', -10),

		// 12.40 -> 20.40 Obsidian Brand Mark + Home + Hardware
		{ op: 'add_clip', track: 'V1', at: 12.40, duration: 3.60, itemId: 'matte_obs', name: 'Reveal Matte' },
		{ op: 'add_clip', track: 'V5', at: 12.45, duration: 3.45, name: 'Generated · ChumpsBrandMark', component: comp('Generated', { spec: ChumpsBrandMark.spec, params: ChumpsBrandMark.params }, { x: 10, y: 18, w: 80, h: 50 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 12.50, 'A4', -10),
		sfxOp('chime', 14.20, 'A3', -11),
		vidOp('V1', 16.00, 4.40, '01-home.mp4', 'Reveal · Home Screen', { srcIn: 0.5 }),
		{ op: 'add_clip', track: 'V5', at: 16.20, duration: 3.90, name: 'LowerThird · Obsidian', component: comp('LowerThird', { title: 'Chumps Lab Studio', subtitle: 'Desktop NLE + Local Qwen4-35B', color: '#F5B82E' }, { x: 4, y: 66, w: 48, h: 14 }, 'screen', 'slide', 7) },

		// 20.40 -> 32.20 Hardware + 3-Shot Open-Loop Teaser Flash (Smart Zoom / Redact / Qwen)
		vidOp('V1', 20.40, 4.80, '15-about-hardware.mp4', 'Hook · Workstation Modal', { srcIn: 1.0 }),
		{ op: 'add_clip', track: 'V4', at: 20.60, duration: 4.30, itemId: 'adj1', name: 'Zoom · Hardware Dialog', effects: [{ type: 'zoom', params: { to: [0.22, 0.22, 0.56, 0.56], inFrames: 8, outFrames: 10 } }] },
		chapterToast(20.60, 4.10, 'LOCAL WORKSTATION', 'Qwen4-35B · Parakeet · NVENC / CPU', '#38BDF8', 58),
		sfxOp('blip', 20.70, 'A3', -11),
		vidOp('V1', 25.20, 2.30, '18-smart-zoom.mp4', 'Teaser · Smart Zoom', { srcIn: 8.8 }),
		sfxOp('whoosh_short', 25.20, 'A3', -11),
		vidOp('V1', 27.50, 2.30, '19-secret-redact.mp4', 'Teaser · Secret Redact', { srcIn: 37.0 }),
		sfxOp('mouse_click', 27.50, 'A4', -10),
		vidOp('V1', 29.80, 2.40, '16-qwen-assistant.mp4', 'Teaser · Qwen Live', { srcIn: QWEN_AST_RESULT_SRCIN + 3.2 }),
		sfxOp('confirm', 29.85, 'A3', -10),

		// 32.20 -> 39.40 Contrast & StrikeReplace
		vidOp('V1', 32.20, 7.20, 'showcase-raw.mp4', 'Act2 · Contrast Raw', { srcIn: 5.0, effects: [{ type: 'lumetri', params: { exposure: -0.85, contrast: 18 } }] }),
		{ op: 'add_clip', track: 'V4', at: 32.45, duration: 6.70, name: 'Strike · Not a Toy', component: comp('StrikeReplace', { oldText: 'TOY AI TEMPLATES', newText: 'TRUE DESKTOP NLE', strikeColor: '#FB7185', newColor: '#F5B82E', color: '#F5F7FA', delay: 0.7 }, { x: 16, y: 26, w: 68, h: 32 }, 'screen', 'pop', 6) },
		sfxOp('whoosh', 32.30, 'A3', -11),
		sfxOp('pop', 36.80, 'A3', -10),

		// 39.40 -> 49.40 3D Multi-Track Stack + Sharp Timeline Zoom
		vidOp('V1', 39.40, 6.20, '02-timeline-edit.mp4', 'Act2 · 3D Backdrop', { srcIn: 0.4, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 39.50, duration: 5.95, name: 'Generated · TimelineStack3D', component: comp('Generated', { spec: TimelineStack3D.spec, params: TimelineStack3D.params }, { x: 11, y: 14, w: 78, h: 58 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 39.55, 'A4', -11),
		vidOp('V1', 45.60, 3.80, '02-timeline-edit.mp4', 'Act2 · Live Tracks Punch', { srcIn: 3.0 }),
		{ op: 'add_clip', track: 'V4', at: 45.80, duration: 3.40, itemId: 'adj1', name: 'Zoom · Tracks Composite', effects: [{ type: 'zoom', params: { to: [0.34, 0.48, 0.58, 0.46], inFrames: 8, outFrames: 10 } }] },
		sfxOp('whoosh_short', 45.70, 'A3', -11),
	];
	await commitBatch(b2, 'Acts 1-2: Cold-open hook, open-loop teaser, Obsidian brand mark, and 3D stack', seqId);

	// Batch 3: Act 3 (Premiere Tools, F1 Map, 21 Quick Effects Combos, 206 CC0 SFX, Effect Controls) [49.40 -> 97.60s]
	const b3: Record<string, unknown>[] = [
		vidOp('V1', 49.40, 9.60, '09-trim-shortcuts.mp4', 'Act3 · Tools & Workspaces', { srcIn: 0 }),
		chapterToast(49.60, 3.60, '01 / PREMIERE SPEED', '8 workspaces · 15 tools · 34+14 FX', '#F5B82E', 58),
		sfxOp('blip', 49.80, 'A3', -11),
		vidOp('V1', 59.00, 6.20, '09-trim-shortcuts.mp4', 'Act3 · Two-Up Trim Mode', { srcIn: 4.5 }),
		{ op: 'add_clip', track: 'V4', at: 59.20, duration: 5.80, itemId: 'adj1', name: 'Zoom · Trim Mode', effects: [{ type: 'zoom', params: { to: [0.02, 0.08, 0.68, 0.62], inFrames: 8, outFrames: 10 } }] },
		sfxOp('pop', 59.40, 'A3', -11),
		vidOp('V1', 65.20, 5.00, '09-trim-shortcuts.mp4', 'Act3 · F1 Shortcuts', { srcIn: 9.8 }),
		{ op: 'add_clip', track: 'V4', at: 65.35, duration: 4.60, itemId: 'adj1', name: 'Zoom · F1 Shortcut Map', effects: [{ type: 'zoom', params: { to: [0.16, 0.08, 0.68, 0.72], inFrames: 8, outFrames: 10 } }] },
		sfxOp('mouse_click', 66.00, 'A4', -10),

		// 70.20 -> 86.00 21 Quick Effects Combos live zoom preview + placement
		vidOp('V1', 70.20, 7.60, '03-combo-place.mp4', 'Act3 · Combos Live Preview', { srcIn: 1.5 }),
		{ op: 'add_clip', track: 'V4', at: 70.50, duration: 6.90, itemId: 'adj1', name: 'Zoom · Quick Effects Preview', effects: [{ type: 'zoom', params: { to: [0.46, 0.12, 0.44, 0.46], inFrames: 8, outFrames: 10 } }] },
		chapterToast(70.50, 3.60, '21 QUICK COMBOS', 'Zoom + spotlight + synced SFX in 1 click', '#38BDF8', 4),
		sfxOp('whoosh', 70.60, 'A3', -11),
		sfxOp('mouse_click', 75.80, 'A4', -9),

		vidOp('V1', 77.80, 8.20, '10-combos-sfx.mp4', 'Act3 · Spotlight Combo & 206 SFX', { srcIn: 0 }),
		sfxOp('knock', 79.80, 'A3', -11),

		// 86.00 -> 97.60 Browse 206 CC0 SFX + Effect Controls tweaks
		vidOp('V1', 86.00, 6.20, '10-combos-sfx.mp4', 'Act3 · 206 CC0 SFX Roles', { srcIn: 6.8 }),
		{ op: 'add_clip', track: 'V4', at: 86.20, duration: 5.80, itemId: 'adj1', name: 'Zoom · SFX Role Browser', effects: [{ type: 'zoom', params: { to: [0.58, 0.08, 0.42, 0.56], inFrames: 8, outFrames: 10 } }] },
		sfxOp('pop', 86.50, 'A3', -11),
		vidOp('V1', 92.20, 5.40, '04-effect-controls-color.mp4', 'Act3 · Effect Controls', { srcIn: 0.2 }),
		{ op: 'add_clip', track: 'V4', at: 92.40, duration: 5.00, itemId: 'adj1', name: 'Zoom · Effect Controls', effects: [{ type: 'zoom', params: { to: [0.02, 0.08, 0.72, 0.50], inFrames: 8, outFrames: 10 } }] },
		sfxOp('blip', 92.60, 'A3', -11),
	];
	await commitBatch(b3, 'Act 3: Premiere tools, Trim Mode, F1 shortcuts, 21 Combos, 206 CC0 SFX, and Effect Controls', seqId);

	// Batch 4: Act 4 — Three Creator Superpowers (Smart Zoom, Pre-Export Secret Inspector, Text Cutting + 3 Caption Styles) [97.60 -> 170.60s]
	const b4: Record<string, unknown>[] = [
		// 97.60 -> 123.80 Superpower 1: Offline Speech-to-OCR Smart Zoom
		{ op: 'add_clip', track: 'V1', at: 97.60, duration: 2.40, itemId: 'matte_obs', name: 'Chapter1 Matte' },
		{ op: 'add_clip', track: 'V5', at: 97.60, duration: 2.40, name: 'Chapter · Smart Zoom', component: comp('ChapterCard', { number: '02', title: 'SMART ZOOM', subtitle: 'Offline speech-to-OCR punch-ins · Zero LLM calls', color: '#F5B82E', background: '#090B10' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 97.00, 'A3', -12),
		sfxOp('impact', 97.62, 'A4', -10),

		vidOp('V1', 100.00, 9.20, '18-smart-zoom.mp4', 'Act4 · Smart Zoom Propose', { srcIn: 1.5 }),
		{ op: 'add_clip', track: 'V4', at: 102.60, duration: 6.40, itemId: 'adj1', name: 'Zoom · Smart Zoom Panel', effects: [{ type: 'zoom', params: { to: [0.56, 0.16, 0.44, 0.58], inFrames: 8, outFrames: 10 } }] },
		chapterToast(102.60, 3.80, 'OFFLINE SMART ZOOM', 'Matches narration to OCR locally', '#34D399', 4),
		sfxOp('mouse_click', 103.50, 'A4', -10),

		vidOp('V1', 109.20, 7.60, '18-smart-zoom.mp4', 'Act4 · Smart Zoom Preview Monitor', { srcIn: 6.0 }),
		{ op: 'add_clip', track: 'V4', at: 109.40, duration: 7.10, itemId: 'adj1', name: 'Zoom · Smart Zoom Monitor', effects: [{ type: 'zoom', params: { to: [0.22, 0.08, 0.54, 0.58], inFrames: 8, outFrames: 10 } }] },
		sfxOp('blip', 110.20, 'A3', -11),

		vidOp('V1', 116.80, 7.00, '18-smart-zoom.mp4', 'Act4 · Smart Zoom Apply Tracks', { srcIn: 10.5, speed: 0.65 }),
		sfxOp('confirm', 119.50, 'A3', -10),

		// 123.80 -> 145.60 Superpower 2: Pre-Export Secret & PII Inspector
		{ op: 'add_clip', track: 'V1', at: 123.80, duration: 2.20, itemId: 'matte_obs', name: 'Chapter2 Matte' },
		{ op: 'add_clip', track: 'V5', at: 123.80, duration: 2.20, name: 'Chapter · Secret Inspector', component: comp('ChapterCard', { number: '03', title: 'SECRET INSPECTOR', subtitle: 'Catch & mask leaked API keys offline before export', color: '#FB7185', background: '#090B10' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 123.85, 'A4', -10),

		vidOp('V1', 126.00, 6.80, '19-secret-redact.mp4', 'Act4 · Inspector Flags API Key', { srcIn: 29.8, speed: 0.65 }),
		{ op: 'add_clip', track: 'V4', at: 126.20, duration: 6.40, itemId: 'adj1', name: 'Zoom · Flagged Secret Card', effects: [{ type: 'zoom', params: { to: [0.30, 0.08, 0.66, 0.50], inFrames: 8, outFrames: 10 } }] },
		sfxOp('blip', 127.80, 'A3', -11),

		vidOp('V1', 132.80, 6.20, '19-secret-redact.mp4', 'Act4 · Lookalike Mask Select', { srcIn: 32.8, speed: 0.55 }),
		{ op: 'add_clip', track: 'V4', at: 133.00, duration: 5.80, itemId: 'adj1', name: 'Zoom · Lookalike Dropdown', effects: [{ type: 'zoom', params: { to: [0.28, 0.22, 0.68, 0.36], inFrames: 8, outFrames: 10 } }] },
		sfxOp('mouse_click', 134.50, 'A4', -10),

		vidOp('V1', 139.00, 6.60, '19-secret-redact.mp4', 'Act4 · Lookalike Preview Masked', { srcIn: 36.6, speed: 0.38 }),
		{ op: 'add_clip', track: 'V4', at: 139.20, duration: 6.20, itemId: 'adj1', name: 'Zoom · Masked Preview IDE', effects: [{ type: 'zoom', params: { to: [0.30, 0.08, 0.62, 0.52], inFrames: 8, outFrames: 10 } }] },
		chapterToast(139.40, 4.20, 'MASK APPLIED · CLEAN', 'Lookalike placeholder swaps real secret', '#34D399', 4),
		sfxOp('confirm', 140.00, 'A3', -10),

		// 145.60 -> 170.60 Superpower 3: Text-Based Editing + 3 Live Caption Styles
		vidOp('V1', 145.60, 7.00, '13-text-captions.mp4', 'Act4 · Text Panel Extract Cut', { srcIn: 0 }),
		{ op: 'add_clip', track: 'V4', at: 146.20, duration: 6.20, itemId: 'adj1', name: 'Zoom · Transcript Delete Cut', effects: [{ type: 'zoom', params: { to: [0.02, 0.06, 0.42, 0.54], inFrames: 8, outFrames: 10 } }] },
		chapterToast(146.20, 3.60, 'TEXT-BASED EDITING', 'Delete words -> Ripple cut video & audio', '#F5B82E', 58),
		sfxOp('mouse_click', 150.20, 'A4', -10),

		vidOp('V1', 152.60, 6.60, '13-text-captions.mp4', 'Act4 · Captions & Export SRT', { srcIn: 7.2 }),
		sfxOp('confirm', 157.80, 'A3', -11),

		vidOp('V1', 159.20, 11.40, '05-program-playback.mp4', 'Act4 · 3 Caption Styles Live', { srcIn: 2.8, speed: 0.50 }),
		{ op: 'add_clip', track: 'V5', at: 159.40, duration: 3.40, name: 'Style · Pop', component: comp('ToastCard', { kind: 'info', title: 'Caption Style: Pop', subtitle: 'Word-by-word punch over edits', color: '#F5B82E', background: '#090B10' }, { x: 58, y: 8, w: 38, h: 11 }, 'screen', 'pop', 5) },
		{ op: 'add_clip', track: 'V5', at: 162.85, duration: 2.55, name: 'Style · Line', component: comp('ToastCard', { kind: 'info', title: 'Caption Style: Line', subtitle: 'Clean grouped subtitle lines', color: '#38BDF8', background: '#090B10' }, { x: 58, y: 8, w: 38, h: 11 }, 'screen', 'pop', 5) },
		{ op: 'add_clip', track: 'V5', at: 165.45, duration: 5.00, name: 'Style · Karaoke', component: comp('ToastCard', { kind: 'success', title: 'Caption Style: Karaoke', subtitle: 'Active highlight + clean .srt export', color: '#34D399', background: '#090B10' }, { x: 58, y: 8, w: 38, h: 11 }, 'screen', 'pop', 5) },
		sfxOp('blip', 162.85, 'A3', -11),
		sfxOp('pop', 165.45, 'A3', -11),
	];
	await commitBatch(b4, 'Act 4: Three creator superpowers (Smart Zoom, Secret Inspector, Text-based cuts & captions)', seqId);

	// Batch 5: Act 5 — Selective Real Local Qwen4-35B-A3B Live + Undeniable Before/After Proof [170.60 -> 231.00s]
	const wipeKfs = buildCropWipeKeyframes(85, 12, 1.5, 14);
	const b5: Record<string, unknown>[] = [
		// 170.60 -> 173.40 Chapter Opener
		{ op: 'add_clip', track: 'V1', at: 170.60, duration: 2.80, itemId: 'matte_obs', name: 'Chapter · Local Qwen Matte' },
		{ op: 'add_clip', track: 'V5', at: 170.60, duration: 2.80, name: 'Chapter · Qwen4-35B', component: comp('ChapterCard', { number: '04', title: 'LOCAL QWEN4-35B', subtitle: 'Live Assistant & Element Designer on your own GPU', color: '#38BDF8', background: '#090B10' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 170.00, 'A3', -12),
		sfxOp('impact', 170.62, 'A4', -10),

		// 173.40 -> 180.60 Qwen Assistant Prompt Typing + Send
		vidOp('V1', 173.40, 7.20, '16-qwen-assistant.mp4', 'Act5 · Qwen Assistant Prompt', { srcIn: 0, speed: 0.65 }),
		{ op: 'add_clip', track: 'V4', at: 173.60, duration: 6.70, itemId: 'adj1', name: 'Zoom · AI Prompt Box', effects: [{ type: 'zoom', params: { to: [0.64, 0.06, 0.36, 0.62], inFrames: 8, outFrames: 10 } }] },
		sfxOp('mouse_click', 179.40, 'A4', -10),

		// 180.60 -> 193.60 Real Qwen Response + Ghost Preview + Apply + Zoomed FOR LOOP Result
		vidOp('V1', 180.60, 13.00, '16-qwen-assistant.mp4', 'Act5 · Qwen Reply & Apply', { srcIn: QWEN_AST_RESULT_SRCIN, speed: 0.65 }),
		chapterToast(181.20, 4.40, 'AI: QWEN4-35B-A3B (LOCAL)', 'Checked ops · Ghost preview -> 1-click Apply', '#38BDF8', 4),
		sfxOp('bloom', 181.00, 'A3', -11),
		sfxOp('confirm', 188.60, 'A3', -10),

		// 193.60 -> 211.40 Real Qwen Element Designer + Live Effect Controls
		vidOp('V1', 193.60, 6.20, '17-qwen-designer.mp4', 'Act5 · Element Designer Brief', { srcIn: 0, speed: 0.65 }),
		{ op: 'add_clip', track: 'V4', at: 193.80, duration: 5.80, itemId: 'adj1', name: 'Zoom · Design With AI Input', effects: [{ type: 'zoom', params: { to: [0.64, 0.06, 0.36, 0.60], inFrames: 8, outFrames: 10 } }] },
		sfxOp('mouse_click', 198.40, 'A4', -10),

		vidOp('V1', 199.80, 5.80, '17-qwen-designer.mp4', 'Act5 · Qwen Generated 3D Stack', { srcIn: QWEN_DES_RESULT_SRCIN, speed: 0.45 }),
		chapterToast(200.20, 4.40, 'GENERATED BY QWEN4', '3D Layer Stack built from 1 prompt', '#F5B82E', 4),
		sfxOp('confirm', 201.40, 'A3', -10),
		vidOp('V1', 205.60, 5.80, '17-qwen-designer.mp4', 'Act5 · Qwen 3D Stack & Controls', { srcIn: 43.2, speed: 0.28 }),
		{ op: 'add_clip', track: 'V4', at: 205.80, duration: 5.40, itemId: 'adj1', name: 'Zoom · 3D Stack & Effect Controls', effects: [{ type: 'zoom', params: { to: [0.02, 0.06, 0.60, 0.62], inFrames: 8, outFrames: 10 } }] },
		sfxOp('blip', 206.20, 'A3', -11),

		// 211.40 -> 231.00 Side-by-Side Before / After Proof
		vidOp('V1', 211.40, 4.60, 'showcase-edited.mp4', 'Act5 · Showcase Tease', { srcIn: 1.5 }),
		vidOp('V1', 216.00, 8.20, 'showcase-edited.mp4', 'Act5 · Proof Edited', { srcIn: 4.8 }),
		vidOp('V2', 216.00, 8.20, 'showcase-raw.mp4', 'Act5 · Proof Raw Wiped', {
			srcIn: 4.8,
			effects: [{ type: 'crop', params: { left: 0, top: 0, right: { kf: wipeKfs }, bottom: 0, feather: 0 } }],
		}),
		{ op: 'add_clip', track: 'V5', at: 216.00, duration: 8.20, name: 'Proof · BeforeAfter Wipe', component: comp('BeforeAfter', { beforeLabel: 'RAW CAPTURE', afterLabel: 'STUDIO OUTPUT', startPct: 85, endPct: 12, sweepDuration: 1.5, color: '#F5B82E', dimBefore: 0.16 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('whoosh_out', 216.10, 'A3', -10),

		vidOp('V1', 224.20, 6.80, 'showcase-edited.mp4', 'Act5 · Proof Full Sequence', { srcIn: 13.3 }),
		chapterToast(224.50, 3.80, 'GENUINE AI OUTPUT', 'No staged mockups — rendered in Studio', '#34D399', 58),
	];
	await commitBatch(b5, 'Act 5: Real local Qwen4-35B Assistant & Element Designer demos + Before/After proof', seqId);

	// Batch 6: Act 6 & Act 7 — Color & Scopes, Audio & Ducking, 3D Engine, Strict Offline, 51 Ops, Export & OTIO, Meta & CTA [231.00 -> 339.00s]
	const b6: Record<string, unknown>[] = [
		// 231.00 -> 253.80 Color Workspace, Lumetri, 4 Scopes & Clip Grid
		vidOp('V1', 231.00, 11.40, '11-color-scopes.mp4', 'Act6 · Lumetri Color Grading', { srcIn: 0 }),
		chapterToast(231.30, 3.80, '05 / COLOR WORKSPACE', 'Lumetri Basic · Creative · Curves · Wheels', '#F5B82E', 58),
		sfxOp('whoosh_short', 231.20, 'A3', -11),

		vidOp('V1', 242.40, 11.40, '11-color-scopes.mp4', 'Act6 · Live Scopes & Clip Grid', { srcIn: 6.2, speed: 0.72 }),
		{ op: 'add_clip', track: 'V4', at: 242.60, duration: 10.80, itemId: 'adj1', name: 'Zoom · 4 Scopes + Grid', effects: [{ type: 'zoom', params: { to: [0.0, 0.24, 0.72, 0.72], inFrames: 8, outFrames: 10 } }] },
		sfxOp('blip', 242.80, 'A3', -11),
		sfxOp('confirm', 249.40, 'A3', -11),

		// 253.80 -> 272.20 Audio Workspace, Mixer, -14 LUFS & Essential Sound Ducking
		vidOp('V1', 253.80, 9.20, '12-audio-ducking.mp4', 'Act6 · Audio Mixer & -14 LUFS', { srcIn: 0, speed: 0.80 }),
		{ op: 'add_clip', track: 'V4', at: 254.00, duration: 8.60, itemId: 'adj1', name: 'Zoom · Audio Track Mixer', effects: [{ type: 'zoom', params: { to: [0.00, 0.05, 0.25, 0.56], inFrames: 8, outFrames: 10 } }] },
		sfxOp('bloom', 254.00, 'A3', -11),

		vidOp('V1', 263.00, 9.20, '12-audio-ducking.mp4', 'Act6 · Essential Sound Ducking', { srcIn: 2.2, speed: 0.60 }),
		{ op: 'add_clip', track: 'V4', at: 263.20, duration: 8.60, itemId: 'adj1', name: 'Zoom · Essential Sound', effects: [{ type: 'zoom', params: { to: [0.55, 0.06, 0.44, 0.56], inFrames: 8, outFrames: 10 } }] },
		chapterToast(263.40, 4.00, 'ESSENTIAL SOUND DUCKING', 'Auto-ducks music under every spoken line', '#34D399', 4),
		sfxOp('mouse_click', 265.20, 'A4', -10),

		// 272.20 -> 282.60 LocalEngine3D + Workstation Stack
		vidOp('V1', 272.20, 10.40, '15-about-hardware.mp4', 'Act6 · Local Silicon Backdrop', { srcIn: 0, speed: 0.68, effects: [{ type: 'gaussian_blur', params: { blurriness: 12, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.9 } }] }),
		{ op: 'add_clip', track: 'V5', at: 272.30, duration: 10.10, name: 'Generated · LocalEngine3D', component: comp('Generated', { spec: LocalEngine3D.spec, params: LocalEngine3D.params }, { x: 11, y: 14, w: 78, h: 58 }, 'screen', 'cut', 0) },
		sfxOp('blip', 272.60, 'A3', -11),
		sfxOp('confirm', 278.50, 'A3', -11),

		// 282.60 -> 293.60 Strict Offline Shield
		vidOp('V1', 282.60, 11.00, '01-home.mp4', 'Act6 · Offline Backdrop', { srcIn: 1.0, speed: 0.68, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 282.75, duration: 10.65, name: 'Generated · OfflineVaultShield', component: comp('Generated', { spec: OfflineVaultShield.spec, params: OfflineVaultShield.params }, { x: 11, y: 16, w: 78, h: 54 }, 'screen', 'cut', 0) },
		sfxOp('bloom', 283.00, 'A3', -11),
		sfxOp('confirm', 289.00, 'A3', -11),

		// 293.60 -> 304.80 Unified 51 Typed Ops Hub
		vidOp('V1', 293.60, 11.20, '02-timeline-edit.mp4', 'Act6 · Ops Backdrop', { srcIn: 2.0, speed: 0.60, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 293.75, duration: 10.85, name: 'Generated · UnifiedOpsHub', component: comp('Generated', { spec: UnifiedOpsHub.spec, params: UnifiedOpsHub.params }, { x: 11, y: 18, w: 78, h: 50 }, 'screen', 'cut', 0) },
		sfxOp('blip', 294.10, 'A3', -11),

		// 304.80 -> 317.20 GPU/CPU Export + OpenTimelineIO (.otio) Handoff
		vidOp('V1', 304.80, 4.60, '07-export-dialog.mp4', 'Act6 · GPU & CPU Export', { srcIn: 0.4 }),
		{ op: 'add_clip', track: 'V4', at: 305.00, duration: 4.20, itemId: 'adj1', name: 'Zoom · Encoder Settings', effects: [{ type: 'zoom', params: { to: [0.02, 0.04, 0.36, 0.56], inFrames: 8, outFrames: 10 } }] },
		sfxOp('whoosh', 305.00, 'A3', -11),

		vidOp('V1', 309.40, 3.80, '14-otio-export.mp4', 'Act6 · OTIO UI Export', { srcIn: 1.8 }),
		sfxOp('mouse_click', 310.40, 'A4', -10),

		vidOp('V1', 313.20, 4.00, '14-otio-export.mp4', 'Act6 · OTIO Diagram Backdrop', { srcIn: 2.0, effects: [{ type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } }, { type: 'lumetri', params: { exposure: -0.95 } }] }),
		{ op: 'add_clip', track: 'V5', at: 313.30, duration: 3.80, name: 'Generated · OtioBridgeGraphic', component: comp('Generated', { spec: OtioBridgeGraphic.spec, params: OtioBridgeGraphic.params }, { x: 11, y: 18, w: 78, h: 50 }, 'screen', 'cut', 0) },
		sfxOp('confirm', 313.40, 'A3', -11),

		// 317.20 -> 326.20 Act 7 Meta Twist (replaced in-place by --meta capture of THIS timeline!)
		{ op: 'add_clip', track: 'V1', at: 317.20, duration: 9.00, itemId: 'matte_obs', name: 'Meta · Placeholder' },
		{ op: 'add_clip', track: 'V5', at: 317.60, duration: 8.20, name: 'Title · Meta Twist', component: comp('SlideTitle', { text: 'EDITED INSIDE CHUMPS LAB STUDIO', direction: 'left', color: '#F5B82E', blurAmount: 20, inFrames: 8, uppercase: true, align: 'center' }, { x: 8, y: 10, w: 84, h: 13 }, 'screen', 'cut', 0) },
		sfxOp('chime', 317.80, 'A3', -10),

		// 326.20 -> 339.00 Momentum YouTube CTA End Card (End-Screen Safe Layout)
		{ op: 'add_clip', track: 'V1', at: 326.20, duration: 12.80, itemId: 'matte_obs', name: 'CTA End Card Matte' },
		{ op: 'add_clip', track: 'V3', at: 326.35, duration: 12.65, name: 'CTA · Obsidian Brand Mark', component: comp('Generated', { spec: ChumpsBrandMark.spec, params: ChumpsBrandMark.params }, { x: 6, y: 10, w: 54, h: 34 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V4', at: 326.75, duration: 12.25, name: 'CTA · Tagline', component: comp('Title', { text: "Premiere's timeline. Local AI's first cut.", variant: 'title', align: 'left', color: '#F5F7FA', uppercase: false }, { x: 6, y: 49, w: 58, h: 11 }, 'screen', 'pop', 7) },
		{ op: 'add_clip', track: 'V5', at: 327.60, duration: 11.40, name: 'CTA · Next Video / Link', component: comp('ToastCard', { kind: 'success', title: 'Runs 100% Locally — GPU or CPU', subtitle: 'Link in description below · Next: Pipeline Deep Dive →', color: '#F5B82E', background: '#111622' }, { x: 6, y: 66, w: 54, h: 14 }, 'screen', 'slide', 7) },
		{ op: 'add_clip', track: 'V6', at: 337.90, duration: 1.10, name: 'End Fade Out', component: comp('FadeBlack', { mode: 'out', color: 'black' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		sfxOp('riser', 325.60, 'A3', -12),
		sfxOp('impact', 326.22, 'A4', -9),
	];
	const b6Res = await commitBatch(b6, 'Acts 6-7: Color/Scopes, Audio/Ducking, 3D Engine, Strict Offline, 51 Ops, Export/OTIO, CTA', seqId);
	const ctaMatteId = b6Res.notes.find((n: any) => n.ok && String(n.message).includes('CTA End Card Matte'))?.id;
	if (ctaMatteId) {
		await commitBatch([{ op: 'set_transition', id: ctaMatteId, side: 'in', type: 'cross_dissolve', duration: 0.35, align: 'center' }], 'Add cross dissolve into Momentum CTA end card', seqId);
	}

	// Batch 7: Word-level captions synced to Parakeet ASR, with Pop -> Line -> Karaoke showcase + top-safe Proof captions
	const words = normalizeYoutubeWords(`${CACHE_YT}/vo/words.json`);
	const capPart1Pre = words.filter((w) => w.end <= 159.40);
	const capPopDemo = words
		.filter((w) => w.start >= 159.40 && w.end <= 162.80)
		.map((w) => ({ ...w, text: `\u2009${w.text}\u2009` }));
	const capLineDemo = words.filter((w) => w.start >= 162.80 && w.end <= 165.40);
	const capKaraokeDemo = words.filter((w) => w.start >= 165.40 && w.end <= 170.50);
	const capQwen = words.filter((w) => w.start >= 170.50 && w.end <= 212.00);
	const capProofTop = words.filter((w) => w.start >= 212.00 && w.end <= 231.00);
	const capPart2 = words.filter((w) => w.start >= 231.00 && w.end <= 326.10);

	const b7: Record<string, unknown>[] = [
		{ op: 'add_clip', track: 'V6', at: 0.05, duration: 159.35, name: 'Captions · Part 1 (Karaoke)', component: comp('Captions', { words: capPart1Pre, style: 'karaoke', position: 'bottom', color: '#F5B82E', size: 0.048, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 159.40, duration: 3.40, name: 'Captions · Demo Pop', component: comp('Captions', { words: capPopDemo, style: 'pop', position: 'bottom', color: '#F5B82E', size: 0.044, uppercase: true, maxWords: 4 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 162.80, duration: 2.60, name: 'Captions · Demo Line', component: comp('Captions', { words: capLineDemo, style: 'line', position: 'bottom', color: '#38BDF8', size: 0.048, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 165.40, duration: 5.10, name: 'Captions · Demo Karaoke', component: comp('Captions', { words: capKaraokeDemo, style: 'karaoke', position: 'bottom', color: '#34D399', size: 0.048, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 170.50, duration: 41.50, name: 'Captions · Qwen Live (Karaoke)', component: comp('Captions', { words: capQwen, style: 'karaoke', position: 'bottom', color: '#38BDF8', size: 0.048, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 212.00, duration: 19.00, name: 'Captions · Proof (Top)', component: comp('Captions', { words: capProofTop, style: 'line', position: 'top', color: '#F5B82E', size: 0.044, uppercase: false, maxWords: 7 }, { x: 16, y: 0, w: 68, h: 12 }, 'screen', 'cut', 0) },
		{ op: 'add_clip', track: 'V6', at: 231.00, duration: 95.10, name: 'Captions · Part 2 (Karaoke)', component: comp('Captions', { words: capPart2, style: 'karaoke', position: 'bottom', color: '#F5B82E', size: 0.048, uppercase: false, maxWords: 6 }, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 'cut', 0) },
	];
	await commitBatch(b7, 'Add synced Obsidian Studio captions across full 5:39 timeline with live style showcase', seqId);

	console.log(`Built Launch YouTube 5m (${DIR}, seq=${seqId}, duration=339.00s). Next: --meta capture & UI ducking pass.`);
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
