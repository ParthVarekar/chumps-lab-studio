/** The recap: which moments it takes, how it is cut, and that it stays one clip. */
import assert from 'node:assert/strict';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { activeOf, run } from '../server/auto-build';
import { beatsFor, bestMoments, recapOps } from '../shared/recap';
import type { SeqOp } from '../shared/seqops';
import { pickTrack } from '../src/pro/quick';

const comp = (component: string, props: object, at: number, duration: number, track = 'V2') => ({ op: 'add_clip', track, at, duration, name: component, component: { component, props, box: { x: 34, y: 20, w: 32, h: 56, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 } } }) as unknown as SeqOp;
let p = emptyProject('recap', 1920, 1080, 30) as Project;
p.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 200, width: 1920, height: 1080, hasAudio: true, hasVideo: true, binId: null }, { id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null }] as never;
p = run(p, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: 120, video: 'V1', audio: 'A1' } as never,
	...[12, 30, 44, 61, 89.5].map((t) => comp('PopImage', { src: 'media/icons/python.svg' }, t, 2)), comp('Title', { text: 'Hi' }, 52, 2),
	{ op: 'add_clip', track: 'V3', at: 87, duration: 9, itemId: 'adj', name: 'Zoom', effects: [{ type: 'zoom', params: { to: [0.1, 0.2, 0.4, 0.4], inFrames: 6, outFrames: 6 } }] } as never,
	{ ...comp('FilmStatement', { text: 'A line that hides everything', cues: [0.1, 0.4, 0.8, 1.2, 1.6] }, 20, 4), track: 'V3' } as never]);
const at = 110, seq = activeOf(p), found = bestMoments(p, seq, at - 1.5);
assert.ok(found.length >= 5 && found.length <= 8); found.slice(1).forEach((m, i) => assert.ok(m.t - found[i].t >= 9.9, 'spread over the video'));
assert.ok(!found.some((m) => m.t > 19.05 && m.t < 24), 'nothing from under a full-screen line'); assert.ok(found.some((m) => m.t >= 11 && m.t <= 14), 'a moment with a picture is a good one');
const words = 'after all those failed installs and driver problems it finally works on my machine'.split(' ').map((text, i) => ({ text, start: 110.2 + i * 0.42, end: 110.5 + i * 0.42 }));
const beats = beatsFor(words, at, 7); assert.equal(beats.length, 8); beats.slice(1).forEach((b, i) => assert.ok(b - beats[i] >= 0.49 && b - beats[i] <= 0.91, 'half a second to nine tenths each')); assert.ok(beats.slice(1, 6).every((b) => words.some((w) => Math.abs(w.start - at - b) < 0.01)), 'cut on the words');
const made = recapOps(p, seq, at, words, (q, s, t, len) => pickTrack(q, s, t, len, 'screen')); assert.equal(made.error, undefined); assert.ok(made.shots >= 5 && made.seconds >= 3.4 && made.seconds <= 8);
const q = run(p, made.ops), clip = activeOf(q).videoTracks.flatMap((t) => t.clips).find((c) => c.id === made.id)!, inner = q.sequences.find((s) => s.id === q.items.find((i) => i.id === clip.itemId)!.sequenceId)!;
assert.ok(Math.abs(clip.start - at) < 0.05 && Math.abs(clip.duration - made.seconds) < 0.1); assert.equal(activeOf(q).videoTracks.flatMap((t) => t.clips).length, seq.videoTracks.flatMap((t) => t.clips).length + 1, 'one clip on the timeline');
assert.deepEqual(activeOf(q).audioTracks, seq.audioTracks, 'the voice goes on'); const shots = inner.videoTracks.flatMap((t) => t.clips).filter((c) => c.itemId === 'rec').sort((a, b) => a.start - b.start);
assert.equal(shots.length, made.shots); const near = shots.find((s) => s.srcIn > 86.8 && s.srcIn < 94)!; assert.deepEqual(near.effects.find((e) => e.type === 'motion')!.params.anchor, [576, 432], 'from where the camera was then'); assert.equal(shots[0].tIn?.type, 'whip'); shots.slice(1).forEach((s, i) => assert.ok(Math.abs(s.start - (shots[i].start + shots[i].duration)) < 0.04, 'no holes'));
assert.ok(shots.every((s, i) => i === 0 || s.srcIn > shots[i - 1].srcIn), 'in the order it happened'); assert.ok(inner.videoTracks.flatMap((t) => t.clips).some((c) => c.component?.component === 'PopImage'), 'the picture on the word comes along');
assert.match(recapOps(p, seq, 14, words, (x, s, t, len) => pickTrack(x, s, t, len, 'screen')).error ?? '', /more video before/);
console.log('Recap: all checks passed');
