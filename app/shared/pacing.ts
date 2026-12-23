/**
 * Where a video goes flat, and what would help there.
 *
 * A *change* is a moment when the picture visibly changes: a cut, a graphic arriving or leaving, a fast camera move, a word
 * landing in big type, a switch flipping inside a scene, the recording itself jumping to another window. Captions don't
 * count, nor does a slow drift. The numbers to aim for were measured on the owner's own videos
 * (docs/blueprint/01-style-study.md, section 1.6). Pure and fast: no AI, no network.
 */
import { componentBeats } from '@cls/engine/src/components/registry';
import { isAnimated } from '@cls/engine/src/seq/keyframes';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import type { Brand } from './brands';
import { cutsOf, fills } from './cuts';
import { ideasIn, type Idea } from './ideas';
import { footageAt, listed, numberIn, sceneAt, sceneTile, type SaidWord } from './scenes';
import { applySeqOps, type SeqOp } from './seqops';

export interface Change { t: number; what: string }
export interface Flat { start: number; end: number; /** the sentence said in the middle of it */ said: SaidWord[] }
/** `moved[i]`: share of a recording that changed in step i, in thousandths. `where[i]`: the fields it changed in, on a 16 × 9 grid. Measured by server/activity.ts. */
export interface Activity { step: number; moved: number[]; where?: number[][] }
export type ActivityOf = (path: string) => Activity | undefined;

export interface Target { id: 'calm' | 'normal' | 'dense'; label: string; hint: string; perMin: [number, number]; /** seconds without a change before a stretch counts as flat */ limit: number }
export const TARGETS: Target[] = [
	{ id: 'calm', label: 'Calm', hint: 'Live typing, demos, gameplay: the screen carries it. 5 to 8 changes a minute', perMin: [5, 8], limit: 10 },
	{ id: 'normal', label: 'Normal', hint: 'Explaining something. 12 to 18 changes a minute', perMin: [12, 18], limit: 5 },
	{ id: 'dense', label: 'Dense', hint: 'Openings, recaps and jokes. 35 to 60 changes a minute', perMin: [35, 60], limit: 2.5 },
];
export const targetById = (id: string): Target => TARGETS.find((t) => t.id === id) ?? TARGETS[1];

const r3 = (n: number) => Math.round(n * 1000) / 1000, end = (c: Clip) => c.start + c.duration;
/** Changes closer together than this are seen as one. */
const TOGETHER = 0.35;
/** A share of the picture this large changing at once is a new picture (a window switch, a scroll), in thousandths. */
const JUMP = 60;
export const lengthOf = (seq: Sequence): number => Math.max(0, ...[...seq.videoTracks, ...seq.audioTracks].flatMap((t) => t.clips.map(end)));

// ------------------------------------------------------------------ what happens inside a scene
/** Settings with a time in them that is not a moment on screen. */
const NOT_MOMENTS = new Set(['mediaAt', 'textOut', 'time', 'duration']);
const SKIP = new Set(['source', 'words', 'levels', 'chapters', 'sections', 'hide', 'media', 'params', 'spec', 'reads']);
interface Cam { t: number; dur: number; x: number; y: number; z: number; ry?: number }
/** The moments written into a scene's settings: words landing, marks, camera moves, answers, switches. Seconds from its start. */
export function momentsInside(props: Record<string, unknown>): Change[] {
	const out: Change[] = [];
	const walk = (value: unknown, key: string) => {
		if (Array.isArray(value)) {
			if (key === 'camera') { for (const [i, k] of (value as Cam[]).entries()) if (i && fast((value as Cam[])[i - 1], k)) out.push({ t: k.t, what: 'camera' }); return; }
			if (key === 'cues') { for (const t of value) if (typeof t === 'number') out.push({ t, what: 'word' }); return; }
			for (const x of value) walk(x, key);
			return;
		}
		if (!value || typeof value !== 'object') return;
		const o = value as Record<string, unknown>;
		if (typeof o.t === 'number') out.push({ t: o.t, what: { marks: 'mark', cursor: 'pointer', items: 'item', options: 'item', answers: 'answer', actions: 'result', lines: 'line', swaps: 'new picture', facts: 'fact', knobs: 'setting' }[key] ?? 'step' });
		for (const [k, v] of Object.entries(o)) {
			if (SKIP.has(k)) continue;
			if (typeof v === 'number' && !NOT_MOMENTS.has(k) && (/[a-z]At$/.test(k) || (k === 'out' && v > 0) || (k === 'at' && key === 'slabs'))) out.push({ t: v, what: k === 'out' ? 'leaves' : 'step' });
			else if (v && typeof v === 'object') walk(v, k);
		}
	};
	walk(props, '');
	return out;
}
/** A camera move the eye notices: far or close enough in little time. A slow drift is not one. */
const fast = (a: Cam, b: Cam) => {
	const far = Math.hypot((b.x - a.x) / 1920, (b.y - a.y) / 1080) * Math.max(a.z, b.z) + Math.abs(Math.log2(Math.max(0.05, b.z) / Math.max(0.05, a.z))) * 0.6 + Math.abs((b.ry ?? 0) - (a.ry ?? 0)) / 40;
	return far > 0.1 && far / Math.max(0.1, b.dur) > 0.12;
};
/** Keyframes that move a clip quickly: position, scale, rotation. */
function moves(c: Clip): Change[] {
	const out: Change[] = [];
	for (const e of c.effects) {
		if (e.type !== 'motion' && e.type !== 'opacity') continue;
		for (const [name, v] of Object.entries(e.params)) {
			if (!isAnimated(v) || !/^(position|scale|rotation|opacity)/.test(name)) continue;
			v.kf.forEach((k, i) => {
				const n = v.kf[i + 1];
				if (!n || JSON.stringify(k.v) === JSON.stringify(n.v)) return;
				const by = typeof k.v === 'number' && typeof n.v === 'number' ? Math.abs(k.v - n.v) / (name.startsWith('rotation') ? 90 : 100) : Array.isArray(k.v) && Array.isArray(n.v) ? Math.max(...k.v.map((x, j) => Math.abs(Number(x) - Number((n.v as number[])[j])))) / 100 : 0;
				if (by > 0.04 && by / Math.max(0.05, n.t - k.t) > 0.08) out.push({ t: k.t, what: 'move' });
			});
		}
	}
	return out;
}

// ------------------------------------------------------------------ what the viewer sees over time
/** A cut within one recording that the eye does not notice: nothing was taken out, or nothing had moved in what was. */
function unseen(p: Project, a: Clip, b: Clip, activity: ActivityOf): boolean {
	if (!a.itemId || a.itemId !== b.itemId || a.component || b.component) return false;
	const from = a.srcIn + a.duration * a.speed, gap = b.srcIn - from, path = p.items.find((i) => i.id === a.itemId)?.path?.replace(/\\/g, '/'), known = path ? activity(path) : undefined;
	if (Math.abs(gap) < 0.05) return true;
	if (gap < 0) return false;
	return known ? known.moved.slice(Math.floor(from / known.step), Math.ceil(b.srcIn / known.step) + 1).reduce((x, y) => x + y, 0) < JUMP : gap < 0.5;
}
const isFilm = (c: Clip) => /^Film/.test(c.component?.component ?? ''), QUIET = new Set(['Captions', 'FilmProgress', 'Vignette', 'Letterbox']);
/** The recording on screen at a moment, straight on the timeline or inside a framed screen, and where in the file it is. */
function recordingAt(p: Project, seq: Sequence, t: number): { path: string; at: number } | null {
	for (const track of [...seq.videoTracks].reverse()) {
		if (track.hidden) continue;
		const c = track.clips.find((x) => x.enabled && t >= x.start && t < end(x) && fills(p, x));
		if (!c) continue;
		if (c.component) {
			const m = (c.component.props as { slabs?: { media?: { src: string; from?: number; speed?: number; delay?: number } }[] }).slabs?.[0]?.media;
			return m ? { path: m.src.replace(/\\/g, '/'), at: (m.from ?? 0) + Math.max(0, t - c.start - (m.delay ?? 0)) * (m.speed ?? 1) } : null;
		}
		const it = p.items.find((i) => i.id === c.itemId);
		return it?.kind === 'video' && it.path ? { path: it.path.replace(/\\/g, '/'), at: c.srcIn + (t - c.start) * c.speed } : null;
	}
	return null;
}
/** Changes in the recording itself. `jumps`: a new picture. `busy`: anything at all, such as typing or the pointer moving. */
function inRecording(p: Project, seq: Sequence, length: number, activity: ActivityOf): { jumps: Change[]; busy: number[] } {
	const jumps: Change[] = [], busy: number[] = [], step = 0.25;
	let since = -9;
	for (let t = step; t < length; t += step) {
		const r = recordingAt(p, seq, t), a = r && activity(r.path);
		if (!r || !a) { since = -9; continue; }
		const moved = a.moved[Math.round(r.at / a.step)] ?? 0;
		if (moved > 0) busy.push(r3(t));
		// A long scroll is one change when it starts and another every two seconds while it lasts.
		if (moved >= JUMP) { if (t - since >= 2) { jumps.push({ t: r3(t), what: 'the recording' }); since = t; } } else if (t - since > 1) since = -9;
	}
	return { jumps, busy };
}

export interface Pacing { length: number; changes: Change[]; perMin: number; median: number; /** share of the video in gaps longer than 5 s */ slow: number; busy: number[]; /** where standing still is the point: the end card, which waits for YouTube's end screen */ rest: { start: number; end: number }[] }
export function pacingOf(p: Project, seq: Sequence, activity: ActivityOf = () => undefined, depth = 0): Pacing {
	const length = lengthOf(seq), raw: Change[] = cutsOf(p, seq).filter((c) => !unseen(p, c.before, c.after, activity)).map((c) => ({ t: c.at, what: 'cut' }));
	const add = (t: number, what: string) => { if (t > 0.05 && t < length - 0.05) raw.push({ t, what }); };
	const scenes = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips.filter((c) => c.enabled && isFilm(c) && fills(p, c))), hidden = (t: number) => scenes.some((c) => t > c.start - 0.02 && t < end(c) - 0.02);
	for (const track of seq.videoTracks) {
		if (track.hidden) continue;
		for (const c of track.clips) {
			if (!c.enabled || QUIET.has(c.component?.component ?? '')) continue;
			const full = fills(p, c), item = c.itemId ? p.items.find((i) => i.id === c.itemId) : undefined;
			const below = item?.kind === 'adjustment';
			if (!full) { if (!below || !hidden(c.start)) add(c.start, below ? c.effects.some((e) => e.type === 'zoom') ? 'zoom' : 'effect' : 'graphic'); if (!below || !hidden(end(c))) add(end(c), 'graphic leaves'); }
			const within = c.component ? (isFilm(c) ? momentsInside(c.component.props as Record<string, unknown>) : Object.values(componentBeats(c.component, seq.fps)).map((t) => ({ t, what: 'step' }))) : [];
			for (const m of [...within, ...moves(c)]) if (m.t >= 0 && m.t < c.duration) add(c.start + m.t, m.what);
			// A sequence inside this one brings its own changes along.
			const inner = item?.kind === 'sequence' && depth < 2 ? p.sequences.find((s) => s.id === (item as { sequenceId?: string }).sequenceId) : undefined;
			if (inner) for (const m of pacingOf(p, inner, activity, depth + 1).changes) if (m.t > c.srcIn && m.t < c.srcIn + c.duration * c.speed) add(c.start + (m.t - c.srcIn) / c.speed, m.what);
		}
	}
	const rec = inRecording(p, seq, length, activity);
	for (const j of rec.jumps) add(j.t, j.what);
	const changes: Change[] = [];
	for (const c of raw.sort((a, b) => a.t - b.t)) if (!changes.length || c.t - changes[changes.length - 1].t >= TOGETHER) changes.push({ t: r3(c.t), what: c.what });
	const gaps = changes.slice(1).map((c, i) => c.t - changes[i].t).sort((a, b) => a - b), whole = [0, ...changes.map((c) => c.t), length];
	return {
		length, changes, busy: rec.busy, rest: seq.videoTracks.flatMap((t) => t.clips.filter((c) => c.component?.component === 'FilmEndCard').map((c) => ({ start: c.start, end: end(c) }))), perMin: length ? changes.length / (length / 60) : 0,
		median: gaps.length ? gaps[Math.floor(gaps.length / 2)] : length,
		slow: length ? whole.slice(1).map((t, i) => t - whole[i]).filter((g) => g > 5).reduce((a, b) => a + b, 0) / length : 0,
	};
}

/** What is said, sentence by sentence (a pause also ends one). */
export function sentencesOf(words: readonly SaidWord[]): SaidWord[][] {
	const out: SaidWord[][] = [];
	let now: SaidWord[] = [];
	words.forEach((w, i) => { now.push(w); const next = words[i + 1]; if (!next || /[.?!]["”’)]?$/.test(w.text) || next.start - w.end > 0.75) { out.push(now); now = []; } });
	return out;
}
/**
 * The stretches where nothing changes for longer than `limit`. With `carries` (the screen carries it) movement in the
 * recording counts too, so somebody typing is fine and a still desktop is not.
 */
export function flatStretches(pace: Pacing, limit: number, words: readonly SaidWord[] = [], carries = false): Flat[] {
	const marks = [0, ...pace.changes.map((c) => c.t), ...(carries ? pace.busy : []), pace.length].sort((a, b) => a - b), all = sentencesOf(words), out: Flat[] = [];
	for (let i = 1; i < marks.length; i++) {
		const start = marks[i - 1], stop = marks[i];
		const mid = (start + stop) / 2;
		if (stop - start <= limit || pace.rest.some((r) => mid > r.start && mid < r.end)) continue;
		const near = (s: SaidWord[]) => Math.abs((s[0].start + s[s.length - 1].end) / 2 - mid);
		const inside = all.filter((s) => s[0].start >= start - 0.3 && s[0].start < stop - 0.8);
		out.push({ start: r3(start), end: r3(stop), said: inside.sort((a, b) => near(a) - near(b))[0] ?? [] });
	}
	return out;
}

// ------------------------------------------------------------------ what would help
export type Fix =
	| { kind: 'scene'; id: string; label: string; why: string; said: SaidWord[]; draw?: boolean; at: number }
	| { kind: 'picture'; pic: { kind: 'idea' | 'icon'; id: string }; idea?: Idea; label: string; why: string; said: SaidWord[]; at: number }
	| { kind: 'pause'; label: string; why: string; from: number; to: number; at: number }
	| { kind: 'speed'; label: string; why: string; from: number; to: number; factor: number; at: number };
const words = (s: readonly SaidWord[]) => s.map((w) => w.text).join(' ').replace(/[.,!?;:]+$/, '');
const quote = (s: string, max = 34) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * Up to four ways to break a flat stretch, best first, from simple rules about what is said there. `brands` are the names
 * with a logo in `said`. The first idea that fits wins, except the kind used for the stretch before it.
 */
export function fixesFor(p: Project, seq: Sequence, flat: Flat, said: readonly SaidWord[], o: { brands?: readonly Brand[]; busy?: readonly number[]; last?: Fix } = {}): Fix[] {
	const mid = (flat.start + flat.end) / 2, inside = sentencesOf(said).filter((s) => s[0].start >= flat.start - 0.2 && s[0].start < flat.end - 0.6);
	const near = (t: number) => Math.abs(t - mid), out: { fix: Fix; score: number }[] = [];
	const add = (score: number, fix: Fix) => out.push({ fix, score: score - near(fix.at) / Math.max(4, flat.end - flat.start) });
	for (const s of inside) {
		const n = numberIn(s), list = listed(s, 5);
		if (list.length >= 3) add(6, { kind: 'scene', id: 'sc-switches', label: 'Switch list', why: list.map((x) => x.label).join(', '), said: s, at: list[0].at });
		if (n?.counted && !/^[01]$/.test(n.value)) add(5.4, { kind: 'scene', id: 'sc-stat', label: 'Big number', why: `“${n.value} ${n.unit}”`, said: s, at: n.at.start });
		for (const b of o.brands ?? []) { const w = said.slice(b.at, b.at + b.count); if (s.includes(w[0])) add(5, { kind: 'picture', pic: { kind: 'icon', id: b.id }, label: 'Picture on the word', why: `the logo on “${words(w)}”`, said: w, at: w[0].start }); }
		for (const h of ideasIn(s).slice(0, 2)) add(4 + h.score / 20, { kind: 'picture', pic: { kind: 'idea', id: h.idea.id }, idea: h.idea, label: 'Picture on the word', why: `a picture on “${words(s.slice(h.at, h.at + h.count))}”`, said: s.slice(h.at, h.at + h.count), at: s[h.at].start });
		if (s.length >= 2 && s.length <= 7) add(4.1, { kind: 'scene', id: 'sc-over', label: 'Big words over video', why: `“${quote(words(s))}”`, said: s, at: s[0].start });
	}
	// Nobody speaks: a still pause can go, and work without words can run faster.
	const spoken = said.filter((w) => w.end > flat.start && w.start < flat.end), edges = [flat.start, ...spoken.flatMap((w) => [w.start, w.end]), flat.end];
	for (let i = 0; i + 1 < edges.length; i += 2) {
		const quiet = edges[i + 1] - edges[i];
		if (quiet <= 1.6) continue;
		const from = r3(edges[i] + (i ? 0.25 : 0.1)), to = r3(edges[i + 1] - 0.25), at = (from + to) / 2, why = `${quiet.toFixed(1)} s without a word`;
		const works = (o.busy ?? []).filter((t) => t > from && t < to).length * 0.25 > (to - from) * 0.2, factor = Math.min(8, Math.max(2, Math.ceil((to - from) / 2.5)));
		if (works && quiet > 3) add(5.8, { kind: 'speed', label: `Speed it up ${factor}×`, why: `${why}, but the screen moves`, from, to, factor, at });
		else if (!works) add(quiet > 3 ? 5.8 : 3.4, { kind: 'pause', label: 'Cut the pause', why, from, to, at });
	}
	const host = sceneAt(seq, mid, 'window');
	add(host ? 3.9 : 3, { kind: 'scene', id: 'sc-go', label: 'Camera to a place', why: host ? 'inside the framed screen: draw a box' : 'draw a box around what you talk about', said: [], draw: true, at: (inside[0]?.[0].start ?? mid) });
	const kindOf = (f: Fix) => (f.kind === 'scene' ? f.id : f.kind), last = o.last && kindOf(o.last), seen = new Set<string>();
	return out.map((x) => ({ ...x, score: x.score - (kindOf(x.fix) === last ? 2.2 : 0) })).sort((a, b) => b.score - a.score)
		.filter((x) => { const k = kindOf(x.fix); if (seen.has(k) || (x.fix.kind === 'scene' && sceneTile(x.fix.id)?.needs === 'footage' && !host && !p.items.length)) return false; seen.add(k); return true; })
		.slice(0, 4).map((x) => x.fix);
}
/** One suggestion list per stretch, so neighbours don't all get the same thing. */
export function planFixes(p: Project, seq: Sequence, flats: readonly Flat[], said: readonly SaidWord[], o: { brands?: readonly Brand[]; busy?: readonly number[] } = {}): Fix[][] {
	let last: Fix | undefined;
	return flats.map((f) => { const fixes = fixesFor(p, seq, f, said, { ...o, last }); last = fixes[0]; return fixes; });
}
/**
 * Work without words, played faster: the recording between two moments runs `factor` times as fast and without its sound.
 * The time this saves is taken out of everything else too (a voice or music on its own track), so all stays in step.
 */
export function speedOps(p: Project, seq: Sequence, from: number, to: number, factor: number): SeqOp[] {
	const mid = (from + to) / 2, clip = footageAt(p, seq, mid)?.clip;
	if (!clip) return [];
	const a = r3(Math.max(from, clip.start)), b = r3(Math.min(to, end(clip))), ops: SeqOp[] = [];
	const now = () => applySeqOps(p, ops, 'user').project.sequences.find((s) => s.id === seq.id)!;
	const piece = () => now().videoTracks.flatMap((t) => t.clips).find((c) => c.itemId === clip.itemId && c.start <= mid && end(c) > mid && !c.component)!;
	if (b - a < 1) return [];
	if (a > clip.start + 0.1) ops.push({ op: 'razor', at: a, ids: [clip.id] } as SeqOp);
	if (b < end(clip) - 0.1) ops.push({ op: 'razor', at: b, ids: [piece().id] } as SeqOp);
	const main = piece(), sound = main.linkId ? now().audioTracks.flatMap((t) => t.clips).filter((c) => c.linkId === main.linkId) : [];
	for (const c of sound) ops.push({ op: 'set_clip', id: c.id, enabled: false, alone: true } as SeqOp);
	ops.push({ op: 'set_clip', id: main.id, speed: Math.min(100, main.speed * factor) } as SeqOp);
	const short = piece2(now(), main.id);
	if (short && b - end(short) > 1 / seq.fps) ops.push({ op: 'extract', from: end(short), to: b } as SeqOp);
	return ops;
}
const piece2 = (s: Sequence, id: string) => s.videoTracks.flatMap((t) => t.clips).find((c) => c.id === id);
