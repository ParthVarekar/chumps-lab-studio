/**
 * Export of a v2 sequence (Premiere's Export mode, server side):
 *   video  → rendered in chunks of CHUNK frames, each cached by a hash of everything that can change it
 *   audio  → mixed by ffmpeg from the audio tracks (gain, volume keyframes, crossfades, pan, speed, audio effects)
 *   master → loudness normalised to the sequence's target (two passes, then a soft limiter), muxed
 */
import { openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { EFFECT_BY_TYPE } from '../../src/seq/defs';
import { isAnimated, valueAt } from '../../src/seq/keyframes';
import { dbToGain, transitionWindows } from '../../src/seq/render';
import { Project, sequenceDuration, type Clip, type Effect, type Sequence, type Track } from '../../src/seq/schema';
import { fileFingerprint, sha256, stableStringify } from './hash';
import { concurrencyFor, encoderLabel, findRemotionBrowser, freeDiskSpaceGb, probeHardware, resolveEncoder, type EncoderMode, type EncoderName } from './hw';
import { startMediaServer } from './media-server';
import { getBundle } from './pipeline';

const CHUNK_SECONDS = 10;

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
	useCache?: boolean;
	log?: (s: string) => void;
}

const ffmpeg = (args: string[]) => {
	const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64e6 });
	if (r.status !== 0) {
		const msg = r.error?.message || (r.stderr ?? '').trim().slice(-2000) || `exit code ${r.status}`;
		throw new Error(`ffmpeg failed: ${msg}`);
	}
	return r;
};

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
function envExpr(points: [number, number][], offset: number): string {
	if (points.every((p) => Math.abs(p[1] - points[0][1]) < 1e-4)) return points[0][1].toFixed(5);
	let expr = points[points.length - 1][1].toFixed(5);
	for (let i = points.length - 2; i >= 0; i--) {
		const [t0, g0] = points[i], [t1, g1] = points[i + 1];
		const a = (t0 + offset).toFixed(4), b = (t1 + offset).toFixed(4);
		const seg = Math.abs(t1 - t0) < 1e-6 ? g1.toFixed(5) : `${g0.toFixed(5)}+(${(g1 - g0).toFixed(5)})*(t-${a})/${(t1 - t0).toFixed(4)}`;
		expr = `if(lt(t,${b}),${seg},${expr})`;
	}
	return `if(lt(t,${(points[0][0] + offset).toFixed(4)}),${points[0][1].toFixed(5)},${expr})`;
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

export async function exportSequence(o: ExportOptions) {
	const log = o.log ?? ((s: string) => console.log(s));
	const t0 = performance.now();
	const projectDir = resolve(o.projectDir);
	const project = Project.parse(JSON.parse(readFileSync(join(projectDir, 'studio.json'), 'utf8')));
	const seq = project.sequences.find((s) => s.id === o.sequenceId) ?? project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0];
	const fps = seq.fps;
	const full = sequenceDuration(seq);
	if (full <= 0) throw new Error('the sequence is empty');
	let [from, to] = [0, full];
	if (o.range === 'inout') { from = seq.inPoint ?? 0; to = seq.outPoint ?? full; }
	else if (o.range === 'workarea' && seq.workArea) [from, to] = seq.workArea;
	else if (o.range && typeof o.range === 'object') [from, to] = [o.range.from, o.range.to];
	from = Math.max(0, from); to = Math.min(full, to);
	if (to - from < 1 / fps) throw new Error('nothing to export in that range');
	const fa = Math.round(from * fps), fb = Math.round(to * fps);
	const scale = o.scale ?? 1;
	const W = Math.round((seq.width * scale) / 2) * 2, H = Math.round((seq.height * scale) / 2) * 2;
	const crf = o.crf ?? 18, preset = o.preset ?? 'veryfast';
	const captions = o.captions ?? 'burn';
	const out = resolve(o.out ?? join(projectDir, 'renders', `${seq.name.replace(/[^\w.-]+/g, '_')}-${H}p.mp4`));
	mkdirSync(dirname(out), { recursive: true });
	const cacheDir = join(projectDir, 'cache', 'seq-chunks');
	mkdirSync(cacheDir, { recursive: true });

	// Hardware probe + preflight checks (missing ffmpeg, low disk space)
	const hw = await probeHardware({ outputDir: dirname(out), skipChromeGl: true });
	if (!hw.ffmpegOk) throw new Error('ffmpeg was not found on PATH. Install ffmpeg and try again.');
	const spanSec = to - from;
	const is4k = W * H > 1920 * 1080 * 1.25;
	const estGb = Math.max(0.25, (spanSec / 60) * (is4k ? 0.12 : 0.04) + 0.15);
	const disk = freeDiskSpaceGb(dirname(out));
	if (disk.freeGb !== null && disk.freeGb < estGb) {
		throw new Error(`Not enough free disk space on ${disk.mount} (${disk.freeGb.toFixed(1)} GB free, need ~${estGb.toFixed(1)} GB). Free up space and retry.`);
	}

	const encPick = resolveEncoder(hw, o.encoder ?? 'auto');
	let activeEncoder: EncoderName = encPick.encoder;
	let useHwEncode = encPick.hardware;
	let glMode: 'angle' | 'swangle' = hw.forceCpu ? 'swangle' : hw.chromeGl;
	let concurrency = o.concurrency ?? concurrencyFor(hw.cores, hw.freeRamGb, hw.forceCpu, W, H);
	let fallbackNotice: string | undefined = encPick.note;
	if (fallbackNotice) log(`notice: ${fallbackNotice}`);
	log(`hardware: ${encoderLabel(activeEncoder, hw.gpu)} · ${concurrency} render threads · ${glMode === 'angle' ? 'GPU GL' : 'software GL'}${hw.forceCpu ? ' (CLS_FORCE_CPU=1)' : ''}`);

	const bitrateForHw = () => {
		if (is4k) return crf <= 16 ? '48M' : crf <= 19 ? '36M' : crf <= 22 ? '26M' : '16M';
		return crf <= 16 ? '22M' : crf <= 19 ? '16M' : crf <= 22 ? '11M' : '6M';
	};

	const { serveUrl, engineHash } = await getBundle(true);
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
				const oKey = sha256(stableStringify({ fp: fileFingerprint(srcFile), srcIn: c.srcIn, srcSpan, speed: c.speed, reverse: !!c.reverse, fps: seq.fps })).slice(0, 16);
				const relOut = `cache/optflow/of-${oKey}.mp4`;
				const absOut = join(projectDir, relOut);
				if (!existsSync(absOut)) {
					log(`optical flow: ${c.name || c.id} (${(c.speed * 100).toFixed(0)}%)…`);
					const vf = [`setpts=(1/${c.speed.toFixed(5)})*PTS`, ...(c.reverse ? ['reverse'] : []), `minterpolate=fps=${seq.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`].join(',');
					try {
						ffmpeg(['-ss', c.srcIn.toFixed(4), '-t', (srcSpan + 0.1).toFixed(4), '-i', srcFile, '-an', '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', absOut]);
					} catch {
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
	const media = await startMediaServer(projectDir);
	const browserExecutable = findRemotionBrowser();
	const launchBrowser = async (gl: 'angle' | 'swangle') =>
		openBrowser('chrome', { ...(browserExecutable ? { browserExecutable } : {}), chromiumOptions: { gl } });

	let browser: Awaited<ReturnType<typeof openBrowser>>;
	try {
		browser = await launchBrowser(glMode);
	} catch (e) {
		if (glMode === 'angle') {
			glMode = 'swangle';
			fallbackNotice = `Chrome GPU GL failed (${e instanceof Error ? e.message.slice(0, 80) : e}); switched to software GL.`;
			log(`notice: ${fallbackNotice}`);
			browser = await launchBrowser('swangle');
		} else throw e;
	}
	const inputProps = { project: renderProject, sequenceId: seq.id, assetBase: media.url, noAudio: true, hideCaptions: captions !== 'burn' };
	const chunks: string[] = [];
	const step = CHUNK_SECONDS * fps;
	const nChunks = Math.ceil((fb - fa) / step);
	const totalFrames = Math.max(1, fb - fa);
	let rendered = 0;
	let completedFrames = 0;
	let retriedSafeCpu = false;
	try {
		let composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
		for (let i = 0; i < nChunks; i++) {
			const a = fa + i * step, b = Math.min(fb, a + step);
			const chunkLen = Math.max(1, b - a);
			const ta = a / fps - 2, tb = b / fps + 2; // a margin for transitions and pre-rolls
			const touching = (c: Clip) => c.start < tb && c.start + c.duration > ta;
			const nestedIds = new Set<string>();
			const visible = seq.videoTracks.map((t) => ({ ...t, clips: t.clips.filter(touching) }));
			for (const t of visible) for (const c of t.clips) { const it = project.items.find((q) => q.id === c.itemId); if (it?.kind === 'sequence' && it.sequenceId) nestedIds.add(it.sequenceId); }
			const usedItems = project.items.filter((it) => visible.some((t) => t.clips.some((c) => c.itemId === it.id)));
			const key = sha256(stableStringify({
				engineHash, v: 2, W, H, fps, a, b, look: seq.look, captions: captions === 'burn' ? seq.captionTracks.map((ct) => ({ ...ct, segments: ct.segments.filter((g) => g.start < tb && g.end > ta) })) : null,
				tracks: visible.map((t) => ({ hidden: t.hidden, clips: t.clips })), nested: project.sequences.filter((s) => nestedIds.has(s.id)),
				items: usedItems.map((it) => ({ ...it, fp: it.path ? fileFingerprint(join(projectDir, it.path)) : null })),
			})).slice(0, 24);
			const renderChunk = async () => {
				const encTag = useHwEncode ? `${activeEncoder}-${bitrateForHw()}` : `x264-crf${crf}-${preset}`;
				const file = join(cacheDir, `${key}-${W}x${H}-${encTag}.mp4`);
				if (o.useCache !== false && existsSync(file)) {
					chunks.push(file);
					completedFrames += chunkLen;
					log(`progress: ${completedFrames}/${totalFrames}`);
					log(`chunk ${i + 1}/${nChunks} cached`);
					return;
				}
				const tr = performance.now();
				const smart = smartRenderPlan(renderProject, seq, projectDir, a / fps, b / fps, captions === 'burn', W, H);
				if (smart) {
					const capPngs: string[] = [];
					try {
						const capProps = { ...inputProps, captionsOnly: true };
						for (let ci = 0; ci < smart.captions.length; ci++) {
							const png = `${file}.cap${ci}.png`;
							await renderStill({
								composition, serveUrl, frame: Math.round(smart.captions[ci].midGlobal * fps),
								output: png, inputProps: capProps, imageFormat: 'png', scale,
								puppeteerInstance: browser, chromiumOptions: { gl: glMode }, logLevel: 'error',
							});
							capPngs.push(png);
						}
						const preSeek = Math.max(0, smart.srcStart - 2);
						const fineSeek = Math.max(0, smart.srcStart - preSeek);
						const trimPrefix = fineSeek > 0.0005 ? `trim=start=${fineSeek.toFixed(4)},setpts=PTS-STARTPTS,` : 'setpts=PTS-STARTPTS,';
						const baseVf = smart.exactSize
							? `${trimPrefix}scale=${W}:${H}:out_range=pc,fps=${fps},setsar=1,format=yuv420p`
							: smart.fit === 'fill'
								? `${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos:out_range=pc,crop=${W}:${H},fps=${fps},setsar=1,format=yuv420p`
								: `${trimPrefix}scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos:out_range=pc,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},setsar=1,format=yuv420p`;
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
						const encArgs = useHwEncode && activeEncoder === 'h264_nvenc'
							? ['-c:v', 'h264_nvenc', '-profile:v', 'main', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crf), '-b:v', bitrateForHw(), '-maxrate', bitrateForHw()]
							: useHwEncode && activeEncoder === 'h264_qsv'
								? ['-c:v', 'h264_qsv', '-profile:v', 'main', '-global_quality', String(crf)]
								: useHwEncode && activeEncoder === 'h264_amf'
									? ['-c:v', 'h264_amf', '-profile:v', 'main', '-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf)]
									: ['-c:v', 'libx264', '-profile:v', 'main', '-preset', preset, '-crf', String(crf)];
						// Match Remotion chunks' exact profile/color_range/timescale so -c copy concat never flips pix_fmt mid-stream.
						ffArgs.push('-an', ...encArgs, '-pix_fmt', 'yuv420p', '-color_range', 'pc', '-bsf:v', 'h264_metadata=video_full_range_flag=1', '-r', String(fps), '-frames:v', String(chunkLen), '-video_track_timescale', '90000', `${file}.part.mp4`);
						ffmpeg(ffArgs);
						renameSync(`${file}.part.mp4`, file);
						chunks.push(file);
						rendered += chunkLen;
						completedFrames += chunkLen;
						log(`progress: ${completedFrames}/${totalFrames}`);
						log(`chunk ${i + 1}/${nChunks} smart-rendered (${(chunkLen / ((performance.now() - tr) / 1000)).toFixed(1)} fps, ${useHwEncode ? activeEncoder : 'libx264'})`);
						return;
					} catch (smartErr) {
						log(`chunk ${i + 1}/${nChunks} smart-render fallback (${smartErr instanceof Error ? smartErr.message.slice(0, 80) : smartErr})`);
						rmSync(`${file}.part.mp4`, { force: true });
					} finally {
						for (const p of capPngs) rmSync(p, { force: true });
					}
				}
				let lastEmit = 0;
				await renderMedia({
					composition, serveUrl, codec: 'h264', outputLocation: `${file}.part.mp4`, inputProps, muted: true, scale, frameRange: [a, b - 1],
					concurrency, offthreadVideoThreads: Math.max(2, concurrency), imageFormat: 'jpeg', jpegQuality: 92, pixelFormat: 'yuv420p',
					hardwareAcceleration: useHwEncode ? 'required' : 'disable',
					...(useHwEncode ? { videoBitrate: bitrateForHw() } : { crf, x264Preset: preset }),
					chromiumOptions: { gl: glMode }, puppeteerInstance: browser, logLevel: 'error',
					onProgress: ({ progress }) => {
						const now = performance.now();
						if (now - lastEmit < 1200 && progress < 0.99) return;
						lastEmit = now;
						const done = Math.min(totalFrames, completedFrames + Math.round(progress * chunkLen));
						log(`progress: ${done}/${totalFrames}`);
					},
				});
				renameSync(`${file}.part.mp4`, file);
				chunks.push(file);
				rendered += chunkLen;
				completedFrames += chunkLen;
				log(`progress: ${completedFrames}/${totalFrames}`);
				log(`chunk ${i + 1}/${nChunks} rendered (${(chunkLen / ((performance.now() - tr) / 1000)).toFixed(1)} fps, ${useHwEncode ? activeEncoder : 'libx264'})`);
			};
			try {
				await renderChunk();
			} catch (err) {
				const canFallback = !retriedSafeCpu && (useHwEncode || glMode !== 'swangle' || concurrency > 2);
				if (!canFallback) throw err;
				retriedSafeCpu = true;
				const reason = err instanceof Error ? err.message.slice(0, 120) : String(err);
				useHwEncode = false;
				activeEncoder = 'libx264';
				glMode = 'swangle';
				concurrency = Math.min(2, concurrency);
				fallbackNotice = `Hardware render failed (${reason}). Retried on safe CPU path (x264, software GL, ${concurrency} threads).`;
				log(`notice: ${fallbackNotice}`);
				try { await browser.close({ silent: true }); } catch { /* ignore */ }
				browser = await launchBrowser('swangle');
				composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
				await renderChunk();
			}
		}
	} finally {
		await browser.close({ silent: true });
		await media.close();
	}

	// video: join the chunks without re-encoding
	const list = `${out}.concat.txt`;
	writeFileSync(list, chunks.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
	const silent = `${out}.video.mp4`;
	ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
	rmSync(list);

	// audio: mix the whole sequence, take the exported range, normalise loudness (via -filter_complex_script to avoid Windows 32 KB CLI limits)
	log('mixing audio…');
	const { inputs, graph, count } = audioGraph(project, seq, projectDir, full);
	const span = to - from;
	const ranged = [...graph, `[mix]atrim=${from.toFixed(4)}:${to.toFixed(4)},asetpts=PTS-STARTPTS[r]`];
	const target = o.loudness === undefined ? seq.loudness : o.loudness;
	let master = '[r]anull[a]';
	const filterScript = `${out}.audio.filter.txt`;
	try {
		if (target !== null && count) {
			writeFileSync(filterScript, [...ranged, `[r]loudnorm=I=${target}:TP=-1.5:LRA=11:print_format=json[a]`].join(';\n'));
			const m = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...inputs, '-filter_complex_script', filterScript, '-map', '[a]', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64e6 });
			const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(m.stderr ?? '')?.[0];
			const gain = json ? target - Number(JSON.parse(json).input_i) : NaN;
			if (Number.isFinite(gain)) master = `[r]volume=${gain.toFixed(2)}dB,alimiter=limit=0.7:attack=5:release=60:level=false[a]`;
			log(json ? `loudness ${Number(JSON.parse(json).input_i).toFixed(1)} LUFS → ${target} LUFS` : 'loudness: could not measure, left as is');
		}
		writeFileSync(filterScript, [...ranged.map((g) => g.replace(/\[(\d+):a\]/g, (_, n) => `[${Number(n) + 1}:a]`)), master].join(';\n'));
		ffmpeg([
			'-i', silent, ...inputs,
			'-filter_complex_script', filterScript,
			'-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', o.audioBitrate ?? '192k', '-t', span.toFixed(3), '-movflags', '+faststart', out,
		]);
	} finally {
		rmSync(filterScript, { force: true });
		rmSync(silent, { force: true });
	}

	if (captions === 'srt') {
		const segs = seq.captionTracks.filter((c) => c.enabled).flatMap((c) => c.segments).filter((g) => g.end > from && g.start < to).sort((a, b) => a.start - b.start);
		writeFileSync(out.replace(/\.mp4$/, '.srt'), segs.map((g, i) => `${i + 1}\n${fmtSrt(Math.max(0, g.start - from))} --> ${fmtSrt(g.end - from)}\n${g.text}\n`).join('\n'));
	}
	const report = {
		output: out, width: W, height: H, from, to, frames: fb - fa, renderedFrames: rendered, chunks: nChunks,
		audioClips: count, seconds: (performance.now() - t0) / 1000,
		encoder: activeEncoder, hardware: useHwEncode, gl: glMode, concurrency, forceCpu: hw.forceCpu,
		...(fallbackNotice ? { notice: fallbackNotice } : {}),
	};
	writeFileSync(`${out}.report.json`, JSON.stringify(report, null, 1));
	return report;
}
