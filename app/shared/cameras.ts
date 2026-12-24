/**
 * Several cameras that filmed the same thing. Their clips lie over each other in time, each on a track of its own, and carry a mark (`meta.camera`, "c1/2": the second
 * camera of the first set). In each piece one of them is switched on and the others off: that is all there is to it, so everything else in the editor works on them as on any clip.
 */
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { applySeqOps, type SeqOp } from './seqops';

export interface Angle { n: number; set: string; clip: Clip; track: string }
const end = (c: Clip) => c.start + c.duration, EPS = 1e-3, seqOf = (p: Project, id: string) => p.sequences.find((s) => s.id === id)!;
const marked = (seq: Sequence): Angle[] => seq.videoTracks.flatMap((t) => t.clips.flatMap((clip) => { const m = /^(.+)\/(\d+)$/.exec(clip.meta.camera ?? ''); return m ? [{ n: Number(m[2]), set: m[1], clip, track: t.id }] : []; }));
/** The cameras there are at a time, by their numbers. */
export function camerasAt(seq: Sequence, t: number): Angle[] {
	const here = marked(seq).filter((a) => t >= a.clip.start - EPS && t < end(a.clip) - EPS), set = here[0]?.set;
	return here.filter((a) => a.set === set).sort((a, b) => a.n - b.n);
}
export const hasCameras = (seq: Sequence): boolean => seq.videoTracks.some((t) => t.clips.some((c) => c.meta.camera));

/** From `t` on camera `n`, up to the next cut. `whole`: the piece at `t` as a whole, without a new cut. */
export function switchOps(p: Project, seqId: string, t: number, n: number, whole = false): SeqOp[] {
	const seq = seqOf(p, seqId), at = Math.round(t * seq.fps) / seq.fps, here = camerasAt(seq, at + 0.25 / seq.fps), on = (list: Angle[]): SeqOp[] => list.flatMap((a) => (a.clip.enabled === (a.n === n) ? [] : [{ op: 'set_clip', seq: seqId, id: a.clip.id, enabled: a.n === n, alone: true } as SeqOp]));
	if (!here.some((a) => a.n === n) || !on(here).length) return [];
	const inside = here.filter((a) => at > a.clip.start + EPS && at < end(a.clip) - EPS); if (whole || !inside.length) return on(here);
	const cut: SeqOp = { op: 'razor', seq: seqId, at, ids: inside.map((a) => a.clip.id), alone: true }, r = applySeqOps(p, [cut]); if (r.notes.some((x) => !x.ok)) return [];
	return [cut, ...on(camerasAt(seqOf(r.project, seqId), at + 0.25 / seq.fps))];
}

/** Gives clips that lie on one track after each other tracks of their own, picture and sound: matched in time they would lie on top of each other. */
export function apartOps(seq: Sequence, clips: readonly Clip[]): SeqOp[] {
	const ops: SeqOp[] = [], used = new Set<string>(), heard = new Set<string>();
	// Empty tracks first, then new ones.
	const rows = (list: { clips: unknown[]; locked?: boolean }[]) => { const free = list.flatMap((t, i) => (t.clips.length || t.locked ? [] : [i])); let more = 0; return () => free.shift() ?? list.length + more++; }, nextV = rows(seq.videoTracks), nextA = rows(seq.audioTracks);
	for (const c of clips) {
		const row = seq.videoTracks.findIndex((t) => t.clips.includes(c)), partner = c.linkId ? seq.audioTracks.flatMap((t, i) => t.clips.filter((x) => x.linkId === c.linkId).map((x) => ({ x, i, id: t.id })))[0] : undefined;
		if (used.has(seq.videoTracks[row].id)) ops.push({ op: 'move', seq: seq.id, ids: [c.id], trackDelta: nextV() - row, alone: true }); else used.add(seq.videoTracks[row].id);
		if (partner) { if (heard.has(partner.id)) ops.push({ op: 'move', seq: seq.id, ids: [partner.x.id], trackDelta: partner.i - nextA(), alone: true }); else heard.add(partner.id); }
	}
	return ops;
}
/** Makes them a set. The first is seen and heard; the sound of the others is switched off, or everybody would be heard several times. */
export function cameraOps(seq: Sequence, clips: readonly Clip[]): SeqOp[] {
	const sets = new Set(marked(seq).map((a) => a.set)); let k = 1; while (sets.has(`c${k}`)) k++;
	return clips.flatMap((c, i): SeqOp[] => {
		const sound = c.linkId ? seq.audioTracks.flatMap((t) => t.clips).filter((x) => x.linkId === c.linkId) : [];
		return [{ op: 'set_clip', seq: seq.id, id: c.id, camera: `c${k}/${i + 1}`, enabled: i === 0, alone: true }, ...(i ? sound.map((x): SeqOp => ({ op: 'set_clip', seq: seq.id, id: x.id, enabled: false, alone: true })) : [])];
	});
}

/** Who speaks is loudest in their own camera. `levels`: how loud it is in each, in even steps from `from` on. */
export function bySound(levels: { n: number; level: ArrayLike<number> }[], step: number, from: number, o: { shortest?: number; louder?: number } = {}): { t: number; n: number }[] {
	const shortest = o.shortest ?? 2.2, louder = o.louder ?? 0.18, size = Math.min(...levels.map((l) => l.level.length)); if (levels.length < 2 || size < 4) return [];
	// Each against its own usual loudness (one may be turned up), and over most of a second (a cough is no speech).
	const wide = Math.max(1, Math.round(0.7 / step)), smooth = levels.map((l) => { const s = Array.from(l.level as ArrayLike<number>).slice(0, size), top = [...s].sort((a, b) => a - b)[Math.floor(size * 0.9)] || 1; let sum = 0; const out = new Float64Array(size), add = new Float64Array(size + 1); for (let i = 0; i < size; i++) add[i + 1] = sum += s[i] / top; for (let i = 0; i < size; i++) { const a = Math.max(0, i - wide), b = Math.min(size, i + wide + 1); out[i] = (add[b] - add[a]) / (b - a); } return out; });
	// A camera that films everybody from afar is as loud as ever whoever speaks. So what counts is how much louder than usual it is in each while somebody speaks.
	const speech = Array.from({ length: size }, (_, i) => Math.max(...smooth.map((s) => s[i])) > 0.25), usual = smooth.map((s) => { let v = 0, k = 0; for (let i = 0; i < size; i++) if (speech[i]) { v += s[i]; k++; } return k ? v / k : 0; }), near = (k: number, i: number) => smooth[k][i] - usual[k];
	const best = (i: number) => smooth.reduce((b, _, k) => (near(k, i) > near(b, i) ? k : b), 0), first = best(Math.min(size - 1, Math.max(0, speech.indexOf(true), Math.round(1 / step)))), out = [{ t: from, n: levels[first].n }]; let cur = first, since = 0, wants = -1, asked = 0;
	for (let i = 0; i < size; i++) {
		const b = best(i); if (!speech[i] || b === cur || near(b, i) < near(cur, i) + louder) { wants = -1; continue; }
		if (wants !== b) { wants = b; asked = i; }
		if ((i - asked) * step >= 0.35 && (i - since) * step >= shortest) { cur = b; since = i; wants = -1; out.push({ t: Math.round((from + asked * step) * 1000) / 1000, n: levels[b].n }); }
	}
	return out;
}
/** Lays a whole order of cameras over what is there between its first moment and `to`. */
export function arrange(p: Project, seqId: string, list: readonly { t: number; n: number }[], to: number): SeqOp[] {
	let q = p; const ops: SeqOp[] = [], run = (o: SeqOp[]) => { if (!o.length) return; const r = applySeqOps(q, o); if (r.notes.every((x) => x.ok)) { q = r.project; ops.push(...o); } };
	for (const [i, x] of list.entries()) {
		run(switchOps(q, seqId, x.t, x.n));
		// Cuts that were there before inside this piece change with it.
		const until = list[i + 1]?.t ?? to; for (let guard = 0; guard < 500; guard++) { const next = marked(seqOf(q, seqId)).filter((a) => a.clip.start > x.t + EPS && a.clip.start < until - 0.02 && a.clip.enabled !== (a.n === x.n)).sort((a, b) => a.clip.start - b.clip.start)[0]; if (!next) break; run([{ op: 'set_clip', seq: seqId, id: next.clip.id, enabled: next.n === x.n, alone: true }]); }
	}
	return ops;
}
