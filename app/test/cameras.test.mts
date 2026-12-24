// Several cameras: made into a set, switched, chosen by who speaks. Only the state of clips, no pictures.
//   node ../node_modules/tsx/dist/cli.mjs test/cameras.test.mts     (from app/)
import assert from 'node:assert/strict';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { apartOps, arrange, bySound, cameraOps, camerasAt, hasCameras, switchOps } from '../shared/cameras';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';

const run = (p: Project, ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'); assert.deepEqual(r.notes.filter((n) => !n.ok).map((n) => n.message), []); return ownCopy(r.project); }, seq = (p: Project) => p.sequences[0], r2 = (v: number) => Math.round(v * 100) / 100;
let p = emptyProject('cams', 1280, 720, 30); for (const id of ['a', 'b', 'c']) p.items.push({ id, name: id, kind: 'video', binId: null, path: `media/${id}.mp4`, duration: 30, width: 1280, height: 720, fps: 30, hasAudio: true, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
// Three clips one after the other on one track, as they come from a card.
p = run(p, ['a', 'b', 'c'].map((itemId, i) => ({ op: 'place', itemId, at: i * 20, srcIn: 0, srcOut: 20 }) as SeqOp)); const first = seq(p).videoTracks[0].clips;
p = run(p, apartOps(seq(p), first)); const mine = () => ['a', 'b', 'c'].map((id) => seq(p).videoTracks.flatMap((t) => t.clips).find((c) => c.itemId === id)!);
assert.equal(new Set(mine().map((c) => seq(p).videoTracks.findIndex((t) => t.clips.includes(c)))).size, 3, 'each on a track of its own'); assert.equal(new Set(seq(p).audioTracks.flatMap((t, i) => t.clips.map(() => i))).size, 3, 'their sounds, too'); assert.deepEqual(mine().map((c) => c.start), [0, 20, 40]);
p = run(p, [{ op: 'move', ids: [mine()[1].id], delta: -19 }, { op: 'move', ids: [mine()[2].id], delta: -38 }] as SeqOp[]); p = run(p, cameraOps(seq(p), mine())); assert.ok(hasCameras(seq(p)));

/** Who is seen: "1 1-5, 2 5-9". */
const film = () => { const ps = seq(p).videoTracks.flatMap((t) => t.clips).filter((c) => c.enabled && c.meta.camera).sort((x, y) => x.start - y.start); return ps.map((c) => `${c.meta.camera!.slice(3)} ${r2(c.start)}-${r2(c.start + c.duration)}`).join(', '); };
/** At every moment exactly one camera is on. */
const one = () => { for (let t = 2.05; t < 19.9; t += 0.1) assert.equal(camerasAt(seq(p), t).filter((a) => a.clip.enabled).length, 1, `at ${t}`); };
assert.equal(film(), '1 0-20'); assert.deepEqual(camerasAt(seq(p), 5).map((a) => a.n), [1, 2, 3]); assert.deepEqual(camerasAt(seq(p), 0.5).map((a) => a.n), [1]);
assert.equal(seq(p).audioTracks.flatMap((t) => t.clips).filter((c) => c.enabled).length, 1, 'one is heard');
const press = (t: number, n: number, whole = false) => { p = run(p, switchOps(p, seq(p).id, t, n, whole)); };
press(5, 2); assert.equal(film(), '1 0-5, 2 5-21'); one(); press(9, 3); assert.equal(film(), '1 0-5, 2 5-9, 3 9-22'); one();
press(7, 1); assert.equal(film(), '1 0-5, 2 5-7, 1 7-9, 3 9-22', 'only up to the next cut'); one();
press(8, 3, true); assert.equal(film(), '1 0-5, 2 5-7, 3 7-9, 3 9-22', 'the whole piece, without a cut'); press(9, 2); assert.equal(film(), '1 0-5, 2 5-7, 3 7-9, 2 9-21', 'exactly on a cut: no new one'); one();
assert.deepEqual(switchOps(p, seq(p).id, 9.5, 2), [], 'it is there already'); assert.deepEqual(switchOps(p, seq(p).id, 5, 7), [], 'there is no such camera'); assert.deepEqual(switchOps(p, seq(p).id, 25, 1), []);
assert.equal(seq(p).audioTracks.flatMap((t) => t.clips).length, 3, 'the sound is never cut');

// ---- by who speaks
const step = 0.1, talk = (who: (t: number) => number) => Array.from({ length: 180 }, (_, i) => { const t = i * step; return who(t) * (0.7 + 0.3 * Math.sin(i * 1.7)); }), A = (t: number) => (t < 6 || (t > 12 && t < 17.9) ? 1 : 0), B = (t: number) => (t >= 6 && t <= 12 && !(t > 8 && t < 8.6) ? 1 : 0);
const shots = bySound([{ n: 1, level: talk((t) => 0.6 * A(t) + 0.15 * B(t) + 0.01) }, { n: 2, level: talk((t) => 0.05 * A(t) + 0.2 * B(t) + 0.004 + (Math.abs(t - 3) < 0.15 ? 0.3 : 0)) }], step, 2);
assert.deepEqual(shots.map((s) => s.n), [1, 2, 1], JSON.stringify(shots)); assert.ok(Math.abs(shots[1].t - 8) < 0.6 && Math.abs(shots[2].t - 14) < 0.7, JSON.stringify(shots)); assert.equal(shots[0].t, 2);
{
	// Somebody else's camera sees both from afar: it is never the one who speaks.
	const three = bySound([{ n: 1, level: talk((t) => 0.6 * A(t) + 0.15 * B(t) + 0.01) }, { n: 2, level: talk((t) => 0.05 * A(t) + 0.2 * B(t) + 0.004) }, { n: 3, level: talk((t) => 0.2 * A(t) + 0.2 * B(t) + 0.01) }], step, 0); assert.deepEqual(three.map((s) => s.n), [1, 2, 1], JSON.stringify(three));
}
assert.deepEqual(bySound([{ n: 1, level: [1, 1] }, { n: 2, level: [1, 1] }], step, 0), []); assert.equal(bySound([{ n: 1, level: talk(() => 1) }, { n: 2, level: talk(() => 1) }], step, 0).length, 1, 'equally loud: no flicker');
p = run(p, arrange(p, seq(p).id, shots, 20)); one(); const who = (t: number) => camerasAt(seq(p), t).find((a) => a.clip.enabled)!.n; assert.deepEqual([4, 7.2, 9, 12, 16, 19].map(who), [1, 1, 2, 2, 1, 1], film());
console.log('Several cameras: all checks passed');
