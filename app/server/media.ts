/**
 * Project media and project creation (the Premiere-style "Project panel" and "New Project" dialog, server side).
 *
 * A project is a folder under the studio's projects folder; its media lives in `<project>/media/`. Files arrive by upload
 * (streamed to disk, never held in memory), are probed with ffprobe, and get a poster thumbnail from ffmpeg. Only known
 * media extensions are accepted and names are sanitised, so a page can never write outside the project's media folder.
 */
import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { Edd, EDD_VERSION } from '@cls/engine/src/edd/schema';
import { ffmpegPath, ffprobePath, h264Args, h264Encoders, probeFfmpeg, softwareEncoders, type EncoderName } from '@cls/engine/scripts/lib/ffmpeg';
import { isForceCpu } from '@cls/engine/scripts/lib/hw';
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
	pixFmt?: string | null;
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

const probeCache = new Map<string, Omit<MediaItem, 'name' | 'path' | 'thumb' | 'modified' | 'size'>>();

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
function inspectTimestampsVfr(file: string, duration: number | null, fallbackFps: number | null): { isVfr: boolean; nominalFps: number | null } {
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
		const r = spawnSync(
			ffprobePath(),
			['-v', 'error', '-select_streams', 'v:0', '-read_intervals', interval, '-show_entries', 'packet=pts_time,dts_time', '-of', 'csv=p=0', file],
			{ encoding: 'utf8', maxBuffer: 4e6, timeout: 15000, windowsHide: true },
		);
		if (r.status !== 0 || !r.stdout) continue;
		const pts: number[] = [];
		for (const line of r.stdout.split(/\r?\n/)) {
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

export function probe(file: string, kind: MediaKind) {
	const st = statSync(file);
	const key = `${file}|${st.size}|${st.mtimeMs}`;
	const hit = probeCache.get(key);
	if (hit) return hit;
	const out = spawnSync(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', maxBuffer: 8e6, windowsHide: true });
	let duration: number | null = null, width: number | null = null, height: number | null = null, fps: number | null = null, hasAudio = false;
	let vCodec: string | null = null, pixFmt: string | null = null, isVfr = false, targetFps: number | null = null;
	let vfrTier: 'none' | 'tier1' | 'tier2' = 'none';
	try {
		const j = JSON.parse(out.stdout || '{}') as { format?: { duration?: string }; streams?: { codec_type?: string; codec_name?: string; pix_fmt?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; duration?: string; disposition?: { attached_pic?: number } }[] };
		const v = j.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
		hasAudio = !!j.streams?.some((s) => s.codec_type === 'audio');
		const fmtDurRaw = Number(j.format?.duration);
		const missingFmtDuration = !Number.isFinite(fmtDurRaw) || fmtDurRaw <= 0;
		const d = Number(j.format?.duration ?? v?.duration);
		duration = Number.isFinite(d) && d > 0 ? Math.round(d * 1000) / 1000 : null;
		if (v) {
			width = v.width ?? null;
			height = v.height ?? null;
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
					const t2 = inspectTimestampsVfr(file, duration, fps);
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
		pixFmt,
		isVfr,
		targetFps: kind === 'video' ? targetFps : null,
		vfrTier,
	};
	probeCache.set(key, res);
	return res;
}

/**
 * If a video uses a non-browser codec (e.g. ProRes, DNxHD, HEVC, 10-bit), an unsupported container (.mov/.mkv/.avi),
 * or variable frame rate (VFR), transcode a browser-ready H.264 8-bit CFR proxy under media/_proxies/<name>.mp4
 * so Source/Program Monitor and Remotion export decode it cleanly with locked A/V sync. Original file stays untouched.
 */
type Playable = { relPath: string; probed: ReturnType<typeof probe> };
/** Conversions that are under way: whoever asks for the same file meanwhile waits for the same one. */
const converting = new Map<string, Promise<Playable>>();
export function ensureWebPlayable(dir: string, name: string, p: ReturnType<typeof probe>): Promise<Playable> {
	const key = path.join(dir, name), going = converting.get(key);
	if (going) return going;
	const work = makeWebPlayable(dir, name, p).finally(() => converting.delete(key));
	converting.set(key, work);
	return work;
}
async function makeWebPlayable(dir: string, name: string, p: ReturnType<typeof probe>): Promise<Playable> {
	const origRel = `media/${name}`;
	if (p.kind !== 'video') return { relPath: origRel, probed: p };
	const ext = path.extname(name).toLowerCase();
	const codecOk = !p.vCodec || WEB_VIDEO_CODECS.has(p.vCodec);
	const pixOk = !p.pixFmt || WEB_PIX_FMTS.has(p.pixFmt);
	const extOk = WEB_VIDEO_EXTS.has(ext);
	if (codecOk && pixOk && extOk && !p.isVfr) return { relPath: origRel, probed: p };
	const src = path.join(dir, origRel);
	const proxyRel = `media/${PROXIES}/${name}.mp4`;
	const proxyAbs = path.join(dir, proxyRel);
	mkdirSync(path.dirname(proxyAbs), { recursive: true });
	if (!existsSync(proxyAbs) || statSync(proxyAbs).mtimeMs < statSync(src).mtimeMs) {
		const targetFps = p.isVfr ? Math.max(24, Math.min(60, Math.round(p.targetFps ?? p.fps ?? 30))) : null;
		const ladder = selectProxyEncoderLadder(probeFfmpeg());
		const candidates = cachedProxyEncoder && ladder.includes(cachedProxyEncoder)
			? [cachedProxyEncoder, ...ladder.filter((e) => e !== cachedProxyEncoder)]
			: ladder;
		let encoded = false;
		const tmpProxy = `${proxyAbs}.part.mp4`;
		for (const enc of candidates) {
			const encArgs = h264Args(enc, {
				width: p.width ?? 1920,
				height: p.height ?? 1080,
				fps: targetFps ?? Math.round(p.fps ?? 30),
				crf: 18,
				preset: 'veryfast',
			});
			const args = [
				'-hide_banner', '-loglevel', 'error', '-y', '-i', src,
				...encArgs,
				...(targetFps ? ['-fps_mode', 'cfr', '-r', String(targetFps)] : []),
				...(p.hasAudio
					? [...(p.isVfr ? ['-af', 'aresample=async=1000:first_pts=0'] : []), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000']
					: ['-an']),
				'-movflags', '+faststart', tmpProxy,
			];
			// A long recording takes minutes to convert; the editor stays usable meanwhile.
			const r = await run(ffmpegPath(), args);
			if (r.status === 0 && existsSync(tmpProxy)) {
				renameSync(tmpProxy, proxyAbs);
				cachedProxyEncoder = enc;
				encoded = true;
				break;
			}
			rmSync(tmpProxy, { force: true });
		}
		if (!encoded) {
			cachedProxyEncoder = null;
			return { relPath: origRel, probed: p };
		}
	}
	return { relPath: proxyRel, probed: probe(proxyAbs, 'video') };
}

function thumb(dir: string, name: string, kind: MediaKind, duration: number | null, thumbName = name): string | null {
	if (kind === 'audio') return null;
	const rel = `media/${THUMBS}/${thumbName}.jpg`;
	const out = path.join(dir, rel);
	const src = path.join(dir, 'media', name);
	if (existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs) return rel;
	if (name.toLowerCase().endsWith('.svg')) return `media/${name}`; // the browser draws SVG itself
	mkdirSync(path.dirname(out), { recursive: true });
	const at = kind === 'video' ? Math.min(1, (duration ?? 2) / 3) : 0;
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...(at ? ['-ss', at.toFixed(2)] : []), '-i', src, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', out], { windowsHide: true });
	return r.status === 0 && existsSync(out) ? rel : null;
}

export async function listMedia(dir: string): Promise<MediaItem[]> {
	const folder = path.join(dir, 'media');
	if (!existsSync(folder)) return [];
	const items: MediaItem[] = [];
	for (const e of readdirSync(folder, { withFileTypes: true })) {
		if (!e.isFile()) continue;
		const kind = kindOf(e.name);
		if (!kind) continue;
		const file = path.join(folder, e.name);
		const st = statSync(file);
		const rawP = probe(file, kind);
		const { relPath, probed } = await ensureWebPlayable(dir, e.name, rawP);
		items.push({ name: e.name, path: relPath, size: st.size, thumb: thumb(dir, e.name, kind, probed.duration, path.basename(relPath)), modified: st.mtimeMs, ...probed });
	}
	return items.sort((a, b) => b.modified - a.modified);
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

/** Stream an uploaded file straight into media/ (a temp name first, so a cancelled upload never leaves half a file). */
export function receiveUpload(dir: string, rawName: string, req: IncomingMessage): Promise<MediaItem> {
	const clean = sanitizeName(rawName);
	if (!kindOf(clean)) return Promise.reject(new Error(`that file type is not supported (allowed: ${ACCEPT.join(' ')})`));
	const folder = path.join(dir, 'media');
	mkdirSync(folder, { recursive: true });
	const name = uniqueName(dir, clean);
	const tmp = path.join(folder, `.upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
	return new Promise((resolve, reject) => {
		const ws = createWriteStream(tmp);
		const fail = (e: Error) => { ws.destroy(); rmSync(tmp, { force: true }); reject(e); };
		req.on('error', fail);
		req.on('aborted', () => fail(new Error('upload cancelled')));
		ws.on('error', fail);
		ws.on('finish', async () => {
			try {
				renameSync(tmp, path.join(folder, name));
			} catch (e) { fail(e as Error); return; }
			try {
				const kind = kindOf(name)!;
				const file = path.join(folder, name);
				const rawP = probe(file, kind);
				// probe() answers nulls rather than throwing for a file ffprobe can't read (a form envelope, a truncated
				// download, a renamed document), so check there is something to play before importing it.
				if (kind === 'audio' ? !rawP.hasAudio : !(rawP.width && rawP.height)) throw new Error(kind === 'audio' ? 'no audio stream found' : 'no picture found');
				const { relPath, probed } = await ensureWebPlayable(dir, name, rawP);
				resolve({ name, path: relPath, size: statSync(file).size, thumb: thumb(dir, name, kind, probed.duration, path.basename(relPath)), modified: statSync(file).mtimeMs, ...probed });
			} catch (e) {
				// Not playable media (e.g. a form envelope or a truncated file): don't leave it in the project's media folder.
				rmSync(path.join(folder, name), { force: true });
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
