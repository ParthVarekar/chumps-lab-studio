// What becomes of a recording: the files are put in order, the notes about the pointer become a way over the picture, and that
// becomes a pointer, zooms and keys on the timeline. With a real recording and an invented hand.
//   node ../node_modules/tsx/dist/cli.mjs test/record.test.mts [--keep]     (from app/)
import './../scripts/lib/own-temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { keysToShow, pointerAt, pointerTrack, zoomsFromClicks, PointerTrack, zoomsFromKeys } from '@cls/engine/src/seq/pointer';
import { Project } from '@cls/engine/src/seq/schema';
import { probeFile } from '../server/media';
import { cancelRecording, finishRecording, leftRecordings, resumeLeft, startRecording, writeRecording, voiceOf } from '../server/record';
import { atRate, SoundClock } from '../src/pro/record/soundclock';
import { clickZooms, companions, keepInFront, KEY_REASON, ownClickZooms, recordingOps } from '../shared/recording';
import { componentContent } from '../src/pro/quick';
import { applySeqOps } from '../shared/seqops';

let n = 0; const ok = (name: string) => { n++; console.log(`  ok  ${name}`); };
const DIR = 'D:/ChumpsLabStudio/projects/_qa-record2', SOURCE = 'D:/ChumpsLabStudio/projects/_qa-auto2/media/footage.mp4', T0 = 1_800_000_000;

// ---- the way of the pointer
const notes: string[] = [JSON.stringify(['at', T0 - 1, 0, 0, 1920, 1080])], note = (...x: unknown[]) => notes.push(JSON.stringify(x));
/** Moves in `secs` from where it is to x/y, gently, as a hand does. */
let px = 300, py = 900; const move = (t: number, secs: number, x: number, y: number, shape = 'arrow') => { const [ax, ay] = [px, py]; for (let i = 1; i <= secs * 60; i++) { const p = i / (secs * 60), e = p * p * (3 - 2 * p); note('m', T0 + t + i / 60, Math.round(ax + (x - ax) * e + Math.sin(p * 9) * 6), Math.round(ay + (y - ay) * e), shape); } px = x; py = y; };
const click = (t: number, b = 1) => { note('d', T0 + t, b); note('u', T0 + t + 0.11, b); };
note('m', T0 - 0.5, px, py, 'arrow');
move(1, 0.8, 700, 420); click(2.2); move(2.6, 0.4, 780, 500, 'hand'); click(3.4); move(5, 1, 1500, 850, 'text'); click(6.3); note('k', T0 + 7, 'Ctrl+C'); note('k', T0 + 7.4, 'Alt+Tab'); note('k', T0 + 8.2, 'Ctrl+Shift+P');
note('m', T0 + 11, 100, 100, 'arrow'); click(11.05); // (during the pause: this is nobody's business)
move(13, 1, 400, 300); click(14.4); click(14.6);
const track = pointerTrack(`${notes.join('\n')}\n["m",18000`, { began: T0, pauses: [[T0 + 10, T0 + 12]], width: 1920, height: 1080 });
assert.equal(track.path[0][0], 0); assert.ok(track.path.length < 160, `${track.path.length} points`); ok(`the way of 17 seconds takes ${track.path.length} points`);
assert.deepEqual(track.clicks.map((c) => +c[0].toFixed(2)), [2.2, 3.4, 6.3, 12.4, 12.6]); assert.ok(Math.abs(track.clicks[0][1] - 700 / 1920) < 0.002); ok('clicks are where and when they were, and the pause is taken out');
for (const t of [1.4, 2.8, 5.5, 11.6]) { const a = pointerAt(track, t)!, raw = notes.map((l) => JSON.parse(l) as [string, number, number, number]).filter((l) => l[0] === 'm' && (l[1] - T0 < 10 ? l[1] - T0 : l[1] - T0 - 2) <= t + 0.001).at(-1)!; assert.ok(Math.hypot(a.x * 1920 - raw[2], a.y * 1080 - raw[3]) < 20, `at ${t}: ${a.x * 1920}/${a.y * 1080} instead of ${raw[2]}/${raw[3]}`); } ok('the short way is the same way');
const c0 = pointerAt(track, 2.2, 0.2)!; assert.ok(Math.hypot(c0.x * 1920 - 700, c0.y * 1080 - 420) < 3); ok('a smooth pointer is still exactly on what it clicks');
const zooms = zoomsFromClicks(track, 15); assert.deepEqual(zooms.map((z) => z.clicks), [2, 1, 2]); assert.ok(zooms.every((z) => z.view[0] >= 0 && z.view[0] + z.view[2] <= 1.0001 && z.view[1] >= 0 && z.view[1] + z.view[3] <= 1.0001)); assert.ok(zooms[0].from < 2.2 && zooms[0].to > 3.5); ok('clicks near each other are one zoom, and the camera stays in the picture');
assert.deepEqual(keysToShow(track).map((k) => k.keys), [['Ctrl', 'C'], ['Ctrl', 'Shift', 'P']]); assert.deepEqual(keysToShow({ v: 1, path: [], clicks: [], keys: [[1, 'Ctrl++']] })[0].keys, ['Ctrl', '+']); ok('shortcuts are shown, changing windows is not');

// ---- the files
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
const piece = `${DIR}/piece.mp4`, cam = `${DIR}/cam.mp4`, ff = (...a: string[]) => { const r = spawnSync(ffmpegPath(), ['-v', 'error', '-y', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
ff('-ss', '20', '-t', '15', '-i', SOURCE, '-f', 'lavfi', '-t', '15', '-i', 'sine=300', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', piece);
ff('-f', 'lavfi', '-t', '15', '-i', 'testsrc2=s=1280x720:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', cam);
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-record2' }));
const r = await startRecording({ dir: DIR, target: '', pointer: false }, DIR), body = (f: string) => createReadStream(f, { highWaterMark: 200_000 }) as unknown as IncomingMessage;
await Promise.all([writeRecording(r.id, 'screen', body(piece)), writeRecording(r.id, 'camera', body(cam))]);
await assert.rejects(async () => writeRecording(r.id, '../x', body(cam))); await assert.rejects(async () => writeRecording('nobody', 'screen', body(cam))); ok('only its own files are written, and only while it runs');
const done = await finishRecording({ id: r.id, name: 'My: first / recording?', began: T0, files: ['screen', 'camera'], width: 1920, height: 1080 });
assert.deepEqual(done.files.map((f) => f.path), ['media/My first recording.mp4', 'media/My first recording (camera).mp4']); assert.ok(!existsSync(`${DIR}/cache/recording-${r.id}`)); ok('names that Windows forbids are made good, and nothing is left behind');
const info = await probeFile(`${DIR}/${done.files[0].path}`, 'video'); assert.ok(Math.abs((info.duration ?? 0) - 15) < 0.3); ok('the recording is whole');
// ---- cut off by a power cut
const lost = await startRecording({ dir: DIR, target: '', pointer: false }, DIR); await writeRecording(lost.id, 'screen', body(piece));
assert.equal(leftRecordings(DIR).length, 0); // (it still runs)
const half = `${DIR}/cache/recording-lost1`; mkdirSync(half, { recursive: true }); writeFileSync(`${half}/screen.mp4`, readFileSync(piece).subarray(0, 700_000)); writeFileSync(`${half}/about.json`, JSON.stringify({ started: T0 }));
assert.deepEqual(leftRecordings(DIR).map((l) => l.id), ['lost1']); resumeLeft(DIR, 'lost1');
const saved = await finishRecording({ id: 'lost1', name: 'Saved', began: T0, files: ['screen'], width: 1920, height: 1080 }), part = await probeFile(`${DIR}/${saved.files[0].path}`, 'video'); assert.ok((part.duration ?? 0) > 3); ok(`a recording that was cut off is saved up to there (${part.duration?.toFixed(1)} of 15 s)`);
await cancelRecording(lost.id); assert.equal(leftRecordings(DIR).length, 0); ok('one that is thrown away is gone');

// ---- the timeline
const p = Project.parse(emptyProject('_qa-record2', 1920, 1080, 30)), item = (id: string, f: (typeof done.files)[number], w: number, h: number, sound: boolean) => ({ op: 'add_item', item: { id, name: f.name, kind: 'video', path: f.path, duration: 15, width: w, height: h, fps: 30, hasAudio: sound, hasVideo: true, binId: null, ...(sound ? { pointer: 'media/My first recording.pointer.json' } : {}) } });
writeFileSync(`${DIR}/media/My first recording.pointer.json`, JSON.stringify(track satisfies PointerTrack));
let q = applySeqOps(p, [item('i1', done.files[0], 1920, 1080, true), item('i2', done.files[1], 1280, 720, false)] as never).project;
const ops = recordingOps(q, q.activeSequence, { screen: 'i1', camera: 'i2', track, skip: [0.5, 1], zoom: { by: 'clicks', seconds: 3, amount: 1.8 }, pointer: true, keys: true, fit: true, fps: 30 }), after = applySeqOps(q, ops, 'ai'); assert.ok(after.notes.every((x) => x.ok), after.notes.find((x) => !x.ok)?.message); q = after.project;
const seq = q.sequences[0], all = seq.videoTracks.flatMap((t, i) => t.clips.map((c) => ({ i, c }))), screen = all.find((x) => x.c.itemId === 'i1')!, camera = all.find((x) => x.c.itemId === 'i2')!, zoom = all.filter((x) => x.c.effects.some((e) => e.type === 'zoom')), keys = all.filter((x) => x.c.component?.component === 'KeyCaps');
assert.equal(screen.c.srcIn, 0.5); assert.ok(Math.abs(screen.c.duration - 13.5) < 0.05); assert.ok(screen.c.effects.some((e) => e.type === 'pointer')); ok('beginning and end are left out, and the pointer belongs to the clip');
assert.equal(zoom.length, 3); assert.ok(zoom.every((z) => z.i > screen.i && z.i < camera.i)); assert.equal(keys.length, 2); assert.ok(keys.every((k) => k.i > camera.i)); assert.ok(Math.abs(keys[0].c.start - 6.5) < 0.05); ok('zooms lie between the screen and the camera, shortcuts on top at their moment');
{
	// When a piece of sound was heard. In the desktop app the first piece counts since the microphone was opened, the others since now (measured: 5.57 s, then 0.01, 0.02 …): this left out every voice.
	const c = new SoundClock(), at = (stamp: number, now: number) => Math.round(c.heard(stamp, 0.01, now) * 1000) / 1000;
	assert.equal(at(5.569, 100.012), 100.002); const later = Array.from({ length: 50 }, (_, i) => at(i * 0.01, 100.022 + i * 0.01 + (i % 7 === 3 ? 0.03 : 0))); assert.ok(later.every((v, i) => Math.abs(v - (100.012 + i * 0.01)) < 0.0011), later.join(' '));
	// It was held up for a second and comes all at once: it keeps its place. And a sound card that runs slow by a thousandth is followed.
	assert.deepEqual([at(0.5, 101.6), at(0.51, 101.6), at(1.6, 101.622)], [100.512, 100.522, 101.612]);
	const slow = new SoundClock(); let off = 0; for (let i = 0; i < 6000; i++) { const real = i * 0.01; off = Math.abs(slow.heard(real * 0.999, 0.01, real + 0.02) - (real + 0.01)); } assert.ok(off < 0.011, String(off)); ok('every piece of sound finds its moment, whatever it counts from');
	// A headset that is plugged in meanwhile brings another rate: 16,000 becomes 48,000, two channels, the same tone.
	const tone = (rate: number, frames: number) => Float32Array.from({ length: frames * 2 }, (_, i) => Math.sin((2 * Math.PI * (i < frames ? 440 : 220) * (i % frames)) / rate)), up = atRate(tone(16000, 160), 2, 16000, 48000), want = tone(48000, 480);
	assert.equal(up.frames, 480); assert.ok(up.data.every((v, i) => i % 480 > 476 || Math.abs(v - want[i]) < 0.005)); ok('sound of another rate keeps its pitch');
}
{
	// The shortcut: noted with the place of the pointer, a pause left out, each zoom as long as asked or up to the next press.
	const lines = [['at', T0, 0, 0, 1920, 1080], ['m', T0 + 0.5, 960, 540, 'arrow'], ['z', T0 + 2], ['m', T0 + 3, 1900, 1070, 'arrow'], ['z', T0 + 4], ['z', T0 + 6], ['z', T0 + 9]].map((l) => JSON.stringify(l)).join('\n'), t = pointerTrack(lines, { began: T0, pauses: [[T0 + 5, T0 + 7]], width: 1920, height: 1080, by: 'keys' });
	assert.deepEqual(t.zooms, [[2, 0.5, 0.5], [4, 0.9896, 0.9907], [7, 0.9896, 0.9907]]); assert.equal(t.by, 'keys'); PointerTrack.parse(t);
	assert.deepEqual(zoomsFromKeys(t, 15, { seconds: 3, amount: 2 }).map((z) => [z.from, z.to, ...z.view]), [[2, 4, 0.25, 0.25, 0.5, 0.5], [4, 7, 0.5, 0.5, 0.5, 0.5], [7, 10, 0.5, 0.5, 0.5, 0.5]]);
	assert.deepEqual(zoomsFromKeys(t, 15, { seconds: 0, amount: 2 }).map((z) => [z.from, z.to]), [[2, 4], [7, 15]], 'in, out, and in to the end'); assert.deepEqual(zoomsFromKeys({ ...t, zooms: [[2, 0.5, 0.5], [5, 1.6, 0.5], [8, -0.4, 0.5], [9, 0.2, 0.2], [11, 0.3, 0.3]] }, 15, { seconds: 0, amount: 2 }).map((z) => [z.from, z.to]), [[2, 5], [9, 11]], 'out also beside the picture, in only inside'); assert.deepEqual(zoomsFromKeys({ ...t, zooms: undefined }, 15, { seconds: 3, amount: 2 }), []);
	const o = recordingOps(applySeqOps(p, [item('i1', done.files[0], 1920, 1080, true)] as never).project, p.activeSequence, { screen: 'i1', track: t, skip: [0, 0], zoom: { by: 'keys', seconds: 3, amount: 2 }, pointer: false, keys: false, gain: 14.5, fit: true, fps: 30 }), made = o.filter((x) => x.op === 'add_clip') as unknown as { at: number; duration: number; name: string; why: string }[];
	assert.deepEqual(made.map((m) => [Math.round(m.at), Math.round(m.duration), m.name, m.why]), [[2, 2, 'Zoom · shortcut', KEY_REASON], [4, 3, 'Zoom · shortcut', KEY_REASON], [7, 3, 'Zoom · shortcut', KEY_REASON]]); assert.ok(!o.some((x) => x.op === 'add_effect'), 'no pointer is drawn over one that is in the picture'); assert.ok(o.some((x) => x.op === 'set_param' && x.param === 'gain' && x.value === 14.5)); ok('the shortcut zooms to the pointer, for as long as asked');
	const whole = applySeqOps(applySeqOps(p, [item('i1', done.files[0], 1920, 1080, true)] as never).project, o).project, tracks = new Map([['i1', t]]); assert.deepEqual(ownClickZooms(whole, whole.sequences[0], tracks), []); assert.equal(clickZooms(whole, whole.activeSequence, tracks).made.length, 0); ok('Auto Edit leaves these zooms alone and makes none of the clicks');
}
{
	// A voice as a laptop delivers it, one that is loud enough, and silence.
	const sound = async (source: string) => { const f = `${DIR}/cache/voice.wav`; spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', '8', '-i', source, f]); return (await voiceOf(f))!; }, voice = (level: string) => sound(`sine=220,volume='if(lt(mod(t,1.9),1.3),1,0.05)':eval=frame,volume=${level}`), low = await voice('-24dB'), good = await voice('0dB'), none = await voice('-90dB'), hum = await sound('anoisesrc=c=pink:a=0.02:d=8');
	assert.ok(low.gain > 15 && !low.silent, JSON.stringify(low)); assert.ok(good.gain < low.gain - 10, JSON.stringify(good)); assert.deepEqual([none.silent, none.gain], [true, 0]); assert.ok(hum.silent && hum.gain === 0 && hum.loudness > -55, JSON.stringify(hum)); ok(`a quiet voice is made louder (${low.loudness} LUFS: ${low.gain} dB), silence and a humming room are not`);
}
{
	// Auto Edit and a recording: what belongs to it, zooms where nothing else happens, and the face in front.
	const id = q.activeSequence, own = companions(seq); assert.deepEqual([...own].sort(), [camera.c.id, ...keys.map((k) => k.c.id)].sort()); assert.equal(ownClickZooms(q, seq, new Map([['i1', track]])).length, 3);
	const moved = applySeqOps(q, [{ op: 'set_param', id: zoom[0].c.id, effect: 'zoom', param: 'to', value: [0.1, 0.1, 0.5, 0.5] }] as never).project; assert.equal(ownClickZooms(moved, moved.sequences[0], new Map([['i1', track]])).length, 2, 'one that somebody changed is theirs'); ok('what belongs to a recording is known, and what somebody changed');
	const bare = applySeqOps(q, [{ op: 'delete', ids: zoom.map((z) => z.c.id), ripple: false, alone: true }] as never).project, again = clickZooms(bare, id, new Map([['i1', track]])); assert.equal(again.made.length, 3); assert.ok(again.made.every((m, k) => Math.abs(m.at - zoom[k].c.start) < 0.05));
	const scene = (type: string, at: number, len: number) => ({ op: 'add_clip', track: 'V9', at, duration: len, name: type, component: { ...componentContent('ChapterCard', { title: 'x' }, { x: 0, y: 0, w: 100, h: 100 }, 'screen'), component: type, props: { text: 'Now' } } }), more = applySeqOps(bare, [{ op: 'add_track', kind: 'video', count: 4 }] as never).project, withScene = applySeqOps(more, [{ ...scene('FilmStatement', zoom[0].c.start - 0.2, 3), track: more.sequences[0].videoTracks.at(-1)!.id }] as never);
	assert.ok(withScene.notes.every((n) => n.ok), withScene.notes[0]?.message); const less = clickZooms(withScene.project, id, new Map([['i1', track]])); assert.equal(less.made.length, 2, 'not where a scene is'); ok('zooms go to the clicks where nothing else happens');
	const late = clickZooms(withScene.project, id, new Map([['i1', track]])).project, rowOf = (p: typeof late, has: (c: (typeof all)[number]['c']) => boolean) => p.sequences[0].videoTracks.map((t, i) => (t.clips.some(has) ? i : -1)).filter((i) => i >= 0), front = keepInFront(late, id), face = rowOf(front, (c) => c.itemId === 'i2');
	assert.equal(face.length, 1); assert.ok(rowOf(front, (c) => c.effects.some((e) => e.type === 'zoom')).every((i) => i < face[0])); assert.ok(rowOf(front, (c) => c.component?.component === 'KeyCaps').every((i) => i > face[0])); assert.ok(rowOf(front, (c) => c.component?.component === 'FilmStatement').every((i) => i > face[0]));
	assert.equal(front.sequences[0].videoTracks[face[0]].name, 'Camera'); assert.equal(front.sequences[0].videoTracks.flatMap((t) => t.clips).length, late.sequences[0].videoTracks.flatMap((t) => t.clips).length, 'nothing is lost'); assert.deepEqual(keepInFront(front, id), front, 'once is enough'); ok('the face stays in front of zooms and makes way for type');
}
const links = new Set([screen, camera].map((x) => x.c.linkId)); assert.ok(links.size === 1 && ![...links].includes(undefined as never) && seq.audioTracks.flatMap((t) => t.clips).every((c) => links.has(c.linkId))); ok('screen, camera and sound belong together');
writeFileSync(`${DIR}/studio.json`, JSON.stringify(q));
if (!process.argv.includes('--keep')) rmSync(DIR, { recursive: true, force: true });
console.log(`record: ${n} checks passed`);
process.exit(0);
