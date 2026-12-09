// v2 (Premiere model) tests: migration of every real project + the editing rules of the command layer.
// Run from app/:  node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts [--qa-only]
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Edd } from '@cls/engine/src/edd/schema';
import { emptyProject, migrateEdd } from '@cls/engine/src/seq/migrate';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { Project, activeSequence, type Item } from '@cls/engine/src/seq/schema';
import { applySeqOps, clipsAt, editPoints, locate, seqDuration, type SeqOp } from '../shared/seqops';
import { probeFor } from '../server/studio';

let passed = 0;
const ok = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

// ------------------------------------------------------------------ migration of every project on disk
const ROOT = 'D:/ChumpsLabStudio/projects';
const qaOnly = process.argv.includes('--qa-only');
for (const name of readdirSync(ROOT).filter((name) => !qaOnly || name.startsWith('_qa-'))) {
	const file = path.join(ROOT, name, 'edd.json');
	if (!existsSync(file)) continue;
	ok(`migrate ${name}`, () => {
		const edd = Edd.parse(JSON.parse(readFileSync(file, 'utf8')));
		const p = migrateEdd(edd, name, probeFor(path.join(ROOT, name)));
		const s = activeSequence(p);
		const total = edd.beats[edd.beats.length - 1].end;
		assert.ok(Project.safeParse(p).success, 'valid project');
		const v1 = s.videoTracks[0].clips;
		if (edd.beats.some((b) => b.base.kind !== 'color' || b.meta.reason !== 'empty sequence')) assert.ok(Math.abs(seqDuration(s) - total) < 0.05 || seqDuration(s) <= total + 0.05, `duration ${seqDuration(s)} vs ${total}`);
		// footage covers exactly what the beats covered
		const covered = v1.reduce((a, c) => a + c.duration, 0);
		const want = edd.beats.filter((b) => !(b.base.kind === 'color' && b.meta.reason === 'empty sequence')).reduce((a, b) => a + b.end - b.start, 0);
		assert.ok(Math.abs(covered - want) < 0.01, `V1 covers ${covered} of ${want}`);
		// every v1 item is somewhere
		const layers = new Set(edd.beats.flatMap((b) => b.layers.filter((l) => !/^continues /.test(String(l.meta.reason ?? ''))).map((l) => l.id)));
		const clipIds = new Set(s.videoTracks.flatMap((t) => t.clips.map((c) => c.id)));
		for (const id of layers) assert.ok(clipIds.has(id), `layer ${id} missing`);
		const cams = edd.beats.reduce((a, b) => a + b.camera.length, 0);
		const zooms = s.videoTracks.flatMap((t) => t.clips).filter((c) => c.effects.some((e) => e.type === 'zoom')).length;
		assert.ok(zooms <= cams && zooms >= cams - 2, `${zooms} zooms for ${cams} camera moves`);
		assert.equal(s.audioTracks.flatMap((t) => t.clips).filter((c) => c.id.startsWith('sfx') || edd.audio.sfx.some((x) => x.id === c.id)).length, edd.audio.sfx.length, 'every sound effect');
		// no overlaps on any track
		for (const t of [...s.videoTracks, ...s.audioTracks]) for (let i = 1; i < t.clips.length; i++) assert.ok(t.clips[i].start >= t.clips[i - 1].start + t.clips[i - 1].duration - 1e-3, `overlap on ${t.name} at ${t.clips[i].start}`);
		// z order kept: a higher-z overlapping layer sits on a higher track
		const zOf = new Map(edd.beats.flatMap((b) => b.layers.map((l) => [l.id, { z: l.z, space: l.space }] as const)));
		const trackIdx = new Map(s.videoTracks.flatMap((t, i) => t.clips.map((c) => [c.id, i] as const)));
		const comps = s.videoTracks.flatMap((t) => t.clips).filter((c) => c.component);
		for (const a of comps) for (const b of comps) {
			const za = zOf.get(a.id), zb = zOf.get(b.id);
			if (!za || !zb || za.space !== zb.space || za.z >= zb.z) continue;
			if (a.start < b.start + b.duration - 1e-3 && b.start < a.start + a.duration - 1e-3) assert.ok(trackIdx.get(a.id)! < trackIdx.get(b.id)!, `${a.id} (z${za.z}) should be below ${b.id} (z${zb.z})`);
		}
	});
}

// ------------------------------------------------------------------ editing rules on a synthetic project
function base() {
	const p = emptyProject('t', 1920, 1080, 30);
	const vid: Item = { id: 'clipA', name: 'A.mp4', kind: 'video', binId: null, path: 'media/A.mp4', duration: 20, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 };
	const vid2: Item = { ...vid, id: 'clipB', name: 'B.mp4', path: 'media/B.mp4', duration: 8 };
	p.items.push(vid, vid2);
	return p;
}
const run = (p: Project, ...ops: SeqOp[]) => {
	const r = applySeqOps(p, ops);
	for (const n of r.notes) assert.ok(n.ok, `${(n.op as { op: string }).op}: ${n.message}`);
	return r;
};
const V = (p: Project, i = 0) => activeSequence(p).videoTracks[i].clips;
const A = (p: Project, i = 0) => activeSequence(p).audioTracks[i].clips;
const near = (a: number, b: number, m = '') => assert.ok(Math.abs(a - b) < 1e-3, `${m} ${a} ≠ ${b}`);

ok('place overwrite makes linked V+A', () => {
	const r = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 2, srcOut: 6 });
	const p = r.project;
	assert.equal(V(p).length, 1); assert.equal(A(p).length, 1);
	near(V(p)[0].duration, 4); near(V(p)[0].srcIn, 2);
	assert.ok(V(p)[0].linkId && V(p)[0].linkId === A(p)[0].linkId, 'linked');
});

ok('insert shifts the destination and sync-locked tracks, overwrite replaces', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 10 }).project;
	p = run(p, { op: 'place', itemId: 'clipB', at: 4, mode: 'insert', srcIn: 0, srcOut: 2 }).project;
	// A was split at 4 and its tail pushed to 6
	assert.equal(V(p).length, 3, 'A head, B, A tail');
	near(V(p)[1].start, 4); near(V(p)[2].start, 6); near(V(p)[2].srcIn, 4, 'tail continues from 4 s of source');
	near(A(p)[2].start, 6, 'linked audio shifted too');
	p = run(p, { op: 'place', itemId: 'clipB', at: 1, srcIn: 0, srcOut: 1 }).project;
	near(seqDuration(activeSequence(p)), 12, 'overwrite does not change length');
});

ok('locked track does not move on insert', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 10 }).project;
	p = run(p, { op: 'set_track', id: 'A1', locked: true }).project;
	p = run(p, { op: 'place', itemId: 'clipB', at: 2, mode: 'insert', srcIn: 0, srcOut: 2, audio: null }).project;
	near(A(p)[0].start, 0); near(A(p)[0].duration, 10, 'locked audio untouched');
});

ok('regular trim stops at neighbours and media; ripple trim shifts', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 4 }, { op: 'place', itemId: 'clipB', at: 4, srcIn: 1, srcOut: 3 }).project;
	const a = V(p)[0].id, b = V(p)[1].id;
	p = run(p, { op: 'trim', id: a, edge: 'out', delta: 3 }).project;
	near(V(p)[0].duration, 4, 'blocked by the next clip');
	p = run(p, { op: 'trim', id: b, edge: 'in', delta: -5 }).project;
	near(locate(activeSequence(p), b)!.clip.srcIn, 1, 'neighbour blocks before media head');
	p = run(p, { op: 'trim', id: a, edge: 'out', delta: -1, ripple: true }).project;
	near(V(p)[0].duration, 3); near(locate(activeSequence(p), b)!.clip.start, 3, 'B rippled left');
	p = run(p, { op: 'trim', id: b, edge: 'out', delta: 50 }).project;
	near(locate(activeSequence(p), b)!.clip.duration, 7, 'stops at the last frame of an 8 s file (from 1 s)');
});

ok('roll, slip, slide keep sequence length', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 2, srcOut: 6 }, { op: 'place', itemId: 'clipB', at: 4, srcIn: 2, srcOut: 4 }, { op: 'place', itemId: 'clipA', at: 6, srcIn: 10, srcOut: 12 }).project;
	const [a, b] = V(p).map((c) => c.id);
	const len = seqDuration(activeSequence(p));
	p = run(p, { op: 'roll', id: a, delta: 0.5 }).project;
	near(V(p)[0].duration, 4.5, 'roll A'); near(V(p)[1].start, 4.5, 'roll B start'); near(V(p)[1].srcIn, 2.5, 'roll B in');
	p = run(p, { op: 'slip', id: b, delta: -1 }).project;
	near(locate(activeSequence(p), b)!.clip.srcIn, 1.5, 'slip');
	p = run(p, { op: 'slide', id: b, delta: -0.5 }).project;
	near(locate(activeSequence(p), b)!.clip.start, 4, 'slide B'); near(V(p)[0].duration, 4, 'slide prev'); near(V(p)[2].start, 5.5, 'slide next');
	near(seqDuration(activeSequence(p)), len, 'length unchanged');
});

ok('razor cuts linked parts; ripple delete closes the gap on synced tracks', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 10 }).project;
	p = run(p, { op: 'razor', at: 4 }).project;
	assert.equal(V(p).length, 2); assert.equal(A(p).length, 2);
	assert.ok(V(p)[1].linkId === A(p)[1].linkId && V(p)[1].linkId !== V(p)[0].linkId, 'right halves linked to each other');
	p = run(p, { op: 'delete', ids: [V(p)[0].id], ripple: true }).project;
	assert.equal(V(p).length, 1); near(V(p)[0].start, 0); near(A(p)[0].start, 0, 'audio half went with it');
});

ok('lift leaves a gap, extract closes it', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 10 }).project;
	const l = run(p, { op: 'lift', from: 2, to: 5 }).project;
	near(seqDuration(activeSequence(l)), 10); assert.equal(V(l).length, 2);
	p = run(p, { op: 'extract', from: 2, to: 5 }).project;
	near(seqDuration(activeSequence(p)), 7); near(V(p)[1].start, 2); near(V(p)[1].srcIn, 5);
});

ok('rate stretch changes speed, keeps source frames', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 4 }).project;
	p = run(p, { op: 'rate_stretch', id: V(p)[0].id, edge: 'out', delta: 4, alone: true }).project;
	near(V(p)[0].duration, 8); near(V(p)[0].speed, 0.5);
});

ok('effects and keyframes', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 4 }).project;
	const id = V(p)[0].id;
	p = run(p, { op: 'add_effect', ids: [id], type: 'gaussian_blur' }, { op: 'animate', id, effect: 'opacity', param: 'opacity', on: true, at: 0 }, { op: 'set_param', id, effect: 'opacity', param: 'opacity', value: 0, at: 2 }).project;
	const c = V(p)[0];
	assert.equal(c.effects.length, 3);
	const op = c.effects.find((e) => e.type === 'opacity')!;
	near(valueAt(op.params.opacity, 1, 100), 50, 'halfway');
	p = run(p, { op: 'keyframe', id, effect: 'opacity', param: 'opacity', action: 'interp', t: 0, interp: 'hold' }).project;
	near(valueAt(V(p)[0].effects.find((e) => e.type === 'opacity')!.params.opacity, 1, 100), 100, 'hold');
	const bad = applySeqOps(p, [{ op: 'remove_effect', id, effect: 'motion' }]);
	assert.equal(bad.notes[0].ok, false, 'fixed effects cannot be removed');
	p = run(p, { op: 'set_transition', id, side: 'in', type: 'cross_dissolve', duration: 1 }).project;
	assert.equal(V(p)[0].tIn?.type, 'cross_dissolve');
});

ok('nest replaces clips with a nested sequence', () => {
	let p = run(base(), { op: 'place', itemId: 'clipA', at: 1, srcIn: 0, srcOut: 3, audio: null }, { op: 'place', itemId: 'clipB', at: 4, srcIn: 0, srcOut: 2, audio: null }).project;
	p = run(p, { op: 'nest', ids: V(p).map((c) => c.id) }).project;
	assert.equal(p.sequences.length, 2); assert.equal(V(p).length, 1); near(V(p)[0].start, 1); near(V(p)[0].duration, 5);
	assert.ok(p.items.some((i) => i.kind === 'sequence'));
});

ok('queries', () => {
	const p = run(base(), { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 3 }, { op: 'place', itemId: 'clipB', at: 3, srcIn: 0, srcOut: 2 }).project;
	const s = activeSequence(p);
	assert.deepEqual(editPoints(s, ['V1']), [0, 3, 5]);
	assert.equal(clipsAt(s, 3.5, ['V1'])[0].clip.itemId, 'clipB');
});

ok('set_item relinks offline media path and metadata in one op', () => {
	const p = run(base(), { op: 'set_item', id: 'clipA', path: 'media/A_new.mp4', duration: 25, width: 3840, height: 2160, fps: 60 }).project;
	const it = p.items.find((i) => i.id === 'clipA')!;
	assert.equal(it.path, 'media/A_new.mp4');
	assert.equal(it.duration, 25);
	assert.equal(it.width, 3840);
	assert.equal(it.fps, 60);
});

ok('captions ripple with insert, ripple delete, and extract edits', () => {
	let p = run(base(),
		{ op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 10 },
		{ op: 'set_captions', segments: [{ start: 1, end: 3, text: 'First' }, { start: 5, end: 8, text: 'Second' }] },
	).project;
	// Insert 2s at t=4: 'Second' shifts 5..8 -> 7..10
	p = run(p, { op: 'place', itemId: 'clipB', at: 4, mode: 'insert', srcIn: 0, srcOut: 2 }).project;
	let segs = activeSequence(p).captionTracks[0].segments;
	near(segs[0].start, 1); near(segs[1].start, 7); near(segs[1].end, 10);
	// Ripple delete the 2s inserted clip at t=4..6: 'Second' returns to 5..8
	p = run(p, { op: 'delete', ids: [V(p)[1].id], ripple: true }).project;
	segs = activeSequence(p).captionTracks[0].segments;
	near(segs[1].start, 5); near(segs[1].end, 8);
	// Extract [2, 4): trims 'First' to 1..2 and shifts 'Second' 5..8 -> 3..6
	p = run(p, { op: 'extract', from: 2, to: 4 }).project;
	segs = activeSequence(p).captionTracks[0].segments;
	near(segs[0].start, 1); near(segs[0].end, 2); near(segs[1].start, 3); near(segs[1].end, 6);
});

ok('a track id wins over a renumbered track name in the same batch', () => {
	// Inserting a track renames the default names by position, so the old V3 becomes *named* "V4" and sits below the
	// track whose *id* is V4. An op for V4 later in the batch must reach that track, not overwrite the old V3's clip.
	let p = run(base(), { op: 'add_track', kind: 'video', count: 4 }).project;
	p = run(p, { op: 'place', itemId: 'clipB', at: 0, video: 'V3', audio: null }).project;
	const before = activeSequence(p).videoTracks.find((t) => t.id === 'V3')!.clips.map((c) => ({ ...c }));
	p = run(p, { op: 'add_track', kind: 'video', index: 1 }, { op: 'place', itemId: 'clipA', at: 0, srcIn: 0, srcOut: 4, video: 'V4', audio: null }).project;
	const tracks = activeSequence(p).videoTracks;
	assert.equal(tracks.find((t) => t.id === 'V3')!.name, 'V4', 'the insert renamed the old V3');
	assert.deepEqual(tracks.find((t) => t.id === 'V3')!.clips, before, 'the clip on the renamed track is untouched');
	assert.equal(tracks.find((t) => t.id === 'V4')!.clips[0]?.itemId, 'clipA', 'the op reached the track whose id is V4');
});

console.log(`${passed} checks passed${process.exitCode ? ', some FAILED' : ''}`);
