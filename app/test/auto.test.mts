/** Auto Edit without a server, a model or files: what it sees, what it chooses, what it builds and what it leaves alone. */
import assert from 'node:assert/strict';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeOf, build, retakesIn, run, tidy } from '../server/auto-build';
import { fromSentence } from '../server/auto-picks';
import { around, candidates, closeUps, frameOf, joinUp, nameOf, paceOf, schedule, stillAround, strength, targetFor, tokensOf, typedLines, workBetween, type Material, type Movement, type Reading, type Shot } from '../server/auto-shots';
import { pacingOf } from '../shared/pacing';
import { KEY_REASON } from '../shared/recording';
import { sourceOf } from '../shared/scenes';
import { composeStyle } from '../shared/style';
import { zoomOps } from '../src/pro/quick';

const style = composeStyle({ preset: 'launch-film' });
const say = (text: string, at: number, gap = 0.3) => text.split(' ').map((w, i) => ({ text: w, start: +(at + i * gap).toFixed(3), end: +(at + i * gap + 0.25).toFixed(3) }));
const read = (id: string, text: string, from: number, to: number, x = 20, y = 30, w = 14, h = 4): Reading => ({ id, text, from, to, rect: { x, y, w, h } });

// ---- reading the screen
assert.deepEqual(tokensOf('while count > 0:'), ['while', 'count', '0']); assert.deepEqual(tokensOf('setMaxSpeed(ten)'), ['set', 'max', 'speed', '10']);
const typed = typedLines([read('a', 'while', 1, 1.5, 20, 30, 6), read('b', 'while count > 0:|', 1.5, 9, 20, 30, 14), read('c', 'print(count)', 4, 9, 23, 34)]);
assert.deepEqual(typed.map((r) => [r.text, r.from, r.to, r.rect.w]), [['while count > 0:', 1, 9, 14], ['print(count)', 4, 9, 14]], 'a line that is being typed is one line');
const lines = [...typed, read('menu', 'Run', 0, 20, 30, 16, 3, 2.4), read('file', 'countdown.py', 0, 20, 2, 11, 7, 2.6), read('url', 'example.com/loops', 0, 20, 30, 20, 20, 2.4)];
assert.ok(frameOf(lines[2], 20) && frameOf(lines[3], 20) && frameOf(lines[4], 20) && !frameOf(lines[0], 20), 'menus, file lists and addresses are not what a sentence is about');
const loop = say("Here's the while loop.", 2), hit = targetFor(loop, lines, 20)!;
assert.equal(hit.reading.text, 'while count > 0:'); assert.equal(nameOf(loop, hit), 'While loop', 'the tag is what the speaker calls it');
assert.equal(nameOf(say('Now print the count.', 5), targetFor(say('Now print the count.', 5), lines, 20)!), undefined, 'no tag that only repeats the code');
assert.equal(targetFor(say('That is all for today folks.', 5), lines, 20), null);
assert.equal(targetFor(say('Take 1 away.', 5), [read('s', 'sleep(1)', 0, 20)], 20), null, 'a small number alone means nothing');
// ---- movement: typing in one corner, the clock in the taskbar, a scroll
const field = (c: number, r: number) => r * 16 + c, work: Movement[] = Array.from({ length: 40 }, (_, i) => ({ t: i / 4, moved: i === 30 ? 300 : 2, fields: i === 30 ? [] : [field(3, 2), field(4, 2), field(15, 8)] }));
assert.deepEqual(Object.values(workBetween(work, 0, 7)!).map(Math.round), [19, 22, 13, 11], 'the clock does not count');
assert.deepEqual(stillAround(work, 3, 10), [0, 7.4]); assert.equal(stillAround(work, 9, 10)[0], 7.8);
assert.deepEqual(around({ x: 20, y: 30, w: 14, h: 4 }), { x: 7, y: 12, w: 40, h: 40 }); assert.equal(around({ x: 90, y: 90, w: 8, h: 4 }).x, 60, 'never past the edge');

// ---- which sentences carry something
const s = (t: string, n = 3) => strength(say(t, 0), n, 9);
assert.ok(s('Nobody tells you that!') > s('And then we have the other one over there') && s("So let's just open it") < 0.3 && s('Hey guys, welcome back', 0) < 0.6 && s('Your computer never gets bored.', 0) > 0.9);

// ---- the choice
const words = [...say("Let's build a rocket countdown in Python.", 0.2), ...say('First, set the count to 10.', 3), ...say("Here's the while loop.", 6), ...say('It runs until the count hits 0.', 7.6), ...say('Then we print liftoff and we are done here for today.', 14), ...say('And we have liftoff.', 20)];
const material: Material = { duration: 24, words, movement: Array.from({ length: 96 }, (_, i) => ({ t: i / 4, moved: 1, fields: i % 3 === 0 ? [field(4, 3)] : [] })), brands: [{ at: 6, count: 1, id: 'python' }], pictures: [], readings: [read('c', 'count = 10', 3.5, 24, 20, 15, 9), read('w', 'while count > 0:', 6, 24, 20, 24), read('p', 'print("Liftoff!")', 14.5, 24, 20, 44)] };
const all = candidates(material, style), pace = paceOf(24, style), chosen = schedule(material, all, style, pace);
assert.equal(chosen[0].kind, 'statement', 'it opens with the first line in big type');
assert.ok(chosen.some((c) => c.kind === 'framed' || c.kind === 'zoom'), 'the camera goes somewhere');
for (const [i, c] of chosen.entries()) { const next = chosen[i + 1]; if (next) assert.ok(next.at >= c.end - 0.03, `${c.why} and ${next.why} overlap`); assert.ok(c.end - c.at > 0.8 && c.end <= 24); }
const hidden = chosen.filter((c) => c.hides).reduce((a, c) => a + c.end - c.at, 0);
assert.ok(hidden < 24 * 0.45, `the recording stays visible (${hidden.toFixed(1)} s hidden)`);
assert.ok(schedule(material, all, style, paceOf(24, style, 1.75)).length >= chosen.length && schedule(material, all, style, paceOf(24, style, 0.4)).length <= chosen.length, 'pace changes how much happens');
assert.ok(!schedule(material, all, style, pace, [], [{ start: 0, end: 5 }]).some((c) => c.at < 5), 'nothing is laid over what a person put there');
const picked = candidates(material, style, { strong: [{ n: 4, text: 'we are done' }], chapters: [{ n: 2, title: 'The loop' }] });
assert.ok(picked.some((c) => c.kind === 'chapter' && c.title === 'The loop') && picked.find((c) => c.kind === 'statement' && c.n === 4), 'a model may name chapters and strong lines');
assert.ok(candidates(material, composeStyle({ preset: 'chumps-lab' })).every((c) => ['picture', 'zoom', 'text'].includes(c.kind)), 'a style without big scenes gets none');
const joined = joinUp([{ ...chosen[0], at: 0.4, end: 3 }, { ...all.find((c) => c.kind === 'zoom')!, at: 4, end: 7 }], 24);
assert.deepEqual([joined[0].at, joined[1].at], [0, 3], 'no wide shot of a second in between');
const near = closeUps(material, chosen, style); assert.ok(near.every((c) => c.kind === 'zoom' && c.region.w >= 50 && c.region.w <= 78));
assert.ok(fromSentence('never gets bored', 'Your computer never gets bored.') && !fromSentence('computers love loops', 'Your computer never gets bored.'), 'a line of the model has to be in the sentence');

// ---- tidying
let p = emptyProject('auto', 1920, 1080, 30);
p.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 60, width: 1920, height: 1080, hasAudio: true, hasVideo: true, binId: null }, { id: 'fx', name: 'mark', kind: 'audio', path: 'media/film/fx-mark-1.wav', duration: 0.2, hasAudio: true, binId: null }, { id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null }] as never;
p = run(p, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: 40, video: 'V1', audio: 'A1' } as never, { op: 'set_sequence', look: 'launch' } as never]);
const spoken = [...say('We print the number and take one away.', 1), ...say('Sorry, let me say that again.', 5), ...say('We print the number, then we take one away.', 8), ...say('That is it.', 20)];
assert.deepEqual(retakesIn(spoken).map((r) => [r.from, r.to]), [[0.88, 7.9]], 'the first try goes with the apology');
assert.equal(retakesIn(say('Sorry about the noise outside today. Now we start.', 0)).length, 0, 'an apology is not always a retake');
const tw = spoken.map((w) => ({ ...w, media: 'media/rec.mp4', src: [w.start, w.end] as [number, number] })), still = () => ({ step: 0.25, moved: Array.from({ length: 240 }, () => 0) }), active = () => ({ step: 0.25, moved: Array.from({ length: 240 }, () => 2) });
const clean = tidy(p, tw, still, { maxPause: 0.6, faster: true, retakes: true });
assert.equal(clean.retakes.length, 1); assert.ok(clean.pauses >= 2 && clean.faster === 0 && clean.saved > 20, 'pauses over a still screen go');
const quick = tidy(p, tw, active, { maxPause: 0.6, faster: true, retakes: false });
assert.ok(quick.faster >= 1 && quick.pauses === 0, 'work without words plays faster instead'); assert.ok(activeOf(quick.project).videoTracks[0].clips.some((c) => c.speed > 1.9));
assert.equal(tidy(p, tw, still, { maxPause: null, faster: false, retakes: false }).saved, 0, 'nothing is asked for, nothing is done');
assert.ok(tidy(p, tw, active, { maxPause: null, faster: true, retakes: false }).faster >= 1, 'silent work can play faster while pauses stay');

{
	// A zoom from the shortcut and a title of one's own lie over silent work: there it stays at its speed, and each stands on the same moment of the recording. A line over everything holds nothing up.
	const seq = activeOf(p).id, lay = (at: number, len: number, name: string, why: string) => zoomOps(p, activeOf(p), at, len, { x: 25, y: 25, w: 50, h: 50 }, name).map((o) => (o.op === 'add_clip' ? { ...o, seq, why } : o));
	const laid = run(p, [...lay(14, 3, 'Zoom · shortcut', KEY_REASON), ...lay(26, 4, 'my own', 'mine')]), over = run(laid, [{ op: 'add_track', kind: 'video' } as never, { op: 'add_clip', track: 'V3', at: 0, duration: 40, itemId: 'adj', name: 'over everything' } as never]);
	for (const [what, moves] of [['silent work', active], ['a still screen', still]] as const) {
		const done = tidy(over, tw, moves, { maxPause: 0.6, faster: true, retakes: false }), now = activeOf(done.project), rec = now.videoTracks[0].clips; assert.ok(done.saved > 8, `${what}: around them it is still tidied (${done.saved} s)`);
		for (const [name, at, len] of [['Zoom · shortcut', 14, 3], ['my own', 26, 4]] as const) { const c = now.videoTracks.flatMap((t) => t.clips).find((x) => x.name === name)!; assert.ok(c, `${what}: ${name} is still there`); const under = rec.find((r) => r.start <= c.start + 0.01 && r.start + r.duration >= c.start + c.duration - 0.01)!; assert.ok(Math.abs(c.duration - len) < 0.05, `${what}: ${name} is as long as before`); assert.ok(under && under.speed === 1 && Math.abs(under.srcIn + c.start - under.start - at) < 0.05, `${what}: ${name} stands on its moment`); }
	}
}

// ---- building
const wordsOf = words.map((w) => ({ ...w, media: 'media/rec.mp4', src: [w.start, w.end] as [number, number] })), short = run(p, [{ op: 'extract', from: 24, to: 40 } as never]);
const made = build({ project: short, words: wordsOf, shots: [...chosen, ...near].sort((a, b) => a.at - b.at), style, sounds: { mark: [{ itemId: 'fx', duration: 0.2 }] }, logo: () => ({ src: 'media/icons/python.svg' }) });
assert.deepEqual(made.skipped, []); assert.equal(made.made.length, chosen.length + near.length);
const clips = activeOf(made.project).videoTracks.flatMap((t) => t.clips);
assert.ok(clips.filter((c) => c.component && /^Film/.test(c.component.component)).every((c) => sourceOf(c)), 'every scene opens with its controls');
assert.ok(clips.filter((c) => c.component || c.itemId === 'adj').every((c) => c.meta.origin === 'ai' && c.meta.reason?.startsWith('Auto edit')), 'and is marked as made by Auto Edit');
assert.deepEqual(activeOf(made.project).videoTracks[0].clips.map((c) => [c.start, c.duration]), activeOf(short).videoTracks[0].clips.map((c) => [c.start, c.duration]), 'the recording itself is not touched');
assert.ok(pacingOf(made.project, activeOf(made.project)).perMin > 12);
const lost: Shot = { ...chosen.find((c) => c.kind === 'framed' || c.kind === 'zoom')!, kind: 'framed', looks: [], at: 200, end: 203 } as Shot;
assert.equal(build({ project: short, words: wordsOf, shots: [lost], style, sounds: {}, logo: () => null }).skipped.length, 1, 'a shot that cannot be made is left out, the rest goes on');
console.log('Auto Edit: all checks passed');
