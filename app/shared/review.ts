/**
 * What an edit changed, as a list to go through: every cut, camera move, picture and sound can be kept or taken back by
 * itself. Two states of a project are compared, so it does not matter who made the edit or how.
 *
 * Cuts are the hard part, because taking one back moves everything after it. So the two timelines are laid side by side
 * first (`align`): which moment of the edit was which moment before? Where that runs differently, something was cut out,
 * plays faster or was put in. `keep` then builds the project without what was turned down: the time comes back, what stood
 * there comes back, and everything that stays moves along with the words it belongs to.
 */
import { EFFECT_BY_TYPE, TRANSITION_BY_TYPE } from '@cls/engine/src/seq/defs';
import { isAnimated } from '@cls/engine/src/seq/keyframes';
import { activeSequence, allTracks, type Clip, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { refreshOps, rewriteOps, sourceOf, type SaidWord } from './scenes';
import { applySeqOps, ownCopy, type SeqOp } from './seqops';
import { placeWords, type TWord } from './transcript';

export const REVIEW_KINDS = {
	cut: 'Cuts', speed: 'Speed', camera: 'Camera', callout: 'Callouts', text: 'Text', picture: 'Pictures', captions: 'Captions', redaction: 'Hidden parts',
	transition: 'Transitions', sound: 'Sounds', music: 'Music', colour: 'Colour and look', change: 'Changes', removed: 'Taken away',
} as const;
export type ReviewKind = keyof typeof REVIEW_KINDS;

/** What a device is called for a person. */
export const DEVICE_WORDS: Record<string, string> = {
	statement: 'Big words', word_illustration: 'Picture on a word', go_to: 'Camera in a frame', zoom_hold: 'Camera', list: 'List', number: 'Big number', chapter: 'Chapter', highlight: 'Outline', outline: 'Outline', recap: 'Recap', stamp: 'Stamp',
	kinetic_caption: 'Big word', typewriter_title: 'Typed line', tilted_label: 'Label', lower_third: 'Name below', step_badge: 'Step', counter_roll: 'Number', strike_replace: 'Crossed out', toast_card: 'Notice', evidence_card: 'Quote', meme: 'Sticker',
};

/** A stretch of the edit [a0, a1) and what it was before [b0, b1), in seconds. */
export interface Stretch { a0: number; a1: number; b0: number; b1: number }
interface Changed { id: string; was: string; fields: string[] }
export interface ReviewItem {
	/** The same for the same two projects, so the editor and the server speak of the same thing. */
	id: string;
	kind: ReviewKind;
	/** Where it is in the finished edit. */
	at: number; end: number;
	title: string;
	detail: string;
	/** Clips of the edit it consists of. */
	clips: string[];
	/** It changes what an audio track holds. */
	audio: boolean;
	does: { span?: Stretch & { /** a hole on these tracks only; the rest did not move */ tracks?: string[] }; added?: string[]; sounds?: string[]; changed?: Changed[]; removed?: string[]; fields?: ('look' | 'style' | 'captions')[]; track?: { id: string; fields: string[] }; marker?: string; split?: number };
}
export interface Review { before: Project; after: Project; items: ReviewItem[]; axis: Stretch[]; /** clip of the edit → the clip it was before */ from: Map<string, string>; /** why it cannot be taken apart */ whole?: string }

const EPS = 1e-3, end = (c: Clip) => c.start + c.duration, sourceEnd = (c: Clip) => c.srcIn + c.duration * c.speed;
/** What a clip shows; the pieces of a cut clip have it in common. */
const shows = (c: Clip) => c.itemId ?? JSON.stringify(c.component ?? c.graphic ?? c.name);
const clipsOf = (s: Sequence) => allTracks(s).flatMap((track) => track.clips.map((clip) => ({ track, clip })));
const seconds = (n: number) => `${n < 9.95 ? n.toFixed(1) : Math.round(n)} s`;

// ------------------------------------------------------------------ the two timelines side by side
/**
 * The longest run of footage that kept its order: which moments of the edit are which moments before. The picture decides;
 * sound only fills in where there is none. A locked track never moves with the rest, so it says nothing about time.
 */
function sameFootage(before: Project, b: Sequence, a: Sequence): Stretch[] {
	const runs = new Set(before.items.filter((i) => i.kind === 'video' || i.kind === 'audio' || i.kind === 'sequence').map((i) => i.id)), found: (Stretch & { w: number })[] = [];
	for (const tb of allTracks(b)) {
		const ta = allTracks(a).find((t) => t.id === tb.id), counts = tb.kind === 'video' ? 1000 : 1;
		for (const x of tb.locked ? [] : tb.clips) if (ta && x.itemId && runs.has(x.itemId)) for (const y of ta.clips) {
			if (y.itemId !== x.itemId || !!x.reverse !== !!y.reverse) continue;
			const s0 = Math.max(x.srcIn, y.srcIn), s1 = Math.min(sourceEnd(x), sourceEnd(y));
			if (s1 - s0 < 0.02) continue;
			found.push({ a0: y.start + (s0 - y.srcIn) / y.speed, a1: y.start + (s1 - y.srcIn) / y.speed, b0: x.start + (s0 - x.srcIn) / x.speed, b1: x.start + (s1 - x.srcIn) / x.speed, w: counts * ((s1 - s0) / y.speed) * (x.id === y.id ? 1.0001 : 1) });
		}
	}
	found.sort((p, q) => p.a0 - q.a0 || p.b0 - q.b0);
	const best: { sum: number; prev: number }[] = [];
	found.forEach((f, i) => {
		best[i] = { sum: f.w, prev: -1 };
		for (let j = 0; j < i; j++) if (found[j].a1 <= f.a0 + EPS * 5 && found[j].b1 <= f.b0 + EPS * 5 && best[j].sum + f.w > best[i].sum) best[i] = { sum: best[j].sum + f.w, prev: j };
	});
	const out: Stretch[] = [];
	for (let i = best.reduce((m, x, k) => (m < 0 || x.sum > best[m].sum ? k : m), -1); i >= 0; i = best[i].prev) out.unshift({ a0: found[i].a0, a1: found[i].a1, b0: found[i].b0, b1: found[i].b1 });
	return out;
}
/** The whole length of both, in stretches without a gap. After the last one both run on alike. */
function align(before: Project, b: Sequence, a: Sequence): Stretch[] {
	const out: Stretch[] = [];
	let last: Stretch = { a0: 0, a1: 0, b0: 0, b1: 0 };
	const add = (s: Stretch) => {
		const prev = out[out.length - 1], cut = (x: Stretch) => x.a1 - x.a0 <= EPS && x.b1 - x.b0 < 0.3, faster = (x: Stretch) => x.a1 - x.a0 > EPS && (x.b1 - x.b0) / (x.a1 - x.a0) > 1.2;
		if (s.a1 - s.a0 <= EPS && s.b1 - s.b0 <= EPS) return;
		// The rounding at the edge of a faster part is no cut of its own.
		if (prev && ((cut(s) && faster(prev)) || (cut(prev) && faster(s)))) { prev.a1 = s.a1; prev.b1 = s.b1; } else out.push({ ...s });
	};
	for (const s of sameFootage(before, b, a)) { add({ a0: last.a1, a1: s.a0, b0: last.b1, b1: s.b0 }); add(s); last = s; }
	if (!out.length) return out;
	// What the recording still had to show at its end.
	const runs = new Set(before.items.filter((i) => i.kind === 'video' || i.kind === 'audio').map((i) => i.id)), rest = Math.max(0, ...clipsOf(b).filter(({ clip }) => runs.has(clip.itemId ?? '')).map(({ clip }) => end(clip)));
	if (rest - last.b1 > EPS) { const there = Math.max(0, ...clipsOf(a).filter(({ clip }) => runs.has(clip.itemId ?? '') && clip.start >= last.a1 - EPS && clipsOf(b).some((x) => x.clip.id === clip.id)).map(({ clip }) => end(clip))); add({ a0: last.a1, a1: Math.max(last.a1, there), b0: last.b1, b1: rest }); }
	return out;
}
const lengthens = (s: Stretch) => (s.b1 - s.b0) - (s.a1 - s.a0);
type From = 'a' | 'b';
/** The place of a moment on another time. A moment right at a cut belongs to what follows ('start') or to what came before it ('end'). */
function through(axis: readonly (Stretch & { k0: number; k1: number })[], t: number, from: From, side: 'start' | 'end', to: 'a' | 'b' | 'k'): number {
	const lo = (s: Stretch) => (from === 'a' ? s.a0 : s.b0), hi = (s: Stretch) => (from === 'a' ? s.a1 : s.b1), x0 = (s: Stretch & { k0: number }) => (to === 'k' ? s.k0 : to === 'a' ? s.a0 : s.b0), x1 = (s: Stretch & { k1: number }) => (to === 'k' ? s.k1 : to === 'a' ? s.a1 : s.b1);
	for (const s of axis) if (side === 'start' ? t < hi(s) - EPS : t <= hi(s) + EPS) return x0(s) + (hi(s) - lo(s) > EPS ? Math.min(1, Math.max(0, (t - lo(s)) / (hi(s) - lo(s)))) : 0) * (x1(s) - x0(s));
	const last = axis[axis.length - 1];
	return last ? x1(last) + (t - hi(last)) : t;
}
const plain = (axis: readonly Stretch[]) => axis.map((s) => ({ ...s, k0: 0, k1: 0 }));

// ------------------------------------------------------------------ what is different
const FIELDS = ['name', 'enabled', 'fit', 'label', 'component', 'graphic', 'effects', 'reverse', 'maintainPitch', 'timeInterp'] as const;
const same = (x: unknown, y: unknown): boolean => {
	if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) <= 0.0025;
	if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => same(v, y[i]));
	if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]));
	return x === y;
};
/** The effects of a clip as a piece of it has them that begins `by` seconds later. */
const later = (effects: Clip['effects'], by: number): Clip['effects'] => structuredClone(effects).map((e) => { for (const k of Object.keys(e.params)) { const v = e.params[k]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: q.t - by })); } return e; });
const into = (was: Clip, piece: Clip) => (piece.srcIn - was.srcIn) / was.speed;
function differences(was: Clip, now: Clip, first: boolean, last: boolean): string[] {
	const out: string[] = FIELDS.filter((f) => (f === 'effects' ? !same(later(was.effects, into(was, now)), now.effects) : !same(was[f], now[f])));
	if (!same(first ? was.tIn : undefined, now.tIn)) out.push('tIn');
	if (!same(last ? was.tOut : undefined, now.tOut)) out.push('tOut');
	if (!!was.meta.locked !== !!now.meta.locked) out.push('locked');
	return out;
}
const textOf = (c: Clip): string => { const p = (c.component?.props ?? {}) as Record<string, unknown>, scene = sourceOf(c)?.scene as unknown as Record<string, unknown> | undefined, s = scene?.text ?? scene?.title ?? p.text ?? p.label ?? p.title ?? p.value ?? c.graphic?.layers.map((l) => (l as { text?: string }).text).filter(Boolean).join(' ') ?? ''; return String(s).replace(/[*_~|]/g, '').replace(/\s+/g, ' ').trim(); };
const quote = (s: string) => `“${s.length > 90 ? `${s.slice(0, 88)}…` : s}”`;
function sayChange(was: Clip, now: Clip, fields: readonly string[]): { title: string; detail: string } {
	const parts: string[] = [], a = textOf(was), b = textOf(now);
	if (fields.includes('component') || fields.includes('graphic')) {
		if (a !== b) parts.push(`${a ? quote(a) : 'no text'} became ${b ? quote(b) : 'no text'}`);
		else if (!same(was.component?.box, now.component?.box)) parts.push('another place or size');
		else parts.push('other settings');
	}
	if (fields.includes('effects')) {
		const names = new Set([...was.effects, ...now.effects].filter((e) => !same(later(was.effects, into(was, now)).find((x) => x.type === e.type), now.effects.find((x) => x.type === e.type))).map((e) => (e.type === 'motion' ? 'position and size' : (EFFECT_BY_TYPE[e.type]?.name ?? e.type).toLowerCase())));
		if (names.size) parts.push([...names].slice(0, 3).join(', '));
	}
	if (fields.includes('enabled')) parts.push(now.enabled ? 'switched on' : 'switched off');
	if (fields.includes('moved')) parts.push('another place on the timeline');
	if (fields.includes('fit')) parts.push('how it fills the frame');
	if (fields.includes('locked')) parts.push(now.meta.locked ? 'locked' : 'unlocked');
	return { title: now.name || 'Clip', detail: parts.join(', ') || 'other settings' };
}

const CALLOUT = /^(Highlight|Spotlight|Arrow|ClickRipple|UILabel|TiltedLabel|BracketCallout|CursorGlide|StepBadge)$/, PICTURE = /^(PopImage|IdeaPicture|MemeSticker|MemeCut|VideoClip|EvidenceCard|FilmIcons)$/;
/** Sorts a clip the edit added into the list. */
export function kindOf(c: Clip, track: Track, p: Project): ReviewKind {
	if (track.kind === 'audio') return c.meta.audioType === 'music' || /music/i.test(c.name) ? 'music' : 'sound';
	const name = c.component?.component ?? '', item = p.items.find((i) => i.id === c.itemId), why = c.meta.reason ?? '', has = (...types: string[]) => c.effects.some((e) => types.includes(e.type));
	if (/redact/i.test(why) || /^Redact/.test(c.name) || name === 'Lookalike' || name === 'BlurRegion') return 'redaction';
	if (/ · cut$/.test(why) || /^(Wipe|Flash|FadeBlack|Glitch|FilmCut)/.test(name)) return 'transition';
	if (name === 'Captions') return 'captions';
	if (item?.kind === 'adjustment') return has('zoom') || c.effects.some((e) => (e.type === 'motion' || e.type === 'transform') && Object.keys(e.params).length) ? 'camera' : 'colour';
	if (name === 'FilmWindow') return 'camera';
	if (CALLOUT.test(name)) return 'callout';
	if (PICTURE.test(name) || item?.kind === 'image' || item?.kind === 'video') return 'picture';
	if (/^(Vignette|Letterbox)$/.test(name)) return 'colour';
	return 'text';
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function sayAdded(c: Clip, kind: ReviewKind): { title: string; detail: string } {
	const why = c.meta.reason ?? '', auto = why.match(/^Auto edit · ([a-z_ ]+?)(?: · (.+))?$/), text = textOf(c);
	if (kind === 'captions') return { title: 'Captions', detail: c.component?.props.style === 'karaoke' ? 'Words light up as they are said' : c.component?.props.style === 'pop' ? 'A few words at a time' : 'Lines' };
	if (kind === 'music') return { title: 'Music', detail: c.name === 'Music' ? 'Written for this video' : c.name };
	if (auto && auto[1] !== 'cut') return { title: DEVICE_WORDS[auto[1]] ?? cap(auto[1].replaceAll('_', ' ')), detail: kind === 'text' && text ? quote(text) : cap(auto[2] ?? '') || c.name };
	if (kind === 'transition') return { title: 'Transition', detail: c.name };
	if (kind === 'redaction') return { title: 'Hidden', detail: c.name.replace(/^Redact · /, '') };
	const plainName = (c.component?.component ?? c.name).replace(/([a-z])([A-Z])/g, '$1 $2');
	return { title: kind === 'camera' ? 'Zoom' : kind === 'sound' ? 'Sound' : kind === 'colour' ? c.name || 'Colour' : cap(plainName.toLowerCase()), detail: text ? quote(text) : c.name };
}

/** Everything that is different, in the order of the timeline. */
export function review(before: Project, after: Project, words: readonly TWord[] = []): Review {
	const b = activeSequence(before), a = activeSequence(after), out: Review = { before, after, items: [], axis: [], from: new Map() };
	if (a.id !== b.id) return { ...out, whole: 'This edit made a new sequence. Keep it or undo it as a whole.' };
	if (a.width !== b.width || a.height !== b.height || a.fps !== b.fps) return { ...out, whole: 'This edit changed the shape of the video. Keep it or undo it as a whole.' };
	const axis = align(before, b, a), sides = plain(axis), slack = 2.2 / a.fps, items = out.items, was = new Map(clipsOf(b).map((x) => [x.clip.id, x])), now = clipsOf(a);
	out.axis = axis;
	const toEdit = (t: number, side: 'start' | 'end') => through(sides, t, 'b', side, 'a');

	// Which clip was what: the same id, or a piece of a clip that was cut.
	for (const { clip, track } of now) {
		if (was.has(clip.id)) { out.from.set(clip.id, clip.id); continue; }
		const own = clipsOf(b).filter((x) => x.track.id === track.id && shows(x.clip) === shows(clip)).find(({ clip: x }) => {
			const s0 = Math.max(x.srcIn, clip.srcIn), s1 = Math.min(sourceEnd(x), sourceEnd(clip));
			return s1 - s0 > 0.02 && Math.abs(toEdit(x.start + (s0 - x.srcIn) / x.speed, 'start') - (clip.start + (s0 - clip.srcIn) / clip.speed)) <= slack;
		});
		if (own) out.from.set(clip.id, own.clip.id);
	}
	const pieces = new Map<string, { clip: Clip; track: Track }[]>();
	for (const x of now) { const id = out.from.get(x.clip.id); if (id) pieces.set(id, [...(pieces.get(id) ?? []), x]); }
	for (const list of pieces.values()) list.sort((x, y) => x.clip.start - y.clip.start);

	// Time: cut out, faster, put in.
	const said = words.length ? placeWords(words, b, before.items) : [];
	for (const s of axis) {
		if (Math.abs(lengthens(s)) <= 1.5 / a.fps) continue;
		const text = said.filter((w) => (w.start + w.end) / 2 > s.b0 && (w.start + w.end) / 2 < s.b1).map((w) => w.text).join(' '), id = `t${s.b0.toFixed(2)}-${s.b1.toFixed(2)}`, base = { id, at: s.a0, end: s.a1, clips: [], audio: true, does: { span: s } };
		if (s.a1 - s.a0 <= EPS) items.push({ ...base, kind: 'cut', title: text ? 'Sentence taken out' : 'Pause taken out', detail: text ? quote(text) : seconds(s.b1 - s.b0) });
		else if (s.b1 - s.b0 <= EPS) items.push({ ...base, kind: 'change', title: 'Time put in', detail: seconds(s.a1 - s.a0) });
		else { const f = (s.b1 - s.b0) / (s.a1 - s.a0); items.push({ ...base, kind: 'speed', title: f > 1 ? 'Plays faster' : 'Plays slower', detail: `${f >= 1.95 ? Math.round(f) : f.toFixed(1)}×, ${seconds(s.b1 - s.b0)} become ${seconds(s.a1 - s.a0)}` }); }
	}
	const spans = items.flatMap((i) => (i.does.span ? [i.does.span as Stretch] : [])), inSpans = (t0: number, t1: number) => spans.reduce((n, s) => n + Math.max(0, Math.min(t1, s.b1) - Math.max(t0, s.b0)), 0);

	// Clips that are no longer there, that have a hole, or that stand somewhere else.
	const holes = new Map<string, { b0: number; b1: number; tracks: string[]; name: string }>(), away: { clip: Clip; track: Track }[] = [], moved: Changed[][] = [];
	for (const { clip, track } of was.values()) {
		const own = pieces.get(clip.id) ?? [];
		if (!own.length) { if (inSpans(clip.start, end(clip)) < clip.duration * 0.9) away.push({ clip, track }); continue; }
		const straight = own.every((p) => p.track.id === track.id && Math.abs(p.clip.start + (Math.max(clip.srcIn, p.clip.srcIn) - p.clip.srcIn) / p.clip.speed - toEdit(clip.start + (Math.max(clip.srcIn, p.clip.srcIn) - clip.srcIn) / clip.speed, 'start')) <= slack);
		const still = own.length === 1 && own[0].track.id === track.id && Math.abs(own[0].clip.start - clip.start) < EPS && Math.abs(own[0].clip.duration - clip.duration) < EPS;
		const longer = own.some((p) => p.clip.srcIn < clip.srcIn - 0.05 || sourceEnd(p.clip) > sourceEnd(clip) + 0.05);
		if (!still && (!straight || longer)) { moved.push(own.map((p) => ({ id: p.clip.id, was: clip.id, fields: ['moved'] }))); continue; }
		if (still) continue;
		// Parts that are missing although the time around them did not close.
		let at = clip.srcIn;
		for (const p of [...own.map((x) => ({ s0: x.clip.srcIn, s1: sourceEnd(x.clip) })), { s0: sourceEnd(clip), s1: Infinity }]) {
			const b0 = clip.start + (at - clip.srcIn) / clip.speed, b1 = clip.start + (p.s0 - clip.srcIn) / clip.speed;
			if (b1 - b0 > slack && inSpans(b0, b1) < (b1 - b0) * 0.5) { const k = `${b0.toFixed(1)}-${b1.toFixed(1)}`, h = holes.get(k); if (h) h.tracks.push(track.id); else holes.set(k, { b0, b1, tracks: [track.id], name: clip.name }); }
			at = Math.max(at, p.s1);
		}
	}
	for (const h of holes.values()) { const a0 = toEdit(h.b0, 'start'), a1 = Math.max(a0, toEdit(h.b1, 'end')); items.push({ id: `h${h.b0.toFixed(2)}-${h.b1.toFixed(2)}`, kind: 'cut', at: a0, end: a1, title: 'Part taken out', detail: `${h.name}, ${seconds(h.b1 - h.b0)}`, clips: [], audio: h.tracks.some((t) => b.audioTracks.some((x) => x.id === t)), does: { span: { a0, a1, b0: h.b0, b1: h.b1, tracks: h.tracks } } }); }

	// A clip cut in two where nothing was taken out.
	const splits = new Map<string, { at: number; name: string }>();
	for (const own of pieces.values()) own.forEach((p, i) => {
		const prev = own[i - 1]?.clip, c = p.clip;
		if (prev && Math.abs(end(prev) - c.start) < EPS && Math.abs(prev.speed - c.speed) < EPS && Math.abs(sourceEnd(prev) - c.srcIn) < 0.05 * c.speed) splits.set(c.start.toFixed(2), { at: c.start, name: c.name });
	});

	// Settings of clips that stayed.
	const changes: (Changed & { now: Clip; prev: Clip; track: Track })[] = [];
	for (const [id, own] of pieces) for (const [i, p] of own.entries()) {
		const prev = was.get(id)!.clip, fields = differences(prev, p.clip, i === 0, i === own.length - 1);
		// A part that plays faster is silent: that is one edit, not two.
		const faster = fields.length === 1 && fields[0] === 'enabled' ? items.find((x) => x.kind === 'speed' && p.clip.start > x.at - slack && end(p.clip) < x.end + slack) : undefined;
		if (faster) { if (p.track.kind === 'audio' && !faster.detail.endsWith('sound')) faster.detail += ', without its sound'; continue; }
		if (fields.length && !moved.some((m) => m.some((x) => x.id === p.clip.id))) changes.push({ id: p.clip.id, was: id, fields, now: p.clip, prev, track: p.track });
	}
	const cutsAt = new Set<string>();
	for (const c of changes.filter((x) => x.fields.includes('tIn') || x.fields.includes('tOut'))) for (const side of ['tIn', 'tOut'] as const) {
		if (!c.fields.includes(side)) continue;
		const t = c.now[side], at = side === 'tIn' ? c.now.start : end(c.now), key = `x${at.toFixed(2)}`, seen = items.find((i) => i.id === key);
		if (seen) { seen.does.changed!.push({ id: c.id, was: c.was, fields: [side] }); seen.audio ||= c.track.kind === 'audio'; continue; }
		cutsAt.add(at.toFixed(2));
		items.push({ id: key, kind: 'transition', at, end: at + (t?.duration ?? 0), title: t ? 'Transition' : 'Transition taken away', detail: TRANSITION_BY_TYPE[(t ?? c.prev[side])!.type]?.name ?? '', clips: [c.id], audio: c.track.kind === 'audio', does: { changed: [{ id: c.id, was: c.was, fields: [side] }] } });
	}
	for (const [k, s] of splits) if (!cutsAt.has(k)) items.push({ id: `s${k}`, kind: 'cut', at: s.at, end: s.at, title: 'Cut in two', detail: s.name, clips: [], audio: true, does: { split: s.at } });
	// The same change on all pieces of a clip, and on its sound, is one change.
	const alike = new Map<string, typeof changes>();
	for (const c of changes) { const fields = c.fields.filter((f) => f !== 'tIn' && f !== 'tOut'); if (fields.length) { const k = `c${c.prev.linkId ?? c.was}:${c.track.kind}:${fields.join('+')}`; alike.set(k, [...(alike.get(k) ?? []), { ...c, fields }]); } }
	for (const [id, list] of alike) { const s = sayChange(list[0].prev, list[0].now, list[0].fields); items.push({ id, kind: 'change', at: Math.min(...list.map((c) => c.now.start)), end: Math.max(...list.map((c) => end(c.now))), title: s.title, detail: `${cap(s.detail)}${list.length > 1 ? `, in ${list.length} places` : ''}`, clips: list.map((c) => c.id), audio: list.some((c) => c.track.kind === 'audio'), does: { changed: list.map(({ id: x, was: y, fields }) => ({ id: x, was: y, fields })) } }); }
	const partners = new Map<string, Changed[]>();
	for (const m of moved) { const link = was.get(m[0].was)!.clip.linkId ?? m[0].was; partners.set(link, [...(partners.get(link) ?? []), ...m]); }
	for (const [k, m] of partners) { const c = locate(a, m[0].id)!, x = was.get(m[0].was)!.clip, by = Math.abs(c.clip.start - x.start) > EPS || c.track.id !== was.get(m[0].was)!.track.id; items.push({ id: `p${k}`, kind: 'change', at: Math.min(...m.map((q) => locate(a, q.id)!.clip.start)), end: Math.max(...m.map((q) => end(locate(a, q.id)!.clip))), title: c.clip.name || 'Clip', detail: by ? 'Another place on the timeline' : `Now ${seconds(c.clip.duration)} long, was ${seconds(x.duration)}`, clips: m.map((q) => q.id), audio: m.some((q) => locate(a, q.id)!.track.kind === 'audio'), does: { added: m.map((q) => q.id), removed: [...new Set(m.map((q) => q.was))] } }); }

	// What was put in, with what belongs together as one.
	const added = now.filter((x) => !out.from.has(x.clip.id)), groups = new Map<string, typeof added>();
	const own = (x: (typeof added)[number]) => { const g = x.clip.meta.intentGroup ?? x.clip.groupId ?? x.clip.linkId, k = kindOf(x.clip, x.track, after); return g ? `${g}${/^auto-|zoom/i.test(g) || k === 'camera' || k === 'callout' ? k : ''}` : x.clip.id; };
	for (const x of added.filter((q) => q.track.kind === 'video' || kindOf(q.clip, q.track, after) === 'music')) groups.set(own(x), [...(groups.get(own(x)) ?? []), x]);
	const looks: ReviewKind[] = ['captions', 'redaction', 'camera', 'text', 'picture', 'callout', 'transition', 'colour', 'music'];
	for (const list of groups.values()) {
		const kinds = list.map((x) => kindOf(x.clip, x.track, after)), kind = looks.find((k) => kinds.includes(k)) ?? kinds[0], lead = list[kinds.indexOf(kind)].clip, s = sayAdded(lead, kind);
		items.push({ id: `+${lead.id}`, kind, at: Math.min(...list.map((x) => x.clip.start)), end: Math.max(...list.map((x) => end(x.clip))), ...s, clips: list.map((x) => x.clip.id), audio: kind === 'music', does: { added: list.map((x) => x.clip.id), sounds: [] } });
	}
	// A sound belongs to what is seen while it plays.
	for (const { clip } of added.filter((q) => q.track.kind === 'audio' && kindOf(q.clip, q.track, after) === 'sound')) {
		const hosts = items.filter((i) => ['camera', 'callout', 'text', 'picture', 'transition', 'redaction'].includes(i.kind) && i.does.added !== undefined && clip.start > i.at - 0.7 && clip.start < i.end + 0.2);
		const near = (i: ReviewItem) => Math.min(Math.abs(clip.start - i.at), i.end - i.at > 0 ? Math.abs(clip.start - i.at) : 9), host = hosts.sort((x, y) => near(x) - near(y) || x.end - x.at - (y.end - y.at))[0];
		if (host) { host.does.sounds!.push(clip.id); host.clips.push(clip.id); } else items.push({ id: `+${clip.id}`, kind: 'sound', at: clip.start, end: end(clip), ...sayAdded(clip, 'sound'), clips: [clip.id], audio: true, does: { added: [clip.id] } });
	}

	// What went away, an earlier edit of the AI as one.
	const earlier = away.filter(({ clip }) => clip.meta.origin === 'ai' && /^Auto edit|^Music for this video/.test(clip.meta.reason ?? '')), rest = away.filter((x) => !earlier.includes(x));
	const gone = (list: typeof away, id: string, title: string, detail: string) => { const at = Math.min(...list.map((x) => toEdit(x.clip.start, 'start'))); items.push({ id, kind: 'removed', at, end: Math.max(at, ...list.map((x) => toEdit(end(x.clip), 'end'))), title, detail, clips: [], audio: list.some((x) => x.track.kind === 'audio'), does: { removed: list.map((x) => x.clip.id) } }); };
	if (earlier.length) gone(earlier, 'earlier', 'The Auto Edit before', `${earlier.length} clip${earlier.length > 1 ? 's' : ''}, replaced by this one`);
	const links = new Map<string, typeof away>();
	for (const x of rest) links.set(x.clip.linkId ?? x.clip.id, [...(links.get(x.clip.linkId ?? x.clip.id) ?? []), x]);
	for (const [k, list] of links) gone(list, `-${k}`, list[0].clip.name || 'Clip', textOf(list[0].clip) ? quote(textOf(list[0].clip)) : seconds(list[0].clip.duration));

	// The sequence itself.
	const whole = (id: string, kind: ReviewKind, title: string, detail: string, fields: NonNullable<ReviewItem['does']['fields']>) => items.push({ id, kind, at: 0, end: 0, title, detail, clips: [], audio: false, does: { fields } });
	if (a.look !== b.look || !same(before.style?.inputs, after.style?.inputs)) whole('style', 'colour', 'Style', `${after.style?.profile?.name ?? a.look}, before: ${before.style?.profile?.name ?? b.look}`, ['look', 'style']);
	if (!same(followed(b.captionTracks, sides), a.captionTracks)) whole('subtitles', 'captions', 'Subtitles', `${a.captionTracks.reduce((n, t) => n + t.segments.length, 0)} lines, before: ${b.captionTracks.reduce((n, t) => n + t.segments.length, 0)}`, ['captions']);
	for (const t of allTracks(a)) { const x = allTracks(b).find((q) => q.id === t.id), fields = x ? (['muted', 'hidden', 'solo', 'volume', 'locked'] as const).filter((f) => x[f] !== t[f]) : []; if (fields.length) items.push({ id: `k${t.id}`, kind: 'change', at: 0, end: 0, title: `Track ${t.name}`, detail: cap(fields.map((f) => (f === 'volume' ? `volume ${t.volume} dB` : f === 'hidden' ? (t.hidden ? 'not shown' : 'shown') : `${t[f] ? '' : 'not '}${f}`)).join(', ')), clips: [], audio: t.kind === 'audio', does: { track: { id: t.id, fields: [...fields] } } }); }
	for (const m of a.markers) if (!b.markers.some((x) => x.id === m.id)) items.push({ id: `m${m.id}`, kind: 'change', at: m.at, end: m.at + m.duration, title: 'Marker', detail: m.name || m.comment || 'without a name', clips: [], audio: false, does: { marker: m.id } });
	items.sort((x, y) => x.at - y.at || y.end - y.at - (x.end - x.at));
	return out;
}
const locate = (s: Sequence, id: string) => clipsOf(s).find((x) => x.clip.id === id);
/** Subtitles after the cuts, before anything else happens to them. */
const followed = (tracks: Sequence['captionTracks'], sides: ReturnType<typeof plain>) => tracks.map((t) => ({ ...t, segments: t.segments.flatMap((g) => { const s = through(sides, g.start, 'b', 'start', 'a'), e = through(sides, g.end, 'b', 'end', 'a'); return e - s > 0.03 ? [{ ...g, start: s, end: e }] : []; }) }));

// ------------------------------------------------------------------ without what was turned down
/** What an instruction leaves alone: "only these clips", "keep the audio tracks". Those edits count as turned down. */
export function outside(r: Review, o: { /** clips of the project before the edit */ only?: readonly string[]; keepAudio?: boolean }): Set<string> {
	const out = new Set<string>(), sides = plain(r.axis), ranges = o.only?.length ? clipsOf(activeSequence(r.before)).filter((x) => o.only!.includes(x.clip.id)).map(({ clip }) => [clip.start, end(clip)] as const) : null;
	for (const i of r.items) {
		if (o.keepAudio && i.audio) out.add(i.id);
		if (!ranges) continue;
		const b0 = i.does.span?.b0 ?? through(sides, i.at, 'a', 'start', 'b'), b1 = Math.max(b0, i.does.span?.b1 ?? through(sides, i.end, 'a', 'end', 'b')), inside = ranges.reduce((n, [x, y]) => n + Math.max(0, Math.min(b1, y) - Math.max(b0, x)), 0);
		if (b1 - b0 < 0.05 ? !ranges.some(([x, y]) => b0 >= x - 0.05 && b0 <= y + 0.05) || !!i.does.fields || !!i.does.track : inside < (b1 - b0) * 0.5) out.add(i.id);
	}
	return out;
}

export interface Kept { project: Project; /** where each edit is now, or would be */ places: Record<string, { at: number; end: number }>; /** how much longer than the whole edit */ longer: number; /** a moment of the whole edit → where it is now */ moved: (t: number) => number }
export interface KeepOptions { locked?: ReadonlySet<string>; keepAudio?: boolean; words?: readonly TWord[] }
/** The edit without what was turned down. */
export function keep(r: Review, rejected: ReadonlySet<string>, o: KeepOptions = {}): Kept {
	const gone = r.items.filter((i) => rejected.has(i.id)), B = activeSequence(r.before), fps = B.fps, sn = (t: number) => Math.round(Math.round(t * fps) / fps * 1e6) / 1e6;
	if (gone.length === r.items.length && gone.length) return { project: structuredClone(r.before), places: Object.fromEntries(r.items.map((i) => { const s = plain(r.axis), at = through(s, i.at, 'a', 'start', 'b'); return [i.id, { at: i.does.span?.b0 ?? at, end: i.does.span?.b1 ?? Math.max(at, through(s, i.end, 'a', 'end', 'b')) }]; })), longer: 0, moved: (t) => through(plain(r.axis), t, 'a', 'start', 'b') };
	let p = structuredClone(r.after), s = activeSequence(p);
	const from = new Map(r.from), was = new Map(clipsOf(B).map((x) => [x.clip.id, x])), back = new Set(gone.flatMap((i) => (i.does.span && !i.does.span.tracks ? [i.does.span as Stretch] : [])));
	// The time that comes back.
	let k = 0;
	const axis = r.axis.map((x) => { const k0 = k; k += back.has(x) ? x.b1 - x.b0 : x.a1 - x.a0; return { ...x, k0, k1: k }; });
	const place = (t: number, side: 'start' | 'end') => sn(through(axis, t, 'a', side, 'k')), placeWas = (t: number, side: 'start' | 'end') => sn(through(axis, t, 'b', side, 'k'));

	const drop = new Set(gone.flatMap((i) => [...(i.does.added ?? []), ...(i.does.sounds ?? [])]));
	if (o.keepAudio) for (const t of s.audioTracks) for (const c of t.clips) if (!from.has(c.id)) drop.add(c.id);
	for (const t of allTracks(s)) t.clips = t.clips.filter((c) => !drop.has(c.id));
	for (const i of gone) for (const c of i.does.changed ?? []) {
		const x = locate(s, c.id)?.clip, y = was.get(c.was)!.clip;
		if (!x) continue;
		const own = clipsOf(s).filter((q) => from.get(q.clip.id) === c.was).map((q) => q.clip).sort((m, n) => m.start - n.start);
		for (const f of c.fields) {
			if (f === 'effects') x.effects = later(y.effects, into(y, x));
			else if (f === 'locked') { if (y.meta.locked) x.meta.locked = true; else delete x.meta.locked; }
			else if (f === 'tIn' || f === 'tOut') { const v = x === own[f === 'tIn' ? 0 : own.length - 1] ? y[f] : undefined; if (v) x[f] = structuredClone(v) as never; else delete x[f]; }
			else { const v = y[f as (typeof FIELDS)[number]]; if (v === undefined) delete x[f as (typeof FIELDS)[number]]; else Object.assign(x, { [f]: structuredClone(v) }); }
		}
	}

	// Everything that stays moves to its new time. A track the edit did not move, such as a locked one, stays where it is.
	const still = new Set(allTracks(B).filter((t) => t.clips.length && t.clips.every((c) => { const x = locate(s, c.id); return x && x.track.id === t.id && Math.abs(x.clip.start - c.start) < EPS && Math.abs(x.clip.duration - c.duration) < EPS; }) && t.clips.some((c) => Math.abs(through(plain(r.axis), end(c), 'b', 'end', 'a') - end(c)) > EPS)).map((t) => t.id));
	const over = new Set<string>(), used = new Set(p.sequences.flatMap((q) => clipsOf(q).map((x) => x.clip.id))), fresh = (id: string) => { let n = id, i = 1; while (used.has(n)) n = `${id}-${++i}`; used.add(n); return n; };
	const runs = (c: Clip) => { const kind = p.items.find((i) => i.id === c.itemId)?.kind; return kind === 'video' || kind === 'audio'; };
	if (back.size) for (const t of allTracks(s)) {
		if (still.has(t.id)) continue;
		// What a faster part shows of the old clips makes room for the part at its own speed.
		for (const x of back) if (x.a1 - x.a0 > EPS) t.clips = t.clips.flatMap((c) => {
			if (!from.has(c.id) || end(c) < x.a0 + EPS || c.start > x.a1 - EPS) return [c];
			const rest: Clip[] = [];
			if (end(c) > x.a1 + EPS) { const by = x.a1 - c.start, r = { ...structuredClone(c), id: c.start < x.a0 - EPS ? fresh(c.id) : c.id, start: x.a1, duration: end(c) - x.a1, srcIn: c.srcIn + by * c.speed, effects: later(c.effects, by) }; delete r.tIn; from.set(r.id, from.get(c.id)!); rest.push(r); }
			if (c.start < x.a0 - EPS) { c.duration = x.a0 - c.start; delete c.tOut; rest.unshift(c); }
			return rest;
		});
		for (const c of t.clips) {
			const start = place(c.start, 'start'), stop = place(end(c), 'end'), length = stop - start, old = c.start, grew = Math.abs(length - c.duration) > EPS * 5;
			// A sound lasts as long as it lasts; music written for the video runs on with it.
			if (grew && !(runs(c) && c.meta.audioType !== 'music')) {
				over.add(c.id);
				for (const e of c.effects) for (const key of Object.keys(e.params)) { const v = e.params[key]; if (isAnimated(v)) v.kf = v.kf.map((q) => ({ ...q, t: Math.round((through(axis, old + q.t, 'a', q.t > c.duration - 0.02 ? 'end' : 'start', 'k') - start) * 1e4) / 1e4 })); }
				c.duration = sn(length);
			}
			c.start = start;
			if (c.component?.component === 'Captions' && Array.isArray(c.component.props.words)) c.component.props.words = (c.component.props.words as SaidWord[]).map((w) => { const a = through(axis, w.start, 'a', 'start', 'k'); return { ...w, start: Math.round(a * 1e3) / 1e3, end: Math.round((a + w.end - w.start) * 1e3) / 1e3 }; });
		}
	}

	// What stood there comes back.
	const put = (c: Clip, id: string) => {
		const kind = was.get(from.get(c.id) ?? '')?.track.kind ?? 'video', list = kind === 'video' ? s.videoTracks : s.audioTracks, room = (t: Track) => !t.clips.some((x) => x.start < end(c) - 0.5 / fps && end(x) > c.start + 0.5 / fps), home = list.findIndex((t) => t.id === id);
		let t = list[home] && room(list[home]) ? list[home] : list.slice(Math.max(0, home)).find(room);
		if (!t) { p = ownCopy(applySeqOps(p, [{ op: 'add_track', kind } as SeqOp]).project); s = activeSequence(p); t = (kind === 'video' ? s.videoTracks : s.audioTracks).at(-1)!; }
		t.clips.push(c); t.clips.sort((x, y) => x.start - y.start);
	};
	const seams: number[] = gone.flatMap((i) => (i.does.split !== undefined ? [place(i.does.split, 'start')] : []));
	const stretches = [...axis.filter((_, i) => back.has(r.axis[i])).map((x) => ({ b0: x.b0, b1: x.b1, k0: x.k0, tracks: undefined as string[] | undefined })), ...gone.flatMap((i) => (i.does.span?.tracks ? [{ b0: i.does.span.b0, b1: i.does.span.b1, k0: placeWas(i.does.span.b0, 'start'), tracks: i.does.span.tracks }] : []))];
	stretches.forEach((x, n) => {
		const links = new Map<string, string>();
		for (const t of allTracks(B)) {
			if (still.has(t.id) || (x.tracks && !x.tracks.includes(t.id))) continue;
			for (const c of t.clips) {
				const b0 = Math.max(c.start, x.b0), b1 = Math.min(end(c), x.b1);
				if (b1 - b0 < 0.5 / fps) continue;
				// A clip whose settings the edit changed comes back with those.
				const near = clipsOf(s).filter((q) => from.get(q.clip.id) === c.id).map((q) => q.clip).sort((m, q) => Math.abs(m.start - x.k0) - Math.abs(q.start - x.k0))[0], piece = structuredClone(near ?? c), srcIn = c.srcIn + (b0 - c.start) * c.speed;
				piece.effects = near ? later(near.effects, (srcIn - near.srcIn) / near.speed) : later(c.effects, (srcIn - c.srcIn) / c.speed);
				Object.assign(piece, { id: fresh(c.id), start: sn(x.k0 + (b0 - x.b0)), srcIn, speed: c.speed });
				piece.duration = sn(x.k0 + (b1 - x.b0)) - piece.start;
				if (b0 > c.start + EPS || !c.tIn) delete piece.tIn; else piece.tIn = structuredClone(c.tIn);
				if (b1 < end(c) - EPS || !c.tOut) delete piece.tOut; else piece.tOut = structuredClone(c.tOut);
				if (c.linkId) { if (!links.has(c.linkId)) links.set(c.linkId, `${c.linkId}.${n + 1}`); piece.linkId = links.get(c.linkId); }
				from.set(piece.id, c.id);
				put(piece, t.id);
			}
		}
		seams.push(sn(x.k0), sn(x.k0 + x.b1 - x.b0));
	});
	// Taken-away clips, at the moment they belonged to.
	for (const i of gone) for (const id of i.does.removed ?? []) {
		const { clip, track } = was.get(id)!, start = placeWas(clip.start, 'start'), piece = structuredClone(clip);
		Object.assign(piece, { id: fresh(id), start, duration: Math.max(1 / fps, runs(clip) ? clip.duration : sn(placeWas(end(clip), 'end') - start)) });
		from.set(piece.id, id);
		put(piece, track.id);
	}
	// Pieces that were one clip are one clip again. A transition at its very beginning or end goes there; one that covered the cut is not needed any more.
	const ends = new Map<string, { first: Clip; last: Clip }>();
	for (const { clip } of clipsOf(activeSequence(r.after))) { const id = r.from.get(clip.id), e = id ? ends.get(id) : undefined; if (id) ends.set(id, { first: e && e.first.start < clip.start ? e.first : clip, last: e && e.last.start > clip.start ? e.last : clip }); }
	for (const t of allTracks(s)) for (const at of [...new Set(seams)].sort((x, y) => y - x)) {
		const x = t.clips.find((c) => Math.abs(end(c) - at) < 0.6 / fps), y = t.clips.find((c) => c !== x && Math.abs(c.start - at) < 0.6 / fps);
		if (!x || !y || from.get(x.id) === undefined || from.get(x.id) !== from.get(y.id) || Math.abs(x.speed - y.speed) > EPS || Math.abs(sourceEnd(x) - y.srcIn) > (1.6 / fps) * x.speed) continue;
		if (!same(later(x.effects, (y.srcIn - x.srcIn) / x.speed), y.effects) || !same(x.component, y.component)) continue;
		const id = from.get(x.id)!, e = ends.get(id);
		x.duration = sn(end(y) - x.start);
		if (y.tIn && e?.first.id === y.id) x.tIn = y.tIn;
		if (y.tOut) x.tOut = y.tOut; else if (x.tOut && e?.last.id !== x.id) delete x.tOut;
		if (y.id === id && x.id !== id) x.id = id;
		t.clips = t.clips.filter((c) => c !== y);
	}
	// A clip that is whole again has exactly its old length: pieces are cut on whole frames, clips are not always.
	for (const { clip } of clipsOf(s)) { const c = was.get(from.get(clip.id) ?? '')?.clip; if (c && Math.abs(clip.srcIn - c.srcIn) < 1 / fps && Math.abs(clip.duration - c.duration) < 1.1 / fps && Math.abs(clip.speed - c.speed) < EPS && clip.duration !== c.duration && back.size) clip.duration = c.duration; }

	if (back.size) s.captionTracks = s.captionTracks.map((t) => ({ ...t, segments: t.segments.map((g) => ({ ...g, start: place(g.start, 'start'), end: place(g.end, 'end') })) }));
	for (const i of gone) {
		if (i.does.fields?.includes('look')) { s.look = B.look; if (r.before.style) p.style = structuredClone(r.before.style); else delete p.style; }
		if (i.does.marker) s.markers = s.markers.filter((m) => m.id !== i.does.marker);
		if (i.does.track) { const t = allTracks(s).find((q) => q.id === i.does.track!.id), x = allTracks(B).find((q) => q.id === i.does.track!.id)!; if (t) for (const f of i.does.track.fields) Object.assign(t, { [f]: x[f as keyof Track] }); }
	}
	if (gone.some((i) => i.does.fields?.includes('captions'))) s.captionTracks = B.captionTracks.map((t) => ({ ...structuredClone(t), segments: t.segments.flatMap((g) => { const x = placeWas(g.start, 'start'), y = placeWas(g.end, 'end'); return y - x > 0.03 ? [{ ...g, start: x, end: y }] : []; }) }));
	else if (back.size) for (const t of s.captionTracks) { const x = B.captionTracks.find((q) => q.id === t.id); for (const g of x?.segments ?? []) if ([...back].some((q) => (g.start + g.end) / 2 > q.b0 && (g.start + g.end) / 2 < q.b1) && !t.segments.some((q) => q.id === g.id)) t.segments.push({ ...g, start: placeWas(g.start, 'start'), end: placeWas(g.end, 'end') }); t.segments.sort((m, n) => m.start - n.start); }

	for (const i of r.items) if (o.locked?.has(i.id) && !rejected.has(i.id)) for (const id of i.clips) { const c = locate(s, id)?.clip; if (c) c.meta.locked = true; }
	// Tracks and files that only the turned down edits needed.
	for (const t of allTracks(s)) if (!t.clips.length && !allTracks(B).some((x) => x.id === t.id)) { p = ownCopy(applySeqOps(p, [{ op: 'remove_track', id: t.id } as SeqOp]).project); s = activeSequence(p); }
	const kept = JSON.stringify(p.sequences);
	p.items = p.items.filter((i) => r.before.items.some((x) => x.id === i.id) || kept.includes(`"${i.id}"`));

	// Words that are back are said again, and scenes and captions follow them.
	if (o.words?.length && gone.length) {
		const said = placeWords(o.words, s, p.items) as SaidWord[], then = placeWords(o.words, activeSequence(r.after), r.after.items);
		if (back.size) for (const { clip } of clipsOf(s)) {
			const own = clip.component?.component === 'Captions' && !from.has(clip.id) ? (clip.component.props.words as SaidWord[] | undefined) : undefined;
			if (own && own.length === then.length) { clip.component!.props.words = said.map((w) => ({ text: w.text, start: w.start, end: w.end })); const stop = Math.max(...said.map((w) => w.end)) + 0.35; if (said.length > own.length && end(clip) < stop) clip.duration = sn(stop - clip.start); }
		}
		const follow = clipsOf(s).filter(({ clip }) => over.has(clip.id) && sourceOf(clip)).flatMap(({ clip }) => rewriteOps(p, s, clip, sourceOf(clip)!, said).map((x) => ({ ...x, name: clip.name }) as SeqOp));
		for (const ops of [follow, refreshOps(p, s, said)]) if (ops.length) { p = ownCopy(applySeqOps(p, ops).project); s = activeSequence(p); }
	}
	const places = Object.fromEntries(r.items.map((i) => {
		const own = i.clips.map((id) => locate(s, id)?.clip).filter((c): c is Clip => !!c), n = r.axis.indexOf(i.does.span as Stretch);
		if (own.length && !i.does.span) return [i.id, { at: Math.min(...own.map((c) => c.start)), end: Math.max(...own.map(end)) }];
		if (n >= 0) return [i.id, { at: axis[n].k0, end: axis[n].k1 }];
		const at = place(i.at, 'start');
		return [i.id, { at, end: Math.max(at, place(i.end, 'end')) }];
	}));
	return { project: p, places, longer: [...back].reduce((n, x) => n + lengthens(x), 0), moved: (t) => through(axis, t, 'a', 'start', 'k') };
}
