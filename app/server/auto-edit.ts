import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { applyPatch } from 'fast-json-patch';
import type { Probe } from '@cls/engine/src/seq/migrate';
import { activeSequence, allTracks, type Clip, type Project, type Track } from '@cls/engine/src/seq/schema';
import { Intent, type IntentName } from '../shared/intents';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { projectStyleProfile, StylePlan, type DeviceId } from '../shared/style';
import { captionWordsOps } from '../src/pro/quick';
import { invalidateContext, loadContext, type Ctx } from './context';
import { makeIntentContext, regions } from './intent-context';
import { previewIntentStep } from './intent-compiler';
import { loadStudio, probeFor, saveStudio, studioHistoryEntries, updateStudioHistory, type StudioHistory } from './studio';
import { assertStyleSpacing, autoRecipes, deviceForIntent, planProject, styleBindings, styleForSection, styleSectionAt, verifyStylePlan } from './style-plan';

const visualActions: readonly IntentName[] = ['zoom_on', 'highlight', 'spotlight', 'label', 'title', 'lower_third', 'combo'];
const reasonPrefix = 'Auto edit';

export const AutoEditInput = z.strictObject({
	version: z.string(),
	evidence: z.string(),
	steps: z.array(z.strictObject({ id: z.string().min(1), edit: Intent })).max(180),
	review: z.boolean().optional(),
	stylePlan: StylePlan.optional(),
});
export type AutoEditInput = z.infer<typeof AutoEditInput>;

const clipEnd = (clip: Clip) => clip.start + clip.duration;
const overlap = (a: Clip, b: Clip) => a.start < clipEnd(b) - 0.01 && b.start < clipEnd(a) - 0.01;
const zoomClip = (clip: Clip) => clip.effects.some((effect) => effect.enabled && effect.type === 'zoom');
const titleComponents = new Set(['Title', 'LowerThird', 'SlideTitle', 'TypewriterTitle', 'Stamp', 'TiltedLabel', 'Header']);

function apply(project: Project, ops: SeqOp[]) {
	const result = applySeqOps(project, ops, 'ai');
	const failed = result.notes.find((note) => !note.ok);
	if (failed) throw new Error(failed.message);
	return result.project;
}

/** Set up the usual sidecar footage and narration only when the sequence has no timeline clips. */
function foundation(project: Project, dir: string) {
	const seq = activeSequence(project);
	if (allTracks(seq).some((track) => track.clips.length)) return project;
	const lookup = probeFor(dir);
	const footagePath = 'media/footage.mp4';
	const footage = lookup(footagePath);
	if (!footage?.duration || !footage.width || !footage.height) throw new Error('Fresh auto-edit requires media/footage.mp4.');
	const voicePath = 'media/narration.m4a';
	const voice = lookup(voicePath);
	const ops: SeqOp[] = [
		{ op: 'set_sequence', width: footage.width, height: footage.height, fps: Math.round(footage.fps || seq.fps) },
	];
	const itemFor = (mediaPath: string, name: string, probe: Probe) => {
		const existing = project.items.find((item) => item.path?.replaceAll('\\', '/') === mediaPath && item.kind === probe.kind);
		if (existing) return existing.id;
		const base = 'auto-' + name.toLowerCase();
		let id = base;
		for (let index = 2; project.items.some((item) => item.id === id); index++) id = `${base}-${index}`;
		ops.push({ op: 'add_item', item: { id, name, path: mediaPath, ...probe, hasVideo: probe.kind === 'video' } });
		return id;
	};
	const footageId = itemFor(footagePath, 'Footage', footage);
	ops.push({ op: 'place', itemId: footageId, at: 0, srcIn: 0, srcOut: footage.duration, video: seq.videoTracks[0].id, audio: voice?.duration ? null : seq.audioTracks[0].id });
	if (voice?.duration) {
		const voiceId = itemFor(voicePath, 'Narration', voice);
		ops.push({ op: 'place', itemId: voiceId, at: 0, srcIn: 0, srcOut: Math.min(footage.duration, voice.duration), video: null, audio: seq.audioTracks[0].id });
	}
	return apply(project, ops);
}

/** A user can change an AI clip's properties without changing its origin label. */
export function userEditedClips(dir: string, project: Project, includeTemplates = false) {
	const sequenceId = project.activeSequence;
	const clipsOf = (value: Project) => {
		const sequence = value.sequences.find((candidate) => candidate.id === sequenceId);
		return new Map(sequence ? allTracks(sequence).flatMap((track) => track.clips.map((clip) => [clip.id, { clip, trackId: track.id }] as const)) : []);
	};
	const entries = studioHistoryEntries(dir);
	const history: StudioHistory = { undo: [], redo: [] };
	const appliedUserEdits = new Set<number>();
	for (const entry of entries) {
		const action = entry.action;
		const affected = action === 'undo' || action === 'redo' ? history[action].at(-1) : entry;
		if (affected?.author === 'user') {
			if (action === 'undo') appliedUserEdits.delete(affected.n);
			else appliedUserEdits.add(affected.n);
		}
		updateStudioHistory(history, entry);
	}
	const protectedIds = new Set<string>();
	let newer = clipsOf(project);
	const candidates = new Set([...newer.values()].filter(({ clip }) => clip.meta.origin === 'ai' || (includeTemplates && clip.meta.origin === 'template')).map(({ clip }) => clip.id));
	for (const entry of entries.reverse()) {
		if (!candidates.size) break;
		if (!entry.inverse) {
			// Older records cannot be reversed. Preserve unresolved AI clips if a legacy user edit touched the timeline.
			if (entries.some((item) => !item.inverse && item.author === 'user' && item.patch.some((op) => op.path.includes('/clips/')))) {
				for (const id of candidates) protectedIds.add(id);
			}
			break;
		}
		let earlier: typeof newer;
		try {
			project = applyPatch(project, entry.inverse, true, false).newDocument;
			earlier = clipsOf(project);
		} catch {
			for (const id of candidates) protectedIds.add(id);
			break;
		}
		for (const id of candidates) {
			const before = earlier.get(id), after = newer.get(id);
			if (appliedUserEdits.has(entry.n) && !isDeepStrictEqual(before, after)) {
				protectedIds.add(id);
				candidates.delete(id);
			} else if (!before || (before.clip.meta.reason !== after?.clip.meta.reason && after?.clip.meta.reason?.startsWith(reasonPrefix))) {
				candidates.delete(id);
			}
		}
		newer = earlier;
	}
	return protectedIds;
}

function discardGenerated(project: Project, edited: ReadonlySet<string>) {
	const seq = activeSequence(project);
	const adjustment = new Set(project.items.filter((item) => item.kind === 'adjustment').map((item) => item.id));
	const ops: SeqOp[] = [];
	const removed: string[] = [], protectedClips = new Map<string, Clip>();
	for (const track of allTracks(seq)) for (const clip of track.clips) {
		if (track.locked || clip.meta.locked || clip.meta.origin !== 'ai' || edited.has(clip.id)) {
			protectedClips.set(clip.id, clip);
			continue;
		}
		const overlay = clip.component || clip.graphic || (clip.itemId && adjustment.has(clip.itemId));
		const generatedAudio = track.kind === 'audio' && clip.meta.reason?.startsWith(reasonPrefix);
		if (overlay || generatedAudio) removed.push(clip.id);
	}
	if (removed.length) ops.push({ op: 'delete', ids: removed, alone: true, ripple: false });
	return { project: apply(project, ops), removed, protectedClips };
}

const evidenceKey = (context: Ctx) => createHash('sha256').update(JSON.stringify(context)).digest('hex');
function readEvidence(dir: string) {
	invalidateContext(dir);
	return loadContext(dir);
}

export function autoEditSnapshot(dir: string) {
	const loaded = loadStudio(dir);
	const project = foundation(loaded.project, dir);
	const raw = readEvidence(dir);
	const context = makeIntentContext(project, raw);
	return {
		version: loaded.version, evidence: evidenceKey(raw), duration: context.duration, fps: context.sequence.fps,
		words: context.words,
		screen: context.screen.filter((element) => element.rect.y >= 6),
		regions: Object.keys(regions),
		recipes: autoRecipes.map(({ id, label }) => ({ id, label })),
		styleProfile: projectStyleProfile(project), styleBindings,
	};
}

function intersectingTitles(a: Clip, b: Clip) {
	const x = a.component, y = b.component;
	if (!x || !y || x.space !== y.space || !titleComponents.has(x.component) || !titleComponents.has(y.component)) return false;
	const boxes = [x.box, y.box];
	const width = Math.min(...boxes.map((box) => box.x + box.w)) - Math.max(...boxes.map((box) => box.x));
	const height = Math.min(...boxes.map((box) => box.y + box.h)) - Math.max(...boxes.map((box) => box.y));
	return width > 0 && height > 0 && width * height > Math.min(...boxes.map((box) => box.w * box.h)) * 0.15;
}

function collision(newClips: Clip[], tracks: Track[]) {
	for (const clip of newClips) {
		for (const track of tracks) {
			if (track.hidden) continue;
			for (const existing of track.clips) {
				if (!existing.enabled || !overlap(clip, existing)) continue;
				if ((zoomClip(clip) && zoomClip(existing)) || intersectingTitles(clip, existing)) return existing;
			}
		}
	}
	return undefined;
}

export async function compileAutoEdit(dir: string, body: unknown, commit = false) {
	const input = AutoEditInput.parse(body);
	const loaded = loadStudio(dir);
	const context = readEvidence(dir);
	if (loaded.version !== input.version || evidenceKey(context) !== input.evidence) throw new Error('The project or its analysis changed during auto-edit. Run it again.');
	if (input.steps.length !== new Set(input.steps.map(({ id }) => id)).size) throw new Error('Auto-edit steps need unique IDs.');
	const plan = discardGenerated(foundation(loaded.project, dir), userEditedClips(dir, loaded.project));
	let project = plan.project;
	const grounded = makeIntentContext(project, context);
	const stylePlan = input.stylePlan;
	if (stylePlan) {
		verifyStylePlan(project, stylePlan, grounded.duration);
		project = planProject(project, stylePlan);
	}
	const generation = createHash('sha256').update(loaded.version).digest('hex').slice(0, 10);
	const accepted: { id: string; intent: IntentName; at: number; end: number; summary: string; clips: string[]; device?: DeviceId; anchor?: number }[] = [];
	const issues: { id: string; message: string }[] = [];
	for (const { id, edit } of input.steps) {
		try {
			if (!visualActions.includes(edit.intent)) throw new Error('Auto-edit accepts visual intents only.');
			if (edit.intent === 'combo' && !autoRecipes.some((recipe) => recipe.id === edit.recipe)) throw new Error('Select a recipe from the auto-edit catalogue.');
			const ref = 'from' in edit ? edit.from : 'at' in edit ? edit.at : undefined;
			const anchor = typeof ref === 'number' ? ref : grounded.words.find(({ id: word }) => word === ref)?.start;
			const section = anchor === undefined ? undefined : styleSectionAt(stylePlan, anchor);
			const profile = stylePlan ? styleForSection(project, section) : undefined;
			const device = deviceForIntent(edit, section?.devices, profile);
			if (stylePlan && (!section || !device || !section.devices.includes(device))) throw new Error('The selected device or anchor is outside the section style.');
			const change = await previewIntentStep(project, edit, { dir, context, style: profile, device, sectionStart: section?.startSec });
			const newIds = change.notes.flatMap((note) => note.op.op === 'add_clip' && note.id ? [note.id] : []);
			const after = allTracks(activeSequence(change.project));
			const added = after.flatMap((track) => track.clips.filter((clip) => newIds.includes(clip.id)));
			if (!added.length) throw new Error('This visual did not add a rendered clip.');
			const visuals = added.filter((clip) => clip.meta.audioType !== 'sfx');
			if (!visuals.length) throw new Error('This visual did not add a picture clip.');
			const at = Math.min(...visuals.map((clip) => clip.start));
			if (section && profile && device) assertStyleSpacing(profile, section, device, at, accepted);
			const hit = collision(added, activeSequence(project).videoTracks);
			if (hit) throw new Error('This visual overlaps ' + hit.name + ' (' + hit.id + '). Use a different spoken anchor or effect.');
			project = ownCopy(change.project);
			for (const track of allTracks(activeSequence(project))) for (const clip of track.clips) if (newIds.includes(clip.id)) clip.meta.reason = reasonPrefix + ' · ' + generation + ' · ' + id;
			accepted.push({
				id, intent: edit.intent, at, anchor, device, end: Math.max(...added.map(clipEnd)),
				summary: change.summaries[0], clips: newIds,
			});
		} catch (error) {
			issues.push({ id, message: error instanceof Error ? error.message : String(error) });
		}
	}
	if (stylePlan && !accepted.length) project = planProject(foundation(loaded.project, dir), stylePlan);
	const seq = activeSequence(project);
	if (stylePlan && stylePlan.captions !== 'none' && grounded.words.length &&
		!seq.captionTracks.some((track) => track.segments.length) && !seq.videoTracks.some((track) => track.clips.some((clip) => clip.component?.component === 'Captions'))) {
		const style = projectStyleProfile(project);
		const config = style.text.captions;
		const words = grounded.words.map((word) => ({ ...word, text: config.case === 'lower' ? word.text.toLowerCase() : word.text }));
		const ops = captionWordsOps(project, seq, words, { style: stylePlan.captions, position: config.position, uppercase: config.case === 'upper', maxWords: Math.min(10, config.maxWords), color: config.highlight ? 'accent' : 'text' }, grounded.duration);
		for (const op of ops) if (op.op === 'add_clip' && op.component) {
			op.component.look = style.look;
			op.why = reasonPrefix + ' · captions';
			op.provenance = { device: 'captions', intent: { intent: 'captions' }, intentGroup: `${seq.id}:generated-captions`, intentAt: op.at };
		}
		project = apply(project, ops);
	}
	const currentClips = new Map(allTracks(activeSequence(project)).flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)));
	for (const [id, previous] of plan.protectedClips) {
		if (!isDeepStrictEqual(previous, currentClips.get(id))) throw new Error('A protected clip would change: ' + id);
	}
	if (commit && issues.length) throw new Error('The checked plan could not be reproduced. ' + issues[0].message);
	if (commit && evidenceKey(readEvidence(dir)) !== input.evidence) throw new Error('The analysis changed during auto-edit. Run it again.');
	const changed = accepted.length > 0 || !!stylePlan;
	const version = commit && changed
		? saveStudio(dir, project, loaded.project, loaded.version, 'ai', 'Auto edit · ' + accepted.length + ' checked visuals').version
		: loaded.version;
	const frames: { id: string; at: number; dataUri: string }[] = [];
	if (input.review && !commit && accepted.length) {
		const { intentFrame } = await import('./intent-frame');
		const selected = [...new Set([0, Math.floor(accepted.length / 2), accepted.length - 1])];
		for (const index of selected) {
			const visual = accepted[index];
			const at = (visual.at + visual.end) / 2;
			frames.push({ id: visual.id, at, dataUri: await intentFrame(dir, project, at) });
		}
	}
	return { version, accepted, issues, frames, removed: accepted.length ? plan.removed : [], preserved: plan.protectedClips.size, committed: commit && changed };
}
