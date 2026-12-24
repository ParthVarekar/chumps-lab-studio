/**
 * Export of a v2 sequence (Premiere's Export mode, server side):
 *   video  → made in chunks of CHUNK_SECONDS, each cached by a hash of everything that can change it. Three ways:
 *            film     the render browser draws on the graphics card and encodes there, too (fast.ts)
 *            fast     the same, but ffmpeg encodes: without a graphics card that can, or when the processor is asked for
 *            plain    in that case, footage nobody changed goes through ffmpeg alone
 *            shots    Remotion takes a screenshot of every frame: slow, and the way out where drawing does not work
 *   audio  → mixed by ffmpeg from the audio tracks (gain, volume keyframes, crossfades, pan, speed, audio effects) while the
 *            pictures are made, and brought to the sequence's loudness
 *   at the end both are joined without encoding anything again
 */
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { getTmpDir } from '../../../app/shared/app-paths';
import { chapterFile, chaptersOf } from '../../src/seq/chapters';
import { EFFECT_BY_TYPE } from '../../src/seq/defs';
import { isAnimated, valueAt } from '../../src/seq/keyframes';
import { dbToGain, transitionWindows } from '../../src/seq/render';
import { Project, sequenceDuration, Track, type Clip, type Effect, type Sequence } from '../../src/seq/schema';
import { hasFastPage, openFast, type FastSession } from './fast';
import { fileFingerprint, sha256, stableStringify } from './hash';
import { ffmpegJob, ffmpegPath, filmArgsOf, h264Args, h264Bitrate, HEVC_OF, hevcArgs, mp4ArgsOf, runFfmpeg as ffmpeg, sourceMatrix, toBt709 } from './ffmpeg';
import { concurrencyFor, encoderChoices, encoderLabel, evaluateDiskWarnings, freeDiskSpaceGb, isHardwareEncoder, LOW_DISK_WARNING_GB, probeHardware, requireRemotionBrowser, resolveEncoder, type EncoderMode, type EncoderName } from './hw';
import { startMediaServer } from './media-server';
import { getBundle } from './pipeline';
import { H264EncodingError, renderH264 } from './render-h264';

const CHUNK_SECONDS = 10;
export const DEFAULT_CHUNK_CACHE_MAX_BYTES = 8 * 1024 ** 3;

export interface ChunkCachePruneReport {
	maxBytes: number;
	beforeBytes: number;
	afterBytes: number;
	removedCount: number;
	freedBytes: number;
	removed: string[];
}

export function resolveChunkCacheMaxBytes(override?: number): number {
	if (typeof override === 'number' && Number.isFinite(override) && override >= 0) {
		return Math.floor(override);
	}
	const envGb = Number(process.env.CLS_CHUNK_CACHE_MAX_GB ?? '');
	if (Number.isFinite(envGb) && envGb > 0) {
		return Math.floor(envGb * 1024 ** 3);
	}
	return DEFAULT_CHUNK_CACHE_MAX_BYTES;
}

/**
 * Evict least-recently-used chunk cache MP4s across `cacheDirs` until total size is at or below
 * `maxBytes` (default 8 GB). Protects active `*.part.mp4` temp files younger than 15 minutes.
 */
export function pruneChunkCache(
	cacheDirs: string | string[],
	opts: { maxBytes?: number; protectPartAgeMs?: number; nowMs?: number } = {},
): ChunkCachePruneReport {
	const dirs = Array.isArray(cacheDirs) ? cacheDirs : [cacheDirs];
	const maxBytes = resolveChunkCacheMaxBytes(opts.maxBytes);
	const protectPartAgeMs = opts.protectPartAgeMs ?? 15 * 60 * 1000;
	const nowMs = opts.nowMs ?? Date.now();
	const seenDirs = new Set<string>();

	const entries: Array<{ path: string; size: number; lruMs: number; mtimeMs: number }> = [];
	let beforeBytes = 0;

	for (const rawDir of dirs) {
		const dir = resolve(rawDir);
		const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
		if (seenDirs.has(key) || !existsSync(dir)) continue;
		seenDirs.add(key);

		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			if (!ent.isFile() || !ent.name.endsWith('.mp4')) continue;
			const full = join(dir, ent.name);
			try {
				const st = statSync(full);
				beforeBytes += st.size;
				if (ent.name.includes('.part.') && nowMs - st.mtimeMs < protectPartAgeMs) continue;
				entries.push({
					path: full,
					size: st.size,
					lruMs: Math.max(st.atimeMs, st.mtimeMs),
					mtimeMs: st.mtimeMs,
				});
			} catch {
				// Ignore vanished files during concurrent operations.
			}
		}
	}

	entries.sort((a, b) => (a.lruMs !== b.lruMs ? a.lruMs - b.lruMs : a.mtimeMs - b.mtimeMs));

	let afterBytes = beforeBytes;
	let removedCount = 0;
	let freedBytes = 0;
	const removed: string[] = [];

	for (const item of entries) {
		if (afterBytes <= maxBytes) break;
		try {
			rmSync(item.path, { force: true });
			afterBytes -= item.size;
			freedBytes += item.size;
			removedCount++;
			removed.push(item.path);
		} catch {
			// Ignore locked chunk files.
		}
	}

	return { maxBytes, beforeBytes, afterBytes, removedCount, freedBytes, removed };
}

export interface ExportOptions {
	projectDir: string;
	sequenceId?: string;
	out?: string;
	range?: 'entire' | 'inout' | 'workarea' | { from: number; to: number };
	scale?: number;
	crf?: number;
	preset?: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
	encoder?: EncoderMode;
	captions?: 'burn' | 'srt' | 'none';
	loudness?: number | null;
	audioBitrate?: string;
	concurrency?: number;
	/** Browsers that draw side by side in the fast way. */
	lanes?: number;
	useCache?: boolean;
	/** A line of text in the corner of the whole video: exports after the trial (app/shared/licence.ts). */
	mark?: string;
	/** What comes out: a video, a moving picture without sound, only the sound, or the one picture at `at` (seconds). */
	kind?: ExportKind;
	gif?: { width: number; fps: number };
	at?: number;
	/** hevc is about half as large at the same quality. Only graphics cards make it fast enough; without one the video is H.264, and says so. */
	codec?: 'h264' | 'hevc';
	/** `shots` makes every frame by screenshot, as before (also: CLS_EXPORT_WAY=shots). For comparing, and if somebody's graphics card ever draws nonsense. */
	way?: 'fast' | 'shots';
	log?: (s: string) => void;
}

export type ExportKind = 'mp4' | 'gif' | 'mp3' | 'wav' | 'png';

interface SmartPlan {
	srcFile: string;
	srcStart: number;
	fit: 'fit' | 'fill' | 'none';
	exactSize: boolean;
	captions: { startLocal: number; endLocal: number; midGlobal: number }[];
}

/** Check if chunk [tStart, tEnd) is plain V1 video (+ optional static burned captions) eligible for direct ffmpeg smart-rendering. */
function smartRenderPlan(project: Project, seq: Sequence, projectDir: string, tStart: number, tEnd: number, burnCaptions: boolean, outW: number, outH: number): SmartPlan | null {
	const v1 = seq.videoTracks[0];
	if (!v1 || v1.hidden) return null;
	// Any visible overlay/adjustment track clip overlapping this chunk requires full browser composition.
	for (let ti = 1; ti < seq.videoTracks.length; ti++) {
		const tr = seq.videoTracks[ti];
		if (tr.hidden) continue;
		if (tr.clips.some((c) => c.enabled && c.start < tEnd + 0.002 && c.start + c.duration > tStart - 0.002)) return null;
	}
	const hit = v1.clips.filter((c) => c.enabled && c.start < tEnd - 0.001 && c.start + c.duration > tStart + 0.001);
	if (hit.length !== 1) return null;
	const c = hit[0];
	if (c.start > tStart + 0.001 || c.start + c.duration < tEnd - 0.001) return null;
	if (c.reverse || Math.abs(c.speed - 1) > 1e-4 || c.graphic || c.component || !c.itemId) return null;
	const it = project.items.find((i) => i.id === c.itemId);
	if (!it || it.kind !== 'video' || !it.path) return null;
	const srcFile = join(projectDir, it.path);
	if (!existsSync(srcFile)) return null;
	const w = transitionWindows(v1, c);
	const l0 = tStart - c.start, l1 = tEnd - c.start;
	if (w.headWin && w.headWin[0] < l1 && w.headWin[1] > l0) return null;
	if (w.tailWin && w.tailWin[0] < l1 && w.tailWin[1] > l0) return null;
	for (const e of c.effects) {
		if (!e.enabled) continue;
		if (e.type !== 'motion' && e.type !== 'opacity') return null;
		for (const pv of Object.values(e.params)) if (isAnimated(pv)) return null;
		if (e.type === 'motion') {
			const pos = (e.params.position as number[] | undefined) ?? [seq.width / 2, seq.height / 2];
			const anc = (e.params.anchor as number[] | undefined) ?? [seq.width / 2, seq.height / 2];
			const sc = Number(e.params.scale ?? 100);
			const rot = Number(e.params.rotation ?? 0);
			if (Math.abs(pos[0] - seq.width / 2) > 0.5 || Math.abs(pos[1] - seq.height / 2) > 0.5) return null;
			if (Math.abs(anc[0] - seq.width / 2) > 0.5 || Math.abs(anc[1] - seq.height / 2) > 0.5) return null;
			if (Math.abs(sc - 100) > 0.05 || Math.abs(rot) > 0.05) return null;
		} else if (e.type === 'opacity') {
			const op = Number(e.params.opacity ?? 100);
			const bl = String(e.params.blend ?? 'normal');
			if (Math.abs(op - 100) > 0.05 || bl !== 'normal') return null;
		}
	}
	if (c.fit === 'stretch') return null;
	if (c.fit === 'none' && (it.width !== seq.width || it.height !== seq.height)) return null;
	const captions: SmartPlan['captions'] = [];
	if (burnCaptions) {
		for (const ct of seq.captionTracks) {
			if (!ct.enabled) continue;
			for (const g of ct.segments) {
				if (g.end <= tStart + 1e-4 || g.start >= tEnd - 1e-4) continue;
				const sLoc = Math.max(0, g.start - tStart);
				const eLoc = Math.min(tEnd - tStart, g.end - tStart);
				captions.push({ startLocal: sLoc, endLocal: eLoc, midGlobal: (Math.max(tStart, g.start) + Math.min(tEnd, g.end)) / 2 });
			}
		}
	}
	if (captions.length > 6) return null;
	return {
		srcFile,
		srcStart: c.srcIn + (tStart - c.start),
		fit: c.fit,
		exactSize: it.width === outW && it.height === outH,
		captions,
	};
}
const fmtSrt = (s: number) => { const ms = Math.round(s * 1000); return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };

/** Linear gain envelope of a clip as (local seconds, gain) points: level keyframes, gain, track volume and crossfades. */
function envelope(track: Track, c: Clip, pre: number, post: number): [number, number][] {
	const vol = c.effects.find((e) => e.type === 'volume');
	const bypass = vol?.params.bypass === true;
	const base = bypass ? 0 : Number(vol?.params.gain ?? 0);
	const level = (t: number) => (bypass || !vol || !vol.enabled ? 0 : valueAt(vol.params.level, Math.min(c.duration, Math.max(0, t)), 0 as number));
	const w = transitionWindows(track, c);
	const fade = (t: number) => {
		const curve = (type: string | undefined, q: number) => (type === 'constant_gain' ? q : type === 'exponential_fade' ? q * q : Math.sin((q * Math.PI) / 2));
		if (w.headWin && c.tIn && t >= w.headWin[0] && t < w.headWin[1]) return curve(c.tIn.type, (t - w.headWin[0]) / (w.headWin[1] - w.headWin[0]));
		if (w.tailWin && t >= w.tailWin[0] && t < w.tailWin[1]) return curve((w.next?.tIn ?? c.tOut)?.type, 1 - (t - w.tailWin[0]) / (w.tailWin[1] - w.tailWin[0]));
		return 1;
	};
	const pts = new Set<number>([-pre, c.duration + post]);
	if (vol && isAnimated(vol.params.level)) for (const k of vol.params.level.kf) { pts.add(k.t); for (let i = 1; i < 6; i++) pts.add(k.t + i * 0.05); }
	for (const win of [w.headWin, w.tailWin]) if (win) for (let i = 0; i <= 12; i++) pts.add(win[0] + ((win[1] - win[0]) * i) / 12);
	return [...pts].filter((t) => t >= -pre - 1e-6 && t <= c.duration + post + 1e-6).sort((a, b) => a - b).map((t) => [t, dbToGain(level(t) + base + track.volume) * fade(t)]);
}

/** ffmpeg expression for a piecewise-linear envelope in local time (t = 0 at the start of the trimmed input). */
export function envExpr(points: [number, number][], offset: number): string {
	if (points.every((p) => Math.abs(p[1] - points[0][1]) < 1e-4)) return points[0][1].toFixed(5);
	const splits: string[] = [];
	const leaves: string[] = [];
	for (let i = 0; i < points.length - 1; i++) {
		const [t0, g0] = points[i], [t1, g1] = points[i + 1];
		const a = (t0 + offset).toFixed(4), b = (t1 + offset).toFixed(4);
		splits.push(b);
		leaves.push(Math.abs(t1 - t0) < 1e-6 ? g1.toFixed(5) : `${g0.toFixed(5)}+(${(g1 - g0).toFixed(5)})*(t-${a})/${(t1 - t0).toFixed(4)}`);
	}
	leaves.push(points[points.length - 1][1].toFixed(5));
	// Balanced binary tree keeps av_expr_parse nesting O(log N) so long ducked tracks never hit FFmpeg's recursion limit.
	const tree = (lo: number, hi: number): string => {
		if (lo === hi) return leaves[lo];
		const mid = (lo + hi) >> 1;
		return `if(lt(t,${splits[mid]}),${tree(lo, mid)},${tree(mid + 1, hi)})`;
	};
	return `if(lt(t,${(points[0][0] + offset).toFixed(4)}),${points[0][1].toFixed(5)},${tree(0, leaves.length - 1)})`;
}

const atempo = (speed: number) => {
	const parts: string[] = [];
	let s = speed;
	while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
	while (s > 2) { parts.push('atempo=2'); s /= 2; }
	if (Math.abs(s - 1) > 1e-3) parts.push(`atempo=${s.toFixed(5)}`);
	return parts;
};

/** ffmpeg filters for one audio effect (constant parameters: their value at the clip's middle). */
function audioFilter(e: Effect, mid: number): string[] {
	if (!e.enabled) return [];
	const v = (k: string) => {
		const d = EFFECT_BY_TYPE[e.type]?.params.find((p) => p.key === k)?.default;
		return valueAt(e.params[k], mid, d as never) as never as number & string;
	};
	const lin = (db: number) => Math.pow(10, db / 20).toFixed(5);
	switch (e.type) {
		case 'parametric_eq': return [`equalizer=f=100:t=q:w=0.8:g=${v('low')}`, `equalizer=f=1000:t=q:w=1:g=${v('mid')}`, `equalizer=f=8000:t=q:w=0.8:g=${v('high')}`];
		case 'highpass': return [`highpass=f=${v('cutoff')}`];
		case 'lowpass': return [`lowpass=f=${v('cutoff')}`];
		case 'denoise': return [`afftdn=nr=${(4 + Number(v('amount')) * 0.3).toFixed(1)}:nf=-40`];
		case 'dehum': { const f = String(v('frequency')).startsWith('50') ? 50 : 60; return [f, f * 2, f * 3].map((x) => `bandreject=f=${x}:width_type=q:w=30`); }
		case 'deesser': return [`deesser=i=${(Number(v('amount')) / 100).toFixed(2)}`];
		case 'compressor': return [`acompressor=threshold=${lin(Number(v('threshold')))}:ratio=${v('ratio')}:attack=${v('attack')}:release=${v('release')}:makeup=${Math.max(1, Number(lin(Number(v('makeup')))))}`];
		case 'hard_limiter': return [`alimiter=limit=${lin(Number(v('ceiling')))}:level=false`];
		case 'reverb': { const mix = Number(v('mix')) / 100, d = Number(v('decay')) / 100; return [`aecho=1:${(1 - mix * 0.3).toFixed(2)}:${Math.round(40 + d * 60)}|${Math.round(70 + d * 110)}:${(mix * d).toFixed(2)}|${(mix * d * 0.6).toFixed(2)}`]; }
		case 'delay': return [`aecho=1:1:${v('time')}:${(Number(v('feedback')) / 100 * Number(v('mix')) / 100).toFixed(2)}`];
		case 'pitch_shift': { const r = Math.pow(2, Number(v('semitones')) / 12); return Math.abs(r - 1) < 1e-3 ? [] : [`asetrate=48000*${r.toFixed(5)}`, 'aresample=48000', ...atempo(1 / r)]; }
		case 'vocal_enhancer': return v('mode') === 'Music' ? ['equalizer=f=60:t=q:w=1:g=2', 'equalizer=f=10000:t=q:w=1:g=2'] : v('mode') === 'High Tone' ? ['highpass=f=120', 'equalizer=f=3500:t=q:w=1:g=3'] : ['highpass=f=70', 'equalizer=f=200:t=q:w=1:g=2', 'equalizer=f=3000:t=q:w=1:g=2'];
		default: return [];
	}
}

/** The audio mix of a sequence as an ffmpeg input list + filter graph producing [mix] (48 kHz stereo, `total` seconds). */
export function audioGraph(project: Project, seq: Sequence, projectDir: string, total: number): { inputs: string[]; graph: string[]; count: number } {
	const items = new Map(project.items.map((i) => [i.id, i]));
	const anySolo = seq.audioTracks.some((t) => t.solo);
	const clips: { file: string; chain: string }[] = [];
	for (const track of seq.audioTracks) {
		if (track.muted || (anySolo && !track.solo)) continue;
		for (const c of track.clips) {
			const it = c.itemId ? items.get(c.itemId) : undefined;
			if (!c.enabled || !it?.path || !(it.kind === 'audio' || (it.kind === 'video' && it.hasAudio))) continue;
			const file = join(projectDir, it.path);
			if (!existsSync(file)) continue;
			const w = transitionWindows(track, c);
			const headDeficit = Math.max(0, w.pre - c.srcIn / c.speed);
			const pre = w.pre - headDeficit;
			const post = w.post;
			const srcStart = Math.max(0, c.srcIn - pre * c.speed);
			const maxEnd = it.duration ? it.duration : Infinity;
			const srcEnd = Math.min(maxEnd, srcStart + (c.duration + pre + post) * c.speed);
			const startAt = c.start - pre;
			if (startAt >= total || srcEnd <= srcStart + 1e-4) continue;
			const speedFilters = Math.abs(c.speed - 1) <= 1e-3
				? []
				: c.maintainPitch === false
					? [`asetrate=48000*${c.speed.toFixed(5)}`, 'aresample=48000']
					: atempo(c.speed);
			const chain = [
				`atrim=start=${srcStart.toFixed(4)}:end=${srcEnd.toFixed(4)}`,
				'asetpts=PTS-STARTPTS',
				...(c.reverse ? ['areverse'] : []),
				'aresample=48000',
				'aformat=channel_layouts=stereo',
				...speedFilters,
			];
			for (const e of c.effects) if (EFFECT_BY_TYPE[e.type]?.kind === 'audio' && !EFFECT_BY_TYPE[e.type]?.fixed) chain.push(...audioFilter(e, c.duration / 2));
			chain.push(`volume='${envExpr(envelope(track, c, pre, post), pre)}':eval=frame`);
			const pan = c.effects.find((e) => e.type === 'panner');
			const bal = pan && pan.enabled ? valueAt(pan.params.balance, c.duration / 2, 0 as number) / 100 : 0;
			if (Math.abs(bal) > 0.005) chain.push(`pan=stereo|c0=${Math.min(1, 1 - bal).toFixed(3)}*c0|c1=${Math.min(1, 1 + bal).toFixed(3)}*c1`);
			chain.push(`adelay=${Math.max(0, Math.round(startAt * 1000))}:all=1`);
			clips.push({ file, chain: chain.join(',') });
		}
	}
	const inputs: string[] = [];
	const graph: string[] = [];
	if (!clips.length) {
		inputs.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
		graph.push(`[0:a]anull[mix]`);
		return { inputs, graph, count: 0 };
	}
	// Deduplicate identical audio files via asplit so long multi-clip timelines never open dozens of redundant decoders or overflow CLI limits.
	const fileIdx = new Map<string, number>();
	const fileUses = new Map<string, number>();
	for (const cl of clips) {
		if (!fileIdx.has(cl.file)) { fileIdx.set(cl.file, fileIdx.size); inputs.push('-i', cl.file); }
		fileUses.set(cl.file, (fileUses.get(cl.file) ?? 0) + 1);
	}
	for (const [f, count] of fileUses.entries()) {
		if (count > 1) {
			const idx = fileIdx.get(f)!;
			const outs = Array.from({ length: count }, (_, j) => `[sp${idx}_${j}]`).join('');
			graph.push(`[${idx}:a]asplit=${count}${outs}`);
		}
	}
	const seen = new Map<string, number>();
	for (let k = 0; k < clips.length; k++) {
		const cl = clips[k];
		const idx = fileIdx.get(cl.file)!;
		const totalUses = fileUses.get(cl.file)!;
		const use = seen.get(cl.file) ?? 0;
		seen.set(cl.file, use + 1);
		const srcPad = totalUses > 1 ? `[sp${idx}_${use}]` : `[${idx}:a]`;
		graph.push(`${srcPad}${cl.chain}[a${k}]`);
	}
	graph.push(`${Array.from({ length: clips.length }, (_, i) => `[a${i}]`).join('')}amix=inputs=${clips.length}:duration=longest:normalize=0:dropout_transition=0,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}[mix]`);
	return { inputs, graph, count: clips.length };
}

interface SoundJob { /** aac goes into a video; the others are files of their own. */ as?: 'aac' | 'mp3' | 'wav'; project: Project; seq: Sequence; projectDir: string; from: number; to: number; full: number; target: number | null; bitrate: string; file: string; log: (s: string) => void }
/** Mixes the exported stretch once, measures it on the way, and writes it at the wanted loudness. */
async function mixSound(j: SoundJob): Promise<{ clips: number; before: number | null; gain: number | null }> {
	const { inputs, graph, count } = audioGraph(j.project, j.seq, j.projectDir, j.full), mix = `${j.file}.mix.wav`, script = `${j.file}.filter.txt`;
	try {
		// (The graph goes into a file: a long timeline is longer than a command line on Windows may be.)
		writeFileSync(script, [...graph, `[mix]atrim=${j.from.toFixed(4)}:${j.to.toFixed(4)},asetpts=PTS-STARTPTS${j.target !== null && count ? ',ebur128=framelog=quiet' : ''}[a]`].join(';\n'));
		const said = await ffmpegJob([...inputs, '-filter_complex_script', script, '-map', '[a]', '-c:a', 'pcm_f32le', '-rf64', 'auto', mix], undefined, 'info');
		const before = j.target !== null && count ? Number(/Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(said)?.[1] ?? NaN) : null;
		// Silence measures -70: there is nothing to make louder.
		const gain = j.target !== null && before !== null && Number.isFinite(before) && before > -69 ? j.target - before : null;
		await ffmpegJob(['-i', mix, ...(gain === null ? [] : ['-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.7:attack=5:release=60:level=false`]), ...(j.as === 'wav' ? ['-c:a', 'pcm_s24le', '-rf64', 'auto'] : j.as === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', j.bitrate, '-id3v2_version', '3'] : ['-c:a', 'aac', '-b:a', j.bitrate]), '-t', (j.to - j.from).toFixed(3), j.file]);
		return { clips: count, before, gain };
	} finally { rmSync(mix, { force: true }); rmSync(script, { force: true }); }
}

/** How many browsers draw side by side. Each wants a core or two for itself and about a gigabyte. */
function fastLanes(hw: Awaited<ReturnType<typeof probeHardware>>, w: number, h: number): number {
	const large = w * h > 1920 * 1080 * 1.25;
	return hw.cores >= 8 && hw.freeRamGb >= (large ? 8 : 5) ? 2 : 1;
}

/** One more track on top of everything, in this export only: the project does not change. (Text so near the edge would break into lines, hence the hard spaces.) */
function markTrack(seq: Sequence, text: string, duration: number): Track {
	const u = Math.min(seq.width, seq.height) / 1080;
	return Track.parse({ id: 'cls-mark', name: 'Mark', kind: 'video', clips: [{ id: 'cls-mark', start: 0, duration, graphic: { layers: [{
		id: 'cls-mark', type: 'text', text: text.replace(/ /g, '\u00a0'), x: seq.width - 34 * u, y: seq.height - 48 * u,
		style: { size: 26 * u, weight: 600, color: 'rgba(255,255,255,0.92)', align: 'right', background: { color: 'rgba(10,12,16,0.55)', padding: 12 * u, radius: 9 * u } },
	}] } }] });
}

/** Temporary files stay on our own drive, also those that libraries write. */
function ownTemp(): string {
	const tmpDir = getTmpDir();
	mkdirSync(tmpDir, { recursive: true });
	if (!/^(1|true|yes)$/i.test((process.env.CLS_KEEP_SYSTEM_TEMP ?? '').trim())) {
		process.env.TEMP = tmpDir;
		process.env.TMP = tmpDir;
	}
	return tmpDir;
}
/** The sequence that is meant, and the stretch of it, in seconds. */
function openSequence(o: ExportOptions) {
	const projectDir = resolve(o.projectDir), project = Project.parse(JSON.parse(readFileSync(join(projectDir, 'studio.json'), 'utf8')));
	const seq = project.sequences.find((s) => s.id === o.sequenceId) ?? project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0], full = sequenceDuration(seq);
	if (full <= 0) throw new Error('the sequence is empty');
	if (o.mark) seq.videoTracks.push(markTrack(seq, o.mark, full));
	let [from, to] = [0, full];
	if (o.range === 'inout') { from = seq.inPoint ?? 0; to = seq.outPoint ?? full; }
	else if (o.range === 'workarea' && seq.workArea) [from, to] = seq.workArea;
	else if (o.range && typeof o.range === 'object') [from, to] = [o.range.from, o.range.to];
	from = Math.max(0, from); to = Math.min(full, to);
	if (to - from < 1 / seq.fps) throw new Error('nothing to export in that range');
	return { projectDir, project, seq, full, from, to };
}
const fileName = (seq: Sequence) => seq.name.replace(/[^\w.-]+/g, '_');

/** Only what is heard, as a file of its own. */
export async function exportSound(o: ExportOptions) {
	const log = o.log ?? ((s: string) => console.log(s)), t0 = performance.now(), as = o.kind === 'wav' ? 'wav' : 'mp3', { projectDir, project, seq, full, from, to } = openSequence(o);
	ownTemp();
	const out = resolve(o.out ?? join(projectDir, 'renders', `${fileName(seq)}.${as}`));
	mkdirSync(dirname(out), { recursive: true });
	log('mixing audio…');
	const { clips, before, gain } = await mixSound({ as, project, seq, projectDir, from, to, full, target: o.loudness === undefined ? seq.loudness : o.loudness, bitrate: o.audioBitrate ?? '256k', file: out, log });
	if (!clips) { rmSync(out, { force: true }); throw new Error('there is no sound in this stretch'); }
	log(gain === null || before === null ? 'loudness: left as is' : `loudness ${before.toFixed(1)} LUFS → ${(before + gain).toFixed(1).replace(/\.0$/, '')} LUFS`);
	return { output: out, seconds: (performance.now() - t0) / 1000, clips };
}

/** One picture of the sequence, as large as it is, without the losses of a video. */
export async function exportPicture(o: ExportOptions) {
	const t0 = performance.now(), { projectDir, project, seq, full } = openSequence({ ...o, range: 'entire' }), at = Math.min(Math.max(0, o.at ?? 0), full - 1 / seq.fps);
	ownTemp();
	const out = resolve(o.out ?? join(projectDir, 'renders', `${fileName(seq)}-${at.toFixed(2).replace('.', '_')}s.png`));
	mkdirSync(dirname(out), { recursive: true });
	const { serveUrl } = await getBundle(true), hw = await probeHardware({ outputDir: dirname(out), skipChromeGl: true }), gl = hw.forceCpu ? 'swangle' : hw.chromeGl, browser = await openBrowser('chrome', { browserExecutable: requireRemotionBrowser(), chromiumOptions: { gl } }), media = await startMediaServer(projectDir);
	try {
		const inputProps = { project, sequenceId: seq.id, assetBase: media.url, noAudio: true, hideCaptions: o.captions !== undefined && o.captions !== 'burn' };
		const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
		await renderStill({ composition, serveUrl, frame: Math.min(composition.durationInFrames - 1, Math.round(at * seq.fps)), output: out, inputProps, imageFormat: 'png', scale: o.scale ?? 1, puppeteerInstance: browser, chromiumOptions: { gl }, logLevel: 'error' });
	} finally { try { await browser.close({ silent: true }); } finally { await media.close(); } }
	return { output: out, seconds: (performance.now() - t0) / 1000 };
}

/** A moving picture for places where no video can be put. It has at most 256 colours at a time, so those are chosen from the video itself. */
export async function exportGif(o: ExportOptions) {
	const log = o.log ?? ((s: string) => console.log(s)), t0 = performance.now(), { projectDir, seq } = openSequence(o), width = Math.min(seq.width, o.gif?.width ?? 720), pace = Math.min(seq.fps, o.gif?.fps ?? 15), tmp = ownTemp();
	const out = resolve(o.out ?? join(projectDir, 'renders', `${fileName(seq)}.gif`)), film = join(tmp, `cls-gif-${process.pid}.mp4`);
	try {
		const r = await exportSequence({ ...o, kind: 'mp4', out: film, scale: width / seq.width, crf: 12, loudness: null, captions: o.captions === 'burn' || o.captions === undefined ? 'burn' : 'none' });
		log('writing the GIF…');
		mkdirSync(dirname(out), { recursive: true });
		await ffmpegJob(['-i', film, '-an', '-filter_complex', `[0:v]fps=${pace},split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, '-loop', '0', out]);
		return { ...r, output: out, seconds: (performance.now() - t0) / 1000 };
	} finally { rmSync(film, { force: true }); rmSync(`${film}.report.json`, { force: true }); }
}

export async function exportSequence(o: ExportOptions) {
	const log = o.log ?? ((s: string) => console.log(s));
	const t0 = performance.now();
	const tmpDir = ownTemp();
	const { projectDir, project, seq, full, from, to } = openSequence(o), fps = seq.fps;
	const fa = Math.round(from * fps), fb = Math.round(to * fps);
	const scale = o.scale ?? 1;
	const W = Math.round((seq.width * scale) / 2) * 2, H = Math.round((seq.height * scale) / 2) * 2;
	const crf = o.crf ?? 18, preset = o.preset ?? 'veryfast';
	const captions = o.captions ?? 'burn';
	const out = resolve(o.out ?? join(projectDir, 'renders', `${fileName(seq)}-${H}p.mp4`));
	mkdirSync(dirname(out), { recursive: true });
	const cacheDir = join(projectDir, 'cache', 'seq-chunks');
	mkdirSync(cacheDir, { recursive: true });

	// Hardware probe + preflight checks (missing ffmpeg, low disk space)
	const hw = await probeHardware({ outputDir: dirname(out), skipChromeGl: true });
	if (!hw.ffmpegOk) throw new Error('FFmpeg is unavailable. Check CLS_FFMPEG, the Studio bin folder, or PATH.');
	const spanSec = to - from;
	const is4k = W * H > 1920 * 1080 * 1.25;
	const estGb = Math.max(0.25, (spanSec / 60) * (is4k ? 0.12 : 0.04) + 0.15);
	const disk = freeDiskSpaceGb(dirname(out));
	const tempDisk = freeDiskSpaceGb(tmpDir);
	if (disk.freeGb !== null && disk.freeGb < estGb) {
		throw new Error(`Not enough free disk space on ${disk.mount} (${disk.freeGb.toFixed(1)} GB free, need ~${estGb.toFixed(1)} GB). Free up space and retry.`);
	}
	if (tempDisk.freeGb !== null && tempDisk.freeGb < Math.min(1.0, estGb)) {
		throw new Error(`Not enough free disk space on temp drive ${tempDisk.mount} (${tempDisk.freeGb.toFixed(1)} GB free). Free up space and retry.`);
	}
	const lowDiskWarnings = evaluateDiskWarnings(disk, tempDisk, LOW_DISK_WARNING_GB);

	const mode = o.encoder ?? 'auto';
	const encPick = resolveEncoder(hw, mode);
	/** `browser`: the render browser's own, which is the graphics card's and needs no picture carried to it. */
	type Encoder = EncoderName | 'browser';
	let codec = o.codec ?? 'h264';
	let candidates: Encoder[] = encoderChoices(hw, mode).filter((e) => codec === 'h264' || HEVC_OF[e]);
	let activeEncoder: Encoder = encPick.encoder;
	let encoderIndex = 0;
	let glMode: 'angle' | 'swangle' = hw.forceCpu ? 'swangle' : hw.chromeGl;
	let concurrency = o.concurrency ?? concurrencyFor(hw.cores, hw.freeRamGb, hw.forceCpu, W, H);
	let fallbackNotice: string | undefined = [encPick.note, ...lowDiskWarnings].filter(Boolean).join(' ') || undefined;
	if (fallbackNotice) log(`notice: ${fallbackNotice}`);
	log(`hardware: ${encoderLabel(activeEncoder, hw.gpu)} · ${concurrency} render threads · ${glMode === 'angle' ? 'GPU GL' : 'software GL'}${hw.forceCpu ? ' (CLS_FORCE_CPU=1)' : ''}`);

	const encoderSettings = { width: W, height: H, fps, crf, preset };

	const { serveUrl, engineHash } = await getBundle(true);
	const browserExecutable = requireRemotionBrowser();
	const span = to - from;
	// The sound has nothing to do with the pictures, so it is made at the same time.
	const soundFile = `${out}.sound.m4a`;
	const sound = mixSound({ project, seq, projectDir, from, to, full, target: o.loudness === undefined ? seq.loudness : o.loudness, bitrate: o.audioBitrate ?? '192k', file: soundFile, log });
	sound.catch(() => {}); // (looked at further down; until then a failure must not end the program)
	// Pre-render cached Optical Flow clips for slow-motion video clips requesting timeInterp === 'optical_flow'.
	let renderProject = project;
	const optFlowClips = seq.videoTracks.flatMap((t) => t.clips).filter((c) => c.enabled && c.timeInterp === 'optical_flow' && c.speed < 0.99 && c.itemId);
	if (optFlowClips.length) {
		renderProject = structuredClone(project);
		const rSeq = renderProject.sequences.find((s) => s.id === seq.id)!;
		const optDir = join(projectDir, 'cache', 'optflow');
		mkdirSync(optDir, { recursive: true });
		for (const tr of rSeq.videoTracks) {
			for (const c of tr.clips) {
				if (!c.enabled || c.timeInterp !== 'optical_flow' || c.speed >= 0.99 || !c.itemId) continue;
				const it = renderProject.items.find((i) => i.id === c.itemId);
				if (!it || it.kind !== 'video' || !it.path) continue;
				const srcFile = join(projectDir, it.path);
				if (!existsSync(srcFile)) continue;
				const srcSpan = c.duration * c.speed;
				const optArgs = h264Args(activeEncoder, {
					width: it.width ?? W, height: it.height ?? H, fps, crf: 16, preset: 'veryfast',
				});
				const oKey = sha256(stableStringify({ fp: fileFingerprint(srcFile), srcIn: c.srcIn, srcSpan, speed: c.speed, reverse: !!c.reverse, fps, ffmpeg: hw.ffmpegVersion, optArgs })).slice(0, 16);
				const relOut = `cache/optflow/of-${oKey}.mp4`;
				const absOut = join(projectDir, relOut);
				if (!existsSync(absOut)) {
					log(`optical flow: ${c.name || c.id} (${(c.speed * 100).toFixed(0)}%)…`);
					const vf = [`setpts=(1/${c.speed.toFixed(5)})*PTS`, ...(c.reverse ? ['reverse'] : []), `minterpolate=fps=${seq.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`].join(',');
					try {
						ffmpeg(['-ss', c.srcIn.toFixed(4), '-t', (srcSpan + 0.1).toFixed(4), '-i', srcFile, '-an', '-vf', vf, ...optArgs, `${absOut}.part.mp4`]);
						renameSync(`${absOut}.part.mp4`, absOut);
					} catch {
						rmSync(`${absOut}.part.mp4`, { force: true });
						log(`optical flow fallback to frame blending for ${c.name || c.id}`);
						continue;
					}
				}
				const newId = `of_${oKey}`;
				if (!renderProject.items.some((i) => i.id === newId)) {
					renderProject.items.push({ ...it, id: newId, path: relOut, duration: c.duration + 0.2, fps: seq.fps, hasAudio: false });
				}
				c.itemId = newId;
				c.srcIn = 0;
				c.speed = 1;
				c.reverse = false;
				c.timeInterp = 'frame_sampling';
			}
		}
	}
	// ---------------------------------------------------------------- the plan
	interface Chunk { n: number; a: number; b: number; key: string; plain: SmartPlan | null }
	const step = CHUNK_SECONDS * fps, totalFrames = Math.max(1, fb - fa), plan: Chunk[] = [];
	for (let a = fa; a < fb; a += step) {
		const b = Math.min(fb, a + step), ta = a / fps - 2, tb = b / fps + 2; // a margin for transitions and pre-rolls
		const touching = (c: Clip) => c.start < tb && c.start + c.duration > ta;
		const nestedIds = new Set<string>();
		const visible = seq.videoTracks.map((t) => ({ ...t, clips: t.clips.filter(touching) }));
		for (const t of visible) for (const c of t.clips) { const it = project.items.find((q) => q.id === c.itemId); if (it?.kind === 'sequence' && it.sequenceId) nestedIds.add(it.sequenceId); }
		const usedItems = project.items.filter((it) => visible.some((t) => t.clips.some((c) => c.itemId === it.id)));
		const key = sha256(stableStringify({
			engineHash, v: 7, W, H, fps, a, b, look: seq.look, captions: captions === 'burn' ? seq.captionTracks.map((ct) => ({ ...ct, segments: ct.segments.filter((g) => g.start < tb && g.end > ta) })) : null,
			tracks: visible.map((t) => ({ hidden: t.hidden, clips: t.clips })), nested: project.sequences.filter((s) => nestedIds.has(s.id)),
			items: usedItems.map((it) => ({ ...it, fp: it.path ? fileFingerprint(join(projectDir, it.path)) : null })),
		})).slice(0, 24);
		plan.push({ n: plan.length, a, b, key, plain: smartRenderPlan(renderProject, seq, projectDir, a / fps, b / fps, captions === 'burn', W, H) });
	}

	// ---------------------------------------------------------------- progress
	const going = new Map<number, number>(); // frames of the chunks in work
	let finished = 0, rendered = 0, lastSaid = 0;
	const say = (now = false) => {
		const t = performance.now();
		if (!now && t - lastSaid < 700) return;
		lastSaid = t;
		log(`progress: ${Math.min(totalFrames, finished + [...going.values()].reduce((x, y) => x + y, 0))}/${totalFrames}`);
	};
	const count = (c: Chunk, frames: number) => { going.set(c.n, frames); say(); };

	// ---------------------------------------------------------------- the ways
	const baseProps = { project: renderProject, sequenceId: seq.id, noAudio: true, hideCaptions: captions !== 'burn' };
	const encArgs = () => (codec === 'hevc' ? hevcArgs : h264Args)(activeEncoder as EncoderName, encoderSettings), ffmpegEncoder = encPick.encoder;
	/** The same quality in the terms of the browser's encoder, and the same limit for the data rate as ffmpeg's. */
	const wishNow = () => (codec === 'hevc' ? { q: Math.max(10, Math.min(42, crf)), most: Math.max(1, h264Bitrate(encoderSettings) * 0.6) } : { q: Math.max(8, Math.min(40, crf - 3)), most: h264Bitrate(encoderSettings) });

	let fastOff = (o.way ?? (process.env.CLS_EXPORT_WAY === 'shots' ? 'shots' : 'fast')) === 'shots' || !hasFastPage(serveUrl);
	/** The strong graphics card first; if it does not get a picture out, the other one of a laptop may. */
	let gpu: 'strong' | 'weak' | undefined;
	const openSession = async (start: number) => { try { return await openWith(start); } catch (e) { if (gpu === 'weak' || hw.forceCpu) throw e; gpu = 'weak'; log(`trying the other graphics card (${e instanceof Error ? e.message.slice(0, 120) : e})`); return openWith(start); } };
	const openWith = (start: number) => openFast({ start, gpu, codec, bundle: serveUrl, browser: browserExecutable, projectDir, props: baseProps, width: seq.width, height: seq.height, fps, frames: Math.max(1, Math.round(full * fps)), outWidth: W, outHeight: H, software: hw.forceCpu, noFilm: hw.forceCpu || mode === 'cpu' || !!process.env.CLS_H264_ENCODER?.trim() });
	async function filmChunk(c: Chunk, session: FastSession, part: string) {
		const raw = `${part}.raw.mp4`;
		try {
			await session.film(c.a, c.b, wishNow(), raw, (n) => count(c, n));
			await ffmpegJob(['-i', raw, '-c', 'copy', ...filmArgsOf(codec), part]); // (only to label the colours as they are)
		} catch (e) { throw /encoder failed/.test((e as Error).message) ? new H264EncodingError(e) : e; } finally { rmSync(raw, { force: true }); }
	}
	async function fastChunk(c: Chunk, session: FastSession, part: string) {
		const size = ['-f', 'rawvideo', '-pix_fmt', 'nv12', '-s', `${session.stride}x${H}`, '-framerate', String(fps), '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-i', 'pipe:0'];
		let drawing: Error | null = null;
		try {
			await ffmpegJob([...size, ...(session.stride === W ? [] : ['-vf', `crop=${W}:${H}:0:0`]), ...encArgs(), ...mp4ArgsOf(codec), '-frames:v', String(c.b - c.a), part], async (input) => {
				let ended = false, go = () => {}; input.once('close', () => { ended = true; go(); }); input.on('drain', () => go());
				try {
					await session.render(c.a, c.b, async (parts, index) => {
						// (In one go: a picture arrives in some fifty pieces, and each write of its own costs as much as a whole one.)
						input.cork(); let room = true;
						for (const p of parts) room = input.write(p);
						input.uncork();
						if (ended || input.destroyed) throw new H264EncodingError('the encoder stopped early');
						if (!room) await new Promise<void>((done) => { go = done; });
						count(c, index + 1);
					});
				} catch (e) { if (!(e instanceof H264EncodingError)) drawing = e as Error; throw e; }
			});
		} catch (e) { throw drawing ?? new H264EncodingError(e); }
	}

	/** Remotion's browser, opened when the first chunk needs it. */
	let shots: { browser: Awaited<ReturnType<typeof openBrowser>>; composition: Awaited<ReturnType<typeof selectComposition>>; media: Awaited<ReturnType<typeof startMediaServer>>; props: Record<string, unknown> } | null = null;
	const launchBrowser = async (gl: 'angle' | 'swangle') => openBrowser('chrome', { browserExecutable, chromiumOptions: { gl } });
	const openShots = async () => {
		if (shots) return shots;
		let browser: Awaited<ReturnType<typeof openBrowser>>;
		try {
			browser = await launchBrowser(glMode);
		} catch (e) {
			if (glMode !== 'angle') throw e;
			glMode = 'swangle';
			fallbackNotice = `Chrome GPU GL failed (${e instanceof Error ? e.message.slice(0, 80) : e}); switched to software GL.`;
			log(`notice: ${fallbackNotice}`);
			browser = await launchBrowser('swangle');
		}
		const media = await startMediaServer(projectDir), props = { ...baseProps, assetBase: media.url };
		const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps: props, puppeteerInstance: browser, logLevel: 'error' });
		return (shots = { browser, composition, media, props });
	};
	const closeShots = async () => { const s = shots; shots = null; if (s) { try { await s.browser.close({ silent: true }); } catch { /* gone already */ } await s.media.close(); } };
	let retriedSoftwareGl = false, shooting: Promise<unknown> = Promise.resolve(); // (it uses all cores by itself: one chunk at a time)
	const shotChunk = (c: Chunk, part: string): Promise<void> => {
		const mine = shooting.then(async () => {
			for (;;) {
				try {
					const { browser, composition, props } = await openShots();
					await renderH264(part, encArgs(), W, H, {
						composition, serveUrl, inputProps: props, muted: true, scale, frameRange: [c.a, c.b - 1],
						concurrency, offthreadVideoThreads: Math.max(2, concurrency), jpegQuality: 96,
						// Decoded 4K frames are 25 MB each: without a limit the cache takes half of the free memory and the PC starts swapping.
						offthreadVideoCacheSizeInBytes: Math.round(Math.min(1.5, Math.max(0.25, hw.freeRamGb * 0.15)) * 1024 ** 3),
						chromiumOptions: { gl: glMode }, puppeteerInstance: browser, logLevel: 'error',
						onFrameUpdate: (n) => count(c, n),
					});
					return;
				} catch (err) {
					if (err instanceof H264EncodingError || retriedSoftwareGl || (glMode === 'swangle' && concurrency <= 2)) throw err;
					retriedSoftwareGl = true;
					glMode = 'swangle';
					concurrency = Math.min(2, concurrency);
					fallbackNotice = `Frame rendering failed (${err instanceof Error ? err.message.slice(0, 120) : String(err)}). Retrying with software GL and ${concurrency} threads.`;
					log(`notice: ${fallbackNotice}`);
					await closeShots();
				}
			}
		});
		shooting = mine.catch(() => {});
		return mine;
	};

	async function plainChunk(c: Chunk, smart: SmartPlan, part: string) {
		const capPngs: string[] = [];
		try {
			if (smart.captions.length) {
				const { browser, composition, props } = await openShots();
				for (let ci = 0; ci < smart.captions.length; ci++) {
					const png = `${part}.cap${ci}.png`;
					await renderStill({
						composition, serveUrl, frame: Math.round(smart.captions[ci].midGlobal * fps),
						output: png, inputProps: { ...props, captionsOnly: true }, imageFormat: 'png', scale,
						puppeteerInstance: browser, chromiumOptions: { gl: glMode }, logLevel: 'error',
					});
					capPngs.push(png);
				}
			}
			const preSeek = Math.max(0, smart.srcStart - 2);
			const fineSeek = Math.max(0, smart.srcStart - preSeek);
			const trimPrefix = fineSeek > 0.0005 ? `trim=start=${fineSeek.toFixed(4)},setpts=PTS-STARTPTS,` : 'setpts=PTS-STARTPTS,';
			const colour = toBt709({ matrix: sourceMatrix(smart.srcFile) }, smart.exactSize ? 'neighbor' : 'lanczos');
			const baseVf = smart.exactSize
				? `${trimPrefix}scale=${W}:${H}:${colour},fps=${fps},setsar=1,format=yuv420p`
				: smart.fit === 'fill'
					? `${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=increase:${colour},crop=${W}:${H},fps=${fps},setsar=1,format=yuv420p`
					: `${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=decrease:${colour},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},setsar=1,format=yuv420p`;
			const ffArgs: string[] = [
				...(preSeek > 0 ? ['-ss', preSeek.toFixed(4)] : []),
				'-i', smart.srcFile,
				...capPngs.flatMap((p) => ['-i', p]),
			];
			if (capPngs.length) {
				const fParts: string[] = [`[0:v]${baseVf}[v0]`];
				for (let ci = 0; ci < capPngs.length; ci++) {
					const sL = smart.captions[ci].startLocal.toFixed(4);
					const eL = smart.captions[ci].endLocal.toFixed(4);
					fParts.push(`[v${ci}][${ci + 1}:v]overlay=0:0:enable='between(t,${sL},${eL})'[v${ci + 1}]`);
				}
				ffArgs.push('-filter_complex', fParts.join(';'), '-map', `[v${capPngs.length}]`);
			} else {
				ffArgs.push('-vf', baseVf, '-map', '0:v');
			}
			await ffmpegJob([...ffArgs, '-an', ...encArgs(), ...mp4ArgsOf(codec), '-r', String(fps), '-frames:v', String(c.b - c.a), part]);
		} finally {
			for (const p of capPngs) rmSync(p, { force: true });
		}
	}

	// ---------------------------------------------------------------- the work
	const files: string[] = new Array(plan.length);
	const made = { cached: 0, film: 0, fast: 0, plain: 0, shots: 0 };
	const sessions: FastSession[] = [];
	/** Everything with one encoder. A failure of the encoder itself ends it; the caller starts over with the next one. */
	async function makeAll() {
		const film = activeEncoder === 'browser';
		// (Pieces are only put together with pieces of the same encoder and settings.)
		const encTag = `${activeEncoder}-${sha256(stableStringify(film ? { wish: wishNow(), ...(codec === 'hevc' ? { codec } : {}), gpu: hw.gpu?.name, driver: hw.gpu?.driver, browser: statSync(browserExecutable).mtimeMs } : { encArgs: encArgs(), version: hw.ffmpegVersion, path: ffmpegPath() })).slice(0, 12)}`;
		finished = rendered = 0; going.clear(); made.cached = made.film = made.plain = made.fast = made.shots = 0;
		const drawn: Chunk[] = [], plain: Chunk[] = [], late: Chunk[] = [];
		let stop: unknown = null;
		for (const c of plan) {
			const file = files[c.n] = join(cacheDir, `${c.key}-${W}x${H}-${encTag}.mp4`);
			if (o.useCache !== false && existsSync(file)) {
				try { const now = new Date(); utimesSync(file, now, now); } catch { /* ignore atime/mtime update failure */ }
				finished += c.b - c.a; made.cached++;
				log(`chunk ${c.n + 1}/${plan.length} cached`);
			} else (!film && c.plain && (fastOff || !c.plain.captions.length) ? plain : drawn).push(c); // (captions alone are quicker drawn than photographed one by one)
		}
		say(true);
		const make = async (c: Chunk, how: 'film' | 'fast' | 'plain' | 'shots', job: (part: string) => Promise<void>) => {
			const t = performance.now(), part = `${files[c.n]}.part.mp4`, frames = c.b - c.a;
			try { await job(part); renameSync(part, files[c.n]); } finally { rmSync(part, { force: true }); going.delete(c.n); }
			finished += frames; rendered += frames; made[how]++; say(true);
			log(`chunk ${c.n + 1}/${plan.length} ${how === 'plain' ? 'smart-rendered' : 'rendered'} (${(frames / ((performance.now() - t) / 1000)).toFixed(1)} fps, ${film ? ffmpegEncoder : activeEncoder}${how === 'shots' ? ', screenshots' : film ? ' in the browser' : ''})`);
		};
		const plainLane = async () => {
			for (let c = plain.shift(); c && !stop; c = plain.shift()) {
				const chunk = c;
				try { await make(chunk, 'plain', (part) => plainChunk(chunk, chunk.plain!, part)); } catch (e) {
					log(`chunk ${chunk.n + 1}/${plan.length} smart-render fallback (${e instanceof Error ? e.message.slice(0, 80) : e})`);
					late.push(chunk);
				}
			}
		};
		// Each lane has a stretch of its own, because reading a recording on is cheap and jumping around in it is not. Who is done takes half of what the slowest has left.
		const lanes = Math.max(1, Math.min(o.lanes ?? fastLanes(hw, W, H), drawn.length)), share = Array.from({ length: lanes }, (_, k) => drawn.slice(Math.round((drawn.length * k) / lanes), Math.round((drawn.length * (k + 1)) / lanes)));
		const nextFor = (k: number) => {
			if (!share[k].length) { const most = share.reduce((x, y) => (y.length > x.length ? y : x)); share[k] = most.splice(Math.floor(most.length / 2)); }
			return share[k].shift() ?? late.shift();
		};
		const drawnLane = async (k: number) => {
			const first = k === 0, plainDone = first ? lanePlain : Promise.resolve(); // (the first lane also takes what the plain one could not do)
			let session: FastSession | null = null, fresh = true;
			for (;;) {
				const c = nextFor(k);
				if (!c) { if (!first) break; await plainDone; if (!late.length) break; continue; }
				if (stop) break;
				if (!fastOff) {
					try {
						if (!session) { session = spareSession ?? await openSession(c.a); spareSession = null; sessions.push(session); fresh = true; }
						const s = session;
						await make(c, film ? 'film' : 'fast', (part) => (film ? filmChunk : fastChunk)(c, s, part));
						fresh = false;
						continue;
					} catch (e) {
						if (e instanceof H264EncodingError) throw e;
						log(`chunk ${c.n + 1}/${plan.length} fast way failed (${e instanceof Error ? e.message.slice(0, 160) : e})`);
						if (session) { const s = session; sessions.splice(sessions.indexOf(s), 1); session = null; await s.close(); }
						// Once is an accident, a new browser may do. Twice in a row, or not even opening, is this computer.
						if (!fresh) { share[k].unshift(c); continue; }
						fastOff = true;
						if (film) throw new H264EncodingError(e); // (a screenshot cannot go in between: all pieces have to come from one encoder)
					}
				}
				await make(c, 'shots', (part) => shotChunk(c, part));
			}
		};
		const lanePlain = plainLane();
		const all = await Promise.allSettled([lanePlain, ...Array.from({ length: lanes }, (_, k) => drawnLane(k).catch((e) => { stop ??= e; throw e; }))]);
		await Promise.all(sessions.splice(0).map((s) => s.close()));
		const failed = all.find((r) => r.status === 'rejected');
		if (failed) throw (failed as PromiseRejectedResult).reason;
	}
	/** Opened first of all, to see what this computer can do. */
	let spareSession: FastSession | null = null;
	/** Nothing here makes HEVC: then all of it in H.264, because pieces of two kinds cannot be put together. */
	const toH264 = async () => {
		codec = 'h264'; candidates = encoderChoices(hw, mode); encoderIndex = 0; activeEncoder = candidates[0];
		fallbackNotice = [fallbackNotice, 'This PC cannot make the smaller kind of video (HEVC), so it is H.264: as good, but larger.'].filter(Boolean).join(' '); log(`notice: ${fallbackNotice}`);
		await spareSession?.close(); spareSession = null;
		if (!fastOff) try { spareSession = await openSession(fa); if (spareSession.canFilm) { candidates.unshift('browser'); activeEncoder = 'browser'; } } catch { fastOff = true; }
	};
	try {
		if (!fastOff) {
			try { spareSession = await openSession(fa); } catch (e) { fastOff = true; log(`fast way not possible here (${e instanceof Error ? e.message.slice(0, 160) : e})`); }
			if (spareSession?.canFilm) { candidates.unshift('browser'); activeEncoder = 'browser'; }
		}
		if (codec === 'hevc' && (fastOff || !candidates.length)) await toH264();
		for (;;) {
			try { await makeAll(); break; } catch (err) {
				const next = err instanceof H264EncodingError ? candidates[++encoderIndex] : undefined;
				if (codec === 'hevc' && err instanceof H264EncodingError && (!next || fastOff)) { log(`HEVC failed (${(err as Error).message.slice(0, 160)})`); await toH264(); continue; }
				if (!next) throw err;
				if (activeEncoder === 'browser') log(`encoding in the browser failed (${(err as Error).message.slice(0, 160)}), going on with ${next}`); // (nobody has to know: the result is the same)
				else { fallbackNotice = `${activeEncoder} failed (${(err as Error).message.slice(0, 120)}). Retrying the export with ${next}.`; log(`notice: ${fallbackNotice}`); }
				activeEncoder = next;
			}
		}
	} finally {
		await (spareSession as FastSession | null)?.close();
		await closeShots();
	}

	// ---------------------------------------------------------------- picture and sound together
	const list = `${out}.concat.txt`;
	let audioClips = 0;
	try {
		log('mixing audio…');
		const { clips, before, gain } = await sound;
		audioClips = clips;
		if (clips && before !== null) log(gain === null ? 'loudness: could not measure, left as is' : `loudness ${before.toFixed(1)} LUFS → ${(before + gain).toFixed(1).replace(/\.0$/, '')} LUFS`);
		writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
		const chapters = chaptersOf(seq, from, to), named = chapters.length > 1;
		if (named) writeFileSync(`${out}.chapters.txt`, chapterFile(chapters, span));
		await ffmpegJob(['-f', 'concat', '-safe', '0', '-i', list, '-i', soundFile, ...(named ? ['-f', 'ffmetadata', '-i', `${out}.chapters.txt`, '-map_chapters', '2'] : []), '-map', '0:v', '-map', '1:a', '-c', 'copy', ...(codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-t', span.toFixed(3), '-movflags', '+faststart', out]);
	} finally {
		rmSync(list, { force: true });
		rmSync(`${out}.chapters.txt`, { force: true });
		rmSync(soundFile, { force: true });
	}

	if (captions === 'srt') {
		const segs = seq.captionTracks.filter((c) => c.enabled).flatMap((c) => c.segments).filter((g) => g.end > from && g.start < to).sort((a, b) => a.start - b.start);
		writeFileSync(out.replace(/\.mp4$/, '.srt'), segs.map((g, i) => `${i + 1}\n${fmtSrt(Math.max(0, g.start - from))} --> ${fmtSrt(g.end - from)}\n${g.text}\n`).join('\n'));
	}
	try {
		pruneChunkCache(cacheDir);
	} catch {
		// Cache eviction is best-effort after export finishes.
	}
	const report = {
		output: out, codec, width: W, height: H, from, to, frames: fb - fa, renderedFrames: rendered, chunks: plan.length, made,
		audioClips, seconds: (performance.now() - t0) / 1000,
		encoder: activeEncoder === 'browser' ? ffmpegEncoder : activeEncoder, hardware: activeEncoder === 'browser' || isHardwareEncoder(activeEncoder), gl: glMode, concurrency, forceCpu: hw.forceCpu,
		...(fallbackNotice ? { notice: fallbackNotice } : {}),
	};
	writeFileSync(`${out}.report.json`, JSON.stringify(report, null, 1));
	return report;
}
