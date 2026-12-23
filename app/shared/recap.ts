/**
 * Recap: four to eight seconds of the video's best earlier moments, cut on the words that are said over them. For a
 * conclusion that would otherwise play over a still desktop (docs/blueprint/01-style-study.md, section 1.6).
 */
import { cameraViewAt } from '@cls/engine/src/seq/render';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { fills } from './cuts';
import { parseBox } from './film';
import { pacingOf, type ActivityOf } from './pacing';
import { footageAt, sceneAt, sourceOf, type SaidWord } from './scenes';
import { applySeqOps, type SeqOp } from './seqops';

const r3 = (n: number) => Math.round(n * 1000) / 1000, end = (c: Clip) => c.start + c.duration;
export interface Moment { t: number; score: number }
/** Earlier moments in which most happens, spread over the video: none within ten seconds of another, none where the recording is hidden. */
export function bestMoments(p: Project, seq: Sequence, until: number, most = 8, activity?: ActivityOf): Moment[] {
	const changes = pacingOf(p, seq, activity).changes.filter((c) => c.t < until), pictures = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => c.enabled && c.component && !fills(p, c));
	// A scene that fills the frame hides the recording, unless it shows it in a window.
	const covers = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => c.enabled && c.component && fills(p, c) && sourceOf(c)?.scene.type !== 'window');
	const shown = (t: number) => !!footageAt(p, seq, t) && !covers.some((c) => t > c.start - 0.05 && t < end(c)), all: Moment[] = [];
	for (let t = 1; t < until - 1.2; t += 0.5) {
		if (![t, t + 0.5, t + 0.95].every(shown)) continue;
		const near = changes.filter((c) => c.t > t - 1 && c.t < t + 1.4).length, over = pictures.some((c) => c.start < t + 0.3 && end(c) > t + 0.8);
		all.push({ t: r3(t), score: near + (over ? 1.5 : 0) });
	}
	const out: Moment[] = [], apart = Math.min(10, Math.max(4, until / (most * 1.4)));
	for (const m of all.sort((a, b) => b.score - a.score || a.t - b.t)) if (out.length < most && out.every((o) => Math.abs(o.t - m.t) >= apart)) out.push(m);
	return out.sort((a, b) => a.t - b.t);
}
/** When the pictures change: on words, half a second to nine tenths apart. */
export function beatsFor(words: readonly SaidWord[], from: number, count: number): number[] {
	const out = [0], starts = words.filter((w) => w.start > from + 0.3).map((w) => w.start - from);
	while (out.length <= count) { const last = out[out.length - 1]; out.push(r3(starts.find((s) => s - last >= 0.5 && s - last <= 0.9) ?? last + 0.7)); }
	return out;
}

export interface Recap { ops: SeqOp[]; id?: string; shots: number; seconds: number; error?: string }
/** The ops that put a recap at `at`: one nested sequence on a free track, without sound, taken back by one undo. */
export function recapOps(p: Project, seq: Sequence, at: number, words: readonly SaidWord[], trackFor: (p: Project, s: Sequence, at: number, len: number) => { ops: SeqOp[]; track: string }, o: { activity?: ActivityOf; /** no longer than this many seconds */ longest?: number } = {}): Recap {
	const longest = o.longest ?? 7, moments = bestMoments(p, seq, at - 1.5, 8, o.activity), beats = beatsFor(words, at, Math.min(8, moments.length)), fit = beats.filter((b) => b <= longest).length - 1, n = Math.min(moments.length, fit), none = (error: string): Recap => ({ ops: [], shots: 0, seconds: 0, error });
	if (at < 25 || n < 5 || beats[n] < 2.6) return none('A recap needs more video before the playhead: at least five different moments.');
	// The liveliest ones, in the order they happened.
	const picked = [...moments].sort((a, b) => b.score - a.score).slice(0, n).sort((a, b) => a.t - b.t), items = new Map(p.items.map((i) => [i.id, i])), length = beats[n], tr = trackFor(p, seq, at, length), ops: SeqOp[] = [...tr.ops], names: string[] = [];
	const now = () => applySeqOps(p, ops, 'user').project.sequences.find((s) => s.id === seq.id)!;
	const over = trackFor(applySeqOps(p, [...ops, { op: 'add_clip', track: tr.track, at, duration: length, itemId: footageAt(p, seq, picked[0].t)!.itemId, name: 'x' } as SeqOp], 'user').project, applySeqOps(p, [...ops, { op: 'add_clip', track: tr.track, at, duration: length, itemId: footageAt(p, seq, picked[0].t)!.itemId, name: 'x' } as SeqOp], 'user').project.sequences.find((s) => s.id === seq.id)!, at, length);
	picked.forEach((m, i) => {
		const f = footageAt(p, seq, m.t)!, start = r3(at + beats[i]), duration = r3(beats[i + 1] - beats[i]), scene = sceneAt(seq, m.t, 'window'), look = scene ? (sourceOf(scene)!.scene as { look?: { at: string }[] }).look : undefined, box = look?.length ? parseBox(look[look.length - 1].at) : undefined;
		const view = box ? { x: box.x * 100, y: box.y * 100, w: Math.max(box.w, box.h) * 100, h: Math.max(box.w, box.h) * 100 } : cameraViewAt(seq, items, Math.min(m.t + 0.6, at - 0.5)), k = 100 / Math.min(100, Math.max(38, view.w)), centre = [Math.round((view.x + view.w / 2) / 100 * seq.width), Math.round((view.y + view.h / 2) / 100 * seq.height)], name = `Recap ${i + 1}`;
		ops.push({ op: 'add_clip', track: tr.track, at: start, duration, itemId: f.itemId, srcIn: f.from, name, effects: [{ type: 'motion', params: { anchor: centre, position: [seq.width / 2, seq.height / 2], scale: { kf: [{ t: 0, v: r3(100 * k), i: 'linear' }, { t: duration, v: r3(100 * k * 1.07), i: 'linear' }] } } }], why: 'recap' } as unknown as SeqOp);
		names.push(name);
		// The picture that was on the word then comes along, already drawn.
		const pic = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips).find((c) => c.enabled && ['PopImage', 'IdeaPicture'].includes(c.component?.component ?? '') && c.start < m.t + 0.3 && end(c) > m.t + 0.8);
		if (pic) { if (!ops.includes(over.ops[0]) && over.ops.length) ops.push(...over.ops); ops.push({ op: 'add_clip', track: over.track, at: start, duration, name: `${name} picture`, component: { ...structuredClone(pic.component!), props: { ...pic.component!.props, ...(pic.component!.component === 'IdeaPicture' ? { draw: false } : {}) }, enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exit: undefined }, why: 'recap' } as unknown as SeqOp); names.push(`${name} picture`); }
	});
	const made = now().videoTracks.flatMap((t) => t.clips).filter((c) => c.meta.reason === 'recap' && names.includes(c.name) && c.start >= at - 0.05), first = made.find((c) => c.name === 'Recap 1');
	if (first) ops.push({ op: 'set_transition', id: first.id, side: 'in', type: 'whip', duration: 0.45, align: 'start' } as SeqOp);
	ops.push({ op: 'nest', ids: made.map((c) => c.id), name: 'Recap' } as SeqOp);
	const id = now().videoTracks.flatMap((t) => t.clips).find((c) => c.name === 'Recap' && Math.abs(c.start - at) < 0.05)?.id;
	return { ops, id, shots: n, seconds: r3(length) };
}
