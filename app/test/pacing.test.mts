/** The pacing check: what counts as a change, where a video goes flat, and which fixes it offers. */
import assert from 'node:assert/strict';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { icons } from '../server/library';
import { brandsIn } from '../shared/brands';
import { fixesFor, flatStretches, momentsInside, pacingOf, planFixes, speedOps, TARGETS, targetById } from '../shared/pacing';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';

const run = (p: Project, ops: unknown[]) => { const r = applySeqOps(p, ops as SeqOp[], 'user'); assert.deepEqual(r.notes.filter((n) => !n.ok).map((n) => n.message), []); return ownCopy(r.project); };
let p = emptyProject('pace', 1920, 1080, 30);
p.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 60, width: 1920, height: 1080, hasAudio: true, hasVideo: true, binId: null }, { id: 'adj', name: 'Adjustment', kind: 'adjustment', binId: null }] as never;
p = run(p, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: 40, video: 'V1', audio: 'A1' }]);
const times = (q: Project, activity?: Parameters<typeof pacingOf>[2]) => pacingOf(q, q.sequences[0], activity).changes.map((c) => c.t);
const comp = (component: string, props: object, at: number, duration: number, track = 'V2') => ({ op: 'add_clip', track, at, duration, name: component, component: { component, props, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } });

// ---- what counts
assert.deepEqual(times(p), [], 'one long shot has no changes');
assert.deepEqual(times(run(p, [{ op: 'razor', at: 10 }])), [], 'splitting a clip changes nothing you can see');
assert.deepEqual(times(run(p, [{ op: 'extract', from: 10, to: 14 }])), [10], 'taking four seconds out does');
const still = () => ({ step: 0.25, moved: Array.from({ length: 240 }, () => 0) });
assert.deepEqual(times(run(p, [{ op: 'extract', from: 10, to: 14 }]), still), [], 'unless the picture stood still there');
assert.deepEqual(times(run(p, [comp('Title', { text: 'Hello' }, 5, 3)])), [5, 8], 'a title comes and goes');
assert.deepEqual(times(run(p, [comp('Captions', { words: [{ text: 'hi', start: 1, end: 2 }] }, 1, 20)])), [], 'captions do not count');
assert.deepEqual(times(run(p, [{ op: 'add_clip', track: 'V2', at: 12, duration: 4, itemId: 'adj', name: 'Zoom', effects: [{ type: 'zoom', params: {} }] }])), [12, 16], 'a zoom in and out');
{
	const hidden = run(p, [comp('Title', { text: 'Hello' }, 5, 3)]); hidden.sequences[0].videoTracks[1].hidden = true;
	assert.deepEqual(times(hidden), [], 'nothing on a hidden track counts');
}
// inside a scene: words landing, marks, a fast camera; not a slow drift, not what it was written from
const inside = momentsInside({ cues: [0.2, 0.9], marks: [{ t: 2, region: { x: 0, y: 0, w: 1, h: 1 } }], camera: [{ t: 0, dur: 0, x: 960, y: 540, z: 1 }, { t: 3, dur: 0.8, x: 400, y: 300, z: 2 }, { t: 4, dur: 6, x: 420, y: 300, z: 2.05 }], effectAt: 5, mediaAt: 0.12, out: 6, source: { scene: { items: [{ t: 9 }] } }, slabs: [{ at: 0, media: { src: 'a' } }] });
assert.deepEqual(inside.map((c) => c.t).sort((a, b) => a - b), [0, 0.2, 0.9, 2, 3, 5, 6]);
const film = run(p, [comp('FilmStatement', { text: 'One two', cues: [0.3, 1.4] }, 10, 3)]);
assert.deepEqual(times(film), [10, 11.4, 13], 'a scene counts as two cuts and its words; what is closer than a third of a second is one change');
// the recording itself: a window switch is a change, typing is not
const moved = Array.from({ length: 240 }, (_, i) => (i === 80 ? 400 : i >= 120 && i < 160 ? 2 : 0)), activity = () => ({ step: 0.25, moved });
assert.deepEqual(times(p, activity), [20], 'the recording jumps at 20 s');
const pace = pacingOf(p, p.sequences[0], activity);
assert.ok(pace.busy.some((t) => t > 30 && t < 40) && !pace.busy.some((t) => t > 22 && t < 29), 'typing makes it busy, not changed');

// ---- flat stretches
const flats = flatStretches(pace, 5);
assert.deepEqual(flats.map((f) => [f.start, f.end]), [[0, 20], [20, 40]]);
assert.deepEqual(flatStretches(pace, 5, [], true).map((f) => [f.start, f.end]), [[0, 20], [20, 30]], 'the screen carries the part where somebody types');
assert.equal(flatStretches(pace, 25).length, 0);
const end = pacingOf(run(p, [comp('FilmEndCard', { name: 'x' }, 30, 10)]), run(p, [comp('FilmEndCard', { name: 'x' }, 30, 10)]).sequences[0]);
assert.ok(!flatStretches(end, 5).some((f) => f.start >= 30), 'an end card may stand still');
assert.deepEqual(TARGETS.map((t) => t.perMin), [[5, 8], [12, 18], [35, 60]]); assert.equal(targetById('nonsense').id, 'normal');

// ---- what it suggests
const say = (text: string, at: number, gap = 0.3) => text.split(' ').map((w, i) => ({ text: w, start: at + i * gap, end: at + i * gap + 0.25 }));
// A stretch that is talked over from beginning to end, so that silence is not the story.
const seq = p.sequences[0], first = (words: ReturnType<typeof say>, o = {}) => fixesFor(p, seq, { start: words[0].start - 0.3, end: words[words.length - 1].end + 1, said: [] }, words, o)[0];
const id = (f: ReturnType<typeof first>) => (f.kind === 'scene' ? f.id : f.kind === 'picture' ? f.pic.id : f.kind);
assert.equal(id(first(say('It is fast, cheap and simple.', 4))), 'sc-switches', 'a list');
assert.equal(id(first(say('We saved 35 percent of it all in the end you know that.', 4))), 'sc-stat', 'a number');
assert.equal(id(first(say('Then we put the whole thing on a server somewhere far away.', 4))), 'server', 'a thing with a picture');
assert.equal(id(first(say('Nobody tells you that.', 5))), 'sc-over', 'a short strong sentence');
assert.equal(id(first(say('And so it goes on and on for quite a while without any end to it.', 3, 0.5))), 'sc-go', 'nothing special: move the camera');
assert.notEqual(id(first(say('When it hits 0 we are out of here and gone for good now.', 4))), 'sc-stat', 'zero is not worth a big number');
assert.equal(id(fixesFor(p, seq, { start: 0, end: 12, said: [] }, say('Hi.', 0.2))[0]), 'pause', 'silence and a still screen: cut it');
const busy = Array.from({ length: 48 }, (_, i) => i / 4), quick = fixesFor(p, seq, { start: 0, end: 12, said: [] }, say('Hi.', 0.2), { busy })[0];
assert.ok(quick.kind === 'speed' && quick.factor >= 4 && quick.factor <= 8, 'silence while the screen moves: play it faster');
const two = [...say('It runs on a server.', 4), ...say('And that server is slow.', 16)], planned = planFixes(p, seq, [{ start: 0, end: 12, said: [] }, { start: 12, end: 24, said: [] }], two);
assert.notEqual(planned[0][0].kind === 'scene' ? planned[0][0].id : planned[0][0].kind, planned[1][0].kind === 'scene' ? planned[1][0].id : planned[1][0].kind, 'neighbours get different ideas');
assert.ok(planned.every((f) => f.length >= 2 && f.length <= 4), 'there is always another idea');

// ---- names with a logo
const has = (x: string) => Object.hasOwn(icons().icons, x), names = (s: string) => brandsIn(s.split(' ').map((text) => ({ text })), has).map((b) => b.id);
assert.deepEqual(names('We install Docker on ubuntu with VS Code.'), ['docker', 'ubuntu', 'visualstudiocode']);
assert.deepEqual(names('Make a swift zoom and dash to the next target.'), [], 'everyday words are not brands');
assert.deepEqual(names('I opened it in Zoom yesterday.'), ['zoom'], 'unless they are written like a name');
assert.deepEqual(names('Python is easy. Linux too.'), ['python', 'linux']);

// ---- playing work without words faster
const ops = speedOps(p, seq, 10, 20, 4), q = run(p, ops), v = q.sequences[0].videoTracks[0].clips, a = q.sequences[0].audioTracks[0].clips;
assert.deepEqual(v.map((c) => [c.start, +c.duration.toFixed(2), c.speed]), [[0, 10, 1], [10, 2.5, 4], [12.5, 20, 1]], 'ten seconds become two and a half and the rest moves up');
assert.deepEqual(a.map((c) => c.enabled), [true, false, true], 'without the sped-up sound');
assert.deepEqual(speedOps(p, seq, 50, 60, 4), [], 'nothing there: nothing to do');
{
	// A voice of its own on another track loses the same silence, so what comes after is still said at the right picture.
	let own = emptyProject('own voice', 1920, 1080, 30);
	own.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 60, width: 1920, height: 1080, hasAudio: false, hasVideo: true, binId: null }, { id: 'say', name: 'voice.wav', kind: 'audio', path: 'media/voice.wav', duration: 40, hasAudio: true, binId: null }] as never;
	own = run(own, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: 40, video: 'V1', audio: null }, { op: 'place', itemId: 'say', at: 0, video: null, audio: 'A1' }]);
	const r = run(own, speedOps(own, own.sequences[0], 10, 20, 4)), pic = r.sequences[0].videoTracks[0].clips, voice = r.sequences[0].audioTracks[0].clips;
	assert.deepEqual(pic.map((c) => [c.start, c.srcIn, c.speed]), [[0, 0, 1], [10, 10, 4], [12.5, 20, 1]]);
	assert.deepEqual(voice.map((c) => [c.start, c.srcIn]), [[0, 0], [12.5, 20]], 'second 20 of the voice still meets second 20 of the recording');
}
console.log('Pacing: all checks passed');
