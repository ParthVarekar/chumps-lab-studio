/**
 * Deterministic offline Clickless Smart Zoom orchestrator (T-0046).
 *
 * Runs `sidecar -m cls_sidecar.smartzoom` (zero LLM calls, works under CLS_OFFLINE=1), maps source-clip
 * alignment windows onto sequence timestamps, and compiles non-destructive SeqOp batches using the
 * existing Quick Effects builders (`zoomOps` + optional stage `Highlight`).
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { activeSequence, allTracks, type Clip, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { resolveAppPaths } from '../shared/app-paths';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { componentContent, pickTrack, zoomOps } from '../src/pro/quick';
import { buildSidecarEnv, formatSidecarError, PackMissingError, preflightPack, resolveSidecarRunner } from './packs';
import { run } from './run';
import { sidecar } from './sidecar';

export interface PctRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface SidecarSmartZoomProposal {
	id: string;
	start: number;
	end: number;
	score: number;
	kind: 'zoom' | 'zoom_highlight';
	cueText: string;
	targetText: string;
	ocrId: string | null;
	matchedTokens: string[];
	source: string;
	targetBox: PctRect;
	zoomBox: PctRect;
}

export interface CompiledSmartZoomProposal extends SidecarSmartZoomProposal {
	seqStart: number;
	seqEnd: number;
	clipId: string;
	ops: SeqOp[];
}

export interface SmartZoomOptions {
	seq?: string;
	maxProposals?: number;
	minScore?: number;
	minGap?: number;
	includeHighlights?: boolean;
}

export interface SmartZoomResult {
	ok: true;
	seq: string;
	mode: 'offline-deterministic';
	duration: number;
	motionSegments: number;
	proposals: CompiledSmartZoomProposal[];
	applyAllOps: SeqOp[];
}

const SIDECAR_DIR = path.join(resolveAppPaths().repoRoot, 'sidecar');
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function pickPrimaryVideoFile(dir: string, project: Project, seq: Sequence): string | null {
	const footage = path.join(dir, 'media', 'footage.mp4');
	if (existsSync(footage)) return footage;
	const itemMap = new Map(project.items.map((it) => [it.id, it]));
	for (const tr of seq.videoTracks) {
		for (const c of tr.clips) {
			if (!c.enabled || !c.itemId) continue;
			const it = itemMap.get(c.itemId);
			if (!it || it.kind !== 'video' || !it.path) continue;
			const abs = path.resolve(dir, it.path);
			if (abs.startsWith(path.resolve(dir) + path.sep) && existsSync(abs)) return abs;
		}
	}
	return null;
}

/**
 * Smart Zoom compares speech with the text on screen. A new project has not had its screen read yet, so that happens here,
 * once, on the recording that fills most of the timeline. Long recordings are sampled more loosely.
 */
export async function ensureScreenText(dir: string, project: Project, o: { signal?: AbortSignal; /** 0 to 1 */ done?: (part: number) => void } = {}): Promise<boolean> {
	if (existsSync(path.join(dir, 'ocr.json'))) return false;
	const seq = project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0], shown = new Map<string, number>();
	for (const c of seq?.videoTracks.flatMap((t) => t.clips) ?? []) { const it = project.items.find((i) => i.id === c.itemId); if (it?.kind === 'video' && it.path && existsSync(path.join(dir, it.path))) shown.set(it.id, (shown.get(it.id) ?? 0) + c.duration); }
	const main = [...shown].sort((a, b) => b[1] - a[1])[0]?.[0], item = project.items.find((i) => i.id === main);
	if (!item?.path) throw new Error('Smart Zoom needs a screen recording on the timeline.');
	if (!resolveSidecarRunner().available) throw new PackMissingError(preflightPack('ocr'));
	await sidecar(['cls_sidecar.ocr', path.join(dir, item.path), '--out', path.join(dir, 'ocr.json'), '--step', String(Math.max(0.5, Math.round((item.duration ?? 60) / 600 * 10) / 10))], undefined, { signal: o.signal, line: (l) => { const m = /^look: (\d+)\/(\d+)/.exec(l); if (m) o.done?.(Math.min(1, Number(m[1]) / Number(m[2]))); } });
	return true;
}

async function runSidecarSmartZoom(dir: string, videoPath: string | null, opts: SmartZoomOptions): Promise<{
	ok: boolean;
	mode: 'offline-deterministic';
	duration: number;
	motionSegments: number;
	proposals: SidecarSmartZoomProposal[];
}> {
	if (!existsSync(path.join(dir, 'words.json'))) {
		throw new Error('Smart Zoom needs a transcript first. Click Transcribe in the Text panel (or import an .srt file).');
	}
	if (!existsSync(path.join(dir, 'ocr.json'))) {
		throw new Error('Smart Zoom needs on-screen text (OCR) analysis for this project first.');
	}
	const paths = resolveAppPaths();
	const runner = resolveSidecarRunner();
	if (!runner.available) {
		const pre = preflightPack('ocr');
		throw new PackMissingError(pre);
	}

	const args = [...runner.baseArgs, '-m', 'cls_sidecar.smartzoom', '--project', dir];
	if (videoPath) args.push('--video', videoPath);
	if (opts.maxProposals && opts.maxProposals > 0) args.push('--max-proposals', String(opts.maxProposals));
	if (opts.minScore && opts.minScore > 0) args.push('--min-score', String(opts.minScore));
	if (opts.minGap && opts.minGap > 0) args.push('--min-gap', String(opts.minGap));

	const env = buildSidecarEnv(runner, paths, {
		CLS_OFFLINE: '1',
		HF_HUB_OFFLINE: '1',
	});
	const res = await run(runner.command, args, { cwd: runner.cwd || SIDECAR_DIR, env, maxBuffer: 8e6 }), said = res.stdout.toString('utf8');
	if (res.status !== 0) {
		const mapped = formatSidecarError(`${res.stderr}\n${said}${res.error ? `\n${res.error.message}` : ''}`, 'Smart zoom');
		throw new Error(mapped.error);
	}
	return JSON.parse(said) as {
		ok: boolean;
		mode: 'offline-deterministic';
		duration: number;
		motionSegments: number;
		proposals: SidecarSmartZoomProposal[];
	};
}

function mapSourceSpanToClip(
	clip: Clip,
	srcStart: number,
	srcEnd: number,
	minDur = 1.0,
): { seqStart: number; seqEnd: number } | null {
	const clipSrcStart = clip.srcIn;
	const clipSrcEnd = clip.srcIn + clip.duration * clip.speed;
	const a = Math.max(clipSrcStart, srcStart);
	const b = Math.min(clipSrcEnd, srcEnd);
	if (b - a < minDur * clip.speed) return null;

	const seqStart = clip.reverse
		? clip.start + (clipSrcEnd - b) / clip.speed
		: clip.start + (a - clipSrcStart) / clip.speed;
	const seqEnd = clip.reverse
		? clip.start + (clipSrcEnd - a) / clip.speed
		: clip.start + (b - clipSrcStart) / clip.speed;
	if (seqEnd - seqStart < minDur) return null;
	return { seqStart: r3(seqStart), seqEnd: r3(seqEnd) };
}

/** Build compiled Zoom (and optional stage Highlight) ops using existing Quick Effects builders. */
function compileOneProposal(
	project: Project,
	seq: Sequence,
	prop: SidecarSmartZoomProposal,
	seqStart: number,
	seqEnd: number,
	includeHighlights: boolean,
): SeqOp[] {
	const dur = r3(seqEnd - seqStart);
	const label = `Smart zoom · ${prop.targetText.slice(0, 28)}`;
	if (!includeHighlights || prop.kind !== 'zoom_highlight') {
		return zoomOps(project, seq, seqStart, dur, prop.zoomBox, label, 6, 10);
	}

	const groupId = `SZ_${prop.id}_${Math.round(seqStart * 100)}`;
	const stagePlace = pickTrack(project, seq, seqStart, dur, 'stage');
	const padBox = {
		x: Math.max(0, Math.round((prop.targetBox.x - 1) * 100) / 100),
		y: Math.max(0, Math.round((prop.targetBox.y - 0.8) * 100) / 100),
		w: Math.min(100, Math.round((prop.targetBox.w + 2) * 100) / 100),
		h: Math.min(100, Math.round((prop.targetBox.h + 1.6) * 100) / 100),
	};
	const hlOps: SeqOp[] = [
		...stagePlace.ops,
		{
			op: 'add_clip',
			seq: seq.id,
			track: stagePlace.track,
			at: seqStart,
			duration: dur,
			name: `Highlight · ${prop.targetText.slice(0, 24)}`,
			group: groupId,
			component: componentContent('Highlight', { shape: 'box' }, padBox, 'stage'),
			why: 'clickless smart zoom highlight',
		},
	];
	const midProject = applySeqOps(project, hlOps).project;
	const midSeq = midProject.sequences.find((s) => s.id === seq.id) ?? seq;
	const hlTrackIdx = midSeq.videoTracks.findIndex((t) => t.clips.some((c) => c.groupId === groupId));
	return [
		...hlOps,
		...zoomOps(midProject, midSeq, seqStart, dur, prop.zoomBox, label, 6, 10, groupId, Math.max(1, hlTrackIdx + 1)),
	];
}

/** Generate non-destructive clickless smart zoom proposals for an open project directory. */
export async function proposeSmartZoom(dir: string, project: Project, opts: SmartZoomOptions = {}): Promise<SmartZoomResult> {
	const seq = opts.seq ? project.sequences.find((s) => s.id === opts.seq) : activeSequence(project);
	if (!seq) throw new Error(`no sequence ${opts.seq}`);

	const itemMap = new Map(project.items.map((it) => [it.id, it]));
	const videoClips = allTracks(seq)
		.filter((t) => t.kind === 'video' && !t.hidden)
		.flatMap((t) => t.clips)
		.filter((c) => {
			if (!c.enabled || !c.itemId) return false;
			const it = itemMap.get(c.itemId);
			return !!it && it.kind === 'video';
		});

	const videoPath = pickPrimaryVideoFile(dir, project, seq);
	const raw = await runSidecarSmartZoom(dir, videoPath, opts);
	const includeHighlights = opts.includeHighlights ?? true;

	const proposals: CompiledSmartZoomProposal[] = [];
	const applyAllOps: SeqOp[] = [];
	let dryProject = structuredClone(project);

	for (const p of raw.proposals) {
		let mapped: { clipId: string; seqStart: number; seqEnd: number } | null = null;
		for (const c of videoClips) {
			const hit = mapSourceSpanToClip(c, p.start, p.end, 1.0);
			if (hit) {
				mapped = { clipId: c.id, ...hit };
				break;
			}
		}
		if (!mapped) continue;

		// Standalone ops (against the baseline project) for single-proposal testing/inspection
		const soloOps = compileOneProposal(project, seq, p, mapped.seqStart, mapped.seqEnd, includeHighlights);

		// Cumulative ops (against progressive dryProject) so applyAllOps cleanly creates adjustmentItem once & shares zoom tracks
		const drySeq = dryProject.sequences.find((s) => s.id === seq.id) ?? activeSequence(dryProject);
		const stepOps = compileOneProposal(dryProject, drySeq, p, mapped.seqStart, mapped.seqEnd, includeHighlights);
		dryProject = applySeqOps(dryProject, stepOps).project;
		applyAllOps.push(...stepOps);

		proposals.push({
			...p,
			start: mapped.seqStart,
			end: mapped.seqEnd,
			seqStart: mapped.seqStart,
			seqEnd: mapped.seqEnd,
			clipId: mapped.clipId,
			ops: soloOps,
		});
	}

	return {
		ok: true,
		seq: seq.id,
		mode: raw.mode,
		duration: raw.duration,
		motionSegments: raw.motionSegments,
		proposals,
		applyAllOps,
	};
}
