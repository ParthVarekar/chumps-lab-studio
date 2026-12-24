/**
 * The v2 command layer: every change to a project goes through these ops (the editor UI, the AI assistant, scripts).
 * Pure functions: applyOps(project, ops) returns a new project and one note per op. An op that fails changes nothing.
 *
 * Editing follows Premiere's rules: insert edits shift the destination tracks and every sync-locked track; locked tracks
 * never change; linked video/audio clips move, trim and cut together (pass `alone: true` for Alt-click behaviour);
 * trims stop at the media's first and last frame; everything snaps to frames.
 */
import { z } from 'zod';
import { componentBeats, REGISTRY } from '@cls/engine/src/components/registry';
import { checkSpec, type ElementSpec } from '@cls/engine/src/element/spec';
import { EFFECT_BY_TYPE, TRANSITION_BY_TYPE } from '@cls/engine/src/seq/defs';
import { isAnimated, setKey, valueAt } from '@cls/engine/src/seq/keyframes';
import { audioFixed, newTrack, videoFixed } from '@cls/engine/src/seq/migrate';
import {
	Bin as BinZ, Clip as ClipZ, ClipProvenance, ClipSync, Effect as EffectZ, GraphicLayer, Interp, Item as ItemZ, LabelColor, MarkerColor, ParamValue, Project, Sequence as SequenceZ, TextStyle, Track as TrackZ, Transition as TransitionZ,
	activeSequence, allTracks, type CaptionTrack, type Clip, type Effect, type Item, type Sequence, type Track,
} from '@cls/engine/src/seq/schema';
import { composeStyle, StyleChange } from './style';

const Id = z.string().min(1);
const Sec = z.number();
const seqRef = { seq: z.string().optional().describe('sequence id (default: the active sequence)') };
const AnyValue = z.union([z.number(), z.string(), z.boolean(), z.array(z.number())]);

export const SeqOp = z.discriminatedUnion('op', [
	z.strictObject({ op: z.literal('set_style'), style: z.union([StyleChange, z.null()]).describe('Use null to restore the default style. Studio composes the saved profile from inputs.') }),
	// ---- putting clips into a sequence
	z.object({ op: z.literal('place'), ...seqRef, itemId: Id, at: Sec.describe('sequence time where the clip starts'), mode: z.enum(['overwrite', 'insert']).default('overwrite'), srcIn: Sec.optional(), srcOut: Sec.optional(), duration: Sec.optional().describe('for stills and synthetic items (default 5 s)'), video: z.string().nullable().optional().describe('video track id (e.g. V1); null = no video'), audio: z.string().nullable().optional().describe('audio track id (e.g. A1); null = no audio'), speed: z.number().positive().optional(), targetsOnly: z.boolean().optional().describe('insert: shift only the destination tracks') }),
	z.object({ op: z.literal('add_clip'), ...seqRef, track: Id, at: Sec, duration: Sec.positive(), label: LabelColor.optional(), srcIn: Sec.optional(), mode: z.enum(['overwrite', 'insert']).default('overwrite'), name: z.string().optional(), itemId: z.string().optional(), graphic: z.object({ layers: z.array(GraphicLayer) }).optional(), component: z.record(z.string(), z.unknown()).optional(), effects: z.array(z.object({ type: z.string(), params: z.record(z.string(), ParamValue).optional() })).optional(), group: z.string().optional().describe('group tag: clips created with the same tag select and move together'), audioType: z.enum(['dialogue', 'music', 'sfx', 'ambience']).optional().describe('Essential Sound tag for audio clips'), comboStep: z.string().optional().describe('step key of this clip within its combo group'), sync: ClipSync.optional().describe('sync link tying this clip to a source step inside the same group'), why: z.string().optional(),
		provenance: ClipProvenance.optional().describe('Checked visual intent recorded for restyling AI-authored clips'),
	}),
	z.object({ op: z.literal('add_clips'), ...seqRef, mode: z.enum(['overwrite', 'insert']).default('overwrite'), clips: z.array(z.object({ track: Id, clip: z.record(z.string(), z.unknown()) })).min(1).describe('pasted / duplicated clips (new ids are assigned)') }),
	z.object({ op: z.literal('replace'), ...seqRef, id: Id, itemId: Id, srcIn: Sec.optional() }),
	// ---- arranging
	z.object({ op: z.literal('move'), ...seqRef, ids: z.array(Id).min(1), delta: Sec.default(0), trackDelta: z.number().int().default(0), mode: z.enum(['overwrite', 'insert']).default('overwrite'), alone: z.boolean().optional() }),
	z.object({ op: z.literal('trim'), ...seqRef, id: Id, edge: z.enum(['in', 'out']), delta: Sec, ripple: z.boolean().default(false), alone: z.boolean().optional() }),
	z.object({ op: z.literal('roll'), ...seqRef, id: Id.describe('the clip on the left of the cut'), delta: Sec, alone: z.boolean().optional() }),
	z.object({ op: z.literal('slip'), ...seqRef, id: Id, delta: Sec.describe('positive = show later source frames'), alone: z.boolean().optional(), exact: z.boolean().optional().describe('not in whole frames: for sounds that have to lie on each other') }),
	z.object({ op: z.literal('slide'), ...seqRef, id: Id, delta: Sec, alone: z.boolean().optional() }),
	z.object({ op: z.literal('rate_stretch'), ...seqRef, id: Id, edge: z.enum(['in', 'out']), delta: Sec, alone: z.boolean().optional() }),
	z.object({ op: z.literal('razor'), ...seqRef, at: Sec, ids: z.array(Id).optional().describe('cut these clips (default: every clip under `at` on `tracks`, or on all unlocked tracks)'), tracks: z.array(Id).optional(), alone: z.boolean().optional() }),
	z.object({ op: z.literal('delete'), ...seqRef, ids: z.array(Id).min(1), ripple: z.boolean().default(false), alone: z.boolean().optional() }),
	z.object({ op: z.literal('close_gap'), ...seqRef, track: Id, at: Sec }),
	z.object({ op: z.literal('lift'), ...seqRef, from: Sec, to: Sec, tracks: z.array(Id).optional() }),
	z.object({ op: z.literal('extract'), ...seqRef, from: Sec, to: Sec, tracks: z.array(Id).optional() }),
	z.object({ op: z.literal('set_clip'), ...seqRef, id: Id, name: z.string().optional(), enabled: z.boolean().optional(), label: LabelColor.nullable().optional(), fit: z.enum(['fit', 'fill', 'stretch', 'none']).optional(), speed: z.number().positive().optional(), reverse: z.boolean().optional(), maintainPitch: z.boolean().optional(), timeInterp: z.enum(['frame_sampling', 'frame_blending', 'optical_flow']).optional(), ripple: z.boolean().optional(), graphic: z.object({ layers: z.array(GraphicLayer) }).optional(), props: z.record(z.string(), z.unknown()).optional().describe('component props (merged; null removes one)'), box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), rotation: z.number() }).partial().optional(), audioType: z.enum(['dialogue', 'music', 'sfx', 'ambience']).nullable().optional().describe('Essential Sound tag'), camera: z.string().nullable().optional().describe('one of several cameras: set/number, such as c1/2'), alone: z.boolean().optional() }),
	z.object({ op: z.literal('frame_hold'), ...seqRef, id: Id, at: Sec, mode: z.enum(['add', 'segment']).default('add') }),
	z.object({ op: z.literal('link'), ...seqRef, ids: z.array(Id).min(2) }),
	z.object({ op: z.literal('unlink'), ...seqRef, ids: z.array(Id).min(1) }),
	z.object({ op: z.literal('group'), ...seqRef, ids: z.array(Id).min(2) }),
	z.object({ op: z.literal('ungroup'), ...seqRef, ids: z.array(Id).min(1) }),
	z.object({ op: z.literal('nest'), ...seqRef, ids: z.array(Id).min(1), name: z.string().optional() }),
	// ---- effects and keyframes
	z.object({ op: z.literal('add_effect'), ...seqRef, ids: z.array(Id).min(1), type: z.string(), params: z.record(z.string(), ParamValue).optional(), index: z.number().int().optional() }),
	z.object({ op: z.literal('remove_effect'), ...seqRef, id: Id, effect: Id.describe('effect id or type') }),
	z.object({ op: z.literal('move_effect'), ...seqRef, id: Id, effect: Id, index: z.number().int() }),
	z.object({ op: z.literal('set_effect'), ...seqRef, id: Id, effect: Id, enabled: z.boolean().optional(), reset: z.boolean().optional() }),
	z.object({ op: z.literal('set_param'), ...seqRef, id: Id, effect: Id, param: z.string(), value: AnyValue, at: Sec.optional().describe('sequence time; when the parameter is animated this adds or updates the keyframe there') }),
	z.object({ op: z.literal('animate'), ...seqRef, id: Id, effect: Id, param: z.string(), on: z.boolean(), at: Sec.optional() }),
	z.object({ op: z.literal('keyframe'), ...seqRef, id: Id, effect: Id, param: z.string(), action: z.enum(['add', 'remove', 'move', 'interp']), t: Sec.describe('seconds from the clip start'), to: Sec.optional(), value: AnyValue.optional(), interp: Interp.optional() }),
	z.object({ op: z.literal('set_keyframes'), ...seqRef, id: Id, effect: Id, param: z.string(), keyframes: z.array(z.object({ t: Sec, v: AnyValue, i: Interp.optional() })).describe('replace all keyframes (seconds from the clip start); empty = constant at the first value') }),
	z.object({ op: z.literal('paste_attributes'), ...seqRef, from: Id, to: z.array(Id).min(1), effects: z.array(z.string()).optional().describe('effect types to copy (default: all)'), scaleKeyframes: z.boolean().default(false) }),
	z.object({ op: z.literal('set_transition'), ...seqRef, id: Id, side: z.enum(['in', 'out']), type: z.string().nullable(), duration: Sec.positive().optional(), align: z.enum(['center', 'start', 'end']).optional(), params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional() }),
	// ---- tracks, markers, sequences, items
	z.object({ op: z.literal('add_track'), ...seqRef, kind: z.enum(['video', 'audio']), count: z.number().int().min(1).max(20).default(1), index: z.number().int().min(0).optional().describe('insert here (0 = V1/A1); omit to add on top') }),
	z.object({ op: z.literal('remove_track'), ...seqRef, id: Id }),
	z.object({ op: z.literal('set_track'), ...seqRef, id: Id, name: z.string().optional(), locked: z.boolean().optional(), syncLock: z.boolean().optional(), hidden: z.boolean().optional(), muted: z.boolean().optional(), solo: z.boolean().optional(), volume: z.number().optional(), height: z.number().optional() }),
	z.object({ op: z.literal('add_marker'), ...seqRef, at: Sec, name: z.string().optional(), comment: z.string().optional(), color: MarkerColor.optional(), duration: Sec.optional() }),
	z.object({ op: z.literal('set_marker'), ...seqRef, id: Id, at: Sec.optional(), name: z.string().optional(), comment: z.string().optional(), color: MarkerColor.optional(), duration: Sec.optional() }),
	z.object({ op: z.literal('remove_marker'), ...seqRef, id: Id.describe('marker id, or "all"') }),
	z.object({ op: z.literal('set_in_out'), ...seqRef, in: Sec.nullable().optional(), out: Sec.nullable().optional() }),
	z.object({ op: z.literal('new_sequence'), name: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().int().optional(), activate: z.boolean().default(true), binId: z.string().nullable().optional() }),
	z.object({ op: z.literal('set_sequence'), ...seqRef, name: z.string().optional(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().int().optional(), look: z.string().optional(), loudness: z.number().nullable().optional() }),
	z.object({ op: z.literal('activate_sequence'), id: Id }),
	z.object({ op: z.literal('delete_sequence'), id: Id }),
	z.object({ op: z.literal('add_item'), item: z.record(z.string(), z.unknown()) }),
	z.object({ op: z.literal('set_item'), id: Id, name: z.string().optional(), path: z.string().optional(), pointer: z.string().optional().describe('file with the way of the pointer, for a recording made without it'), duration: Sec.optional(), width: z.number().positive().optional(), height: z.number().positive().optional(), fps: z.number().positive().optional(), hasAudio: z.boolean().optional(), hasVideo: z.boolean().optional(), label: LabelColor.nullable().optional(), binId: z.string().nullable().optional(), inPoint: Sec.nullable().optional(), outPoint: Sec.nullable().optional(), color: z.string().optional() }),
	z.object({ op: z.literal('remove_item'), id: Id }),
	z.object({ op: z.literal('add_bin'), name: z.string(), parent: z.string().nullable().optional() }),
	z.object({ op: z.literal('set_bin'), id: Id, name: z.string().optional(), parent: z.string().nullable().optional() }),
	z.object({ op: z.literal('remove_bin'), id: Id }),
	// ---- captions
	z.object({ op: z.literal('set_captions'), ...seqRef, track: z.string().optional().describe('caption track id (default: the first; created if none)'), segments: z.array(z.object({ start: Sec, end: Sec, text: z.string() })).optional(), style: TextStyle.partial().extend({ position: z.enum(['bottom', 'middle', 'top']).optional(), offset: z.number().optional() }).optional(), enabled: z.boolean().optional(), name: z.string().optional() }),
	z.object({ op: z.literal('remove_captions'), ...seqRef, track: Id }),
	// ---- audio ducking
	z.object({
		op: z.literal('duck'),
		...seqRef,
		track: z.string().optional().describe('audio track id to duck (e.g. A2)'),
		ids: z.array(Id).optional().describe('specific audio clip ids to duck'),
		under: z.string().optional().describe('dialogue/reference track id to duck under (e.g. A1)'),
		underIds: z.array(Id).optional().describe('specific clip ids to duck under'),
		underType: z.enum(['dialogue', 'sfx', 'ambience', 'all']).optional().describe('duck under clips with this Essential Sound tag (default: dialogue when under/underIds/spans omitted)'),
		spans: z.array(z.tuple([Sec, Sec])).optional().describe('explicit [start, end] sequence intervals to duck under'),
		depthDb: z.number().min(-60).max(60).default(-15).describe('attenuation relative to each clip base volume.level (dB, negative e.g. -15)'),
		attackMs: z.number().nonnegative().max(5000).default(200).describe('fade-down duration before speech starts (ms)'),
		releaseMs: z.number().nonnegative().max(5000).default(400).describe('fade-up duration after speech ends (ms)'),
		minGapMs: z.number().nonnegative().max(5000).optional().describe('merge intervals separated by <= this gap (ms; default: attackMs + releaseMs + 40)'),
	}),
]);
export type SeqOp = z.input<typeof SeqOp>;

export interface SeqNote { ok: boolean; op: SeqOp; message: string; id?: string; ids?: string[] }

// ------------------------------------------------------------------ helpers
/** A deep copy of plain data (what a project consists of); several times faster than structuredClone. */
const clone = <T,>(x: T): T => {
	if (x === null || typeof x !== 'object') return x;
	if (Array.isArray(x)) return x.map(clone) as T;
	const out: Record<string, unknown> = {};
	for (const k of Object.keys(x)) out[k] = clone((x as Record<string, unknown>)[k]);
	return out as T;
};
const EPS = 1e-4;
class OpError extends Error {}
const fail = (m: string): never => { throw new OpError(m); };

interface Ctx { p: Project; s: Sequence; fps: number; author: 'user' | 'ai'; n: number; links: Map<string, string> }

export const snapT = (t: number, fps: number) => Math.round(t * fps) / fps;
const sn = (x: Ctx, t: number) => Math.round(Math.round(t * x.fps) / x.fps * 1e6) / 1e6;
const endOf = (c: Clip) => c.start + c.duration;
const sortTrack = (t: Track) => t.clips.sort((a, b) => a.start - b.start);

function newId(x: Ctx, prefix = 'c'): string {
	const used = new Set<string>();
	for (const s of x.p.sequences) for (const t of allTracks(s)) for (const c of t.clips) used.add(c.id);
	while (used.has(`${prefix}${x.n}`)) x.n++;
	return `${prefix}${x.n++}`;
}
/** A link/group tag not used anywhere in the project (counter-based, so two edits in the same millisecond can't collide). */
function newLink(x: Ctx): string {
	const used = new Set<string>();
	for (const s of x.p.sequences) for (const t of allTracks(s)) for (const c of t.clips) { if (c.linkId) used.add(c.linkId); if (c.groupId) used.add(c.groupId); }
	for (const v of x.links.values()) used.add(v);
	let n = used.size + 1;
	while (used.has(`L${n}`) || used.has(`GL${n}`)) n++;
	const id = `L${n}`;
	x.links.set(`__${id}`, id);
	return id;
}

export function seqOf(p: Project, id?: string): Sequence {
	const s = id ? p.sequences.find((q) => q.id === id) : activeSequence(p);
	return s ?? fail(`no sequence ${id}`);
}
// An exact id wins over a name. Inserting a track renumbers the default names by position (add_track), so a name can
// equal another track's id: after an insert at V6, the old V7 is *named* "V8" and sits below the track whose *id* is
// V8. A first-match on either would send a later op in the same batch (e.g. a title placed on V8) to the wrong track.
const trackById = (s: Sequence, id: string): Track =>
	allTracks(s).find((t) => t.id === id) ?? allTracks(s).find((t) => t.name === id) ?? fail(`no track ${id}`);
export function locate(s: Sequence, id: string): { track: Track; clip: Clip } | null {
	for (const t of allTracks(s)) for (const c of t.clips) if (c.id === id) return { track: t, clip: c };
	return null;
}
const must = (x: Ctx, id: string) => {
	const f = locate(x.s, id) ?? fail(`no clip ${id}`);
	if (x.author === 'ai' && f.clip.meta.locked) fail(`${id} is locked`);
	return f;
};
const itemOf = (x: Ctx, id?: string) => (id ? x.p.items.find((i) => i.id === id) : undefined);
const mediaLimit = (x: Ctx, c: Clip): number => { const it = itemOf(x, c.itemId); return it && (it.kind === 'video' || it.kind === 'audio') && it.duration ? it.duration : Infinity; };

/** A clip and its linked partners (and, unless alone, its group). */
export function withLinks(s: Sequence, id: string, alone = false, groups = true): string[] {
	const f = locate(s, id);
	if (!f || alone) return f ? [id] : [];
	const out = new Set<string>([id]);
	for (const t of allTracks(s)) for (const c of t.clips) {
		if (f.clip.linkId && c.linkId === f.clip.linkId) out.add(c.id);
		if (groups && f.clip.groupId && c.groupId === f.clip.groupId) out.add(c.id);
	}
	return [...out];
}
const expand = (s: Sequence, ids: string[], alone?: boolean) => [...new Set(ids.flatMap((i) => withLinks(s, i, alone)))];

/** Tracks an insert/ripple affects: the given ones plus every sync-locked track; never locked ones. */
const rippleTracks = (s: Sequence, given: Track[], targetsOnly = false) => allTracks(s).filter((t) => !t.locked && (given.includes(t) || (!targetsOnly && t.syncLock)));

/** Split clip c at sequence time t (strictly inside). Returns the right half (already on the track). */
function splitAt(x: Ctx, t: Track, c: Clip, at: number): Clip | null {
	if (at <= c.start + EPS || at >= endOf(c) - EPS) return null;
	const right = clone(c);
	right.id = newId(x);
	right.start = at;
	right.duration = endOf(c) - at;
	right.srcIn = c.srcIn + (at - c.start) * c.speed;
	delete right.tIn;
	c.duration = at - c.start;
	delete c.tOut;
	if (c.linkId) {
		let nl = x.links.get(`${c.linkId}@${at}`);
		if (!nl) { nl = newLink(x); x.links.set(`${c.linkId}@${at}`, nl); }
		right.linkId = nl;
	}
	// keyframes after the cut keep their sequence times
	for (const e of right.effects) for (const k of Object.keys(e.params)) { const v = e.params[k]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: q.t - (at - c.start) })); }
	t.clips.push(right);
	sortTrack(t);
	return right;
}

export interface ClearSummary { removed: string[]; trimmed: string[]; split: string[] }

/** Make [from, to) empty on a track (overwrite): trims, splits or removes what is there. */
function clearRange(x: Ctx, t: Track, from: number, to: number, keep: Set<string> = new Set()): ClearSummary {
	const summary: ClearSummary = { removed: [], trimmed: [], split: [] };
	if (to - from < EPS) return summary;
	const middleIds = new Set<string>();
	for (const c of [...t.clips]) {
		if (keep.has(c.id) || endOf(c) <= from + EPS || c.start >= to - EPS) continue;
		if (c.start < from - EPS && endOf(c) > to + EPS) {
			const r = splitAt(x, t, c, to);
			const mid = splitAt(x, t, c, from);
			if (r && mid) {
				middleIds.add(mid.id);
				summary.split.push(c.id);
			}
		}
	}
	for (const c of [...t.clips]) {
		if (keep.has(c.id) || endOf(c) <= from + EPS || c.start >= to - EPS) continue;
		if (c.start >= from - EPS && endOf(c) <= to + EPS) {
			t.clips = t.clips.filter((k) => k !== c);
			if (!middleIds.has(c.id)) summary.removed.push(c.id);
		} else if (c.start < from) {
			c.duration = from - c.start;
			summary.trimmed.push(c.id);
		} else {
			const cut = to - c.start;
			c.start = to;
			c.duration -= cut;
			c.srcIn += cut * c.speed;
			delete c.tIn;
			summary.trimmed.push(c.id);
		}
	}
	sortTrack(t);
	return summary;
}

function mergeClearSummary(a: ClearSummary, b: ClearSummary): ClearSummary {
	return { removed: [...a.removed, ...b.removed], trimmed: [...a.trimmed, ...b.trimmed], split: [...a.split, ...b.split] };
}

function formatClearWarning(trackName: string, cs: ClearSummary): string {
	const parts: string[] = [];
	if (cs.trimmed.length) parts.push(`trimmed ${cs.trimmed.length} overlapping clip${cs.trimmed.length === 1 ? '' : 's'} (${cs.trimmed.join(', ')})`);
	if (cs.removed.length) parts.push(`removed ${cs.removed.length} overlapping clip${cs.removed.length === 1 ? '' : 's'} (${cs.removed.join(', ')})`);
	if (cs.split.length) parts.push(`split ${cs.split.length} overlapping clip${cs.split.length === 1 ? '' : 's'} (${cs.split.join(', ')})`);
	return parts.length ? ` — warning: ${parts.join('; ')} on ${trackName}` : '';
}

/** Open a gap of `dur` at `at` on the given tracks (clips across `at` are split) and ripple caption tracks. */
function insertGap(x: Ctx, tracks: Track[], at: number, dur: number) {
	for (const t of tracks) {
		for (const c of [...t.clips]) if (c.start < at - EPS && endOf(c) > at + EPS) splitAt(x, t, c, at);
		for (const c of t.clips) if (c.start >= at - EPS) c.start = sn(x, c.start + dur);
	}
	if (tracks.length && dur > EPS) rippleCaptionsInsert(x, at, dur);
}

/** Shift captions across an inserted gap of `dur` at `at`. */
function rippleCaptionsInsert(x: Ctx, at: number, dur: number) {
	for (const ct of x.s.captionTracks) {
		const out: typeof ct.segments = [];
		for (const g of ct.segments) {
			if (g.end <= at + EPS) out.push(g);
			else if (g.start >= at - EPS) out.push({ ...g, start: sn(x, g.start + dur), end: sn(x, g.end + dur) });
			else {
				if (at - g.start >= 1 / x.fps - EPS) out.push({ ...g, end: sn(x, at) });
				if (g.end - at >= 1 / x.fps - EPS) out.push({ ...g, id: `${g.id}b`, start: sn(x, at + dur), end: sn(x, g.end + dur) });
			}
		}
		ct.segments = out;
	}
}

/** Trim/remove captions in [from, to) and pull later captions left by (to - from). */
function rippleCaptionsExtract(x: Ctx, from: number, to: number) {
	const dur = to - from;
	if (dur < EPS) return;
	for (const ct of x.s.captionTracks) {
		const out: typeof ct.segments = [];
		for (const g of ct.segments) {
			if (g.end <= from + EPS) out.push(g);
			else if (g.start >= to - EPS) out.push({ ...g, start: sn(x, Math.max(0, g.start - dur)), end: sn(x, Math.max(0, g.end - dur)) });
			else if (g.start >= from - EPS && g.end <= to + EPS) continue;
			else if (g.start < from - EPS && g.end > to + EPS) out.push({ ...g, end: sn(x, g.end - dur) });
			else if (g.start < from - EPS) out.push({ ...g, end: sn(x, from) });
			else out.push({ ...g, start: sn(x, from), end: sn(x, g.end - dur) });
		}
		ct.segments = out.filter((g) => g.end - g.start >= 1 / x.fps - EPS);
	}
}

/** Shift everything starting at or after `after` by delta (negative closes a gap); limited so nothing overlaps. Returns the delta used. */
function rippleShift(x: Ctx, tracks: Track[], after: number, delta: number, exclude: Set<string> = new Set()): number {
	let anyLater = false;
	if (delta < 0) {
		let room = -delta;
		for (const t of tracks) {
			const later = t.clips.filter((c) => c.start >= after - EPS && !exclude.has(c.id));
			if (!later.length) continue;
			anyLater = true;
			const first = Math.min(...later.map((c) => c.start));
			const before = t.clips.filter((c) => c.start < after - EPS);
			const edge = before.length ? Math.max(...before.map(endOf)) : 0;
			room = Math.min(room, Math.max(0, first - edge), first);
		}
		delta = anyLater ? -room : 0;
	}
	if (Math.abs(delta) < EPS) return 0;
	for (const t of tracks) for (const c of t.clips) if (c.start >= after - EPS && !exclude.has(c.id)) c.start = sn(x, c.start + delta);
	if (delta > 0) rippleCaptionsInsert(x, after, delta);
	else rippleCaptionsExtract(x, Math.max(0, after + delta), after);
	return delta;
}

const fixedFor = (kind: 'video' | 'audio') => (kind === 'video' ? videoFixed() : audioFixed());
const effectOf = (c: Clip, ref: string): Effect => c.effects.find((e) => e.id === ref) ?? c.effects.find((e) => e.type === ref) ?? fail(`clip ${c.id} has no effect ${ref}`);
const freeEffectId = (c: Clip) => { let n = 1; while (c.effects.some((e) => e.id === `e${n}`)) n++; return `e${n}`; };

function placeClip(x: Ctx, t: Track, c: Clip, mode: 'overwrite' | 'insert', shift: Track[]): ClearSummary {
	if (t.locked) fail(`${t.name} is locked`);
	let cs: ClearSummary = { removed: [], trimmed: [], split: [] };
	if (mode === 'insert') insertGap(x, shift.includes(t) ? shift : [...shift, t], c.start, c.duration);
	else cs = clearRange(x, t, c.start, endOf(c));
	t.clips.push(c);
	sortTrack(t);
	return cs;
}

/** Validate a component name and props against its Zod schema (and checkSpec for Generated). */
function validateComponent(comp: Record<string, unknown>, propsOverride?: Record<string, unknown>): void {
	const name = typeof comp.component === 'string' ? comp.component : '';
	if (!name) fail('component.component must be a non-empty string');
	const def = REGISTRY[name];
	if (!def) fail(`unknown component "${name}"`);
	const rawProps = propsOverride ?? (comp.props ?? {});
	if (typeof rawProps !== 'object' || rawProps === null || Array.isArray(rawProps)) {
		fail(`${name}: component props must be an object`);
	}
	const propsObj = rawProps as Record<string, unknown>;
	if (def.props instanceof z.ZodObject) {
		const validKeys = Object.keys(def.props.shape);
		const validSet = new Set(validKeys);
		const unknown = Object.keys(propsObj).filter((k) => !validSet.has(k));
		if (unknown.length) {
			fail(`${name}: unknown prop${unknown.length === 1 ? '' : 's'} ${unknown.map((k) => `"${k}"`).join(', ')} (valid: ${validKeys.join(', ')})`);
		}
	}
	const parsed = def.props.safeParse(propsObj);
	if (!parsed.success) {
		const details = parsed.error.issues.map((iss) => `${iss.path.length ? iss.path.join('.') : 'props'}: ${iss.message}`).join('; ');
		fail(`${name}: invalid props — ${details}`);
	}
	if (name === 'Generated') {
		const spec = (parsed.data as { spec?: ElementSpec }).spec;
		if (!spec) throw new OpError('Generated: missing props.spec');
		const errs = checkSpec(spec).filter((i) => i.level === 'error');
		if (errs.length) {
			fail(`Generated: invalid spec — ${errs.map((e) => `${e.where}: ${e.message}`).join('; ')}`);
		}
	}
}

function ensureTrack(s: Sequence, kind: 'video' | 'audio', index: number): Track {
	const list = kind === 'video' ? s.videoTracks : s.audioTracks;
	while (list.length <= index) list.push(newTrack(kind, list.length + 1));
	return list[index];
}

// ------------------------------------------------------------------ apply
const snapVal = (fps: number, t: number) => Math.round(Math.round(t * fps) / fps * 1e6) / 1e6;

function resolveBeatSec(clip: Clip, beat: string, fps: number): number | null {
	if (beat === 'start') return clip.start;
	if (beat === 'end') return endOf(clip);
	const beats = componentBeats(clip.component, fps);
	const sec = beats[beat];
	return typeof sec === 'number' && Number.isFinite(sec) ? clip.start + sec : null;
}

function mediaDurationOf(p: Project, clip: Clip): number {
	const it = clip.itemId ? p.items.find((i) => i.id === clip.itemId) : undefined;
	return it && (it.kind === 'video' || it.kind === 'audio') && it.duration ? it.duration : Infinity;
}

function resolveSyncedGroups(
	p: Project,
	touchedGroups: Map<string, Set<string>>,
	manualMoved: Map<string, Set<string>>,
	manualTrimmed: Map<string, Set<string>>,
) {
	for (const [seqId, gids] of touchedGroups) {
		const s = p.sequences.find((q) => q.id === seqId);
		if (!s || !gids.size) continue;
		const fps = s.fps || 30;
		const movedSet = manualMoved.get(seqId) ?? new Set<string>();
		const trimmedSet = manualTrimmed.get(seqId) ?? new Set<string>();

		for (const gid of gids) {
			const groupClips = allTracks(s).flatMap((t) => t.clips.filter((c) => c.groupId === gid));
			if (!groupClips.length) continue;
			const byStep = new Map<string, Clip>();
			for (const c of groupClips) if (c.meta?.comboStep) byStep.set(c.meta.comboStep, c);

			for (const c of groupClips) {
				if (!c.meta?.sync) continue;
				if (trimmedSet.has(c.id)) delete c.meta.sync.trimTo;
				if (movedSet.has(c.id)) {
					const src = byStep.get(c.meta.sync.step);
					const anchor = src ? resolveBeatSec(src, c.meta.sync.beat, fps) : null;
					if (anchor !== null) {
						const refPoint = c.meta.sync.align === 'end' ? endOf(c) : c.start;
						c.meta.sync.offsetFrames = Math.round((refPoint - anchor) * fps);
					}
				}
			}

			for (let pass = 0; pass <= groupClips.length; pass++) {
				let changed = false;
				for (const c of groupClips) {
					const sync = c.meta?.sync;
					if (!sync || movedSet.has(c.id)) continue;
					const src = byStep.get(sync.step);
					if (!src) continue;
					const anchor = resolveBeatSec(src, sync.beat, fps);
					if (anchor === null) continue;
					const cue = snapVal(fps, anchor + (sync.offsetFrames ?? 0) / fps);
					if (sync.trimTo && !trimmedSet.has(c.id)) {
						const trimEnd = resolveBeatSec(src, sync.trimTo, fps);
						if (trimEnd !== null) {
							const lim = mediaDurationOf(p, c);
							const maxPlayable = isFinite(lim) ? Math.max(1 / fps, (lim - c.srcIn) / c.speed) : Infinity;
							const nextDur = Math.max(1 / fps, snapVal(fps, Math.min(maxPlayable, Math.max(1 / fps, trimEnd - cue))));
							if (Math.abs(nextDur - c.duration) > EPS) {
								c.duration = nextDur;
								changed = true;
							}
						}
					}
					const nextStart = Math.max(0, snapVal(fps, sync.align === 'end' ? cue - c.duration : cue));
					if (Math.abs(nextStart - c.start) > EPS) {
						c.start = nextStart;
						changed = true;
					}
				}
				if (!changed) break;
			}
		}
		for (const t of allTracks(s)) sortTrack(t);
	}
}

/** The text of a part of a project. Parts are never changed once they are in one, so it is only made once. */
const texts = new WeakMap<object, string>();
const textOf = (x: object): string => { let t = texts.get(x); if (t === undefined) texts.set(x, (t = JSON.stringify(x))); return t; };
/** What a combo follows when its source changes. */
const shapeOf = (c: Clip) => JSON.stringify([c.start, c.duration, c.srcIn, c.speed, c.component, c.effects]);

/** `next` checked against the format, or `old` itself when they are the same. */
const checked = new WeakSet<object>();
function settled<T extends object>(schema: { parse: (x: unknown) => unknown }, old: T | undefined, next: T): T {
	if (old && (old === next || textOf(old) === JSON.stringify(next))) {
		if (checked.has(old)) return old;
		const parsed = schema.parse(old) as T;
		if (JSON.stringify(parsed) === textOf(old)) { checked.add(old); return old; }
		checked.add(parsed);
		return parsed;
	}
	const parsed = schema.parse(next) as T;
	checked.add(parsed);
	return parsed;
}
const sameParts = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameShallow = (a: object, b: object) => { const k = Object.keys(b); return k.length === Object.keys(a).length && k.every((x) => (a as Record<string, unknown>)[x] === (b as Record<string, unknown>)[x]); };

function settleSequence(old: Sequence | undefined, s: Sequence): Sequence {
	if (old && checked.has(old) && sameShallow(old, s)) return old;
	const clips = new Map<string, Clip>(), tracks = new Map<string, Track>();
	if (old) for (const t of allTracks(old)) { tracks.set(t.id, t); for (const c of t.clips) clips.set(c.id, c); }
	const list = (ts: Track[], was: Track[] | undefined): Track[] => {
		const next = ts.map((t) => {
			const before = tracks.get(t.id), kept = t.clips.map((c) => settled(ClipZ, clips.get(c.id), c)), track = { ...(TrackZ.parse({ ...t, clips: [] }) as Track), clips: before && sameParts(before.clips, kept) ? before.clips : kept };
			return before && sameShallow(before, track) ? before : track;
		});
		return was && sameParts(was, next) ? was : next;
	};
	const captionTracks = old && textOf(old.captionTracks) === JSON.stringify(s.captionTracks) ? old.captionTracks : null, markers = old && textOf(old.markers) === JSON.stringify(s.markers) ? old.markers : null;
	// One empty track of each kind stands in: the tracks are looked at above, one by one.
	const own = SequenceZ.parse({ ...s, videoTracks: s.videoTracks.slice(0, 1).map((t) => ({ ...t, clips: [] })), audioTracks: s.audioTracks.slice(0, 1).map((t) => ({ ...t, clips: [] })), captionTracks: captionTracks ? [] : s.captionTracks, markers: markers ? [] : s.markers });
	const next: Sequence = { ...own, videoTracks: list(s.videoTracks, old?.videoTracks), audioTracks: list(s.audioTracks, old?.audioTracks), captionTracks: captionTracks ?? own.captionTracks, markers: markers ?? own.markers, ...(own.workArea && old?.workArea && textOf(own.workArea) === textOf(old.workArea) ? { workArea: old.workArea } : {}) };
	const done = old && sameShallow(old, next) ? old : next;
	checked.add(done);
	return done;
}
/** A changed copy becomes a project again: checked against the format where it changed, and everything that did not change is the same object as before. */
function settleProject(old: Project, draft: Project): Project {
	const by = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x])), items = by(old.items), bins = by(old.bins), sequences = by(old.sequences);
	const keep = <T,>(was: T[], next: T[]) => (sameParts(was, next) ? was : next);
	const next: Project = {
		...draft,
		items: keep(old.items, draft.items.map((i) => settled(ItemZ, items.get(i.id), i))), bins: keep(old.bins, draft.bins.map((b) => settled(BinZ, bins.get(b.id), b))),
		sequences: keep(old.sequences, draft.sequences.map((q) => settleSequence(sequences.get(q.id), q))),
	};
	if (draft.style !== old.style) { if (draft.style) next.style = Project.shape.style.parse(draft.style); else delete next.style; }
	if (!next.sequences.length) fail('a project needs one sequence');
	return sameShallow(old, next) ? old : next;
}
/** CLS_FREEZE=1 (the tests set it): whoever changes a project in place, instead of a copy, fails at that line. */
const FREEZE = typeof process !== 'undefined' && process.env?.CLS_FREEZE === '1';
const frozen = <T,>(x: T): T => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) frozen(v); } return x; };
/** A project of one's own to change by hand; what `applySeqOps` returns shares its parts with the one before. */
export const ownCopy = (p: Project): Project => clone(p);
/** A copy of what an op may change: one sequence in full, the lists around it item by item. */
const draftOf = (p: Project, ...ids: string[]): Project => ({ ...p, items: p.items.map((i) => ({ ...i })), bins: p.bins.map((b) => ({ ...b })), sequences: p.sequences.map((q) => (ids.includes(q.id) ? clone(q) : { ...q })) });

/**
 * Applies ops one after the other; one that cannot be done leaves a note and changes nothing. The project that was given
 * is never changed. In the result, whatever stayed the same is the same object as before, so a view only has to draw what
 * is new: never change a project that came from here in place, copy the part first.
 */
export function applySeqOps(project: Project, ops: SeqOp[], author: 'user' | 'ai' = 'user'): { project: Project; notes: SeqNote[] } {
	let p = project;
	const notes: SeqNote[] = [];
	const touchedGroups = new Map<string, Set<string>>();
	const manualMoved = new Map<string, Set<string>>();
	const manualTrimmed = new Map<string, Set<string>>();
	const markSet = (map: Map<string, Set<string>>, seqId: string, id?: string) => {
		if (!id) return;
		let set = map.get(seqId);
		if (!set) { set = new Set(); map.set(seqId, set); }
		set.add(id);
	};

	for (const raw of ops) {
		try {
			const op = SeqOp.parse(raw);
			const target = 'seq' in op && op.seq ? seqOf(p, op.seq) : activeSequence(p);
			const draft = draftOf(p, target.id), s = draft.sequences.find((q) => q.id === target.id)!;
			const before = new Map<string, Clip>();
			for (const t of allTracks(target)) for (const c of t.clips) before.set(c.id, c);

			const x: Ctx = { p: draft, s, fps: s.fps, author, n: 1, links: new Map() };
			const res = apply(x, op);
			for (const t of allTracks(s)) { t.clips = t.clips.filter((c) => c.duration > EPS); sortTrack(t); }

			const after = new Map<string, Clip>();
			for (const t of allTracks(s)) for (const c of t.clips) {
				after.set(c.id, c);
				const prev = before.get(c.id);
				if (!prev) markSet(touchedGroups, s.id, c.groupId);
				else if ((prev.groupId || c.groupId) && textOf(prev) !== JSON.stringify(c) && (prev.groupId !== c.groupId || shapeOf(prev) !== shapeOf(c))) { markSet(touchedGroups, s.id, prev.groupId); markSet(touchedGroups, s.id, c.groupId); }
			}

			// Detect dependents moved/trimmed independently of their sync source (e.g. Alt-drag)
			const opIds = new Set<string>([...(res.ids ?? []), ...(res.id ? [res.id] : [])]);
			for (const id of opIds) {
				const c = after.get(id);
				const sync = c?.meta?.sync;
				if (!c || !sync || !c.groupId) continue;
				const prev = before.get(c.id);
				if (!prev) continue;
				const src = [...after.values()].find((k) => k.groupId === c.groupId && k.meta?.comboStep === sync.step);
				const prevSrc = src ? before.get(src.id) : undefined;
				const depStartDelta = c.start - prev.start;
				const srcStartDelta = src && prevSrc ? src.start - prevSrc.start : 0;
				const depDurDelta = c.duration - prev.duration;
				const srcDurDelta = src && prevSrc ? src.duration - prevSrc.duration : 0;
				if ((op.op === 'move' || op.op === 'slide') && Math.abs(depStartDelta - srcStartDelta) > EPS) {
					markSet(manualMoved, s.id, c.id);
				} else if (op.op === 'trim') {
					if (op.edge === 'in' && Math.abs(depStartDelta - srcStartDelta) > EPS) markSet(manualMoved, s.id, c.id);
					if (op.edge === 'out' && Math.abs(depDurDelta - srcDurDelta) > EPS) markSet(manualTrimmed, s.id, c.id);
				} else if (op.op === 'rate_stretch' && Math.abs(depDurDelta - srcDurDelta) > EPS) {
					markSet(manualTrimmed, s.id, c.id);
				}
			}

			p = settleProject(p, draft);
			notes.push({ ok: true, op: raw, message: res.message, id: res.id, ids: res.ids });
		} catch (e) {
			notes.push({ ok: false, op: raw, message: e instanceof OpError || e instanceof Error ? e.message : String(e) });
		}
	}

	if (touchedGroups.size) {
		const draft = draftOf(p, ...touchedGroups.keys());
		resolveSyncedGroups(draft, touchedGroups, manualMoved, manualTrimmed);
		p = settleProject(p, draft);
	}
	return { project: FREEZE ? frozen(p) : p, notes };
}

type Res = { message: string; id?: string; ids?: string[] };

function apply(x: Ctx, op: z.infer<typeof SeqOp>): Res {
	const { s } = x;
	switch (op.op) {
		case 'set_style': {
			if (!op.style) {
				delete x.p.style;
				return { message: 'Restored the default Chumps Lab style' };
			}
			const { inputs, brief, plan, reasons = [] } = op.style;
			const profile = composeStyle(inputs);
			for (const section of plan?.sections ?? []) {
				if (!section.traits?.length) continue;
				const traits = [...new Set([...(inputs.sectionTraits?.[section.kind] ?? []), ...section.traits])];
				composeStyle({ ...inputs, sectionTraits: { [section.kind]: traits } });
			}
			x.p.style = { inputs, profile, brief, plan, reasons };
			return { message: `Set project style to ${profile.name}` };
		}
		case 'place': {
			const it = itemOf(x, op.itemId) ?? fail(`no item ${op.itemId}`);
			const timed = (it.kind === 'video' || it.kind === 'audio') && !!it.duration;
			const at = sn(x, Math.max(0, op.at));
			const speed = op.speed ?? 1;
			let srcIn = Math.max(0, op.srcIn ?? it.inPoint ?? 0);
			let srcOut = op.srcOut ?? it.outPoint ?? (timed ? it.duration! : srcIn + (op.duration ?? 5));
			if (it.kind === 'sequence') { const ns = x.p.sequences.find((q) => q.id === it.sequenceId); srcOut = op.srcOut ?? Math.max(1 / x.fps, ns ? Math.max(...allTracks(ns).flatMap((t) => t.clips.map(endOf)), 1) : 5); }
			if (!timed && it.kind !== 'sequence') { srcIn = 0; srcOut = op.duration ?? 5; }
			if (srcOut - srcIn < 1 / x.fps) fail('nothing marked between In and Out');
			const dur = sn(x, (srcOut - srcIn) / speed);
			const wantV = it.kind !== 'audio' && op.video !== null;
			const wantA = (it.kind === 'audio' || (it.kind === 'video' && it.hasAudio)) && op.audio !== null;
			const vt = wantV ? (op.video ? trackById(s, op.video) : s.videoTracks[0]) : null;
			const at2 = wantA ? (op.audio ? trackById(s, op.audio) : s.audioTracks[0]) : null;
			if (vt && vt.kind !== 'video') fail(`${vt.name} is not a video track`);
			if (at2 && at2.kind !== 'audio') fail(`${at2.name} is not an audio track`);
			if (!vt && !at2) fail('no track to place it on');
			if (vt?.locked || at2?.locked) fail(`${(vt?.locked ? vt : at2)!.name} is locked`);
			const link = vt && at2 ? newLink(x) : undefined;
			const base = { name: it.name, start: at, duration: dur, srcIn, speed, itemId: it.id, enabled: true, linkId: link, fit: 'fit' as const, meta: { origin: x.author } };
			const shift = op.mode === 'insert' ? rippleTracks(s, [vt, at2].filter(Boolean) as Track[], op.targetsOnly) : [];
			if (op.mode === 'insert') insertGap(x, shift, at, dur);
			const ids: string[] = [];
			let warn = '';
			if (vt) {
				const c = ClipZ.parse({ ...base, id: newId(x), effects: fixedFor('video') });
				if (op.mode === 'insert') { vt.clips.push(c); sortTrack(vt); }
				else warn += formatClearWarning(vt.name, placeClip(x, vt, c, 'overwrite', []));
				ids.push(c.id);
			}
			if (at2) {
				const c = ClipZ.parse({ ...base, id: newId(x), effects: fixedFor('audio') });
				if (op.mode === 'insert') { at2.clips.push(c); sortTrack(at2); }
				else warn += formatClearWarning(at2.name, placeClip(x, at2, c, 'overwrite', []));
				ids.push(c.id);
			}
			return { message: `${op.mode === 'insert' ? 'Inserted' : 'Placed'} ${it.name} at ${at.toFixed(2)} s${warn}`, id: ids[0], ids };
		}
		case 'add_clip': {
			const t = trackById(s, op.track);
			const at = sn(x, Math.max(0, op.at));
			const it = op.itemId ? itemOf(x, op.itemId) ?? fail(`no item ${op.itemId}`) : undefined;
			if (op.component) validateComponent(op.component);
			const effects = fixedFor(t.kind);
			for (const e of op.effects ?? []) {
				const def = EFFECT_BY_TYPE[e.type];
				if (!def) fail(`unknown effect ${e.type}`);
				if (def.fixed) {
					const fix = effects.find((fx) => fx.type === e.type);
					if (fix) { Object.assign(fix.params, e.params ?? {}); continue; }
				}
				effects.push({ id: `e${effects.length}`, type: e.type, enabled: true, params: e.params ?? {} });
			}
			const c = ClipZ.parse({
				id: newId(x), name: op.name ?? it?.name ?? (op.graphic ? 'Graphic' : op.component ? String(op.component.component ?? 'Component') : 'Clip'), start: at, duration: sn(x, op.duration), srcIn: Math.max(0, op.srcIn ?? 0), speed: 1,
				itemId: it?.id, graphic: op.graphic, component: op.component, enabled: true, fit: 'fit', effects, groupId: op.group, label: op.label,
				meta: { origin: x.author, reason: op.why, ...(op.audioType ? { audioType: op.audioType } : {}),
					...(op.comboStep ? { comboStep: op.comboStep } : {}), ...(op.sync ? { sync: op.sync } : {}),
					...(x.author === 'ai' ? op.provenance : undefined),
				},
			});
			const cs = placeClip(x, t, c, op.mode, op.mode === 'insert' ? rippleTracks(s, [t]) : []);
			return { message: `Added ${c.name} on ${t.name}${formatClearWarning(t.name, cs)}`, id: c.id, ids: [c.id] };
		}
		case 'add_clips': {
			const ids: string[] = [];
			const relink = new Map<string, string>();
			const regroup = new Map<string, string>();
			if (op.mode === 'insert') {
				const at = Math.min(...op.clips.map((k) => Number(k.clip.start)));
				const len = Math.max(...op.clips.map((k) => Number(k.clip.start) + Number(k.clip.duration))) - at;
				insertGap(x, rippleTracks(s, op.clips.map((k) => trackById(s, k.track))), sn(x, at), sn(x, len));
			}
			const trackWarnings = new Map<string, ClearSummary>();
			for (const k of op.clips) {
				const t = trackById(s, k.track);
				if (k.clip.component && typeof k.clip.component === 'object') validateComponent(k.clip.component as Record<string, unknown>);
				const c = ClipZ.parse({ ...k.clip, id: newId(x) });
				c.start = sn(x, Math.max(0, c.start));
				c.duration = sn(x, c.duration);
				if (c.linkId) { if (!relink.has(c.linkId)) relink.set(c.linkId, newLink(x)); c.linkId = relink.get(c.linkId); }
				if (c.groupId) { if (!regroup.has(c.groupId)) regroup.set(c.groupId, `G${newLink(x)}`); c.groupId = regroup.get(c.groupId); }
				c.meta = { ...c.meta, origin: x.author, locked: undefined };
				if (op.mode === 'insert') { t.clips.push(c); sortTrack(t); }
				else {
					const cs = placeClip(x, t, c, 'overwrite', []);
					if (cs.removed.length || cs.trimmed.length || cs.split.length) {
						trackWarnings.set(t.name, mergeClearSummary(trackWarnings.get(t.name) ?? { removed: [], trimmed: [], split: [] }, cs));
					}
				}
				ids.push(c.id);
			}
			const warn = [...trackWarnings.entries()].map(([tn, cs]) => formatClearWarning(tn, cs)).join('');
			return { message: `Pasted ${ids.length} clip${ids.length > 1 ? 's' : ''}${warn}`, id: ids[0], ids };
		}
		case 'replace': {
			const { clip } = must(x, op.id);
			const it = itemOf(x, op.itemId) ?? fail(`no item ${op.itemId}`);
			clip.itemId = it.id;
			clip.name = it.name;
			delete clip.component;
			delete clip.graphic;
			clip.srcIn = Math.max(0, op.srcIn ?? it.inPoint ?? 0);
			return { message: `Replaced with ${it.name}`, id: clip.id };
		}
		case 'move': {
			const ids = expand(s, op.ids, op.alone);
			const moving = ids.map((id) => must(x, id));
			for (const m of moving) if (m.track.locked) fail(`${m.track.name} is locked`);
			const delta = sn(x, Math.max(op.delta, -Math.min(...moving.map((m) => m.clip.start))));
			// lift them out
			for (const m of moving) m.track.clips = m.track.clips.filter((c) => c !== m.clip);
			const dest = moving.map((m) => {
				const list = m.track.kind === 'video' ? s.videoTracks : s.audioTracks;
				const idx = list.indexOf(m.track);
				const ni = Math.max(0, m.track.kind === 'video' ? idx + op.trackDelta : idx - op.trackDelta);
				const t = ensureTrack(s, m.track.kind, ni);
				m.clip.start = sn(x, m.clip.start + delta);
				return { t, c: m.clip };
			});
			if (op.mode === 'insert') {
				const at = Math.min(...dest.map((d) => d.c.start));
				const len = Math.max(...dest.map((d) => endOf(d.c))) - at;
				insertGap(x, rippleTracks(s, dest.map((d) => d.t)), at, len);
				for (const d of dest) { d.c.start = sn(x, d.c.start); d.t.clips.push(d.c); sortTrack(d.t); }
			} else for (const d of dest) { if (d.t.locked) fail(`${d.t.name} is locked`); clearRange(x, d.t, d.c.start, endOf(d.c)); d.t.clips.push(d.c); sortTrack(d.t); }
			return { message: `Moved ${ids.length} clip${ids.length > 1 ? 's' : ''}`, ids };
		}
		case 'trim': {
			const ids = expand(s, [op.id], op.alone);
			const main = must(x, op.id);
			let d = sn(x, op.delta);
			// limits common to every linked part: media handles, neighbours (regular trims), one frame minimum
			for (const id of ids) {
				const { track, clip } = must(x, id);
				if (track.locked) fail(`${track.name} is locked`);
				const lim = mediaLimit(x, clip);
				if (op.edge === 'in') {
					d = Math.max(d, -clip.srcIn / clip.speed);
					d = Math.min(d, clip.duration - 1 / x.fps);
					if (!op.ripple) { const prev = track.clips.filter((c) => c !== clip && endOf(c) <= clip.start + EPS); const edge = prev.length ? Math.max(...prev.map(endOf)) : 0; d = Math.max(d, edge - clip.start); }
				} else {
					d = Math.min(d, (lim - clip.srcIn) / clip.speed - clip.duration);
					d = Math.max(d, -(clip.duration - 1 / x.fps));
					if (!op.ripple) { const next = track.clips.filter((c) => c !== clip && c.start >= endOf(clip) - EPS); const edge = next.length ? Math.min(...next.map((c) => c.start)) : Infinity; d = Math.min(d, edge - endOf(clip)); }
				}
			}
			d = sn(x, d);
			if (Math.abs(d) < EPS) return { message: 'Trim limit reached', id: op.id };
			const shifted = new Set(ids);
			const tracks = op.ripple ? rippleTracks(s, ids.map((id) => locate(s, id)!.track)) : [];
			const oldEnd = endOf(main.clip);
			for (const id of ids) {
				const { clip } = locate(s, id)!;
				if (op.edge === 'in') {
					if (op.ripple) { clip.srcIn += d * clip.speed; clip.duration -= d; for (const e of clip.effects) for (const k of Object.keys(e.params)) { const v = e.params[k]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: q.t - d })); } }
					else { clip.start += d; clip.duration -= d; clip.srcIn += d * clip.speed; for (const e of clip.effects) for (const k of Object.keys(e.params)) { const v = e.params[k]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: q.t - d })); } }
				} else clip.duration += d;
				clip.start = sn(x, clip.start); clip.duration = sn(x, clip.duration);
			}
			if (op.ripple) rippleShift(x, tracks, oldEnd, op.edge === 'in' ? -d : d, shifted);
			return { message: `${op.ripple ? 'Ripple trimmed' : 'Trimmed'} ${op.edge === 'in' ? 'start' : 'end'} by ${d >= 0 ? '+' : ''}${(d * x.fps).toFixed(0)} frames`, id: op.id, ids };
		}
		case 'roll': {
			const ids = expand(s, [op.id], op.alone);
			let d = sn(x, op.delta);
			const pairs: { a: Clip; b: Clip }[] = [];
			for (const id of ids) {
				const { track, clip: a } = must(x, id);
				if (track.locked) fail(`${track.name} is locked`);
				const b = track.clips.find((c) => Math.abs(c.start - endOf(a)) < EPS);
				if (!b) { if (id === op.id) fail('no clip directly after this one to roll with'); continue; }
				d = Math.min(d, (mediaLimit(x, a) - a.srcIn) / a.speed - a.duration, b.duration - 1 / x.fps);
				d = Math.max(d, -b.srcIn / b.speed, -(a.duration - 1 / x.fps));
				pairs.push({ a, b });
			}
			d = sn(x, d);
			for (const { a, b } of pairs) { a.duration = sn(x, a.duration + d); b.start = sn(x, b.start + d); b.duration = sn(x, b.duration - d); b.srcIn += d * b.speed; }
			return { message: `Rolled the edit ${d >= 0 ? '+' : ''}${(d * x.fps).toFixed(0)} frames`, id: op.id };
		}
		case 'slip': {
			const ids = expand(s, [op.id], op.alone);
			let d = op.delta;
			for (const id of ids) { const { clip } = must(x, id); d = Math.max(d, -clip.srcIn / clip.speed); d = Math.min(d, (mediaLimit(x, clip) - clip.srcIn) / clip.speed - clip.duration); }
			if (!op.exact) d = sn(x, d);
			for (const id of ids) { const { clip } = locate(s, id)!; clip.srcIn = Math.max(0, clip.srcIn + d * clip.speed); }
			return { message: `Slipped ${(d * x.fps).toFixed(0)} frames`, id: op.id };
		}
		case 'slide': {
			const ids = expand(s, [op.id], op.alone);
			let d = sn(x, op.delta);
			const parts: { c: Clip; prev?: Clip; next?: Clip }[] = [];
			for (const id of ids) {
				const { track, clip } = must(x, id);
				if (track.locked) fail(`${track.name} is locked`);
				const prev = track.clips.find((c) => Math.abs(endOf(c) - clip.start) < EPS);
				const next = track.clips.find((c) => Math.abs(c.start - endOf(clip)) < EPS);
				if (prev) { d = Math.max(d, -(prev.duration - 1 / x.fps)); d = Math.min(d, (mediaLimit(x, prev) - prev.srcIn) / prev.speed - prev.duration); }
				else { const before = track.clips.filter((c) => endOf(c) <= clip.start + EPS); d = Math.max(d, (before.length ? Math.max(...before.map(endOf)) : 0) - clip.start); }
				if (next) { d = Math.min(d, next.duration - 1 / x.fps); d = Math.max(d, -next.srcIn / next.speed); }
				else { const after = track.clips.filter((c) => c.start >= endOf(clip) - EPS && c !== clip); if (after.length) d = Math.min(d, Math.min(...after.map((c) => c.start)) - endOf(clip)); }
				parts.push({ c: clip, prev, next });
			}
			d = sn(x, d);
			for (const { c, prev, next } of parts) {
				c.start = sn(x, c.start + d);
				if (prev) prev.duration = sn(x, prev.duration + d);
				if (next) { next.start = sn(x, next.start + d); next.duration = sn(x, next.duration - d); next.srcIn += d * next.speed; }
			}
			return { message: `Slid ${(d * x.fps).toFixed(0)} frames`, id: op.id };
		}
		case 'rate_stretch': {
			const ids = expand(s, [op.id], op.alone);
			let d = sn(x, op.delta);
			for (const id of ids) {
				const { track, clip } = must(x, id);
				if (op.edge === 'out') { const next = track.clips.filter((c) => c !== clip && c.start >= endOf(clip) - EPS); if (next.length) d = Math.min(d, Math.min(...next.map((c) => c.start)) - endOf(clip)); d = Math.max(d, -(clip.duration - 1 / x.fps)); }
				else { const prev = track.clips.filter((c) => c !== clip && endOf(c) <= clip.start + EPS); d = Math.max(d, (prev.length ? Math.max(...prev.map(endOf)) : 0) - clip.start); d = Math.min(d, clip.duration - 1 / x.fps); }
			}
			d = sn(x, d);
			for (const id of ids) {
				const { clip } = locate(s, id)!;
				const srcLen = clip.duration * clip.speed;
				if (op.edge === 'out') clip.duration = sn(x, clip.duration + d);
				else { clip.start = sn(x, clip.start + d); clip.duration = sn(x, clip.duration - d); }
				clip.speed = Math.min(100, Math.max(0.01, srcLen / clip.duration));
			}
			const { clip } = locate(s, op.id)!;
			return { message: `Speed ${(clip.speed * 100).toFixed(1)} %`, id: op.id };
		}
		case 'razor': {
			const at = sn(x, op.at);
			let targets: { track: Track; clip: Clip }[];
			if (op.ids?.length) targets = expand(s, op.ids, op.alone).map((id) => must(x, id));
			else {
				const tracks = op.tracks?.length ? op.tracks.map((t) => trackById(s, t)) : allTracks(s);
				targets = tracks.filter((t) => !t.locked).flatMap((t) => t.clips.filter((c) => c.start < at - EPS && endOf(c) > at + EPS).map((clip) => ({ track: t, clip })));
				if (!op.alone) for (const t0 of [...targets]) for (const id of withLinks(s, t0.clip.id, false, false)) if (!targets.some((q) => q.clip.id === id)) targets.push(locate(s, id)!);
			}
			const made: string[] = [];
			for (const { track, clip } of targets) { if (track.locked) continue; const r = splitAt(x, track, clip, at); if (r) made.push(r.id); }
			if (!made.length) fail('nothing to cut there');
			return { message: `Cut ${made.length} clip${made.length > 1 ? 's' : ''} at ${at.toFixed(2)} s`, ids: made };
		}
		case 'delete': {
			const ids = expand(s, op.ids, op.alone);
			const found = ids.map((id) => must(x, id));
			for (const f of found) if (f.track.locked) fail(`${f.track.name} is locked`);
			for (const f of found) f.track.clips = f.track.clips.filter((c) => c !== f.clip);
			if (op.ripple) {
				// close each removed span, latest first, on the affected tracks plus sync-locked ones
				const spans = found.map((f) => ({ start: f.clip.start, end: endOf(f.clip), track: f.track })).sort((a, b) => b.start - a.start);
				for (const sp of spans) rippleShift(x, rippleTracks(s, [sp.track]), sp.end, -(sp.end - sp.start));
			}
			return { message: `${op.ripple ? 'Ripple deleted' : 'Deleted'} ${ids.length} clip${ids.length > 1 ? 's' : ''}`, ids };
		}
		case 'close_gap': {
			const t = trackById(s, op.track);
			const before = t.clips.filter((c) => endOf(c) <= op.at + EPS);
			const after = t.clips.filter((c) => c.start >= op.at - EPS);
			if (!after.length) fail('no gap there');
			const gapStart = before.length ? Math.max(...before.map(endOf)) : 0;
			const gapEnd = Math.min(...after.map((c) => c.start));
			const used = rippleShift(x, rippleTracks(s, [t]), gapEnd, -(gapEnd - gapStart));
			if (Math.abs(used) < EPS) fail('the gap can’t close: something on a sync-locked track is in the way');
			return { message: `Closed a ${(-used).toFixed(2)} s gap` };
		}
		case 'lift':
		case 'extract': {
			const from = sn(x, Math.min(op.from, op.to)), to = sn(x, Math.max(op.from, op.to));
			if (to - from < 1 / x.fps) fail('mark an In and an Out first');
			const tracks = (op.tracks?.length ? op.tracks.map((t) => trackById(s, t)) : allTracks(s)).filter((t) => !t.locked);
			for (const t of tracks) clearRange(x, t, from, to);
			if (op.op === 'extract') {
				const rt = rippleTracks(s, tracks);
				for (const t of rt) if (!tracks.includes(t)) { for (const c of [...t.clips]) if (c.start < from - EPS && endOf(c) > from + EPS) splitAt(x, t, c, from); clearRange(x, t, from, to); }
				for (const t of rt) for (const c of t.clips) if (c.start >= to - EPS) c.start = sn(x, c.start - (to - from));
				rippleCaptionsExtract(x, from, to);
			}
			return { message: `${op.op === 'lift' ? 'Lifted' : 'Extracted'} ${(to - from).toFixed(2)} s` };
		}
		case 'set_clip': {
			const ids = op.alone ? [op.id] : withLinks(s, op.id, false, false);
			const main = must(x, op.id).clip;
			for (const id of ids) {
				const { track, clip } = must(x, id);
				const isMain = id === op.id;
				if (op.name !== undefined && isMain) clip.name = op.name;
				if (op.enabled !== undefined) clip.enabled = op.enabled;
				if (op.camera !== undefined && isMain) { clip.meta = { ...clip.meta }; if (op.camera === null) delete clip.meta.camera; else clip.meta.camera = op.camera; }
				if (op.label !== undefined) { if (op.label === null) delete clip.label; else clip.label = op.label; }
				if (op.fit && isMain) clip.fit = op.fit;
				if (op.reverse !== undefined) clip.reverse = op.reverse;
				if (op.maintainPitch !== undefined) clip.maintainPitch = op.maintainPitch;
				if (op.timeInterp !== undefined) clip.timeInterp = op.timeInterp;
				if (op.graphic && isMain) clip.graphic = op.graphic;
				if (op.props && isMain && clip.component) {
					const mergedProps = { ...clip.component.props, ...op.props };
					for (const k of Object.keys(mergedProps)) if (mergedProps[k] === null) delete mergedProps[k]; // null takes a setting away
					validateComponent(clip.component, mergedProps);
					clip.component.props = mergedProps;
				}
				if (op.box && isMain && clip.component) clip.component.box = { ...clip.component.box, ...op.box };
				if (op.audioType !== undefined && track.kind === 'audio') { if (op.audioType === null) delete clip.meta.audioType; else clip.meta = { ...clip.meta, audioType: op.audioType }; }
				if (op.speed) {
					const srcLen = clip.duration * clip.speed;
					const nd = sn(x, srcLen / op.speed);
					const oldEnd = endOf(clip);
					clip.speed = op.speed;
					if (op.ripple) { clip.duration = nd; rippleShift(x, rippleTracks(s, [track]), oldEnd, nd - (oldEnd - clip.start), new Set(ids)); }
					else { const next = track.clips.filter((c) => c !== clip && c.start >= oldEnd - EPS); clip.duration = Math.min(nd, next.length ? Math.min(...next.map((c) => c.start)) - clip.start : nd); }
				}
			}
			return { message: `Updated ${main.name || op.id}`, id: op.id };
		}
		case 'frame_hold': {
			const { track, clip } = must(x, op.id);
			const at = sn(x, op.at);
			if (at <= clip.start + EPS || at >= endOf(clip) - EPS) fail('put the playhead inside the clip');
			if (op.mode === 'add') { const r = splitAt(x, track, clip, at)!; r.speed = 0.01; r.name = `${clip.name} (hold)`; return { message: 'Frame hold added', id: r.id }; }
			const r = splitAt(x, track, clip, at)!;
			const hold = sn(x, 2);
			insertGap(x, rippleTracks(s, [track]), at, hold);
			const h = clone(clip);
			h.id = newId(x); h.start = at; h.duration = hold; h.srcIn = clip.srcIn + (at - clip.start) * clip.speed; h.speed = 0.01; h.name = `${clip.name} (hold)`; delete h.linkId; delete h.tIn; delete h.tOut;
			track.clips.push(h);
			void r;
			return { message: 'Inserted a 2 s frame hold', id: h.id };
		}
		case 'link': {
			const l = newLink(x);
			for (const id of op.ids) must(x, id).clip.linkId = l;
			return { message: `Linked ${op.ids.length} clips` };
		}
		case 'unlink': {
			for (const id of expand(s, op.ids)) delete must(x, id).clip.linkId;
			return { message: 'Unlinked' };
		}
		case 'group': {
			const g = `G${newLink(x)}`;
			for (const id of expand(s, op.ids)) must(x, id).clip.groupId = g;
			return { message: `Grouped ${op.ids.length} clips` };
		}
		case 'ungroup': {
			for (const id of op.ids) {
				const c = must(x, id).clip;
				const g = c.groupId;
				if (g) for (const t of allTracks(s)) for (const k of t.clips) if (k.groupId === g) {
					delete k.groupId;
					if (k.meta) { delete k.meta.comboStep; delete k.meta.sync; }
				}
			}
			return { message: 'Ungrouped' };
		}
		case 'nest': {
			const found = op.ids.map((id) => must(x, id)).filter((f) => f.track.kind === 'video');
			if (!found.length) fail('select video clips to nest');
			const t0 = Math.min(...found.map((f) => f.clip.start)), t1 = Math.max(...found.map((f) => endOf(f.clip)));
			const nid = `seq${x.p.sequences.length + 1}`;
			const nested: Sequence = { ...clone(s), id: nid, name: op.name ?? `Nested Sequence ${x.p.sequences.length}`, videoTracks: s.videoTracks.map((t) => ({ ...clone(t), clips: [] })), audioTracks: s.audioTracks.map((t) => ({ ...clone(t), clips: [] })), captionTracks: [], markers: [], inPoint: null, outPoint: null, workArea: null };
			const low = Math.min(...found.map((f) => s.videoTracks.indexOf(f.track)));
			for (const f of found) {
				const idx = s.videoTracks.indexOf(f.track);
				f.track.clips = f.track.clips.filter((c) => c !== f.clip);
				const c = clone(f.clip); c.start = sn(x, c.start - t0); delete c.linkId;
				nested.videoTracks[idx].clips.push(c);
			}
			x.p.sequences.push(nested);
			const item: Item = ItemZ.parse({ id: `si${nid}`, name: nested.name, kind: 'sequence', sequenceId: nid, binId: null, duration: t1 - t0, width: s.width, height: s.height, fps: s.fps, hasVideo: true, created: Date.now() });
			x.p.items.push(item);
			const c = ClipZ.parse({ id: newId(x), name: nested.name, start: t0, duration: sn(x, t1 - t0), srcIn: 0, speed: 1, itemId: item.id, enabled: true, fit: 'fit', effects: videoFixed(), meta: { origin: x.author } });
			s.videoTracks[low].clips.push(c);
			sortTrack(s.videoTracks[low]);
			return { message: `Nested ${found.length} clip${found.length > 1 ? 's' : ''} into ${nested.name}`, id: c.id };
		}
		case 'add_effect': {
			const def = EFFECT_BY_TYPE[op.type] ?? fail(`unknown effect ${op.type}`);
			if (def.fixed) fail(`${def.name} is built into every clip`);
			const made: string[] = [];
			for (const id of op.ids) {
				const { track, clip } = must(x, id);
				if (track.kind !== def.kind) continue;
				const e: Effect = EffectZ.parse({ id: freeEffectId(clip), type: op.type, enabled: true, params: op.params ?? {} });
				const nFixed = clip.effects.filter((q) => EFFECT_BY_TYPE[q.type]?.fixed).length;
				const idx = op.index === undefined ? clip.effects.length : Math.min(clip.effects.length, Math.max(nFixed, op.index));
				clip.effects.splice(idx, 0, e);
				made.push(id);
			}
			if (!made.length) fail(`${def.name} is a ${def.kind} effect: select a ${def.kind} clip`);
			return { message: `Applied ${def.name} to ${made.length} clip${made.length > 1 ? 's' : ''}`, ids: made };
		}
		case 'remove_effect': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			if (EFFECT_BY_TYPE[e.type]?.fixed) fail(`${EFFECT_BY_TYPE[e.type].name} can’t be removed (reset it instead)`);
			clip.effects = clip.effects.filter((q) => q !== e);
			return { message: `Removed ${EFFECT_BY_TYPE[e.type]?.name ?? e.type}`, id: op.id };
		}
		case 'move_effect': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			if (EFFECT_BY_TYPE[e.type]?.fixed) fail('fixed effects stay where they are');
			const nFixed = clip.effects.filter((q) => EFFECT_BY_TYPE[q.type]?.fixed).length;
			clip.effects = clip.effects.filter((q) => q !== e);
			clip.effects.splice(Math.min(clip.effects.length, Math.max(nFixed, op.index)), 0, e);
			return { message: 'Effect order changed', id: op.id };
		}
		case 'set_effect': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			if (op.enabled !== undefined) e.enabled = op.enabled;
			if (op.reset) e.params = {};
			return { message: `${EFFECT_BY_TYPE[e.type]?.name ?? e.type} ${op.reset ? 'reset' : op.enabled === false ? 'off' : 'on'}`, id: op.id };
		}
		case 'set_param': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			const def = EFFECT_BY_TYPE[e.type]?.params.find((q) => q.key === op.param);
			if (EFFECT_BY_TYPE[e.type] && !def) fail(`${EFFECT_BY_TYPE[e.type].name} has no parameter ${op.param}`);
			const cur = e.params[op.param];
			const v = typeof op.value === 'number' && def?.min !== undefined && def.max !== undefined && def.type !== 'point' ? Math.min(def.max, Math.max(def.min, op.value)) : op.value;
			if (isAnimated(cur)) {
				const lt = Math.max(0, Math.min(clip.duration, (op.at ?? clip.start) - clip.start));
				cur.kf = setKey(cur.kf, lt, v, x.fps);
			} else e.params[op.param] = v;
			return { message: `${def?.label ?? op.param} = ${Array.isArray(v) ? (v.length > 12 ? 'set' : v.map((n) => Math.round(n * 100) / 100).join(', ')) : v}`, id: op.id };
		}
		case 'animate': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			const def = EFFECT_BY_TYPE[e.type]?.params.find((q) => q.key === op.param);
			if (def?.animatable === false) fail(`${def.label} can’t be keyframed`);
			const lt = Math.max(0, Math.min(clip.duration, (op.at ?? clip.start) - clip.start));
			const cur = e.params[op.param];
			const fallback = def ? (def.type === 'point' && Array.isArray(def.default) ? [(def.default[0] as number) * s.width, (def.default[1] as number) * s.height] : def.default) : 0;
			if (op.on) { if (!isAnimated(cur)) e.params[op.param] = { kf: [{ t: Math.round(lt * 1000) / 1000, v: (cur ?? fallback) as never, i: 'linear' }] }; }
			else if (isAnimated(cur)) e.params[op.param] = valueAt(cur, lt, fallback as never);
			return { message: `${def?.label ?? op.param}: animation ${op.on ? 'on' : 'off'}`, id: op.id };
		}
		case 'keyframe': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			const cur = e.params[op.param];
			const def = EFFECT_BY_TYPE[e.type]?.params.find((q) => q.key === op.param);
			const fallback = def ? (def.type === 'point' && Array.isArray(def.default) ? [(def.default[0] as number) * s.width, (def.default[1] as number) * s.height] : def.default) : 0;
			const kfs = isAnimated(cur) ? cur.kf : [];
			const tol = 0.5 / x.fps;
			if (op.action === 'add') {
				const v = op.value ?? valueAt(cur, op.t, fallback as never);
				e.params[op.param] = { kf: setKey(kfs.length ? kfs : [], op.t, v as never, x.fps) };
			} else if (op.action === 'remove') {
				const rest = kfs.filter((k) => Math.abs(k.t - op.t) > tol);
				e.params[op.param] = rest.length ? { kf: rest } : (valueAt(cur, op.t, fallback as never) as never);
			} else if (op.action === 'move') {
				const k = kfs.find((q) => Math.abs(q.t - op.t) <= tol) ?? fail('no keyframe there');
				const rest = kfs.filter((q) => q !== k);
				e.params[op.param] = { kf: setKey(rest, Math.max(0, op.to ?? op.t), k.v, x.fps, k.i) };
			} else {
				const k = kfs.find((q) => Math.abs(q.t - op.t) <= tol) ?? fail('no keyframe there');
				k.i = op.interp ?? 'linear';
			}
			return { message: `Keyframe ${op.action === 'interp' ? `→ ${op.interp}` : op.action === 'add' ? 'added' : op.action === 'remove' ? 'removed' : 'moved'}`, id: op.id };
		}
		case 'set_keyframes': {
			const { clip } = must(x, op.id);
			const e = effectOf(clip, op.effect);
			if (!op.keyframes.length) fail('give at least one keyframe');
			e.params[op.param] = op.keyframes.length === 1 ? op.keyframes[0].v : { kf: op.keyframes.map((k) => ({ t: Math.max(0, Math.min(clip.duration, k.t)), v: k.v, i: k.i ?? 'linear' })).sort((a, b) => a.t - b.t) };
			return { message: `${op.keyframes.length} keyframe${op.keyframes.length > 1 ? 's' : ''} set`, id: op.id };
		}
		case 'paste_attributes': {
			const src = must(x, op.from).clip;
			for (const id of op.to) {
				const { clip } = must(x, id);
				const scale = op.scaleKeyframes ? clip.duration / src.duration : 1;
				for (const e of src.effects) {
					if (op.effects && !op.effects.includes(e.type)) continue;
					const ce = clone(e);
					if (scale !== 1) for (const k of Object.keys(ce.params)) { const v = ce.params[k]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: q.t * scale })); }
					const def = EFFECT_BY_TYPE[e.type];
					if (def?.fixed) { const have = clip.effects.find((q) => q.type === e.type); if (have) { have.params = ce.params; have.enabled = ce.enabled; } }
					else { ce.id = freeEffectId(clip); clip.effects.push(ce); }
				}
			}
			return { message: `Pasted attributes onto ${op.to.length} clip${op.to.length > 1 ? 's' : ''}` };
		}
		case 'set_transition': {
			const { track, clip } = must(x, op.id);
			const key = op.side === 'in' ? 'tIn' : 'tOut';
			if (op.type === null) { delete clip[key]; return { message: 'Transition removed', id: op.id }; }
			const def = TRANSITION_BY_TYPE[op.type] ?? fail(`unknown transition ${op.type}`);
			if (def.kind !== track.kind) fail(`${def.name} is a ${def.kind} transition`);
			const prev = clip[key];
			const dur = sn(x, Math.min(op.duration ?? prev?.duration ?? 1, clip.duration));
			const align = op.align ?? prev?.align ?? (op.side === 'in' ? 'center' : 'end');
			clip[key] = TransitionZ.parse({ type: op.type, duration: Math.max(1 / x.fps, dur), align, params: { ...(prev?.type === op.type ? prev.params : {}), ...(op.params ?? {}) } });
			let warn = '';
			if (op.side === 'in') {
				const prevClip = track.clips.find((o) => o !== clip && Math.abs(endOf(o) - clip.start) < EPS);
				if (prevClip) {
					const pre = align === 'center' ? dur / 2 : align === 'end' ? dur : 0;
					const post = dur - pre;
					const inLim = mediaLimit(x, clip);
					const prevLim = mediaLimit(x, prevClip);
					const headShort = Number.isFinite(inLim) && clip.srcIn / clip.speed < pre - 0.01;
					const tailShort = Number.isFinite(prevLim) && (prevLim - prevClip.srcIn) / prevClip.speed - prevClip.duration < post - 0.01;
					if (headShort || tailShort) warn = ' · Insufficient media — boundary frames repeated';
				}
			}
			return { message: `${def.name} (${dur.toFixed(2)} s)${warn}`, id: op.id };
		}
		case 'add_track': {
			const P = op.kind === 'video' ? 'V' : 'A';
			const list = op.kind === 'video' ? s.videoTracks : s.audioTracks;
			for (let i = 0; i < op.count; i++) {
				let n = list.length + 1;
				while (allTracks(s).some((t) => t.id === `${P}${n}`)) n++;
				const t = { ...newTrack(op.kind, n), name: `${P}${list.length + 1}` };
				if (op.index !== undefined && op.index + i < list.length) list.splice(op.index + i, 0, t);
				else list.push(t);
			}
			if (op.index !== undefined) list.forEach((q, i) => { if (/^[VA]\d+$/.test(q.name)) q.name = `${P}${i + 1}`; }); // keep default names in order
			return { message: `Added ${op.count} ${op.kind} track${op.count > 1 ? 's' : ''}${op.index !== undefined ? ` at ${P}${op.index + 1}` : ''}` };
		}
		case 'remove_track': {
			const t = trackById(s, op.id);
			const list = t.kind === 'video' ? s.videoTracks : s.audioTracks;
			if (list.length <= 1) fail('a sequence needs at least one track of each kind');
			if (t.clips.length) fail(`${t.name} isn’t empty`);
			list.splice(list.indexOf(t), 1);
			list.forEach((q, i) => { if (/^[VA]\d+$/.test(q.name)) q.name = `${t.kind === 'video' ? 'V' : 'A'}${i + 1}`; });
			return { message: `Deleted ${t.name}` };
		}
		case 'set_track': {
			const t = trackById(s, op.id);
			for (const k of ['name', 'locked', 'syncLock', 'hidden', 'muted', 'solo', 'volume', 'height'] as const) if (op[k] !== undefined) Object.assign(t, { [k]: op[k] });
			return { message: `${t.name} updated` };
		}
		case 'add_marker': {
			let n = s.markers.length + 1; while (s.markers.some((m) => m.id === `mk${n}`)) n++;
			const m = { id: `mk${n}`, at: sn(x, Math.max(0, op.at)), duration: op.duration ?? 0, name: op.name ?? '', comment: op.comment ?? '', color: op.color ?? 'green' };
			s.markers.push(m);
			s.markers.sort((a, b) => a.at - b.at);
			return { message: `Marker at ${m.at.toFixed(2)} s`, id: m.id };
		}
		case 'set_marker': {
			const m = s.markers.find((q) => q.id === op.id) ?? fail(`no marker ${op.id}`);
			if (op.at !== undefined) m.at = sn(x, Math.max(0, op.at));
			for (const k of ['name', 'comment', 'color', 'duration'] as const) if (op[k] !== undefined) Object.assign(m, { [k]: op[k] });
			s.markers.sort((a, b) => a.at - b.at);
			return { message: 'Marker updated', id: m.id };
		}
		case 'remove_marker': {
			const before = s.markers.length;
			s.markers = op.id === 'all' ? [] : s.markers.filter((m) => m.id !== op.id);
			if (s.markers.length === before) fail('no such marker');
			return { message: op.id === 'all' ? 'Cleared all markers' : 'Marker removed' };
		}
		case 'set_in_out': {
			if (op.in !== undefined) s.inPoint = op.in === null ? null : sn(x, Math.max(0, op.in));
			if (op.out !== undefined) s.outPoint = op.out === null ? null : sn(x, Math.max(0, op.out));
			return { message: 'In/Out set' };
		}
		case 'new_sequence': {
			let n = x.p.sequences.length + 1; while (x.p.sequences.some((q) => q.id === `seq${n}`)) n++;
			const ref = activeSequence(x.p);
			const ns: Sequence = { id: `seq${n}`, name: op.name, width: op.width ?? ref.width, height: op.height ?? ref.height, fps: op.fps ?? ref.fps, sampleRate: 48000, videoTracks: [1, 2, 3].map((k) => newTrack('video', k)), audioTracks: [1, 2, 3].map((k) => newTrack('audio', k)), captionTracks: [], markers: [], inPoint: null, outPoint: null, workArea: null, look: ref.look, loudness: -14 };
			x.p.sequences.push(ns);
			x.p.items.push(ItemZ.parse({ id: `si${ns.id}`, name: ns.name, kind: 'sequence', sequenceId: ns.id, binId: op.binId ?? null, width: ns.width, height: ns.height, fps: ns.fps, hasVideo: true, created: Date.now() }));
			if (op.activate) x.p.activeSequence = ns.id;
			return { message: `New sequence ${ns.name}`, id: ns.id };
		}
		case 'set_sequence': {
			for (const k of ['name', 'width', 'height', 'fps', 'look', 'loudness'] as const) if (op[k] !== undefined) Object.assign(s, { [k]: op[k] });
			// A new look is for everything in the sequence: graphics that were given a look of their own let go of it.
			if (op.look !== undefined) for (const c of s.videoTracks.flatMap((t) => t.clips)) if (c.component) delete c.component.look;
			const it = x.p.items.find((i) => i.kind === 'sequence' && i.sequenceId === s.id);
			if (it && op.name) it.name = op.name;
			return { message: 'Sequence settings changed' };
		}
		case 'activate_sequence': {
			seqOf(x.p, op.id);
			x.p.activeSequence = op.id;
			return { message: 'Sequence opened' };
		}
		case 'delete_sequence': {
			if (x.p.sequences.length <= 1) fail('a project needs one sequence');
			x.p.sequences = x.p.sequences.filter((q) => q.id !== op.id);
			x.p.items = x.p.items.filter((i) => !(i.kind === 'sequence' && i.sequenceId === op.id));
			if (x.p.activeSequence === op.id) x.p.activeSequence = x.p.sequences[0].id;
			return { message: 'Sequence deleted' };
		}
		case 'add_item': {
			const it = ItemZ.parse({ created: Date.now(), ...op.item });
			if (x.p.items.some((i) => i.id === it.id)) fail(`item ${it.id} exists`);
			x.p.items.push(it);
			return { message: `Imported ${it.name}`, id: it.id };
		}
		case 'set_item': {
			const it = x.p.items.find((i) => i.id === op.id) ?? fail(`no item ${op.id}`);
			if (op.name !== undefined) { it.name = op.name; if (it.kind === 'sequence') { const q = x.p.sequences.find((qq) => qq.id === it.sequenceId); if (q) q.name = op.name; } }
			if (op.path !== undefined) it.path = op.path;
			if (op.pointer !== undefined) { if (op.pointer) it.pointer = op.pointer; else delete it.pointer; }
			if (op.duration !== undefined) it.duration = op.duration;
			if (op.width !== undefined) it.width = op.width;
			if (op.height !== undefined) it.height = op.height;
			if (op.fps !== undefined) it.fps = op.fps;
			if (op.hasAudio !== undefined) it.hasAudio = op.hasAudio;
			if (op.hasVideo !== undefined) it.hasVideo = op.hasVideo;
			if (op.label !== undefined) { if (op.label === null) delete it.label; else it.label = op.label; }
			if (op.binId !== undefined) it.binId = op.binId;
			if (op.inPoint !== undefined) it.inPoint = op.inPoint;
			if (op.outPoint !== undefined) it.outPoint = op.outPoint;
			if (op.color !== undefined) it.color = op.color;
			return { message: op.path !== undefined ? `Linked ${it.name}` : `${it.name} updated`, id: it.id };
		}
		case 'remove_item': {
			const it = x.p.items.find((i) => i.id === op.id) ?? fail(`no item ${op.id}`);
			const used = x.p.sequences.some((q) => allTracks(q).some((t) => t.clips.some((c) => c.itemId === it.id)));
			if (used) fail(`${it.name} is used in a sequence: remove it from the timeline first`);
			if (it.kind === 'sequence') { if (x.p.sequences.length <= 1) fail('a project needs one sequence'); x.p.sequences = x.p.sequences.filter((q) => q.id !== it.sequenceId); if (x.p.activeSequence === it.sequenceId) x.p.activeSequence = x.p.sequences[0].id; }
			x.p.items = x.p.items.filter((i) => i !== it);
			return { message: `Removed ${it.name} from the project` };
		}
		case 'add_bin': {
			let n = x.p.bins.length + 1; while (x.p.bins.some((b) => b.id === `bin${n}`)) n++;
			x.p.bins.push({ id: `bin${n}`, name: op.name, parent: op.parent ?? null });
			return { message: `New bin ${op.name}`, id: `bin${n}` };
		}
		case 'set_bin': {
			const b = x.p.bins.find((q) => q.id === op.id) ?? fail(`no bin ${op.id}`);
			if (op.name !== undefined) b.name = op.name;
			if (op.parent !== undefined) { if (op.parent === b.id) fail('a bin can’t contain itself'); b.parent = op.parent; }
			return { message: 'Bin updated' };
		}
		case 'remove_bin': {
			const b = x.p.bins.find((q) => q.id === op.id) ?? fail(`no bin ${op.id}`);
			for (const it of x.p.items) if (it.binId === b.id) it.binId = b.parent;
			for (const q of x.p.bins) if (q.parent === b.id) q.parent = b.parent;
			x.p.bins = x.p.bins.filter((q) => q !== b);
			return { message: `Deleted bin ${b.name}` };
		}
		case 'set_captions': {
			let ct: CaptionTrack | undefined = op.track ? s.captionTracks.find((c) => c.id === op.track) : s.captionTracks[0];
			if (!ct) { ct = { id: `cap${s.captionTracks.length + 1}`, name: op.name ?? 'Subtitle', enabled: true, segments: [], style: { font: 'Inter', size: Math.round(Math.min(s.height, s.width) * (s.height > s.width * 1.2 ? 0.062 : 0.05)), weight: 700, italic: false, color: '#ffffff', align: 'center', tracking: 0, leading: 1.15, caps: false, underline: false, position: 'bottom', offset: s.height > s.width * 1.2 ? 22 : 8 } }; s.captionTracks.push(ct); } // vertical: above the title and buttons that apps lay over the video
			if (op.segments) ct.segments = op.segments.filter((g) => g.end > g.start).map((g, i) => ({ id: `${ct!.id}s${i + 1}`, start: sn(x, g.start), end: sn(x, g.end), text: g.text }));
			if (op.style) ct.style = { ...ct.style, ...op.style };
			if (op.enabled !== undefined) ct.enabled = op.enabled;
			if (op.name) ct.name = op.name;
			return { message: `${ct.name}: ${ct.segments.length} caption${ct.segments.length === 1 ? '' : 's'}`, id: ct.id };
		}
		case 'remove_captions': {
			s.captionTracks = s.captionTracks.filter((c) => c.id !== op.track);
			return { message: 'Caption track deleted' };
		}
		case 'duck': {
			if (!op.track && !op.ids?.length) fail('specify track or ids to duck');
			const targets: Clip[] = [];
			const seen = new Set<string>();
			if (op.track) {
				const tr = trackById(s, op.track);
				if (tr.kind !== 'audio') fail(`${tr.name} is not an audio track`);
				if (tr.locked) fail(`${tr.name} is locked`);
				for (const c of tr.clips) {
					if (!c.enabled || (x.author === 'ai' && c.meta.locked) || seen.has(c.id)) continue;
					seen.add(c.id);
					targets.push(c);
				}
			}
			for (const id of op.ids ?? []) {
				const f = must(x, id);
				if (f.track.kind !== 'audio') fail(`${id} is not an audio clip`);
				if (f.track.locked) fail(`${f.track.name} is locked`);
				if (!seen.has(f.clip.id)) { seen.add(f.clip.id); targets.push(f.clip); }
			}
			if (!targets.length) fail('no audio clips to duck');

			let refSpans: [number, number][] = [];
			if (op.spans?.length) {
				refSpans = op.spans.filter(([a, b]) => b - a > EPS).map(([a, b]): [number, number] => [a, b]);
			} else {
				const refClips: Clip[] = [];
				const refSeen = new Set<string>();
				const addRef = (c: Clip) => {
					if (!c.enabled || seen.has(c.id) || refSeen.has(c.id)) return;
					refSeen.add(c.id);
					refClips.push(c);
				};
				if (op.under) {
					const ut = trackById(s, op.under);
					for (const c of ut.clips) addRef(c);
				}
				for (const uid of op.underIds ?? []) addRef(must(x, uid).clip);
				if (!op.under && !op.underIds?.length) {
					const want = op.underType ?? 'dialogue';
					const anySolo = s.audioTracks.some((tr) => tr.solo);
					for (const tr of s.audioTracks) {
						if (tr.muted || (anySolo && !tr.solo)) continue;
						for (const c of tr.clips) if (want === 'all' || c.meta.audioType === want) addRef(c);
					}
				}
				refSpans = refClips.map((c): [number, number] => [c.start, endOf(c)]);
			}
			if (!refSpans.length) fail('no dialogue/reference clips or spans found to duck under');

			const deltaDb = op.depthDb > 0 ? -op.depthDb : op.depthDb;
			const attackSec = op.attackMs / 1000;
			const releaseSec = op.releaseMs / 1000;
			const minGapSec = op.minGapMs !== undefined ? op.minGapMs / 1000 : attackSec + releaseSec + 0.04;
			const round3 = (t: number) => Math.round(t * 1000) / 1000;
			const roundDb = (v: number) => Math.round(Math.max(-96, Math.min(12, v)) * 100) / 100;

			let totalRegions = 0;
			const duckedIds: string[] = [];
			for (const c of targets) {
				let vol = c.effects.find((e) => e.type === 'volume');
				if (!vol) {
					vol = { id: freeEffectId(c), type: 'volume', enabled: true, params: { level: 0 } };
					c.effects.unshift(vol);
				}
				const cur = vol.params.level;
				const baseDb = typeof cur === 'number'
					? cur
					: isAnimated(cur)
						? Math.max(...cur.kf.map((k) => Number(k.v)))
						: 0;
				const duckedDb = roundDb(baseDb + deltaDb);

				const local = refSpans
					.map(([a, b]): [number, number] => [Math.max(0, a - c.start), Math.min(c.duration, b - c.start)])
					.filter(([a, b]) => b - a > 0.02)
					.sort((a, b) => a[0] - b[0]);

				if (!local.length) {
					vol.params.level = baseDb;
					duckedIds.push(c.id);
					continue;
				}
				const merged: [number, number][] = [[local[0][0], local[0][1]]];
				for (let i = 1; i < local.length; i++) {
					const prev = merged[merged.length - 1];
					if (local[i][0] - prev[1] <= minGapSec) prev[1] = Math.max(prev[1], local[i][1]);
					else merged.push([local[i][0], local[i][1]]);
				}
				totalRegions += merged.length;

				const kfs: { t: number; v: number; i: 'linear' }[] = [];
				const pushPt = (t: number, v: number) => {
					const rt = round3(Math.min(c.duration, Math.max(0, t)));
					const rv = roundDb(v);
					const last = kfs[kfs.length - 1];
					if (last && Math.abs(last.t - rt) < 0.002) last.v = rv;
					else kfs.push({ t: rt, v: rv, i: 'linear' });
				};

				if (merged[0][0] - attackSec > 0.01) pushPt(0, baseDb);
				for (const [a, b] of merged) {
					const attStart = Math.max(0, a - attackSec);
					const relEnd = Math.min(c.duration, b + releaseSec);
					if (attStart > 0.01) pushPt(attStart, baseDb);
					else if (a > 0.002) {
						const startVal = attackSec > 0 ? baseDb + (duckedDb - baseDb) * (1 - a / attackSec) : duckedDb;
						pushPt(0, startVal);
					}
					pushPt(a, duckedDb);
					pushPt(b, duckedDb);
					if (relEnd < c.duration - 0.01) pushPt(relEnd, baseDb);
					else if (b < c.duration - 0.002) {
						const endVal = releaseSec > 0 ? baseDb + (duckedDb - baseDb) * (1 - (c.duration - b) / releaseSec) : duckedDb;
						pushPt(c.duration, endVal);
					}
				}
				if (kfs[kfs.length - 1].t < c.duration - 0.01) pushPt(c.duration, baseDb);

				vol.params.level = kfs.length === 1 ? kfs[0].v : { kf: kfs };
				duckedIds.push(c.id);
			}
			return {
				message: `Ducked ${duckedIds.length} clip${duckedIds.length === 1 ? '' : 's'} by ${deltaDb} dB (${op.attackMs} ms / ${op.releaseMs} ms) across ${totalRegions} region${totalRegions === 1 ? '' : 's'}`,
				id: duckedIds[0],
				ids: duckedIds,
			};
		}
	}
}

// ------------------------------------------------------------------ queries used by the editor and the AI
export const seqDuration = (s: Sequence) => Math.max(0, ...allTracks(s).flatMap((t) => t.clips.map(endOf)), ...s.captionTracks.flatMap((c) => c.segments.map((g) => g.end)));

/** Every edit point (clip starts and ends) on the given tracks, sorted. */
export function editPoints(s: Sequence, tracks?: string[]): number[] {
	const set = new Set<number>([0]);
	for (const t of allTracks(s)) if (!tracks || tracks.includes(t.id)) for (const c of t.clips) { set.add(Math.round(c.start * 1e4) / 1e4); set.add(Math.round(endOf(c) * 1e4) / 1e4); }
	return [...set].sort((a, b) => a - b);
}

/** Clips under the playhead on the given tracks (topmost video first). */
export function clipsAt(s: Sequence, t: number, tracks?: string[]): { track: Track; clip: Clip }[] {
	const out: { track: Track; clip: Clip }[] = [];
	for (const tr of [...s.videoTracks].reverse().concat(s.audioTracks)) if (!tracks || tracks.includes(tr.id)) for (const c of tr.clips) if (t >= c.start - EPS && t < endOf(c) - EPS) out.push({ track: tr, clip: c });
	return out;
}

export { ClipZ as ClipSchema };
export type { Clip, Item, Sequence, Track };
