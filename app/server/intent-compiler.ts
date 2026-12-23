import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { EnterPreset } from '@cls/engine/src/edd/schema';
import { TRANSITIONS } from '@cls/engine/src/seq/defs';
import { isAnimated } from '@cls/engine/src/seq/keyframes';
import { cameraViewAt } from '@cls/engine/src/seq/render';
import { activeSequence, allTracks, type Clip, type Project } from '@cls/engine/src/seq/schema';
import { Intent, IntentPlan, type IntentRegion } from '../shared/intents';
import { applySeqOps, seqDuration, type SeqNote, type SeqOp } from '../shared/seqops';
import { type DeviceId, type StyleProfile } from '../shared/style';
import { isTall, sizeIn } from '../shared/shape';
import { ADD_TILES, defaultBoxFor, EFFECT_TILES, labelOps, pickTrack, sfxClipOps, tileOps, zoomOps } from '../src/pro/quick';
import { COMBOS, compileComboOps } from '../src/pro/combos';
import { loadContext, type Ctx } from './context';
import { designElement, type DesignArgs } from './elements';
import { makeIntentContext, regions, type IntentContext } from './intent-context';
import { deviceForIntent } from './style-plan';

type Time = number | string;
type Window = { at: number; end: number };
type Target = { box: IntentRegion; label: string; since?: number; until?: number };
type Span = [number, number];
type Settings = { dir: string; time?: number; context?: Ctx; route?: DesignArgs['route']; style?: StyleProfile; device?: DeviceId; sectionStart?: number };
type StepChange = { ops: SeqOp[]; summary: string; target?: Target; window?: Window };

export class IntentError extends Error {
	constructor(readonly step: number, message: string) { super(message); }
}

export interface IntentPreview {
	project: Project;
	ops: SeqOp[];
	notes: SeqNote[];
	summaries: string[];
	checks: string[];
}

const clipEnd = (clip: Clip) => clip.start + clip.duration;
const atFrame = (time: number, fps: number) => Math.round(time * fps) / fps;
const editable = ({ track, clip }: IntentContext['clips'][number]) => !track.locked && !clip.meta.locked;
const intersect = (a: IntentRegion, b: IntentRegion) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inFrame = ({ x, y, w, h }: IntentRegion) => [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 100.01 && y + h <= 100.01;

function resolveTime(ctx: IntentContext, ref?: Time, fallback = ctx.time): number {
	let value: number | undefined;
	if (typeof ref === 'number') value = ref;
	else if (ref === undefined) value = fallback;
	else if (ref === 'start') value = 0;
	else if (ref === 'end') value = ctx.duration;
	else if (ref === 'playhead') value = ctx.time;
	else if (ref === 'in') value = ctx.sequence.inPoint ?? undefined;
	else if (ref === 'out') value = ctx.sequence.outPoint ?? undefined;
	else value = ctx.words.filter((word) => word.id === ref).reduce<number | undefined>((best, word) => best === undefined || Math.abs(word.start - ctx.time) < Math.abs(best - ctx.time) ? word.start : best, undefined);
	if (value === undefined || value < 0 || value > ctx.duration + 0.0001) throw new Error(`Time ${ref ?? value} is unavailable in this sequence.`);
	return atFrame(value, ctx.sequence.fps);
}

function resolveTarget(ctx: IntentContext, ref: string | IntentRegion, refTime: number): Target {
	if (typeof ref !== 'string') {
		if (!inFrame(ref)) throw new Error('The region must fit in the frame.');
		return { box: ref, label: 'specified region' };
	}
	if (Object.hasOwn(regions, ref)) return { box: regions[ref], label: ref.slice('region:'.length) };
	const found = ctx.clips.find(({ clip }) => clip.id === ref);
	if (found) {
		if (found.track.kind !== 'video' || found.track.hidden || !found.clip.enabled || refTime < found.clip.start || refTime >= clipEnd(found.clip)) throw new Error(`Clip ${ref} is off screen at ${refTime.toFixed(2)} s.`);
		return { box: found.clip.component?.box ?? regions['region:center'], label: found.clip.name || ref, since: found.clip.start, until: clipEnd(found.clip) };
	}
	const text = ctx.screen.find((el) => el.id === ref && el.from <= refTime && refTime < el.to);
	if (!text) throw new Error(`Target ${ref} is off screen at ${refTime.toFixed(2)} s. Choose a visible OCR id or a frame region.`);
	return { box: text.rect, label: text.text, since: Math.min(refTime, text.observedFrom ?? text.from), until: text.to };
}

function clipFor(ctx: IntentContext, id: string) {
	const entry = ctx.clips.find(({ clip }) => clip.id === id);
	if (!entry || !editable(entry)) throw new Error(`Clip ${id} is missing or locked.`);
	return entry;
}

function trackFor(ctx: IntentContext, id: string, kind?: 'audio' | 'video') {
	const track = allTracks(ctx.sequence).find((entry) => entry.id === id && (!kind || entry.kind === kind));
	if (!track || track.locked) throw new Error(`Track ${id} is missing or locked.`);
	return track;
}

function windowAt(ctx: IntentContext, at: number, requested: number, until?: number, minimum = 0.1): Window {
	const end = atFrame(Math.min(at + requested, ctx.duration, until ?? ctx.duration), ctx.sequence.fps);
	if (end - at < minimum - 1e-5) throw new Error(`The interval at ${at.toFixed(2)} s is too short. It needs ${minimum.toFixed(2)} s.`);
	return { at, end };
}

function titlePoint(ctx: IntentContext, span: Window, size: { w: number; h: number }, lower: boolean) {
	const visible = ctx.screen.filter((el) => el.from < span.end && el.to > span.at);
	const overlays = ctx.clips.filter(({ track, clip }) => !track.hidden && clip.enabled && clip.component?.space === 'screen' && clip.start < span.end && clipEnd(clip) > span.at);
	const tall = isTall(ctx.sequence), corners = lower ? (tall ? [{ x: 45, y: 70 }, { x: 45, y: 18 }] : [{ x: 27, y: 82 }, { x: 72, y: 82 }, { x: 27, y: 20 }]) : tall ? [{ x: 50, y: 44 }, { x: 50, y: 68 }, { x: 50, y: 20 }] : [{ x: 50, y: 50 }, { x: 50, y: 77 }, { x: 50, y: 25 }];
	return corners.map((point) => {
		const box = { x: point.x - size.w / 2, y: point.y - size.h / 2, ...size };
		return { point, cost: visible.reduce((sum, el) => sum + intersect(box, el.rect), 0) + overlays.reduce((sum, { clip }) => sum + 2 * intersect(box, clip.component!.box), 0) };
	}).sort((a, b) => a.cost - b.cost)[0].point;
}

function captionSegments(ctx: IntentContext, at: number, end: number) {
	const output: { start: number; end: number; text: string }[] = [];
	let segment: typeof output[number] | undefined;
	for (const word of ctx.words) {
		if (word.end <= at || word.start >= end) continue;
		const start = Math.max(at, atFrame(word.start, ctx.sequence.fps)), stop = Math.min(end, atFrame(word.end, ctx.sequence.fps));
		if (stop <= start) continue;
		if (!segment || segment.text.length + word.text.length + 1 > 42 || start - segment.end > 0.6 || stop - segment.start > 3) {
			segment = { start, end: stop, text: word.text };
			output.push(segment);
		} else {
			segment.text += ` ${word.text}`;
			segment.end = Math.max(segment.end, stop);
		}
	}
	return output;
}

function mergedSpans(spans: Span[]): Span[] {
	const result: Span[] = [];
	for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
		const last = result.at(-1);
		if (last && start <= last[1] + 0.001) last[1] = Math.max(last[1], end);
		else result.push([start, end]);
	}
	return result;
}

function projectSound(project: Project, role: string) {
	const normalized = role.replaceAll('_', ' ');
	const item = project.items.find((entry) => entry.kind === 'audio' && entry.path && entry.duration && entry.name.toLowerCase().replaceAll('_', ' ').includes(normalized));
	return item?.path && item.duration ? { path: item.path, duration: item.duration, name: item.name, role } : null;
}

async function stepOps(project: Project, ctx: IntentContext, step: Intent, settings: Settings): Promise<StepChange> {
	const s = ctx.sequence;
	const style = settings.style ?? project.style?.profile;
	const lead = (anchor: number, target?: Target) => settings.style
		? atFrame(Math.max(0, settings.sectionStart ?? 0, target?.since ?? 0, anchor - settings.style.pacing.leadSec), s.fps) : anchor;
	const hold = (requested: number) => settings.style ? Math.min(requested, settings.style.pacing.maxHoldSec) : requested;
	switch (step.intent) {
		case 'zoom_on': case 'highlight': case 'spotlight': case 'label': case 'blur': {
			if (step.intent === 'blur' && typeof step.target === 'string' && step.until === undefined && step.duration === undefined && ctx.clips.some(({ clip }) => clip.id === step.target)) {
				const { clip, track } = clipFor(ctx, step.target);
				if (track.kind !== 'video') throw new Error(`Clip ${clip.id} has no picture to blur.`);
				return { ops: [{ op: 'add_effect', ids: [clip.id], type: 'gaussian_blur', params: { blurriness: 12 } }], summary: `Blurred ${clip.name || clip.id}` };
			}
			const anchor = resolveTime(ctx, step.from);
			const target = resolveTarget(ctx, step.target, anchor);
			const at = lead(anchor, target);
			const explicitEnd = step.until === undefined ? undefined : resolveTime(ctx, step.until);
			const requested = explicitEnd !== undefined ? explicitEnd - at : step.duration ?? 2.5;
			const zoomHold = style?.camera.zoom.holdSec;
			const duration = step.intent === 'zoom_on' && zoomHold && settings.style
				? Math.min(requested, zoomHold[1] + (style!.camera.zoom.inFrames + style!.camera.zoom.outFrames) / s.fps) : requested;
			const window = windowAt(ctx, at, hold(duration), target.until, step.intent === 'zoom_on' ? 0.65 : 0.2);
			const len = window.end - at;
			let ops: SeqOp[];
			if (step.intent === 'zoom_on') {
				const box = target.box;
				const size = Math.min(94, Math.max(30, box.w * 1.5, box.h * 1.5));
				const crop = { x: Math.max(0, Math.min(100 - size, box.x + box.w / 2 - size / 2)), y: Math.max(0, Math.min(100 - size, box.y + box.h / 2 - size / 2)), w: size, h: size };
				ops = zoomOps(project, s, at, len, crop);
			} else if (step.intent === 'label') {
				const placement = pickTrack(project, s, at, len, 'stage');
				const label = labelOps(project, s, at, target.box, step.text ?? target.label).at(-1);
				if (label?.op !== 'add_clip') throw new Error('Could not place a label.');
				ops = [...placement.ops, { ...label, track: placement.track, duration: len,
					component: { ...label.component, props: { ...(label.component?.props as object), ...(style ? { outline: style.text.labels.outline } : {}) } },
				}];
			} else {
				const tileId = step.intent === 'highlight' ? `hl-${step.style === 'circle' ? 'ellipse' : step.style ?? 'box'}` : step.intent;
				const tile = EFFECT_TILES.find((entry) => entry.id === tileId);
				if (!tile) throw new Error(`Unknown visual style ${tileId}.`);
				const recipe = step.intent === 'highlight' ? style?.devices.highlight?.recipe : step.intent === 'spotlight' ? style?.devices.spotlight?.recipe : style?.devices.blur_region?.recipe;
				ops = tileOps(project, s, { ...tile, len, props: { ...tile.props, ...recipe } }, { time: at, region: target.box });
			}
			const action = { zoom_on: 'Zoomed on', highlight: 'Highlighted', spotlight: 'Spotlit', label: 'Labelled', blur: 'Blurred' }[step.intent];
			return { ops, target, window, summary: `${action} ${target.label} at ${at.toFixed(2)} s for ${len.toFixed(2)} s` };
		}
		case 'title': case 'lower_third': case 'element': {
			const at = step.intent === 'element' ? resolveTime(ctx, step.at) : lead(resolveTime(ctx, step.at));
			const text = step.intent === 'title' ? step.text : step.intent === 'lower_third' ? `${step.title} ${step.subtitle ?? ''}`.trim() : step.brief;
			const readable = step.intent === 'element' ? 1 : text.split(/\s+/).length / 3;
			const window = windowAt(ctx, at, hold(step.duration ?? Math.max(2.5, readable + 0.4)), undefined, readable);
			const len = window.end - at;
			if (step.intent === 'element') {
				const result = await designElement({ dir: settings.dir, brief: step.brief, time: at, duration: len, route: settings.route });
				if (!result.ok || !result.spec) throw new Error(result.say);
				const track = pickTrack(project, s, at, len, 'screen');
				const point = titlePoint(ctx, window, { w: 24, h: 35 }, false);
				return { ops: [...track.ops, { op: 'add_clip', track: track.track, at, duration: len, name: result.spec.name, component: { component: 'Generated', props: { spec: result.spec, params: result.params }, box: { x: point.x - 12, y: point.y - 17.5, w: 24, h: 35 }, space: 'screen', enter: { preset: 'fade', durationFrames: 8 } } }], window, summary: `Placed ${result.spec.name} at ${at.toFixed(2)} s` };
			}
			const lower = step.intent === 'lower_third';
			const tile = ADD_TILES.find((entry) => entry.id === (lower ? 'lower-third' : 'title'))!;
			const title = style?.text.titles;
			const titleRecipe = style?.devices.title?.recipe;
			const component = lower ? tile.component! : titleRecipe?.component ?? title?.component ?? tile.component!;
			const copy = (value: string) => title?.case === 'upper' ? value.toUpperCase() : title?.case === 'lower' ? value.toLowerCase() : value;
			const content = lower ? { title: step.title, subtitle: step.subtitle ?? '' } : style ? { text: copy(step.text), title: copy(step.text) } : { text: step.text };
			const { w, h } = component === tile.component ? tile.size! : defaultBoxFor(component);
			const size = { w, h };
			const result = tileOps(project, s, { ...tile, component, size, props: { ...content, ...titleRecipe }, len }, { time: at, point: titlePoint(ctx, window, sizeIn(ctx.sequence, size), lower) });
			const entrance = EnterPreset.safeParse(title?.enter);
			const ops = result.map((op) => !lower && entrance.success && op.op === 'add_clip' && op.component
				? { ...op, component: { ...op.component, enter: { ...(op.component.enter as object), preset: entrance.data } } } : op);
			return { ops, window, summary: `Placed “${text}” at ${at.toFixed(2)} s for ${len.toFixed(2)} s` };
		}
		case 'cut': {
			const at = resolveTime(ctx, step.at);
			const track = step.track ? trackFor(ctx, step.track) : s.videoTracks.find((entry) => !entry.locked && !entry.hidden && entry.clips.some((clip) => clip.itemId && clip.start < at && clipEnd(clip) > at));
			const entries = step.clip ? [clipFor(ctx, step.clip)] : ctx.clips.filter((entry) => entry.track === track && editable(entry));
			if (step.track && entries.some((entry) => entry.track !== track)) throw new Error(`Clip ${step.clip} is not on track ${step.track}.`);
			const ids = entries.filter(({ clip }) => clip.start < at && clipEnd(clip) > at).map(({ clip }) => clip.id);
			if (!ids.length) throw new Error('There is no editable footage to cut at that time.');
			return { ops: [{ op: 'razor', at, ids }], summary: `Cut at ${at.toFixed(2)} s` };
		}
		case 'remove': {
			const from = resolveTime(ctx, step.from), to = resolveTime(ctx, step.to);
			if (to <= from) throw new Error('The end of the removal must follow the start.');
			return { ops: [{ op: step.ripple === false ? 'lift' : 'extract', from, to }], summary: `Removed ${(to - from).toFixed(2)} s starting at ${from.toFixed(2)} s` };
		}
		case 'delete_clip': {
			const { clip } = clipFor(ctx, step.clip_id);
			return { ops: [{ op: 'delete', ids: [clip.id], alone: true, ripple: step.ripple === true }], summary: `${step.ripple ? 'Ripple deleted' : 'Deleted'} ${clip.name || clip.id}` };
		}
		case 'set_text': {
			const { clip } = clipFor(ctx, step.clip_id);
			if (clip.component) {
				const props = clip.component.props;
				const key = step.field ?? (['text', 'title', 'label'] as const).find((field) => typeof props[field] === 'string');
				if (!key || typeof props[key] !== 'string') throw new Error('This clip has no editable text in the requested field.');
				return { ops: [{ op: 'set_clip', id: clip.id, alone: true, props: { [key]: step.text } }], summary: `Changed the text of ${clip.name || clip.id}` };
			}
			const layers = clip.graphic?.layers;
			const candidates = layers?.filter((layer) => layer.type === 'text' && (!step.layer_id || layer.id === step.layer_id));
			if (!layers || candidates?.length !== 1) throw new Error('Choose a single editable text layer in this graphic.');
			const updated = layers.map((layer) => layer === candidates[0] ? { ...candidates[0], text: step.text } : layer);
			return { ops: [{ op: 'set_clip', id: clip.id, alone: true, graphic: { layers: updated } }], summary: `Changed the text of ${clip.name || clip.id}` };
		}
		case 'move_clip': {
			const { clip, track } = clipFor(ctx, step.clip_id);
			const destination = step.track ? trackFor(ctx, step.track, track.kind) : track;
			const tracks = track.kind === 'video' ? s.videoTracks : s.audioTracks;
			const at = resolveTime(ctx, step.at, clip.start);
			if (destination.clips.some((other) => other.id !== clip.id && other.start < at + clip.duration - 0.001 && clipEnd(other) > at + 0.001)) throw new Error(`The move would overwrite a clip on ${destination.id}.`);
			const shift = tracks.indexOf(destination) - tracks.indexOf(track);
			return { ops: [{ op: 'move', ids: [clip.id], delta: at - clip.start, trackDelta: track.kind === 'video' ? shift : -shift, mode: 'overwrite', alone: true }], summary: `Moved ${clip.name || clip.id} to ${destination.id} at ${at.toFixed(2)} s` };
		}
		case 'reposition': {
			const { clip, track } = clipFor(ctx, step.clip_id);
			if (!clip.component || track.kind !== 'video') throw new Error('This clip has no editable on-screen box.');
			if (!inFrame({ ...clip.component.box, ...step.box })) throw new Error('The updated box must fit in the frame.');
			return { ops: [{ op: 'set_clip', id: clip.id, alone: true, box: step.box }], summary: `Repositioned ${clip.name || clip.id}` };
		}
		case 'remove_silences': {
			const from = resolveTime(ctx, step.from, 0), until = resolveTime(ctx, step.until, ctx.duration);
			const speech = mergedSpans(ctx.words.filter((word) => word.end > from && word.start < until).map((word) => [word.start, word.end]));
			const gaps = speech.slice(1).flatMap(([start], index) => start - speech[index][1] >= (step.min_gap ?? 0.7) ? [[speech[index][1] + 0.12, start - 0.12] as Span] : []);
			const ops: SeqOp[] = gaps.reverse().filter(([a, b]) => a >= from && b <= until && b - a >= 1 / s.fps).map(([a, b]) => ({ op: 'extract', from: a, to: b }));
			if (!ops.length) throw new Error('There are no transcript pauses of that length in the range.');
			return { ops, summary: `Removed ${ops.length} pauses between spoken words` };
		}
		case 'speed': {
			const { clip } = clipFor(ctx, step.clip_id);
			if (step.from !== undefined || step.until !== undefined) {
				// Only a stretch of the clip: cut it out, change its speed and let everything after it close up.
				const from = Math.max(clip.start, resolveTime(ctx, step.from, clip.start)), to = Math.min(clip.start + clip.duration, resolveTime(ctx, step.until, clip.start + clip.duration));
				if (to - from < 0.2) throw new Error(`The range ${from.toFixed(2)} to ${to.toFixed(2)} s is not inside ${clip.name || clip.id}.`);
				const cuts: SeqOp[] = [from, to].filter((at) => at > clip.start + 0.02 && at < clip.start + clip.duration - 0.02).map((at) => ({ op: 'razor', at, ids: [clip.id] }) as SeqOp);
				const ops: SeqOp[] = [];
				let after = project, target = clip.id;
				for (const cut of cuts) {
					const covering = allTracks(activeSequence(after)).flatMap((track) => track.clips.map((c) => ({ track, c }))).find(({ track, c }) => track.id === clipFor(ctx, step.clip_id).track.id && 'at' in cut && c.start < (cut as { at: number }).at && c.start + c.duration > (cut as { at: number }).at);
					const op = { ...cut, ids: [covering?.c.id ?? target] } as SeqOp;
					ops.push(op);
					after = applySeqOps(after, [op]).project;
				}
				const trackId = clipFor(ctx, step.clip_id).track.id;
				const part = allTracks(activeSequence(after)).find((track) => track.id === trackId)?.clips.find((c) => Math.abs(c.start - from) < 0.05);
				if (!part) throw new Error('Could not isolate that range.');
				target = part.id;
				return { ops: [...ops, { op: 'set_clip', id: target, speed: step.factor, maintainPitch: true, ripple: true }], summary: `Set ${from.toFixed(1)} to ${to.toFixed(1)} s to ${Math.round(step.factor * 100)}% speed` };
			}
			return { ops: [{ op: 'set_clip', id: clip.id, speed: step.factor, maintainPitch: true }], summary: `Set ${clip.name || clip.id} to ${Math.round(step.factor * 100)}% speed` };
		}
		case 'transition': {
			const id = ctx.cuts.find((cut) => cut.id === step.target)?.clipId ?? step.target;
			const { clip, track } = clipFor(ctx, id);
			const spec = TRANSITIONS.find((transition) => transition.type === step.type);
			if (spec?.kind !== track.kind) throw new Error(`${step.type} cannot be applied to ${track.name}.`);
			return { ops: [{ op: 'set_transition', id, type: step.type, duration: Math.min(step.duration ?? 0.6, clip.duration), side: step.side ?? 'in' }], summary: `Added ${step.type.replaceAll('_', ' ')} to ${clip.name || id}` };
		}
		case 'captions': {
			const from = resolveTime(ctx, step.from, 0), to = resolveTime(ctx, step.until, ctx.duration);
			const segments = captionSegments(ctx, from, to);
			if (!segments.length) throw new Error('The transcript has no words in that range.');
			const track = s.captionTracks[0];
			const keep = track?.segments.flatMap((caption) => {
				if (caption.end <= from || caption.start >= to) return [caption];
				return [
					...(caption.start < from ? [{ ...caption, end: from }] : []),
					...(caption.end > to ? [{ ...caption, start: to }] : []),
				];
			}) ?? [];
			const style = step.style === 'large' ? { size: Math.round(s.height * 0.07) } : step.style === 'high_contrast' ? { color: '#ffffff', background: { color: '#141414', padding: 10, radius: 6 } } : undefined;
			return { ops: [{ op: 'set_captions', track: track?.id, segments: [...keep, ...segments].sort((a, b) => a.start - b.start), style, enabled: true }], summary: `Created ${segments.length} timed captions` };
		}
		case 'duck_music': {
			const dialogue = trackFor(ctx, step.under, 'audio');
			const music = step.music ? trackFor(ctx, step.music, 'audio') : s.audioTracks.find((track) => track !== dialogue && !track.locked && track.clips.some((clip) => clip.meta.audioType === 'music'));
			if (!music || music === dialogue) throw new Error('Choose a separate editable music track.');
			const dialogueSpans = dialogue.clips.filter((clip) => clip.enabled).map((clip): Span => [clip.start, clipEnd(clip)]);
			const spoken = ctx.words.length ? dialogueSpans.flatMap(([start, end]) => ctx.words.filter((word) => word.start < end && word.end > start).map((word): Span => [Math.max(start, word.start), Math.min(end, word.end)])) : dialogueSpans;
			const ramp = 0.12;
			const speech = mergedSpans(spoken.map(([start, end]): Span => [start - 0.15 - ramp, end + 0.15 + ramp]));
			const ops: SeqOp[] = music.clips.filter((clip) => !clip.meta.locked && clip.enabled).flatMap((clip) => {
				const spans = speech.filter(([start, end]) => start < clipEnd(clip) && end > clip.start);
				if (!spans.length) return [];
				const volume = clip.effects.find((entry) => entry.type === 'volume');
				const level = volume?.params.level;
				if (volume?.enabled === false || volume?.params.bypass === true || isAnimated(level)) throw new Error(`Music clip ${clip.name || clip.id} has bypassed volume or existing level automation.`);
				const base = typeof level === 'number' ? level : 0;
				const points = new Map<number, number>();
				for (const [start, end] of spans) {
					for (const time of [start, start + ramp, end - ramp, end]) {
						const clamped = Math.max(clip.start, Math.min(clipEnd(clip), time));
						const depth = Math.max(0, Math.min(1, (clamped - start) / ramp, (end - clamped) / ramp));
						points.set(clamped - clip.start, Math.max(-96, base - 14 * depth));
					}
				}
				return [{ op: 'set_keyframes', id: clip.id, effect: 'volume', param: 'level', keyframes: [...points].map(([t, v]) => ({ t, v, i: 'linear' })) }];
			});
			if (!ops.length) throw new Error('There is no editable music under the dialogue.');
			return { ops, summary: `Ducked ${music.name} during speech on ${dialogue.name}` };
		}
		case 'combo': {
			const recipe = COMBOS.find((entry) => entry.id === step.recipe);
			if (!recipe) throw new Error(`Unknown Quick Effect combo ${step.recipe}.`);
			const anchor = resolveTime(ctx, step.at);
			const target = step.target ? resolveTarget(ctx, step.target, anchor) : undefined;
			const at = lead(anchor, target);
			const steps = recipe.steps.map((part) => part.kind === 'component' && step.text && 'text' in part.props ? { ...part, props: { ...part.props, text: step.text } } : part);
			const missing = new Set<string>();
			const resolved = compileComboOps(project, s, { ...recipe, steps }, { time: at, region: target?.box }, (role) => {
				const sound = projectSound(project, role);
				if (!sound) missing.add(role.replaceAll('_', ' '));
				return sound;
			});
			const end = Math.min(ctx.duration, target?.until ?? ctx.duration);
			if (resolved.ops.some((op) => op.op === 'add_clip' && op.at + op.duration > end + 0.001)) throw new Error('The combo needs a longer visible interval.');
			const prefix = `intent:${recipe.id}:${Math.round(at * s.fps)}`;
			const used = new Set(ctx.clips.map(({ clip }) => clip.groupId));
			let group = prefix;
			for (let suffix = 2; used.has(group); suffix++) group = `${prefix}:${suffix}`;
			const ops = resolved.ops.map((op) => op.op === 'add_clip' && op.group === resolved.groupId ? { ...op, group } : op);
			const soundNote = missing.size ? ` · import sounds for ${[...missing].join(', ')}` : '';
			return { ops, summary: `Placed ${recipe.label} at ${at.toFixed(2)} s${soundNote}` };
		}
		case 'marker': {
			const at = resolveTime(ctx, step.at);
			return { ops: [{ op: 'add_marker', at, name: step.name }], summary: `Added marker “${step.name}” at ${at.toFixed(2)} s` };
		}
		case 'mute': case 'volume': {
			const track = trackFor(ctx, step.track, 'audio');
			if (step.intent === 'mute') return { ops: [{ op: 'set_track', id: track.id, muted: step.muted ?? true }], summary: `${step.muted === false ? 'Unmuted' : 'Muted'} ${track.name}` };
			const volume = step.absolute ? step.db : track.volume + step.db;
			return { ops: [{ op: 'set_track', id: track.id, volume }], summary: `Set ${track.name} to ${volume} dB` };
		}
	}
}

function footageCoverage(project: Project, exceptClip?: string) {
	const items = new Set(project.items.filter((item) => item.kind === 'video' || item.kind === 'image').map((item) => item.id));
	return mergedSpans(activeSequence(project).videoTracks.filter((track) => !track.hidden).flatMap((track) => track.clips.filter((clip) => clip.id !== exceptClip && clip.enabled && clip.itemId && items.has(clip.itemId)).map((clip): Span => [clip.start, clipEnd(clip)])));
}

function expectedCoverage(spans: Span[], from: number, to: number, ripple: boolean): Span[] {
	const removed = to - from;
	return mergedSpans(spans.flatMap(([start, end]): Span[] => {
		const kept: Span[] = [];
		if (start < from) kept.push([start, Math.min(from, end)]);
		if (end > to) kept.push([Math.max(start, to) - (ripple ? removed : 0), end - (ripple ? removed : 0)]);
		return kept;
	}));
}

const containsCoverage = (coverage: Span[], expected: Span[], tolerance: number) => expected.every(([from, to]) =>
	to - from < tolerance || coverage.some(([start, end]) => start <= from + tolerance && end >= to - tolerance));

function checkedChange(before: Project, after: Project, change: StepChange, step: Intent, notes: SeqNote[]) {
	const a = activeSequence(before), b = activeSequence(after);
	const issues: string[] = [];
	for (const track of allTracks(a)) {
		const updated = allTracks(b).find((item) => item.id === track.id);
		if (track.locked && (!updated || !isDeepStrictEqual({ ...track, name: '' }, { ...updated, name: '' }))) issues.push(`Locked track ${track.id} would change.`);
		for (const clip of track.clips.filter((entry) => entry.meta.locked)) if (!isDeepStrictEqual(clip, updated?.clips.find((entry) => entry.id === clip.id))) issues.push(`Locked clip ${clip.id} would change.`);
	}
	if (change.ops.every((op) => op.op === 'add_item' || op.op === 'add_track' || op.op === 'add_clip')) {
		const resultClips = new Map(allTracks(b).flatMap((track) => track.clips.map((clip) => [clip.id, clip])));
		if (allTracks(a).some((track) => track.clips.some((clip) => !isDeepStrictEqual(clip, resultClips.get(clip.id))))) issues.push('The new effect would replace a clip that was already there.');
	}
	const coverage = footageCoverage(after), tolerance = 0.51 / a.fps;
	let expected = footageCoverage(before);
	if (step.intent === 'delete_clip' || step.intent === 'move_clip') {
		// Compare unrelated clips by ID and track. A named edit may deliberately remove or move its own footage.
		const beforeOther = allTracks(a).flatMap((track) => track.clips.filter((clip) => clip.id !== step.clip_id).map((clip) => [clip.id, { track: track.id, clip }] as const));
		const afterClips = new Map(allTracks(b).flatMap((track) => track.clips.map((clip) => [clip.id, { track: track.id, clip }] as const)));
		const ripple = step.intent === 'delete_clip' && step.ripple === true;
		if (!ripple && (beforeOther.some(([id, original]) => !isDeepStrictEqual(original, afterClips.get(id))) || (step.intent === 'delete_clip' && !isDeepStrictEqual(a.captionTracks, b.captionTracks)))) issues.push('The named clip edit would change other timeline content.');
		expected = ripple ? coverage : footageCoverage(before, step.clip_id);
	}
	const removals = change.ops.filter((op) => op.op === 'lift' || op.op === 'extract');
	for (const op of removals) expected = expectedCoverage(expected, atFrame(op.from, a.fps), atFrame(op.to, a.fps), op.op === 'extract');
	if (step.intent === 'speed' && coverage.length) {
		const lastFrame = coverage.at(-1)![1];
		expected = expected.map(([start, end]) => [start, Math.min(end, lastFrame)]);
	}
	if (!containsCoverage(coverage, expected, tolerance)) issues.push('The edit would create a new gap in the footage.');
	if (removals.length && !containsCoverage(expected, coverage, tolerance)) issues.push('Picture coverage would remain in the removed range. Check locked footage and linked tracks.');
	for (const note of notes) {
		if (note.op.op !== 'add_clip' || !note.id) continue;
		const clip = allTracks(b).flatMap((track) => track.clips).find((entry) => entry.id === note.id);
		const box = clip?.component?.box;
		if (box && !inFrame(box)) issues.push('The new graphic would extend outside the frame.');
		if (step.intent === 'label' && box && change.target && intersect(box, change.target.box) > 0.01) issues.push('The label would cover its target.');
		if (clip && change.window && (clip.start < 0 || clipEnd(clip) > seqDuration(a) + 0.51 / a.fps)) issues.push('The effect falls outside the sequence.');
	}
	if (step.intent === 'zoom_on' && change.target && change.window) {
		const at = (change.window.at + change.window.end) / 2;
		const view = cameraViewAt(b, new Map(after.items.map((item) => [item.id, item])), at);
		const box = change.target.box;
		if (intersect(view, box) < 0.7 * box.w * box.h) issues.push('The zoom would crop most of the selected target.');
	}
	return issues;
}

export async function previewIntentStep(project: Project, step: Intent, settings: Settings): Promise<IntentPreview> {
	const context = makeIntentContext(project, settings.context ?? loadContext(settings.dir), settings.time);
	const style = settings.style;
	const recipeProject = style ? { ...project, style: { ...project.style, inputs: project.style?.inputs ?? { preset: style.id, traits: [], knobs: [] }, profile: style, reasons: project.style?.reasons ?? [] } } : project;
	const edit = await stepOps(recipeProject, context, Intent.parse(step), settings);
	const device = settings.device ?? deviceForIntent(step);
	if (device && recipeProject.style) {
		for (const op of edit.ops) {
			if (op.op !== 'add_clip' || !op.component) continue;
			if (typeof op.component.component !== 'string' || !Object.hasOwn(REGISTRY, op.component.component)) throw new Error('The style refers to an unavailable graphics component.');
			op.component.look = recipeProject.style.profile.look;
		}
	}
	if (style && edit.window && (device === 'zoom_hold' && step.intent === 'zoom_on' || device === 'title' && step.intent === 'title')) {
		const { density, onZoom, onTitle, levelDb } = style.sound.sfx;
		const role = device === 'zoom_hold' ? onZoom : onTitle;
		const { at, end } = edit.window;
		const frame = Math.round(at * context.sequence.fps);
		const sample = (Math.imul(frame + 1, 0x9e3779b1) >>> 0) / 0x100000000;
		const sound = role && role !== 'none' && sample < density ? projectSound(project, role) : null;
		if (sound) edit.ops.push(...sfxClipOps(project, context.sequence, sound, at, { duration: Math.min(0.5, end - at), volumeDb: levelDb }).ops);
	}
	const visualOps = edit.ops.filter((op) => op.op === 'add_clip');
	if (device && visualOps.length) {
		const ref = 'from' in step ? step.from : 'at' in step ? step.at : undefined;
		const anchor = resolveTime(context, ref);
		const hash = createHash('sha256').update(JSON.stringify([context.sequence.id, anchor, step])).digest('hex').slice(0, 14);
		const groups = new Set(context.clips.map(({ clip }) => clip.meta.intentGroup));
		let intentGroup = hash;
		for (let index = 2; groups.has(intentGroup); index++) intentGroup = `${hash}-${index}`;
		for (const op of visualOps) op.provenance = { device, intent: step, intentGroup, intentAt: anchor };
	}
	const dry = applySeqOps(project, edit.ops, 'ai');
	const failures = dry.notes.filter((entry) => !entry.ok).map((entry) => entry.message);
	if (failures.length) throw new Error(failures.join('. '));
	if (isDeepStrictEqual(project, dry.project)) throw new Error('This step would leave the sequence unchanged.');
	const issues = checkedChange(project, dry.project, edit, step, dry.notes);
	if (issues.length) throw new Error(issues.join(' '));
	return { ...dry, ops: edit.ops, summaries: [edit.summary], checks: ['Ops dry run', 'Locked tracks and clips', 'Footage coverage', 'Effect bounds and target', 'Timing'] };
}

export async function previewIntentPlan(project: Project, input: unknown, settings: Settings): Promise<IntentPreview> {
	const plan = IntentPlan.parse(input);
	let result: IntentPreview = { project, ops: [], notes: [], summaries: [], checks: [] };
	for (const [index, step] of plan.steps.entries()) {
		try {
			const next = await previewIntentStep(result.project, step, settings);
			result = { project: next.project, ops: [...result.ops, ...next.ops], notes: [...result.notes, ...next.notes], summaries: [...result.summaries, ...next.summaries], checks: next.checks };
		} catch (error) {
			throw new IntentError(index, error instanceof Error ? error.message : String(error));
		}
	}
	return result;
}
