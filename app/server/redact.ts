/**
 * Local secret & PII detection orchestrator for Chumps Lab Studio (T-0027).
 *
 * Calls the offline Python sidecar (`cls_sidecar.redact`), maps source-clip hits into
 * sequence timestamps, extracts optional cropped review thumbnails, and attaches pre-built
 * non-destructive mask op batches (`blur`, `pixelate`, `solid`, `lookalike`) for the UI (T-0043).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { activeSequence, allTracks, type Clip, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { resolveAppPaths } from '../shared/app-paths';
import type { SeqOp } from '../shared/seqops';
import { JobProblem, type JobContext } from './jobs';
import { buildSidecarEnv, formatSidecarError, PackMissingError, preflightPack, resolveSidecarRunner } from './packs';
import { run } from './run';

export type RedactGroup = 'likely_secret' | 'possible_pii';
export type MaskStyle = 'blur' | 'pixelate' | 'solid' | 'lookalike';

export interface PctRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface TrackBox {
	t: number;
	box: PctRect;
}

export interface SidecarRedactHit {
	id: string;
	detector: string;
	label: string;
	group: RedactGroup;
	groupLabel: string;
	confidence: number;
	preview: string;
	lookalike: string;
	start: number;
	end: number;
	box: PctRect;
	trackBoxes?: TrackBox[];
	/** Only for text that stands still: how it is drawn, so a lookalike can match it. */
	match?: LookalikeMatch;
}

export interface RedactProposal {
	id: string;
	clipId: string;
	itemId: string;
	detector: string;
	label: string;
	group: RedactGroup;
	groupLabel: string;
	confidence: number;
	preview: string;
	lookalike: string;
	start: number;
	end: number;
	srcStart: number;
	srcEnd: number;
	box: PctRect;
	trackBoxes?: TrackBox[];
	thumb: string | null;
	defaultStyle: MaskStyle;
	opsByStyle: Record<MaskStyle, SeqOp[]>;
}

export interface RedactScanOptions {
	seq?: string;
	blocklist?: string[];
	rescan?: boolean;
	step?: number;
	thumbnails?: boolean;
	signal?: AbortSignal;
	/** 0 to 1, with a few words about what is happening */
	progress?: (share: number, step: string) => void;
}

export interface RedactScanResult {
	seq: string;
	scannedSeconds: number;
	clipCount: number;
	disclaimer: string;
	summary: { total: number; likelySecret: number; possiblePii: number };
	proposals: RedactProposal[];
}

const SIDECAR_DIR = path.join(resolveAppPaths().repoRoot, 'sidecar');
const DISCLAIMER = 'Assistive review aid only — always visually verify sensitive frames before publishing.';
const STYLES: MaskStyle[] = ['blur', 'pixelate', 'solid', 'lookalike'];

function round3(v: number): number {
	return Math.round(v * 1000) / 1000;
}

export interface LookalikeMatch { box: PctRect; text: string; bg: string; fg: string; size: number; weight: number; x: number; y: number }

/** Pick an unlocked video overlay track >= V2 that has space across [start, end). */
export function pickMaskTrack(seq: Sequence, start: number, end: number): string {
	for (let i = 1; i < seq.videoTracks.length; i++) {
		const tr = seq.videoTracks[i];
		if (tr.locked) continue;
		const overlaps = tr.clips.some((c) => c.start < end - 1e-3 && c.start + c.duration > start + 1e-3);
		if (!overlaps) return tr.id;
	}
	return seq.videoTracks[Math.max(0, seq.videoTracks.length - 1)].id;
}

/** Build a single atomic SeqOp[] batch to apply a chosen mask style for one proposal. */
export function buildMaskOps(
	opts: {
		seqId: string;
		track: string;
		start: number;
		duration: number;
		label: string;
		lookalike: string;
		box: PctRect;
		trackBoxes?: Array<{ t: number; box: PctRect }>;
		/** How the text under the mask is drawn, measured in its frame: lets the lookalike blend in. */
		match?: LookalikeMatch;
		seqWidth: number;
		seqHeight: number;
	},
	style: MaskStyle,
): SeqOp[] {
	const baseEnter = { preset: 'none', direction: 'center', durationFrames: 0 };
	const box = { x: opts.box.x, y: opts.box.y, w: opts.box.w, h: opts.box.h, rotation: 0 };
	const component = style === 'blur'
		? { component: 'BlurRegion', props: { mode: 'blur', amount: 24, shape: 'box' }, box, space: 'stage' as const, enter: baseEnter }
		: style === 'solid'
			? { component: 'BlurRegion', props: { mode: 'blackout', amount: 24, shape: 'box' }, box, space: 'stage' as const, enter: baseEnter }
			: style === 'pixelate'
				? { component: 'Lookalike', props: { mode: 'pixelate', cellSize: 10, bg: '#16181d' }, box, space: 'stage' as const, enter: baseEnter }
				: opts.match
					? { component: 'Lookalike', props: { mode: 'lookalike', text: opts.match.text, bg: opts.match.bg, fg: opts.match.fg, font: 'mono', size: opts.match.size, weight: opts.match.weight, x: opts.match.x, y: opts.match.y, radius: 0 }, box: { ...opts.match.box, rotation: 0 }, space: 'stage' as const, enter: baseEnter }
					: { component: 'Lookalike', props: { mode: 'lookalike', text: opts.lookalike, bg: '#16181d', fg: '#d4d8e2', font: 'mono' }, box, space: 'stage' as const, enter: baseEnter };

	const effects: Array<{ type: string; params?: Record<string, any> }> = [];
	if (opts.trackBoxes && opts.trackBoxes.length >= 2) {
		const cx0 = opts.box.x + opts.box.w / 2;
		const cy0 = opts.box.y + opts.box.h / 2;
		const kf = opts.trackBoxes.map((tb) => {
			const dx = ((tb.box.x + tb.box.w / 2 - cx0) / 100) * opts.seqWidth;
			const dy = ((tb.box.y + tb.box.h / 2 - cy0) / 100) * opts.seqHeight;
			return {
				t: Math.max(0, Math.min(opts.duration, round3(tb.t))),
				v: [Math.round(opts.seqWidth / 2 + dx), Math.round(opts.seqHeight / 2 + dy)],
				i: 'linear' as const,
			};
		});
		effects.push({ type: 'motion', params: { position: { kf } } });
	}

	return [
		{
			op: 'add_clip',
			seq: opts.seqId,
			track: opts.track,
			at: round3(opts.start),
			duration: round3(opts.duration),
			name: `Redact · ${opts.label}`,
			component,
			...(effects.length ? { effects } : {}),
			why: `Pre-export redaction (${style})`,
		},
	];
}

async function extractCroppedThumb(videoFile: string, atSec: number, box: PctRect, vw: number, vh: number, signal?: AbortSignal): Promise<string | null> {
	if (!existsSync(videoFile) || vw <= 0 || vh <= 0) return null;
	// Expand around the box so inspector reviewers see surrounding context clearly.
	const padW = Math.max(box.w * 0.8, 12);
	const padH = Math.max(box.h * 2.2, 8);
	const cx0 = Math.max(0, ((box.x - padW) / 100) * vw);
	const cy0 = Math.max(0, ((box.y - padH) / 100) * vh);
	const cx1 = Math.min(vw, ((box.x + box.w + padW) / 100) * vw);
	const cy1 = Math.min(vh, ((box.y + box.h + padH) / 100) * vh);
	const cw = Math.max(64, Math.round(cx1 - cx0));
	const ch = Math.max(36, Math.round(cy1 - cy0));
	const rx = Math.min(vw - cw, Math.max(0, Math.round(cx0)));
	const ry = Math.min(vh - ch, Math.max(0, Math.round(cy0)));
	const vf = `crop=${cw}:${ch}:${rx}:${ry},scale=320:-2`;
	const r = await run(
		ffmpegPath(),
		['-hide_banner', '-loglevel', 'error', '-ss', Math.max(0, atSec).toFixed(2), '-i', videoFile, '-frames:v', '1', '-vf', vf, '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'],
		{ maxBuffer: 4e6, timeout: 10000, signal },
	);
	return r.status === 0 && r.stdout.length > 150 ? `data:image/jpeg;base64,${r.stdout.toString('base64')}` : null;
}

function matchingOcrPath(dir: string, videoAbs: string): string | null {
	const candidate = path.join(dir, 'ocr.json');
	if (!existsSync(candidate)) return null;
	try {
		const raw = JSON.parse(readFileSync(candidate, 'utf8')) as { video?: string };
		if (!raw.video) return candidate;
		if (path.resolve(raw.video) === path.resolve(videoAbs)) return candidate;
		if (path.basename(raw.video).toLowerCase() === path.basename(videoAbs).toLowerCase()) return candidate;
	} catch {
		return null;
	}
	return null;
}

interface SidecarScan { duration: number; width: number; height: number; disclaimer?: string; hits: SidecarRedactHit[] }
async function runSidecarRedact(videoAbs: string, ocrFile: string | null, opts: RedactScanOptions, tell: (done: number, all: number) => void): Promise<SidecarScan> {
	const paths = resolveAppPaths();
	const runner = resolveSidecarRunner();
	if (!runner.available || !ocrFile || opts.rescan) {
		const pre = preflightPack('ocr');
		if (!pre.ready) throw new PackMissingError(pre);
	}

	const args = [...runner.baseArgs, '-m', 'cls_sidecar.redact', '--video', videoAbs];
	if (ocrFile) args.push('--ocr', ocrFile);
	if (opts.step && opts.step > 0) args.push('--step', String(opts.step));
	if (opts.blocklist?.length) args.push('--blocklist', opts.blocklist.join(','));
	if (opts.rescan) args.push('--rescan');

	const env = buildSidecarEnv(runner, paths, {
		CLS_OFFLINE: '1',
		HF_HUB_OFFLINE: '1',
	});
	// No time limit: every second of a recording is read, and a long one takes long.
	const res = await run(runner.command, args, { cwd: runner.cwd || SIDECAR_DIR, env, maxBuffer: 16e6, signal: opts.signal, line: (l) => { const m = /^frame: (\d+)\/(\d+)/.exec(l); if (m) tell(Number(m[1]), Number(m[2])); } });
	if (opts.signal?.aborted) throw new Error('cancelled');
	const said = res.stdout.toString('utf8');
	if (res.status !== 0) {
		const mapped = formatSidecarError(`${res.stderr}\n${said}${res.error ? `\n${res.error.message}` : ''}`, 'Secret scan');
		throw new Error(mapped.error);
	}
	return JSON.parse(said) as SidecarScan;
}

/** Map source-media time hits from one clip into sequence time proposals. */
export function mapHitToClip(
	clip: Clip,
	hit: SidecarRedactHit,
	minSpan: number,
): { start: number; end: number; srcStart: number; srcEnd: number; trackBoxes?: Array<{ t: number; box: PctRect }> } | null {
	const clipSrcStart = clip.srcIn;
	const clipSrcEnd = clip.srcIn + clip.duration * clip.speed;
	const srcStart = Math.max(clipSrcStart, hit.start);
	const srcEnd = Math.min(clipSrcEnd, hit.end);
	if (srcEnd - srcStart < minSpan * clip.speed) return null;

	let seqStart: number;
	let seqEnd: number;
	if (clip.reverse) {
		seqStart = clip.start + (clipSrcEnd - srcEnd) / clip.speed;
		seqEnd = clip.start + (clipSrcEnd - srcStart) / clip.speed;
	} else {
		seqStart = clip.start + (srcStart - clipSrcStart) / clip.speed;
		seqEnd = clip.start + (srcEnd - clipSrcStart) / clip.speed;
	}
	if (seqEnd - seqStart < minSpan) return null;

	let trackBoxes: Array<{ t: number; box: PctRect }> | undefined;
	if (hit.trackBoxes && hit.trackBoxes.length >= 2) {
		trackBoxes = hit.trackBoxes
			.map((tb) => {
				const clippedSrc = Math.min(srcEnd, Math.max(srcStart, tb.t));
				const localSeqT = clip.reverse ? (srcEnd - clippedSrc) / clip.speed : (clippedSrc - srcStart) / clip.speed;
				return { t: round3(Math.max(0, localSeqT)), box: tb.box };
			})
			.sort((a, b) => a.t - b.t);
	}
	return { start: round3(seqStart), end: round3(seqEnd), srcStart: round3(srcStart), srcEnd: round3(srcEnd), trackBoxes };
}

/** Scan all video clips in a sequence and return redaction proposals (does not mutate studio.json). */
export async function scanProjectSecrets(dir: string, project: Project, opts: RedactScanOptions = {}): Promise<RedactScanResult> {
	const seq = opts.seq ? project.sequences.find((q) => q.id === opts.seq) : activeSequence(project);
	if (!seq) throw new Error(`no sequence ${opts.seq}`);

	const itemMap = new Map(project.items.map((it) => [it.id, it]));
	const videoClips: Array<{ clip: Clip; itemPath: string; itemId: string }> = [];
	for (const tr of allTracks(seq)) {
		if (tr.kind !== 'video' || tr.hidden) continue;
		for (const c of tr.clips) {
			if (!c.enabled || !c.itemId) continue;
			const it = itemMap.get(c.itemId);
			if (!it || it.kind !== 'video' || !it.path) continue;
			const abs = path.resolve(dir, it.path);
			if (!abs.startsWith(path.resolve(dir) + path.sep) || !existsSync(abs)) continue;
			videoClips.push({ clip: c, itemPath: abs, itemId: it.id });
		}
	}

	const scanCache = new Map<string, SidecarScan>(), files = [...new Set(videoClips.map((c) => c.itemPath))];
	for (const [n, file] of files.entries()) {
		const ocrPath = opts.rescan ? null : matchingOcrPath(dir, file), which = files.length > 1 ? `, recording ${n + 1} of ${files.length}` : '';
		opts.progress?.((n / files.length) * 0.92, `Reading the picture${which}`);
		scanCache.set(file, await runSidecarRedact(file, ocrPath, opts, (done, all) => opts.progress?.(((n + done / Math.max(1, all)) / files.length) * 0.92, `Scanning frame ${done + 1} of ${all}${which}`)));
	}
	if (videoClips.length) opts.progress?.(0.93, 'Cutting out what was found');

	const proposals: RedactProposal[] = [];
	const minSpan = Math.max(1 / (seq.fps || 30), 0.1);
	let seqHits = 0;

	for (const entry of videoClips) {
		const scan = scanCache.get(entry.itemPath)!;
		for (const hit of scan.hits) {
			const mapped = mapHitToClip(entry.clip, hit, minSpan);
			if (!mapped) continue;
			seqHits++;
			const id = `red${seqHits}`;
			const track = pickMaskTrack(seq, mapped.start, mapped.end);
			const duration = round3(mapped.end - mapped.start);
			const opsByStyle = Object.fromEntries(
				STYLES.map((st) => [
					st,
					buildMaskOps(
						{
							seqId: seq.id,
							track,
							start: mapped.start,
							duration,
							label: hit.label,
							lookalike: hit.lookalike,
							box: hit.box,
							trackBoxes: mapped.trackBoxes,
							match: hit.match,
							seqWidth: seq.width,
							seqHeight: seq.height,
						},
						st,
					),
				]),
			) as Record<MaskStyle, SeqOp[]>;

			const midSrc = (mapped.srcStart + mapped.srcEnd) / 2;
			const thumb = opts.thumbnails === false ? null : await extractCroppedThumb(entry.itemPath, midSrc, hit.box, scan.width, scan.height, opts.signal);
			if (opts.signal?.aborted) throw new Error('cancelled');

			proposals.push({
				id,
				clipId: entry.clip.id,
				itemId: entry.itemId,
				detector: hit.detector,
				label: hit.label,
				group: hit.group,
				groupLabel: hit.groupLabel,
				confidence: hit.confidence,
				preview: hit.preview,
				lookalike: hit.lookalike,
				start: mapped.start,
				end: mapped.end,
				srcStart: mapped.srcStart,
				srcEnd: mapped.srcEnd,
				box: hit.box,
				...(mapped.trackBoxes ? { trackBoxes: mapped.trackBoxes } : {}),
				thumb,
				defaultStyle: 'blur',
				opsByStyle,
			});
		}
	}

	proposals.sort((a, b) => a.start - b.start || (a.group === b.group ? 0 : a.group === 'likely_secret' ? -1 : 1));
	const scannedSeconds = Math.round(videoClips.reduce((sum, c) => sum + c.clip.duration, 0) * 100) / 100;
	const likelySecret = proposals.filter((p) => p.group === 'likely_secret').length;
	const possiblePii = proposals.filter((p) => p.group === 'possible_pii').length;

	return {
		seq: seq.id,
		scannedSeconds,
		clipCount: videoClips.length,
		disclaimer: DISCLAIMER,
		summary: { total: proposals.length, likelySecret, possiblePii },
		proposals,
	};
}

/** The scan as a background job: the same result, with progress and a stop. */
export const scanJob = (dir: string, project: Project, opts: RedactScanOptions) => async (c: JobContext): Promise<RedactScanResult> => {
	try {
		return await scanProjectSecrets(dir, project, { ...opts, signal: c.signal, progress: (share, step) => c.progress(share, step) });
	} catch (e) {
		if (e instanceof PackMissingError) throw new JobProblem(e.message, 'PACK_MISSING', e.packId);
		throw e;
	}
};
