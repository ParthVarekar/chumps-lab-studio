/**
 * Project media and project creation (the Premiere-style "Project panel" and "New Project" dialog, server side).
 *
 * A project is a folder under the studio's projects folder; its media lives in `<project>/media/`. Files arrive by upload
 * (streamed to disk, never held in memory), are probed with ffprobe, and get a poster thumbnail from ffmpeg. Only known
 * media extensions are accepted and names are sanitised, so a page can never write outside the project's media folder.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { Edd, EDD_VERSION } from '@cls/engine/src/edd/schema';
import { ffmpegPath, ffprobePath, h264Args, h264Encoders, probeFfmpeg, softwareEncoders, type EncoderName } from '@cls/engine/scripts/lib/ffmpeg';
import { freeDiskSpaceGb, isForceCpu } from '@cls/engine/scripts/lib/hw';
import { run } from './run';

export type MediaKind = 'video' | 'image' | 'audio';
export interface MediaItem {
	name: string;
	path: string; // project-relative, e.g. media/clip.mp4 (or media/_proxies/... for ProRes/VFR)
	kind: MediaKind;
	size: number;
	duration: number | null;
	width: number | null;
	height: number | null;
	fps: number | null;
	hasAudio: boolean;
	thumb: string | null; // project-relative poster, or null
	modified: number;
	vCodec?: string | null;
	aCodec?: string | null;
	pixFmt?: string | null;
	/** where the time of the file begins (s); seldom exactly 0 */
	startTime?: number;
	isVfr?: boolean;
	targetFps?: number | null;
	vfrTier?: 'none' | 'tier1' | 'tier2';
}

const EXT: Record<MediaKind, string[]> = {
	video: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
	image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif'],
	audio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'],
};
export const kindOf = (file: string): MediaKind | null => {
	const e = path.extname(file).toLowerCase();
	return (Object.keys(EXT) as MediaKind[]).find((k) => EXT[k].includes(e)) ?? null;
};
export const ACCEPT = Object.values(EXT).flat();

/** Top-level files of media/ only: the library folders (sfx, icons, memes) and the thumbnail cache are not "your media". */
const THUMBS = '_thumbs';
const PROXIES = '_proxies';
const WEB_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const WEB_VIDEO_EXTS = new Set(['.mp4', '.webm', '.m4v']);
const WEB_PIX_FMTS = new Set(['yuv420p', 'yuvj420p']);

export const sanitizeName = (raw: string): string => {
	const base = path.basename(String(raw)).normalize('NFKC').replace(/[^\p{L}\p{N}._ ()-]+/gu, '_').replace(/^\.+/, '').trim().slice(0, 120);
	return base || 'media';
};

type Probed = Omit<MediaItem, 'name' | 'path' | 'thumb' | 'modified' | 'size'>;
const probeCache = new Map<string, Probed>();
/** Looking into a file means asking ffprobe, once or up to four times. The questions are written once and asked in two ways:
 *  `probe` waits for the answers, `probeFile` lets the editor go on meanwhile. */
type Looking<T> = Generator<{ args: string[]; timeout?: number }, T, string>;

const STANDARD_FPS = [24, 25, 30, 48, 50, 60];
function snapNominalFps(raw: number): number {
	const clamped = Math.max(24, Math.min(60, raw));
	for (const s of STANDARD_FPS) {
		if (Math.abs(clamped - s) / s <= 0.04) return s;
	}
	return Math.round(clamped);
}

function parseFrac(raw?: string): number | null {
	if (!raw) return null;
	const [a, b] = raw.split('/').map(Number);
	return Number.isFinite(a) && Number.isFinite(b) && b > 0 && a > 0 ? a / b : null;
}

function median(vals: number[]): number {
	const s = [...vals].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Tier 2 VFR check: inspect packet presentation timestamps across sampled windows (sorting within each window to
 * ignore B-frame decode reordering) and detect variable delta spread or pause gaps.
 */
function* inspectTimestampsVfr(file: string, duration: number | null, fallbackFps: number | null): Looking<{ isVfr: boolean; nominalFps: number | null }> {
	const windows: string[] = [];
	if (!duration || !Number.isFinite(duration) || duration <= 20) {
		windows.push('0%+#240');
	} else {
		const mid = Math.max(5, Math.floor(duration * 0.45));
		const tail = Math.max(mid + 5, Math.floor(duration - Math.min(8, duration * 0.15)));
		windows.push('0%+#160', `${mid}%+#160`, `${tail}%+#160`);
	}

	const deltas: number[] = [];
	let maxRatio = 1;
	for (const interval of windows) {
		const out = yield { args: ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', interval, '-show_entries', 'packet=pts_time,dts_time', '-of', 'csv=p=0', file], timeout: 15000 };
		if (!out) continue;
		const pts: number[] = [];
		for (const line of out.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			const parts = trimmed.split(',');
			const t = Number(parts[0] && parts[0] !== 'N/A' ? parts[0] : parts[1]);
			if (Number.isFinite(t)) pts.push(t);
		}
		if (pts.length < 4) continue;
		pts.sort((a, b) => a - b);
		const winDeltas: number[] = [];
		for (let i = 1; i < pts.length; i++) {
			const dt = pts[i] - pts[i - 1];
			if (dt > 1e-4) winDeltas.push(dt);
		}
		if (winDeltas.length < 3) continue;
		const wMed = median(winDeltas);
		for (const dt of winDeltas) {
			deltas.push(dt);
			if (wMed > 0) maxRatio = Math.max(maxRatio, dt / wMed);
		}
	}

	if (deltas.length < 6) {
		const headerNominal = fallbackFps && Number.isFinite(fallbackFps) ? snapNominalFps(fallbackFps) : null;
		return { isVfr: false, nominalFps: headerNominal };
	}

	const med = median(deltas);
	const tol = Math.max(0.0035, 0.16 * med); // ignore +/-1ms container tick quantization (e.g. 33/34ms @ 1kHz timebase)
	let deviating = 0;
	let hasPauseGap = false;
	let sq = 0;
	for (const dt of deltas) {
		const diff = Math.abs(dt - med);
		if (diff > tol) deviating++;
		if (dt > Math.max(0.11, 2.4 * med)) hasPauseGap = true;
		sq += (dt - med) * (dt - med);
	}
	const frac = deviating / deltas.length;
	const cv = med > 0 ? Math.sqrt(sq / deltas.length) / med : 0;
	const isVfr = hasPauseGap || frac > 0.06 || cv > 0.12 || maxRatio > 2.4;
	const nominalFps = med > 0 ? snapNominalFps(1 / med) : (fallbackFps ? snapNominalFps(fallbackFps) : 30);
	return { isVfr, nominalFps };
}

let cachedProxyEncoder: EncoderName | null = null;

/**
 * LGPL-first H.264 proxy encoder ladder (GPU -> Media Foundation -> OpenH264, with libx264 strictly last
 * and only when the active FFmpeg build actually advertises `--enable-gpl`).
 */
export function selectProxyEncoderLadder(
	probed: Pick<ReturnType<typeof probeFfmpeg>, 'gpl' | 'encoders'>,
	forceCpu = isForceCpu(),
): EncoderName[] {
	const available = forceCpu ? softwareEncoders : h264Encoders;
	const working = available.filter((enc) => probed.encoders.includes(enc) && (enc !== 'libx264' || probed.gpl));
	if (working.length > 0) return working;
	return probed.gpl ? ['libx264'] : ['h264_mf'];
}

export function probe(file: string, kind: MediaKind): Probed {
	const g = look(file, kind);
	for (let r = g.next(); ;) {
		if (r.done) return r.value;
		const a = spawnSync(ffprobePath(), r.value.args, { encoding: 'utf8', maxBuffer: 8e6, timeout: r.value.timeout, windowsHide: true });
		r = g.next(a.status === 0 ? a.stdout : '');
	}
}
export async function probeFile(file: string, kind: MediaKind): Promise<Probed> {
	const g = look(file, kind);
	for (let r = g.next(); ;) {
		if (r.done) return r.value;
		const a = await run(ffprobePath(), r.value.args, { maxBuffer: 8e6, timeout: r.value.timeout });
		r = g.next(a.status === 0 ? a.stdout.toString() : '');
	}
}
/** Whether a photo is stored lying down with a note to turn it (EXIF orientation 5 to 8), as phones do. */
function photoTurned(file: string): boolean {
	if (!/\.jpe?g$/i.test(file)) return false;
	const b = Buffer.alloc(131072), fd = openSync(file, 'r');
	try {
		const n = readSync(fd, b, 0, b.length, 0);
		for (let i = 2; i + 10 < n && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
			if (b[i + 1] !== 0xe1 || b.toString('latin1', i + 4, i + 8) !== 'Exif') continue;
			const at = i + 10, small = b.toString('latin1', at, at + 2) === 'II', u16 = (o: number) => (small ? b.readUInt16LE(o) : b.readUInt16BE(o)), list = at + (small ? b.readUInt32LE(at + 4) : b.readUInt32BE(at + 4));
			for (let k = 0; k < u16(list); k++) if (u16(list + 2 + k * 12) === 0x0112) return u16(list + 10 + k * 12) >= 5;
			return false;
		}
	} catch { /* a note that can't be read is no note */ } finally { closeSync(fd); }
	return false;
}
function* look(file: string, kind: MediaKind): Looking<Probed> {
	const st = statSync(file);
	const key = `${file}|${st.size}|${st.mtimeMs}`;
	const hit = probeCache.get(key);
	if (hit) return hit;
	const out = yield { args: ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file] };
	let duration: number | null = null, width: number | null = null, height: number | null = null, fps: number | null = null, hasAudio = false;
	let vCodec: string | null = null, aCodec: string | null = null, pixFmt: string | null = null, isVfr = false, targetFps: number | null = null, startTime = 0;
	let vfrTier: 'none' | 'tier1' | 'tier2' = 'none';
	try {
		const j = JSON.parse(out || '{}') as { format?: { duration?: string; start_time?: string }; streams?: { codec_type?: string; side_data_list?: { rotation?: number }[]; tags?: { rotate?: string }; codec_name?: string; pix_fmt?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; duration?: string; disposition?: { attached_pic?: number } }[] };
		const v = j.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
		const a = j.streams?.find((s) => s.codec_type === 'audio');
		hasAudio = !!a;
		aCodec = a?.codec_name ?? null;
		startTime = Number(j.format?.start_time) || 0;
		const fmtDurRaw = Number(j.format?.duration);
		const missingFmtDuration = !Number.isFinite(fmtDurRaw) || fmtDurRaw <= 0;
		const d = Number(j.format?.duration ?? v?.duration);
		duration = Number.isFinite(d) && d > 0 ? Math.round(d * 1000) / 1000 : null;
		if (v) {
			// Phones store a portrait video lying down, with a note how to turn it. What counts is what one sees.
			const turned = kind === 'image' ? photoTurned(file) : Math.abs(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90;
			width = (turned ? v.height : v.width) ?? null;
			height = (turned ? v.width : v.height) ?? null;
			vCodec = v.codec_name ?? null;
			pixFmt = v.pix_fmt ?? null;
			const avgRaw = parseFrac(v.avg_frame_rate);
			const rRaw = parseFrac(v.r_frame_rate);
			fps = avgRaw ? Math.round(avgRaw * 100) / 100 : (rRaw ? Math.round(rRaw * 100) / 100 : null);
			// Tier 1: stream headers / container duration check; Tier 2 runs when headers disagree, duration is missing, or container is VFR-prone
			const headerMismatch = !avgRaw || !rRaw || rRaw > 240 || avgRaw > 240 || Math.abs(rRaw - avgRaw) / Math.max(rRaw, avgRaw) > 0.0005;
			const ext = path.extname(file).toLowerCase();
			if (kind === 'video') {
				const needsTier2 = headerMismatch || missingFmtDuration || ext === '.mkv' || ext === '.webm';
				if (needsTier2) {
					vfrTier = 'tier2';
					const t2 = yield* inspectTimestampsVfr(file, duration, fps);
					isVfr = t2.isVfr;
					targetFps = t2.nominalFps ?? (fps ? snapNominalFps(fps) : 30);
				} else {
					vfrTier = 'tier1';
					isVfr = false;
					targetFps = fps ? snapNominalFps(fps) : 30;
				}
			}
		}
	} catch { /* leave unknowns as null */ }
	const res = {
		kind,
		duration: kind === 'image' ? null : duration,
		width,
		height,
		fps: kind === 'video' ? fps : null,
		hasAudio: kind === 'video' ? hasAudio : kind === 'audio',
		vCodec,
		aCodec,
		pixFmt,
		startTime,
		isVfr,
		targetFps: kind === 'video' ? targetFps : null,
		vfrTier,
	};
	probeCache.set(key, res);
	return res;
}

// ------------------------------------------------------------------ files the editor cannot play as they are
/** Told while a recording is made playable: how much is done (0 to 1), and null at the end. The editor shows it. */
export const converting: { tell: (dir: string, name: string, share: number | null) => void } = { tell: () => undefined };

const pictureOk = (p: Probed) => (!p.vCodec || WEB_VIDEO_CODECS.has(p.vCodec)) && (!p.pixFmt || WEB_PIX_FMTS.has(p.pixFmt)) && !p.isVfr;
const plays = (name: string, p: Probed) => p.kind !== 'video' || (pictureOk(p) && WEB_VIDEO_EXTS.has(path.extname(name).toLowerCase()));

/** ffmpeg, telling how far it is. */
async function encode(args: string[], seconds: number | null, tell: (share: number) => void): Promise<boolean> {
	const line = (l: string) => { const t = /^out_time_us=(\d+)/.exec(l); if (t && seconds) tell(Math.min(1, Number(t[1]) / 1e6 / seconds)); };
	return (await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:2', '-y', ...args], { line })).status === 0;
}

/** The rates recordings have: ticks a second, and how many of them one picture lasts. */
const RATES = [[10000, 1000], [12000, 1000], [15000, 1000], [20000, 1000], [24000, 1001], [24000, 1000], [25000, 1000], [30000, 1001], [30000, 1000], [48000, 1000], [50000, 1000], [60000, 1001], [60000, 1000], [90000, 1000], [120000, 1001], [120000, 1000], [144000, 1000], [240000, 1000]] as const;
function rateOf(fps: number | null): { ticks: number; each: number } | null {
	const [best] = RATES.map(([ticks, each]) => ({ ticks, each, off: Math.abs((fps ?? 0) * each / ticks - 1) })).sort((a, b) => a.off - b.off);
	return best.off < 0.0004 ? best : null;
}

/**
 * The same pictures in a file the browser can play. Nothing is encoded again, so an hour of OBS takes seconds and loses nothing.
 * MKV knows times only to the millisecond, which makes smooth movement stutter now and then: a second pass puts every picture
 * back where it belongs. False when it did not work out; then the recording has to be encoded.
 */
async function rewrap(src: string, out: string, p: Probed, tell: (share: number) => void): Promise<boolean> {
	const rate = path.extname(src).toLowerCase() === '.mkv' ? rateOf(p.fps) : null, first = rate ? `${out}.1.mp4` : out;
	// Sound often begins a few hundredths before the picture. Without -copyts everything would be moved by that much.
	const times = Math.abs(p.startTime ?? 0) < 0.1 ? ['-copyts'] : [], ticks = rate ? ['-video_track_timescale', String(rate.ticks)] : [];
	const sound = !p.hasAudio ? ['-an'] : p.aCodec === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
	const passes = [[...times, '-i', src, '-c:v', 'copy', ...sound, ...ticks, first]];
	if (rate) passes.push([...times, '-i', first, '-c', 'copy', '-bsf:v', `setts=pts=round(PTS/${rate.each})*${rate.each}:dts=round(DTS/${rate.each})*${rate.each}:duration=${rate.each}`, ...ticks, out]);
	try {
		for (const [i, args] of passes.entries()) if (!(await encode(args, p.duration, (t) => tell((i + t) / passes.length)))) return false;
		const q = await probeFile(out, 'video'), long = p.duration ?? q.duration ?? 0;
		return q.width === p.width && q.height === p.height && q.hasAudio === p.hasAudio && Math.abs((q.duration ?? 0) - long) < Math.max(0.5, long * 0.01);
	} finally { if (first !== out) rmSync(first, { force: true }); }
}

/**
 * If a video uses a non-browser codec (e.g. ProRes, DNxHD, HEVC, 10-bit), an unsupported container (.mov/.mkv/.avi),
 * or variable frame rate (VFR), make a browser-ready H.264 8-bit CFR copy under media/_proxies/<name>.mp4
 * so Source/Program Monitor and Remotion export decode it cleanly with locked A/V sync. Original file stays untouched.
 */
type Playable = { relPath: string; probed: Probed };
/** Conversions that are under way: whoever asks for the same file meanwhile waits for the same one. */
const underWay = new Map<string, Promise<Playable>>();
/** One after the other: two at once would each take longer than both in a row. */
let queue: Promise<unknown> = Promise.resolve();
export function ensureWebPlayable(dir: string, name: string, p: Probed, label = name): Promise<Playable> {
	if (plays(name, p)) return Promise.resolve({ relPath: `media/${name}`, probed: p });
	const key = path.join(dir, name), going = underWay.get(key);
	if (going) return going;
	let told = false; // (nothing is, when it was made earlier)
	const work = queue.then(() => makeWebPlayable(dir, name, p, (share) => { told = true; converting.tell(dir, label, share); }))
		.finally(() => { underWay.delete(key); if (told) converting.tell(dir, label, null); });
	queue = work.catch(() => undefined);
	underWay.set(key, work);
	return work;
}
async function makeWebPlayable(dir: string, name: string, p: Probed, tell: (share: number) => void): Promise<Playable> {
	const origRel = `media/${name}`;
	const src = path.join(dir, origRel);
	const proxyRel = `media/${PROXIES}/${name}.mp4`;
	const proxyAbs = path.join(dir, proxyRel);
	mkdirSync(path.dirname(proxyAbs), { recursive: true });
	if (!existsSync(proxyAbs) || statSync(proxyAbs).mtimeMs < statSync(src).mtimeMs) {
		tell(0);
		const tmpProxy = `${proxyAbs}.part.mp4`;
		let encoded = pictureOk(p) && await rewrap(src, tmpProxy, p, tell);
		if (!encoded) {
			const targetFps = p.isVfr ? Math.max(24, Math.min(60, Math.round(p.targetFps ?? p.fps ?? 30))) : null, rate = rateOf(p.fps);
			const ladder = selectProxyEncoderLadder(probeFfmpeg());
			const candidates = cachedProxyEncoder && ladder.includes(cachedProxyEncoder)
				? [cachedProxyEncoder, ...ladder.filter((e) => e !== cachedProxyEncoder)]
				: ladder;
			for (const enc of candidates) {
				const encArgs = h264Args(enc, {
					width: p.width ?? 1920,
					height: p.height ?? 1080,
					fps: targetFps ?? Math.round(p.fps ?? 30),
					crf: 18,
					preset: 'veryfast',
				});
				encoded = await encode([
					'-i', src,
					...encArgs,
					...(targetFps ? ['-fps_mode', 'cfr', '-r', String(targetFps)] : rate ? ['-fps_mode', 'cfr', '-r', `${rate.ticks}/${rate.each}`] : []),
					...(p.hasAudio
						? [...(p.isVfr ? ['-af', 'aresample=async=1000:first_pts=0'] : []), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000']
						: ['-an']),
					'-movflags', '+faststart', tmpProxy,
				], p.duration, tell) && existsSync(tmpProxy);
				if (encoded) { cachedProxyEncoder = enc; break; }
			}
		}
		if (!encoded) {
			rmSync(tmpProxy, { force: true });
			cachedProxyEncoder = null;
			return { relPath: origRel, probed: p };
		}
		renameSync(tmpProxy, proxyAbs);
	}
	return { relPath: proxyRel, probed: await probeFile(proxyAbs, 'video') };
}

/** Two who want the same picture at once wait for the same one. */
const drawing = new Map<string, Promise<string | null>>();
function thumb(dir: string, name: string, kind: MediaKind, duration: number | null, thumbName = name): Promise<string | null> {
	const key = path.join(dir, thumbName), going = drawing.get(key);
	if (going) return going;
	const work = drawThumb(dir, name, kind, duration, thumbName).finally(() => drawing.delete(key));
	drawing.set(key, work);
	return work;
}
async function drawThumb(dir: string, name: string, kind: MediaKind, duration: number | null, thumbName: string): Promise<string | null> {
	if (kind === 'audio') return null;
	const rel = `media/${THUMBS}/${thumbName}.jpg`;
	const out = path.join(dir, rel);
	const src = path.join(dir, 'media', name);
	if (existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs) return rel;
	if (name.toLowerCase().endsWith('.svg')) return `media/${name}`; // the browser draws SVG itself
	mkdirSync(path.dirname(out), { recursive: true });
	const at = kind === 'video' ? Math.min(1, (duration ?? 2) / 3) : 0, part = `${out}.part.jpg`;
	const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...(at ? ['-ss', at.toFixed(2)] : []), '-i', src, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', part]);
	if (r.status !== 0 || !existsSync(part)) return null;
	renameSync(part, out); // (whole or not at all: half a picture would stay for good)
	return rel;
}

/** Works on a few at a time: starting a program for each of a hundred files at once would stop the whole PC. */
async function few<T, R>(list: readonly T[], work: (x: T) => Promise<R>, most = 4): Promise<R[]> {
	const out: R[] = [];
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i]); } }));
	return out;
}

export async function listMedia(dir: string): Promise<MediaItem[]> {
	const folder = path.join(dir, 'media');
	if (!existsSync(folder)) return [];
	const files = readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && kindOf(e.name)).map((e) => e.name);
	const items = await few(files, async (name): Promise<MediaItem | null> => {
		const file = path.join(folder, name), kind = kindOf(name)!;
		try {
			const st = statSync(file), { relPath, probed } = await ensureWebPlayable(dir, name, await probeFile(file, kind));
			return { name, path: relPath, size: st.size, thumb: await thumb(dir, name, kind, probed.duration, path.basename(relPath)), modified: st.mtimeMs, ...probed };
		} catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return null; } // deleted meanwhile
	});
	return items.filter((x) => !!x).sort((a, b) => b.modified - a.modified);
}

export function deleteMedia(dir: string, name: string) {
	const file = path.join(dir, 'media', sanitizeName(name));
	if (!path.resolve(file).startsWith(path.resolve(dir, 'media') + path.sep) || !existsSync(file)) throw new Error('no such file');
	rmSync(file, { force: true });
	rmSync(path.join(dir, 'media', THUMBS, `${path.basename(file)}.jpg`), { force: true });
	rmSync(path.join(dir, 'media', PROXIES, `${path.basename(file)}.mp4`), { force: true });
	rmSync(path.join(dir, 'media', THUMBS, `${path.basename(file)}.mp4.jpg`), { force: true });
}

/** A name that does not collide: "clip.mp4", "clip (2).mp4", "clip (3).mp4"… */
export function uniqueName(dir: string, wanted: string): string {
	const folder = path.join(dir, 'media');
	const ext = path.extname(wanted);
	const stem = wanted.slice(0, wanted.length - ext.length);
	let name = wanted, n = 2;
	while (existsSync(path.join(folder, name))) name = `${stem} (${n++})${ext}`;
	return name;
}

/** Says so when a file does not fit on the drive, before gigabytes of it are copied. */
export function roomFor(dir: string, name: string, bytes: number, free = freeDiskSpaceGb(dir)) {
	const gb = bytes / 1024 ** 3;
	if (free.freeGb !== null && gb + 0.5 > free.freeGb) throw new Error(`There is not enough room on ${free.mount.replace(/[\\/]+$/, '')} for "${name}": ${gb < 0.1 ? 'less than 0.1' : gb.toFixed(1)} GB are needed, and ${free.freeGb.toFixed(1)} GB are free.`);
}

/** Stream an uploaded file straight into media/ (a temp name first, so a cancelled upload never leaves half a file). */
export function receiveUpload(dir: string, rawName: string, req: IncomingMessage): Promise<MediaItem> {
	const clean = sanitizeName(rawName);
	if (!kindOf(clean)) return Promise.reject(new Error(`that file type is not supported (allowed: ${ACCEPT.join(' ')})`));
	const folder = path.join(dir, 'media');
	mkdirSync(folder, { recursive: true });
	try { roomFor(dir, rawName, Number(req.headers['content-length'] ?? 0)); } catch (e) { return Promise.reject(e as Error); }
	const tmp = path.join(folder, `.upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
	return new Promise((resolve, reject) => {
		const ws = createWriteStream(tmp);
		const fail = (e: Error) => { ws.destroy(); rmSync(tmp, { force: true }); reject(e); };
		req.on('error', fail);
		req.on('aborted', () => fail(new Error('upload cancelled')));
		ws.on('error', fail);
		ws.on('finish', async () => {
			// The name is chosen now: another file with the same one may have arrived meanwhile.
			let name = uniqueName(dir, clean), file = path.join(folder, name);
			try {
				renameSync(tmp, file);
			} catch (e) { fail(e as Error); return; }
			try {
				const kind = kindOf(name)!;
				let rawP = await probeFile(file, kind);
				// probe() answers nulls rather than throwing for a file ffprobe can't read (a form envelope, a truncated
				// download, a renamed document), so check there is something to play before importing it.
				if (kind === 'audio' ? !rawP.hasAudio : !(rawP.width && rawP.height)) throw new Error(kind === 'audio' ? 'no audio stream found' : 'no picture found');
				// This copy is ours. When only its container is wrong it is kept once, as the file that plays, and not twice.
				if (!plays(name, rawP) && pictureOk(rawP)) {
					const part = path.join(folder, PROXIES, `${name}.part.mp4`);
					mkdirSync(path.dirname(part), { recursive: true });
					try {
						if (await rewrap(file, part, rawP, (share) => converting.tell(dir, rawName, share))) {
							const to = uniqueName(dir, `${path.basename(name, path.extname(name))}.mp4`);
							renameSync(part, path.join(folder, to)); rmSync(file, { force: true });
							name = to; file = path.join(folder, to); rawP = await probeFile(file, kind);
						}
					} finally { rmSync(part, { force: true }); converting.tell(dir, rawName, null); }
				}
				const { relPath, probed } = await ensureWebPlayable(dir, name, rawP, rawName);
				resolve({ name, path: relPath, size: statSync(file).size, thumb: await thumb(dir, name, kind, probed.duration, path.basename(relPath)), modified: statSync(file).mtimeMs, ...probed });
			} catch (e) {
				// Not playable media (e.g. a form envelope or a truncated file): don't leave it in the project's media folder.
				rmSync(file, { force: true });
				fail(new Error(`"${name}" could not be read as media: ${(e as Error).message.split(/\r?\n/)[0]}`));
			}
		});
		req.pipe(ws);
	});
}

/**
 * The footage frame at global time `t` as a data URL (JPEG, ~960 px wide), for a multimodal model to look at. It is the raw footage under the
 * graphics, which is what the assistant needs to read the screen. Returns null when the moment has no video / image underneath it.
 */
export function frameDataUrl(dir: string, edd: Edd, t: number): string | null {
	const beat = edd.beats.find((b) => t >= b.start && t < b.end) ?? edd.beats[edd.beats.length - 1];
	if (!beat || beat.base.kind === 'color') return null;
	const file = path.join(dir, beat.base.src);
	if (!path.resolve(file).startsWith(path.resolve(dir) + path.sep) || !existsSync(file)) return null;
	const seek = beat.base.kind === 'video' ? Math.max(0, beat.base.from + (t - beat.start)) : 0;
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', ...(seek ? ['-ss', seek.toFixed(2)] : []), '-i', file, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'], { maxBuffer: 4e6, timeout: 15000, windowsHide: true });
	return r.status === 0 && r.stdout.length > 200 ? `data:image/jpeg;base64,${r.stdout.toString('base64')}` : null;
}

// ------------------------------------------------------------------ new projects
export const SEQUENCE_LIMITS = { width: [16, 7680], height: [16, 4320], fps: [1, 120] } as const;
export interface NewProjectArgs { name: string; width?: number; height?: number; fps?: number; seconds?: number }

export const projectSlug = (name: string) => name.normalize('NFKC').trim().replace(/[^\p{L}\p{N} _-]+/gu, '').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** Create `<projects>/<name>/` with an empty sequence (one black placeholder beat that the first footage replaces). */
export function createProject(projectsRoot: string, a: NewProjectArgs): string {
	const slug = projectSlug(a.name);
	if (!slug || slug.startsWith('_')) throw new Error('give the project a name (letters, numbers, spaces)');
	const dir = path.join(projectsRoot, slug);
	if (existsSync(dir)) throw new Error(`a project called "${slug}" already exists`);
	const clamp = (v: number | undefined, d: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? (v as number) : d)));
	const format = { width: clamp(a.width, 1920, SEQUENCE_LIMITS.width), height: clamp(a.height, 1080, SEQUENCE_LIMITS.height), fps: clamp(a.fps, 30, SEQUENCE_LIMITS.fps) };
	const seconds = Math.min(600, Math.max(2, Number(a.seconds) || 10));
	const edd = Edd.parse({
		version: EDD_VERSION,
		componentLibrary: 'cls-motion@0.3.0',
		format,
		look: 'launch',
		audio: { sfx: [] },
		markers: [],
		beats: [{ id: 'b1', start: 0, end: seconds, base: { kind: 'color', color: '#000000' }, camera: [], layers: [], moods: [], meta: { origin: 'user', locked: false, reason: 'empty sequence' } }],
	});
	mkdirSync(path.join(dir, 'media'), { recursive: true });
	writeFileSync(path.join(dir, 'edd.json'), JSON.stringify(edd, null, 1));
	writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ name: a.name.trim(), created: new Date().toISOString(), settings: format, sources: [], narration: null, script: null }, null, 1));
	return dir;
}
