// Do we hear what a person hears? Beats of made-up songs, two recordings of the same talk, and voices with known faults.
//   node ../node_modules/tsx/dist/cli.mjs test/sound-tools.test.mts     (from app/)
import assert from 'node:assert/strict';
import { chaptersOf } from '@cls/engine/src/seq/chapters';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { beatMarks, beatOps, cutsToBeats, fillerOps, fillersIn, matchOps, voiceOps, voiceWords } from '../shared/sound-help';
import { BEAT_RATE, beatsOf, MATCH_RATE, matchSounds, VOICE_RATE, voiceNeeds } from '../server/sound-tools';

let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, noise = () => rnd() * 2 - 1;

// ---- beats
function song(bpm: number, seconds: number, start: number, o: { swing?: boolean; quietKick?: boolean } = {}): { x: Float32Array; beats: number[] } {
	const x = new Float32Array(seconds * BEAT_RATE), beat = 60 / bpm, beats: number[] = [];
	const hit = (t: number, len: number, f: (s: number) => number) => { const a = Math.round(t * BEAT_RATE); for (let i = 0; i < len * BEAT_RATE && a + i < x.length; i++) x[a + i] += f(i / BEAT_RATE); };
	for (let k = 0; start + k * beat < seconds - 0.2; k++) {
		const t = start + k * beat, one = k % 4 === 0; beats.push(t);
		hit(t, 0.25, (s) => (o.quietKick ? 0.25 : one ? 0.8 : 0.55) * Math.exp(-s * 18) * Math.sin(2 * Math.PI * (52 + 60 * Math.exp(-s * 40)) * s));
		if (k % 2) hit(t, 0.15, (s) => 0.35 * Math.exp(-s * 25) * noise());
		hit(t + beat * (o.swing ? 0.66 : 0.5), 0.05, (s) => 0.16 * Math.exp(-s * 90) * noise());
		if (one) hit(t, beat * 4, (s) => 0.07 * (Math.sin(2 * Math.PI * 220 * s) + Math.sin(2 * Math.PI * 277 * s) + Math.sin(2 * Math.PI * 330 * s)) * Math.min(1, s * 20));
	}
	for (let i = 0; i < x.length; i++) x[i] += 0.004 * noise();
	return { x, beats };
}
for (const [bpm, start, o] of [[124, 0.37, {}], [92, 1.8, { swing: true }], [140, 0.05, {}], [75, 0.9, {}], [110, 2.5, { quietKick: true }]] as const) {
	const s = song(bpm, 45, start, o), t = Date.now(), b = beatsOf(s.x)!; assert.ok(b, `${bpm}: no beat found`);
	const off = b.beats.map((v) => Math.min(...s.beats.map((w) => Math.abs(w - v)))).sort((p, q) => p - q), typical = off[Math.floor(off.length / 2)] * 1000, late = off[Math.floor(off.length * 0.95)] * 1000, side = b.beats.reduce((a, v) => { const w = s.beats.reduce((p, q) => (Math.abs(q - v) < Math.abs(p - v) ? q : p)); return a + v - w; }, 0) / b.beats.length, bar = s.beats.findIndex((w) => Math.abs(w - b.beats[b.first]) < 0.06) % 4;
	console.log(`${bpm} bpm${' swing' in o ? '' : ''}  heard ${b.bpm}, ${b.beats.length} of ${s.beats.length} beats, off by ${typical.toFixed(1)} ms (95 %: ${late.toFixed(1)}), ${(side * 1000).toFixed(1)} ms to one side, bar begins on ${bar + 1}, sure ${b.sure.toFixed(2)}, ${Date.now() - t} ms`);
	if (process.argv.includes('--look')) continue;
	assert.ok(Math.abs(b.bpm - bpm) < 0.6, `${bpm}: ${b.bpm}`); assert.ok(typical < 12 && late < 25, `${bpm}: ${typical} ${late}`); assert.ok(b.beats.length > s.beats.length * 0.85); if (!('quietKick' in o)) assert.equal(bar, 0, `${bpm}: the one`);
}
assert.equal(beatsOf(Float32Array.from({ length: BEAT_RATE * 20 }, () => 0.1 * noise())), null, 'noise has no beat'); assert.equal(beatsOf(new Float32Array(BEAT_RATE * 20)), null, 'nor has silence'); assert.equal(beatsOf(new Float32Array(100)), null);

// ---- two recordings
/** Syllables: short bursts of a buzzing voice and of hiss, with pauses. */
function talk(seconds: number, rate: number): Float32Array {
	const x = new Float32Array(seconds * rate); let t = 0.3;
	while (t < seconds - 0.5) { const len = 0.08 + rnd() * 0.22, f = 95 + rnd() * 60, loud = 0.15 + rnd() * 0.5, s = rnd() < 0.25, a = Math.round(t * rate), n = Math.round(len * rate); for (let i = 0; i < n && a + i < x.length; i++) { const w = Math.sin((Math.PI * i) / n) ** 0.6, q = i / rate; let v = 0; if (s) v = noise() * 0.5; else for (let h = 1; h < 12; h++) v += Math.sin(2 * Math.PI * f * h * q + h) / h ** 1.1; x[a + i] += loud * w * v * 0.4; } t += len + (rnd() < 0.15 ? 0.3 + rnd() * 0.9 : 0.02 + rnd() * 0.06); }
	return x;
}
{
	const whole = talk(150, MATCH_RATE), good = whole.subarray(0, 120 * MATCH_RATE);
	/** The camera across the room: it began later (or earlier), sounds dull and has a fan beside it. */
	const camera = (from: number, seconds: number, dirt: number) => { const n = seconds * MATCH_RATE, out = new Float32Array(n), a = Math.floor(from * MATCH_RATE), f = from * MATCH_RATE - a; let dull = 0; for (let i = 0; i < n; i++) { const j = a + i, v = j >= 0 && j + 1 < whole.length ? whole[j] * (1 - f) + whole[j + 1] * f : 0, echo = j > 600 && j - 600 < whole.length ? whole[j - 600] * 0.25 : 0; dull += 0.45 * (v + echo - dull); out[i] = dull * 0.25 + dirt * noise(); } return out; };
	for (const [from, seconds, dirt] of [[3.2173, 80, 0.004], [-7.5, 100, 0.01], [55.031, 60, 0.02], [0, 30, 0]] as const) {
		const t = Date.now(), m = matchSounds(good, camera(from, seconds, dirt))!; console.log(`camera from ${from} s: ${m.offset.toFixed(4)} s, off by ${(Math.abs(m.offset - from) * 1000).toFixed(2)} ms, sure ${m.sure.toFixed(2)}, ${Date.now() - t} ms`);
		assert.ok(m.sure >= 1, `${from}: not sure (${m.sure})`); assert.ok(Math.abs(m.offset - from) < 0.002, `${from}: ${m.offset}`);
	}
	const m = matchSounds(good, talk(60, MATCH_RATE))!; console.log(`another talk: sure ${m.sure.toFixed(2)}`); assert.ok(m.sure < 1, 'two different talks are not the same moment'); assert.equal(matchSounds(new Float32Array(100), good), null);
}

// ---- voices
{
	const clean = talk(40, VOICE_RATE), make = (add: (t: number) => number) => clean.map((v, i) => v + add(i / VOICE_RATE)), look = (name: string, x: Float32Array) => { const v = voiceNeeds(x)!; console.log(`${name.padEnd(8)} ${JSON.stringify(v)}`); return v; };
	const a = look('clean', make(() => 0.00004 * noise())), b = look('noisy', make(() => 0.012 * noise())), c = look('hum', make((t) => 0.004 * Math.sin(2 * Math.PI * 50 * t) + 0.003 * Math.sin(2 * Math.PI * 100 * t) + 0.002 * Math.sin(2 * Math.PI * 150 * t) + 0.0004 * noise())), d = look('hum 60', make((t) => 0.004 * Math.sin(2 * Math.PI * 60 * t) + 0.003 * Math.sin(2 * Math.PI * 120 * t) + 0.002 * Math.sin(2 * Math.PI * 180 * t) + 0.0004 * noise()));
	assert.ok(a.above > 50 && !a.hum && !a.rumble, 'clean stays clean'); assert.ok(b.above < 32 && !b.hum, 'noise is heard'); assert.equal(c.hum, 50); assert.equal(d.hum, 60);
	assert.ok(look('rumble', make((t) => 0.05 * Math.sin(2 * Math.PI * 31 * t + Math.sin(t * 2)) + 0.0004 * noise())).rumble, 'rumble'); assert.equal(voiceNeeds(new Float32Array(VOICE_RATE * 5)), null, 'silence needs nothing');
}
// ---- what follows from it on the timeline
const run = (p: Project, ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'); assert.deepEqual(r.notes.filter((n) => !n.ok).map((n) => n.message), []); return ownCopy(r.project); }, r3 = (v: number) => Math.round(v * 1000) / 1000;
let p = emptyProject('s', 1280, 720, 30); for (const id of ['screen', 'camera', 'song']) p.items.push({ id, name: id, kind: id === 'song' ? 'audio' : 'video', binId: null, path: `media/${id}.mp4`, duration: 100, width: 1280, height: 720, fps: 30, hasAudio: true, hasVideo: id !== 'song', inPoint: null, outPoint: null, markers: [], created: 0 } as never);
{
	const q = run(p, [{ op: 'place', itemId: 'screen', at: 2, srcIn: 5, srcOut: 65 }, { op: 'place', itemId: 'camera', at: 40, srcIn: 0, srcOut: 50, video: 'V2', audio: 'A2' }] as SeqOp[]), s = q.sequences[0], clip = (t: number) => s.videoTracks[t].clips[0];
	for (const [offset, long] of [[3.2173, 100], [-1.4, 100], [-9.71, 100], [10, 100], [3.35, 50]]) {
		const own = long < 100 ? ownCopy(q) : q; own.items.find((i) => i.id === 'camera')!.duration = long; // (the last one is used to its very end)
		const d = run(own, matchOps(s, clip(0), clip(1), offset, long)).sequences[0], v = d.videoTracks[1].clips[0], a = d.audioTracks[1].clips[0];
		// The second 7 of the camera has to be heard where it lies on the screen recording.
		const at = v.start + (7.0 + Math.max(0, -offset) - v.srcIn), want = 2 + offset + 7.0 + Math.max(0, -offset); assert.ok(Math.abs(at - want) < 0.0011, `${offset}: ${at} instead of ${want}`); assert.ok(Math.abs(v.start * 30 - Math.round(v.start * 30)) < 0.05, 'on a whole frame'); assert.deepEqual([r3(a.start), r3(a.srcIn)], [r3(v.start), r3(v.srcIn)], 'picture and sound together');
	}
}
{
	const q = run(p, [{ op: 'place', itemId: 'screen', at: 0, srcIn: 10, srcOut: 14.2 }, { op: 'place', itemId: 'camera', at: 4.2, srcIn: 10, srcOut: 14.7 }, { op: 'place', itemId: 'screen', at: 8.9, srcIn: 30, srcOut: 40 }, { op: 'place', itemId: 'song', at: 0, srcIn: 20, srcOut: 40, audio: 'A3' }] as SeqOp[]), song = q.sequences[0].audioTracks[2].clips[0];
	const m = run(q, beatOps(q.sequences[0], song, Array.from({ length: 60 }, (_, i) => 19.5 + i * 0.5), 1)), marks = beatMarks(m.sequences[0]); assert.deepEqual([marks.length, marks[0].at, marks[0].color, marks[1].color, marks[4].color], [40, 0, 'orange', 'cyan', 'orange'], 'only where the song is');
	assert.equal(beatMarks(run(m, beatOps(m.sequences[0], song, [20, 21, 22], 0)).sequences[0]).length, 3, 'marked anew, not twice');
	const { ops, cuts } = cutsToBeats(m.sequences[0]), d = run(m, ops).sequences[0]; assert.equal(cuts, 2); assert.deepEqual(d.videoTracks[0].clips.map((c) => r3(c.start)), [0, 4, 9]); assert.equal(r3(d.videoTracks[0].clips[2].start + d.videoTracks[0].clips[2].duration), 18.9, 'the end stays'); assert.equal(cutsToBeats(d).ops.length, 0, 'nothing left to do'); assert.deepEqual(chaptersOf(d), [], 'beats are no chapters');
}
{
	const say = (text: string) => { let t = 1; return text.split(' ').map((w) => { const gap = w.startsWith('_') ? 1.2 : 0.12, start = t + gap; t = start + 0.25; return { text: w.replace('_', ''), start: r3(start), end: r3(t) }; }); }, texts = (s: string, k?: string) => fillersIn(say(s)).filter((f) => !k || f.kind === k).map((f) => f.text);
	assert.deepEqual(texts('So um, this is uh the the loop. Um uh we we count'), ['um,', 'uh', 'the', 'Um uh', 'we']); assert.deepEqual(texts('It is very very good that that works. No no no. The umbrella, her, hummus and human'), []);
	assert.deepEqual(texts('You know, it is basically a kind of loop, I mean it is sort of slow', 'phrase'), ['You know,', 'basically', 'I mean', 'sort of']);
	const words = say('this is um the loop'), [f] = fillersIn(words); assert.ok(f.start > words[1].end && f.start < words[2].start && f.end < words[3].start && f.end > words[2].end); assert.ok(Math.abs(words[3].start - words[1].end - (f.end - f.start) - 0.13) < 0.002, 'a breath stays');
	const cut = fillerOps(fillersIn(say('um so uh the the loop'))); assert.ok(cut.every((o, i) => !i || (o as { from: number }).from < (cut[i - 1] as { from: number }).from), 'the last one first');
}
{
	const q = run(p, [{ op: 'place', itemId: 'screen', at: 0, srcIn: 0, srcOut: 20 }] as SeqOp[]), c = q.sequences[0].audioTracks[0].clips, n = { above: 30, hum: 50 as const, rumble: false, sharp: false, uneven: true, level: -20 };
	const once = run(q, voiceOps(c, n)), twice = run(once, voiceOps(once.sequences[0].audioTracks[0].clips, { ...n, hum: 0 as const })), fx = (x: Project) => x.sequences[0].audioTracks[0].clips[0].effects.map((e) => e.type).filter((t) => !['volume', 'panner'].includes(t)); assert.deepEqual(fx(once), ['highpass', 'dehum', 'denoise', 'compressor']); assert.equal(fx(twice).filter((t) => t === 'denoise').length, 1, 'set anew, not twice');
	for (const e of once.sequences[0].audioTracks[0].clips[0].effects) for (const [k, v] of Object.entries(e.params)) { const d = EFFECT_BY_TYPE[e.type].params.find((x) => x.key === k)!; assert.ok(d, `${e.type}: ${k}`); if (typeof v === 'number') assert.ok(v >= d.min! && v <= d.max!); if (d.options) assert.ok(d.options.includes(String(v))); }
	assert.match(voiceWords(n), /noise behind the voice \(30 dB below it\)\. Set: no mains hum, less noise, more even/); assert.match(voiceWords({ ...n, above: 60, hum: 0, uneven: false }), /clean .* almost nothing/);
}
console.log('Sound tools: all checks passed');
