/** Other shapes of video: default sizes, where a picture lies in the frame, the frame that follows what happens, and a vertical copy of an edit. */
import assert from 'node:assert/strict';
import { boardFor, safeOf, WIDE } from '@cls/engine/src/film/kit';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import type { Project } from '@cls/engine/src/seq/schema';
import { activeOf, run } from '../server/auto-build';
import { boxPlace } from '../shared/film';
import { closeOn, fillFrame, follow, reshaped } from '../shared/reframe';
import { makeScene, placeScene, refreshOps, sceneTile } from '../shared/scenes';
import type { SeqOp } from '../shared/seqops';
import { boxIn, captionBox, onPicture, pictureBox, pictureIn, seenOf, sizeIn } from '../shared/shape';

const wide = { width: 1920, height: 1080 }, tall = { width: 1080, height: 1920 }, square = { width: 1080, height: 1080 };
// ---- sizes: nothing changes in landscape; elsewhere a graphic keeps its weight and stays inside
for (const s of [{ w: 84, h: 22 }, { w: 7, h: 12.4 }, { w: 100, h: 100 }]) assert.equal(sizeIn(wide, s), s, 'landscape is as written');
assert.deepEqual(sizeIn(tall, { w: 100, h: 100 }), { w: 100, h: 100 }, 'a full frame stays full');
{ const b = sizeIn(tall, { w: 7, h: 12.4 }); assert.ok(Math.abs((b.w * 1080) / (b.h * 1920) - (7 * 1920) / (12.4 * 1080)) < 0.03, 'a badge stays round'); assert.ok(b.w * 10.8 > 7 * 19.2, 'and is larger on a phone'); }
for (const f of [tall, square]) for (const b of [{ x: 8, y: 38, w: 84, h: 22 }, { x: 54, y: 78, w: 40, h: 13 }, { x: 85, y: 8, w: 9, h: 16 }, { x: 5, y: 74, w: 42, h: 14 }]) { const r = boxIn(f, b); assert.ok(r.x >= 3.9 && r.x + r.w <= 96.1 && r.y >= 3.9 && r.y + r.h <= (f === tall ? 80.1 : 96.1), `inside the safe part: ${JSON.stringify(r)}`); }
assert.ok(captionBox(tall, { x: 5, y: 66, w: 90, h: 26 }).y + captionBox(tall, { x: 5, y: 66, w: 90, h: 26 }).h <= 78, 'captions above the buttons of the app');
{ const pic = pictureBox(tall), cap = captionBox(tall, { x: 5, y: 66, w: 90, h: 26 }); assert.ok(pic.y + pic.h <= cap.y + 1, 'a picture on a word stands above the captions'); assert.deepEqual(Object.values(pictureBox(wide)).map((v) => Math.round(v * 10)), [337, 180, 326, 580], 'and as before in landscape'); }
assert.deepEqual([boardFor(1920, 1080), boardFor(3840, 2160), boardFor(1080, 1920), boardFor(1080, 1350)], [WIDE, WIDE, { W: 1080, H: 1920 }, { W: 1080, H: 1350 }]); assert.ok(safeOf(boardFor(1080, 1920)).h > 1200);

// ---- the window that follows: still while nothing changes, early, few moves
const cols = (list: [number, number, number][]) => (from: number, to: number) => list.filter(([a, b]) => a < to && b > from).map(([, , c]) => c);
assert.deepEqual(follow({ seconds: 20, view: 0.32, busy: () => [] }), [{ t: 0, x: 0.5 }], 'nothing moves: it stands in the middle');
{ const p = follow({ seconds: 20, view: 0.32, busy: cols([[0, 8, 3], [12, 20, 12]]) }); assert.equal(p.length, 2, `one move: ${JSON.stringify(p)}`); assert.ok(Math.abs(p[0].x - 3.5 / 16) < 0.12 && Math.abs(p[1].x - 12.5 / 16) < 0.12 && p[1].t > 7.4 && p[1].t <= 12, 'to where it goes on, before it starts there'); }
assert.equal(follow({ seconds: 20, view: 0.32, busy: cols([[0, 20, 4], [9, 9.4, 14]]) }).length, 1, 'a short flicker elsewhere is not chased');
{ const p = follow({ seconds: 10, view: 0.32, busy: () => [], points: [{ at: 4, end: 7, x0: 0.7, x1: 0.85 }] }); assert.ok(p.some((s) => s.t <= 4 && s.x - 0.16 <= 0.7 && s.x + 0.16 >= 0.85), 'what is pointed at is in the frame'); }
{ const lines = Array.from({ length: 12 }, () => ({ at: 0, end: 10, x0: 0.3, x1: 0.8 })), p = follow({ seconds: 10, view: 0.32, busy: cols([[2, 4, 8]]), lines }); assert.ok(p.every((s) => s.x - 0.16 <= 0.305), `lines are read from their start: ${JSON.stringify(p)}`); }
assert.equal(closeOn({ x: 10, y: 10, w: 90, h: 20 }), null); assert.ok(closeOn({ x: 40, y: 40, w: 20, h: 10 })!.w === 46);

// ---- a recording in a vertical frame
const base = () => { const p = emptyProject('t', 1920, 1080, 30) as Project; p.items = [{ id: 'rec', name: 'rec.mp4', kind: 'video', path: 'media/rec.mp4', duration: 60, width: 1920, height: 1080, hasAudio: true, hasVideo: true, binId: null }, { id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null }] as never; return run(p, [{ op: 'place', itemId: 'rec', at: 0, srcIn: 0, srcOut: 40, video: 'V1', audio: 'A1' } as never]); };
const activity = { step: 0.25, moved: Array(240).fill(1), where: Array.from({ length: 240 }, (_, i) => (i < 80 ? [3 * 16 + 3] : [3 * 16 + 12])) }, know = () => activity;
{
	const p = run(base(), [{ op: 'set_sequence', ...tall } as SeqOp]), clip = activeOf(p).videoTracks[0].clips[0]; assert.equal(seenOf(p, activeOf(p), clip, 1), null, 'with bars all of it is seen');
	const q = structuredClone(p), seq = activeOf(q), moves = fillFrame(q, seq, { know }), c = seq.videoTracks[0].clips[0]; assert.equal(moves, 1);
	for (const t of [1, 10, 19, 21, 30, 39]) { const r = pictureIn(q, seq, c, t)!; assert.ok(r.x <= 0.1 && r.x + r.w >= 99.9 && r.y <= 0.1 && r.y + r.h >= 99.9, 'the frame is always filled'); }
	const at = (t: number) => (seenOf(q, seq, c, t)!.x + seenOf(q, seq, c, t)!.w / 2); assert.ok(Math.abs(at(2) - 3.5 / 16) < 0.12 && Math.abs(at(38) - 12.5 / 16) < 0.12); assert.equal((valueAt(c.effects.find((e) => e.type === 'motion')!.params.position, 5, [0, 0]) as number[])[1], 960);
	const drawn = onPicture(q, seq, c, 2, { x: 25, y: 40, w: 50, h: 10 }); assert.ok(drawn.w > 0.14 && drawn.w < 0.17 && Math.abs(drawn.y - 0.4) < 0.01, 'a box on the frame is found on the recording');
	const s = placeScene(q, seq, sceneTile('sc-frame')!, { time: 2, words: [], trackFor: () => ({ ops: [], track: 'V3' }) }), scene = run(q, s.ops), made = activeOf(scene).videoTracks[2].clips[0].component!.props as { board: object; slabs: { r: { w: number; h: number }; crop: { w: number } }[] };
	assert.deepEqual(made.board, { W: 1080, H: 1920 }); assert.ok(made.slabs[0].crop.w < 0.34 && made.slabs[0].r.h > made.slabs[0].r.w * 1.5, 'the window shows what the frame shows');
	assert.ok(refreshOps(scene, { ...activeOf(scene), ...wide }, []).length, 'a scene for another shape is laid out again');
}
// ---- a vertical copy of an edit
{
	let p = base(); const lay = makeScene(p, activeOf(p), { start: 20, duration: 4 }, { scene: { type: 'window', media: 'rec', enter: 'cut', look: [{ on: 0.3, at: boxPlace({ x: 0.6, y: 0.3, w: 0.2, h: 0.1 }) }] } as never, ground: 'mango', accent: 'mango' }, []);
	const comp = (component: string, props: object, box: object, space: string, at: number) => ({ op: 'add_clip', track: 'V2', at, duration: 3, name: component, component: { component, props, box: { rotation: 0, ...box }, space, enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } }) as unknown as SeqOp;
	p = run(p, [comp('Highlight', {}, { x: 20, y: 40, w: 12, h: 6 }, 'stage', 5), comp('Title', { text: 'Hello' }, { x: 8, y: 38, w: 84, h: 22 }, 'screen', 10), comp(lay.component, lay.props, { x: 0, y: 0, w: 100, h: 100 }, 'screen', 20),
		{ op: 'add_clip', track: 'V3', at: 14, duration: 4, itemId: 'adj', name: 'Zoom', effects: [{ type: 'zoom', params: { to: [0.1, 0.2, 0.5, 0.5] } }] } as never, { op: 'set_captions', segments: [{ start: 1, end: 3, text: 'hello there' }] } as SeqOp]);
	const before = JSON.stringify(activeOf(p)), id = activeOf(p).id, r = reshaped(p, id, tall, 'Vertical', { know }), seq = r.project.sequences.find((s) => s.id === r.id)!;
	assert.equal(JSON.stringify(r.project.sequences.find((s) => s.id === id)), before, 'the landscape version is untouched'); assert.equal(r.project.activeSequence, r.id); assert.ok(r.project.items.some((i) => i.sequenceId === r.id));
	const ids = r.project.sequences.flatMap((s) => [...s.videoTracks, ...s.audioTracks].flatMap((t) => t.clips.map((c) => c.id))); assert.equal(new Set(ids).size, ids.length, 'every clip has its own id');
	const by = (name: string) => seq.videoTracks.flatMap((t) => t.clips).find((c) => c.component?.component === name)!, mark = by('Highlight').component!.box, on = onPicture(r.project, seq, seq.videoTracks[0].clips[0], 6, mark);
	assert.ok(Math.abs(on.x - 0.2) < 0.01 && Math.abs(on.w - 0.12) < 0.01 && Math.abs(on.y - 0.4) < 0.01 && mark.x > 0 && mark.x + mark.w < 100, 'a mark is on the same thing, and in view');
	assert.ok(by('Title').component!.box.w > 84); const win = by('FilmWindow').component!.props as { board: object; slabs: { crop: { x: number; w: number } }[] }; assert.deepEqual(win.board, { W: 1080, H: 1920 }); assert.ok(win.slabs[0].crop.x < 0.6 && win.slabs[0].crop.x + win.slabs[0].crop.w > 0.79, 'the window shows what the scene points at');
	assert.ok(!seq.videoTracks.flatMap((t) => t.clips).some((c) => c.itemId === 'adj'), 'a zoom to half of the picture is no zoom in a frame that shows a third'); assert.equal(seq.captionTracks[0].style.offset, 22);
}
console.log('Reframing: all checks passed');
