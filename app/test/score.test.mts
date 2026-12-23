/** Music for a timeline: where it changes, how it sits under the voice, and what a second run replaces. (No sound is made.) */
import assert from 'node:assert/strict';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { activeOf, run } from '../server/auto-build';
import { Jobs } from '../server/jobs';
import { pictureEnd, SCORE_REASON, scoreOps, sectionsFor, speechSpans } from '../server/score';
import type { SeqOp } from '../shared/seqops';

const make = (length: number, extra: SeqOp[] = []): Project => {
	const p = emptyProject('score', 1920, 1080, 30);
	p.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 900, width: 1920, height: 1080, hasAudio: true, hasVideo: true, binId: null }] as never;
	return run(p, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: length, video: 'V1', audio: 'A1' } as never, ...extra]);
};
const chapter = (at: number, title: string) => ({ op: 'add_clip', track: 'V2', at, duration: 2.5, name: title, component: { component: 'FilmChapter', props: { chapters: [{ title, color: 'mango' }], from: -1, to: 0, source: { scene: { type: 'chapter', title }, ground: 'mango', accent: 'mango' } }, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } }) as unknown as SeqOp;
const say = (text: string, at: number) => text.split(' ').map((w, i) => ({ text: w, start: at + i * 0.3, end: at + i * 0.3 + 0.25 }));
const whole = (s: { start: number; end: number }[], length: number) => { assert.equal(s[0].start, 0); s.slice(1).forEach((x, i) => assert.equal(x.start, s[i].end, 'no holes')); assert.ok(Math.abs(s[s.length - 1].end - length) < 0.01, 'it ends with the video'); for (const x of s.slice(0, -1)) assert.equal(x.end * 2, Math.round(x.end * 2), 'changes fall on a beat'); };

// ---- sections
const long = make(180), s = sectionsFor(activeOf(long), [], 'normal'); whole(s, 180);
assert.ok(s.length >= 5 && s[0].mood === 'open' && s[s.length - 1].mood === 'close', 'it opens, changes and closes');
const byChapters = make(200, [chapter(20, 'One'), chapter(80.2, 'Two'), chapter(140, 'Three')]), c = sectionsFor(activeOf(byChapters), [], 'normal'); whole(c, 200);
assert.deepEqual(c.slice(0, 4).map((x) => x.start), [0, 20, 80, 140], 'chapters decide where it changes'); assert.deepEqual(c.slice(1, 4).map((x) => x.mood), ['light', 'drive', 'light']);
const marked = make(120, [{ op: 'add_marker', at: 30, name: 'a' } as SeqOp, { op: 'add_marker', at: 70, name: 'b' } as SeqOp]); assert.deepEqual(sectionsFor(activeOf(marked), [], 'normal').map((x) => x.start).slice(0, 3), [0, 30, 70], 'markers do when there are no chapters');
const dense = sectionsFor(activeOf(byChapters), [], 'normal', Array.from({ length: 60 }, (_, i) => 20 + i)); assert.equal(dense[1].mood, 'drive', 'a part in which much happens gets the driving music');
assert.deepEqual([...new Set(sectionsFor(activeOf(long), [], 'calm').map((x) => x.mood))].sort(), ['close', 'light', 'open', 'warm']); assert.ok(sectionsFor(activeOf(long), [], 'driving').some((x) => x.mood === 'rapid'));
const spoken = sectionsFor(activeOf(long), [...say('This is the end of it.', 9), ...say('Here is more of it.', 42)], 'normal'); assert.ok(Math.abs(spoken[1].start - 11) <= 0.5, 'it changes at the end of a sentence');
whole(sectionsFor(activeOf(make(10)), [], 'normal'), 10); assert.equal(sectionsFor(activeOf(make(10)), [], 'normal').length, 1, 'ten seconds need one mood');
assert.equal(sectionsFor(activeOf(emptyProject('none', 1920, 1080, 30)), [], 'normal').length, 0);

// ---- under the voice
const words = [...say('One two three.', 2), ...say('Four five.', 3.2), ...say('Six.', 10)];
assert.deepEqual(speechSpans(words).map(([a, b]) => [+a.toFixed(2), +b.toFixed(2)]), [[1.92, 3.87], [9.92, 10.37]], 'short breaths don’t make it pump');

// ---- on the timeline
const file = { rel: 'media/music/score-1.wav', seconds: 41.2 }, p = make(40), q = run(p, scoreOps(p, activeOf(p), file, words));
const music = (x: Project) => activeOf(x).audioTracks.flatMap((t) => t.clips.map((k) => ({ track: t.id, k }))).filter(({ k }) => k.meta.audioType === 'music');
assert.equal(music(q).length, 1); assert.equal(music(q)[0].k.duration, 40, 'as long as the picture, not as the file'); assert.notEqual(music(q)[0].track, 'A1');
const level = music(q)[0].k.effects.find((e) => e.type === 'volume')!.params.level as { kf: { t: number; v: number }[] };
assert.ok(level.kf.some((k) => k.v < -20) && level.kf.some((k) => k.v > -15), 'down under speech, up in the gaps');
assert.equal(q.bins.find((b) => b.id === q.items.find((i) => i.path === file.rel)!.binId)?.name, 'Music');
const again = run(q, scoreOps(q, activeOf(q), { rel: 'media/music/score-2.wav', seconds: 41.2 }, words)); assert.equal(music(again).length, 1, 'a second run replaces the first'); assert.equal(pictureEnd(activeOf(again)), 40);
const own = run(q, [{ op: 'add_clip', track: 'A3', at: 0, duration: 5, itemId: 'rec', name: 'my song', audioType: 'music', why: 'mine' } as never]); assert.equal(music(run(own, scoreOps(own, activeOf(own), file, words))).length, 2, 'music of your own stays');
assert.ok(activeOf(q).audioTracks.flatMap((t) => t.clips).every((k) => k.meta.reason !== SCORE_REASON || k.meta.audioType === 'music'));

// ---- jobs: started, asked about, stopped
const events: unknown[] = [], jobs = new Jobs<number>('test', (e) => events.push(e));
const a = jobs.start('x', async ({ log, progress }) => { log('one'); progress(0.5); return 7; }), done = await jobs.wait(a.jobId); assert.deepEqual([done.state, done.report, done.log], ['done', 7, ['one']]);
const b = jobs.start('x', async ({ signal, log }) => { await new Promise((r) => setTimeout(r, 40)); if (signal.aborted) throw new Error('cancelled'); log('never'); return 1; });
assert.throws(() => jobs.start('x', async () => 1), /already running/); jobs.cancel({ jobId: b.jobId }); assert.equal((await jobs.wait(b.jobId)).state, 'cancelled');
const f = jobs.start('y', async () => { throw new Error('no sound'); }); assert.deepEqual([(await jobs.wait(f.jobId)).state, jobs.status({ jobId: f.jobId }).message], ['failed', 'no sound']);
assert.ok(events.length >= 5); assert.throws(() => jobs.status({ jobId: 'nope' }), /not known/);
console.log('Music for a timeline: all checks passed');
