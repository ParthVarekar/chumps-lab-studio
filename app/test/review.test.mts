// The review list: every edit is found, and taking any of them back leaves a timeline that is exactly right.
//   node ../node_modules/tsx/dist/cli.mjs test/review.test.mts     (from app/; the second part needs projects/_qa-auto2)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { activeSequence, allTracks, Project, type Clip, type Sequence } from '@cls/engine/src/seq/schema';
import { keep, outside, review, REVIEW_KINDS, type Review, type ReviewItem } from '../shared/review';
import { speedOps } from '../shared/pacing';
import { applySeqOps, seqDuration, type SeqOp } from '../shared/seqops';
import { placeWords, type TWord } from '../shared/transcript';

let checks = 0;
const ok = (v: unknown, why: string) => { assert.ok(v, why); checks++; }, eq = (a: unknown, b: unknown, why: string) => { assert.deepStrictEqual(a, b, why); checks++; };
const near = (a: number, b: number, by: number, why: string) => { assert.ok(Math.abs(a - b) <= by, `${why}: ${a} instead of ${b}`); checks++; };
const run = (p: Project, ops: unknown[], who: 'ai' | 'user' = 'ai') => { const r = applySeqOps(p, ops as SeqOp[], who), bad = r.notes.find((n) => !n.ok); assert.ok(!bad, bad?.message); return r.project; };
const clean = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const clip = (p: Project, id: string) => { for (const t of allTracks(activeSequence(p))) for (const c of t.clips) if (c.id === id) return { ...c, track: t.id }; return undefined; };
const track = (s: Sequence, id: string) => allTracks(s).find((t) => t.id === id)!;
const of = (r: Review, kind: string) => r.items.filter((i) => i.kind === kind);
const all = (r: Review) => new Set(r.items.map((i) => i.id)), but = (r: Review, ...ids: string[]) => new Set(r.items.filter((i) => !ids.includes(i.id)).map((i) => i.id));
/** What the recording shows at a moment, in seconds of the file. */
const shown = (s: Sequence, t: number, id = 'V1') => { const c = track(s, id).clips.find((x) => t >= x.start - 1e-4 && t < x.start + x.duration - 1e-4); return c ? c.srcIn + (t - c.start) * c.speed : null; };

// ------------------------------------------------------------------ a recording of a minute, a title, a locked music track
const item = (id: string, kind: string, more: object = {}) => ({ id, name: id, kind, duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: kind !== 'image', hasVideo: kind !== 'audio', path: `media/${id}`, ...more });
const still = { enter: { preset: 'cut', direction: 'center', durationFrames: 0 } };
const base = Project.parse({
	version: 2, name: 'Review', activeSequence: 's', items: [item('rec', 'video'), item('voice', 'audio'), item('song', 'audio', { duration: 200 }), item('whoosh', 'audio', { duration: 0.6 }), item('adj', 'adjustment', { duration: null, path: undefined })],
	sequences: [{
		id: 's', name: 'S', width: 1920, height: 1080, fps: 30,
		videoTracks: [
			{ id: 'V1', name: 'V1', kind: 'video', clips: [{ id: 'v', name: 'rec', start: 0, duration: 60, itemId: 'rec', linkId: 'L1', effects: [{ id: 'e1', type: 'opacity', params: { opacity: { kf: [{ t: 0, v: 0 }, { t: 1, v: 100 }, { t: 40, v: 100 }, { t: 41, v: 60 }] } } }] }] },
			{ id: 'V2', name: 'V2', kind: 'video', clips: [{ id: 'title', name: 'My title', start: 22, duration: 14, component: { component: 'Title', props: { text: 'Hello' }, box: { x: 10, y: 10, w: 40, h: 10 }, ...still } }, { id: 'late', name: 'Late', start: 50, duration: 4, component: { component: 'Title', props: { text: 'Late' }, box: { x: 10, y: 10, w: 40, h: 10 }, ...still } }] },
		],
		audioTracks: [
			{ id: 'A1', name: 'A1', kind: 'audio', clips: [{ id: 'a', name: 'voice', start: 0, duration: 60, itemId: 'voice', linkId: 'L1' }] },
			{ id: 'A2', name: 'A2', kind: 'audio', locked: true, clips: [{ id: 'm', name: 'song', start: 0, duration: 60, itemId: 'song', effects: [{ id: 'e1', type: 'volume', params: { level: 0 } }], meta: { origin: 'user', audioType: 'music' } }] },
		],
	}],
});
const words: TWord[] = [];
for (let i = 0; i < 28; i++) { const t = i * 2 + 0.3; if (t > 9.6 && t < 12.4) continue; words.push({ id: `w${i}`, text: i >= 10 && i <= 12 ? ['sorry', 'again', 'please'][i - 10] : `word${i}`, start: t, end: t + 0.5 } as TWord); }
const zoom = (at: number, duration: number) => ({ op: 'add_clip', track: 'V3', at, duration, itemId: 'adj', name: 'Camera', group: `auto-${at}`, effects: [{ type: 'motion', params: { scale: { kf: [{ t: 0, v: 100 }, { t: 0.5, v: 150 }, { t: duration - 0.5, v: 150 }, { t: duration, v: 100 }] } } }], why: 'Auto edit · zoom_hold · close to the text' });
// Back to front, as Auto Edit does it: 30-36 three times faster, a retake 20-26 and a pause 10-12 taken out.
let edited = run(base, speedOps(base, activeSequence(base), 30, 36, 3));
edited = run(edited, [{ op: 'extract', from: 20, to: 26 }, { op: 'extract', from: 10, to: 12 }]);
const cutLength = seqDuration({ ...activeSequence(edited), audioTracks: [track(activeSequence(edited), 'A1')] });
near(cutLength, 60 - 4 - 6 - 2, 0.05, 'the edit is twelve seconds shorter');
edited = run(edited, [
	{ op: 'add_track', kind: 'video' }, zoom(8, 5), zoom(30, 6),
	{ op: 'add_track', kind: 'video' }, { op: 'add_clip', track: 'V4', at: 13, duration: 2, name: 'Picture', component: { component: 'Title', props: { text: 'New *words*' }, box: { x: 20, y: 20, w: 40, h: 20 }, ...still }, why: 'Auto edit · statement · “new words”' },
	{ op: 'add_track', kind: 'audio' }, { op: 'add_clip', track: 'A3', at: 8, duration: 0.6, itemId: 'whoosh', name: 'zoom', audioType: 'sfx', why: 'Auto edit · sound' }, { op: 'add_clip', track: 'A3', at: 13.1, duration: 0.6, itemId: 'whoosh', name: 'land', audioType: 'sfx', why: 'Auto edit · sound' }, { op: 'add_clip', track: 'A3', at: 40, duration: 0.6, itemId: 'whoosh', name: 'alone', audioType: 'sfx' },
	{ op: 'add_track', kind: 'video' }, { op: 'add_clip', track: 'V5', at: 0.2, duration: 47, name: 'Captions', component: { component: 'Captions', props: { words: placeWords(words, activeSequence(edited), edited.items).map((w) => ({ text: w.text, start: w.start, end: w.end })), style: 'line' }, box: { x: 0, y: 0, w: 100, h: 100 }, ...still }, why: 'Auto edit · captions' },
	{ op: 'set_clip', id: 'late', props: { text: 'Later' }, alone: true }, { op: 'add_marker', at: 5, name: 'Look here' }, { op: 'set_sequence', look: 'launch' },
	{ op: 'set_transition', id: 'title', side: 'in', type: 'cross_dissolve', duration: 0.5 },
]);
const r = review(base, edited, words);
console.log(r.items.map((i) => `  ${i.at.toFixed(1).padStart(5)}  ${REVIEW_KINDS[i.kind].padEnd(16)} ${i.title} · ${i.detail}`).join('\n'));
eq(of(r, 'cut').map((i) => i.title), ['Pause taken out', 'Sentence taken out'], 'a pause and a sentence were taken out');
ok(/sorry again please/.test(of(r, 'cut')[1].detail), 'the sentence says what it was');
eq(of(r, 'speed').map((i) => i.detail), ['3×, 6.0 s become 2.0 s, without its sound'], 'one part plays faster');
eq([of(r, 'camera').length, of(r, 'text').length, of(r, 'captions').length, of(r, 'sound').length, of(r, 'transition').length, of(r, 'colour').length], [2, 1, 1, 1, 1, 1], 'what was put in is sorted');
eq(of(r, 'camera')[0].does.sounds!.length + of(r, 'text')[0].does.sounds!.length, 2, 'two sounds belong to what is seen, the third stands alone');
eq(of(r, 'change').map((i) => i.detail).sort(), ['Look here', '“Late” became “Later”'], 'a changed text and a marker');
eq(r.items.length, 12, 'nothing else is on the list');

// ------------------------------------------------------------------ everything, nothing, one at a time
eq(clean(keep(r, new Set()).project), clean(edited), 'nothing turned down: the edit as it was made');
eq(clean(keep(r, all(r)).project), clean(base), 'everything turned down: as before');
const marker = of(r, 'change').find((i) => i.title === 'Marker')!, almost = activeSequence(keep(r, but(r, marker.id), { words }).project), was = activeSequence(base);
eq(clean(almost.videoTracks), clean(was.videoTracks), 'all but the marker turned down: the picture tracks are the old ones to the last keyframe');
eq(clean(almost.audioTracks), clean(was.audioTracks), 'and so are the audio tracks');
eq([almost.look, almost.markers.length], [was.look, 1], 'the look is the old one and the marker stays');

const [pause, retake] = of(r, 'cut'), fast = of(r, 'speed')[0], S = (ids: string[]) => { const k = keep(r, new Set(ids), { words }); return { s: activeSequence(k.project), k }; };
for (const [i, length] of [[pause, 2], [retake, 6], [fast, 4]] as const) {
	const { s, k } = S([i.id]), rec = track(s, 'V1').clips, sound = track(s, 'A1').clips;
	near(rec.at(-1)!.start + rec.at(-1)!.duration, cutLength + length, 0.04, `${i.title} back: ${length} s longer`);
	ok(rec.every((c, n) => !n || Math.abs(rec[n - 1].start + rec[n - 1].duration - c.start) < 1e-3), 'the recording has no hole');
	eq(sound.map((c) => [c.start, c.duration, c.srcIn, c.speed]), rec.map((c) => [c.start, c.duration, c.srcIn, c.speed]), 'picture and sound stay together');
	eq(rec.length, 5 - (i === fast ? 2 : 1), 'the pieces are joined again');
	near(k.longer, length, 0.04, 'it says how much longer it got');
	for (const z of [...of(r, 'camera'), ...of(r, 'text')]) for (const id of z.does.added!) {
		const before = clip(edited, id)!, now = clip(k.project, id)!;
		near(shown(s, now.start)!, shown(activeSequence(edited), before.start)!, 0.05, `${z.title} begins at the same moment of the recording`);
	}
	eq(track(s, 'A2').clips, track(activeSequence(edited), 'A2').clips, 'the locked track does not move');
	// The words of the captions are where they are said, and those that came back are there.
	const captions = allTracks(s).flatMap((t) => t.clips).find((c) => c.component?.component === 'Captions')!.component!.props.words as { text: string; start: number }[], said = placeWords(words, s, k.project.items);
	eq(captions.map((w) => [w.text, +w.start.toFixed(2)]), said.map((w) => [w.text, +w.start.toFixed(2)]), 'captions follow the voice');
	if (i === retake) ok(captions.some((w) => w.text === 'sorry'), 'the sentence that is back has its captions');
}
{
	// The pause lies inside the first zoom: the camera stays for it, and goes out at its end.
	const { k } = S([pause.id]), z = clip(k.project, of(r, 'camera')[0].does.added![0])!, kf = (z.effects.find((e) => e.type === 'motion')!.params.scale as { kf: { t: number; v: number }[] }).kf;
	near(z.duration, 7, 0.04, 'the zoom holds on through the pause');
	near(kf.at(-1)!.t, 7, 0.04, 'and ends with its clip');
	near(kf[1].t, 0.5, 0.01, 'its way in is as quick as before');
	// The title of the creator was cut by the retake and by the faster part; it is whole again when both are back.
	const both = S([retake.id, fast.id]).k.project;
	eq(track(activeSequence(both), 'V2').clips.filter((c) => c.component?.props.text === 'Hello').length, 1, 'a title that had been cut is one clip again');
	near(clip(both, 'title')!.duration, 14, 0.05, 'and as long as it was');
}
{
	const z = of(r, 'camera')[0], { k, s } = S([z.id]);
	ok(!clip(k.project, z.does.added![0]) && !clip(k.project, z.does.sounds![0]), 'a zoom goes with its sound');
	eq(clean(track(s, 'V1')), clean(track(activeSequence(edited), 'V1')), 'the recording is untouched by that');
	const none = keep(r, new Set([...of(r, 'camera').map((i) => i.id)]));
	eq(allTracks(activeSequence(none.project)).map((t) => t.name), ['V1', 'V2', 'V3', 'V4', 'A1', 'A2', 'A3'], 'a track that only the zooms needed goes with them');
	const locked = keep(r, new Set(), { locked: new Set([z.id]) }).project;
	eq([clip(locked, z.does.added![0])!.meta.locked, clip(locked, of(r, 'camera')[1].does.added![0])!.meta.locked], [true, undefined], 'a locked edit is protected from the AI');
}

// ------------------------------------------------------------------ "keep the audio tracks", "only these clips"
{
	const out = outside(r, { keepAudio: true }), s = activeSequence(keep(r, out, { keepAudio: true, words }).project);
	eq(clean(s.audioTracks), clean(was.audioTracks), 'keep the audio tracks: they are exactly as before');
	ok(s.videoTracks.length > 2 && !out.has(of(r, 'camera')[0].id), 'and the pictures are still edited');
	const only = outside(r, { only: ['late'] }), inside = r.items.filter((i) => !only.has(i.id));
	eq(inside.map((i) => i.detail), ['“Late” became “Later”', 'alone'], 'only the selected clip: what was done to it, and what was put over it');
	const first = outside(r, { only: ['title'] });
	ok(!first.has(retake.id) && first.has(pause.id) && first.has(of(r, 'captions')[0].id), 'a clip in the middle: the retake in it counts, the pause before it and the captions of the whole video do not');
}

// ------------------------------------------------------------------ other ways to change a timeline
const one = (ops: unknown[], who: 'ai' | 'user' = 'ai') => { const after = run(base, ops, who); return { r: review(base, after, words), after }; };
{
	const moved = one([{ op: 'move', ids: ['late'], delta: -10 }]).r, removed = one([{ op: 'delete', ids: ['late'], ripple: false }]).r, lifted = one([{ op: 'lift', from: 5, to: 7, tracks: ['V1', 'A1'] }]).r, split = one([{ op: 'razor', at: 15, tracks: ['V1', 'A1'] }]).r, muted = one([{ op: 'set_track', id: 'A1', volume: -6 }]).r;
	eq(moved.items.map((i) => [i.kind, i.detail]), [['change', 'Another place on the timeline']], 'a moved clip');
	eq(removed.items.map((i) => [i.kind, i.title]), [['removed', 'Late']], 'a clip that is gone');
	eq(lifted.items.map((i) => [i.kind, i.title, i.at, i.end]), [['cut', 'Part taken out', 5, 7]], 'a hole');
	eq(split.items.map((i) => [i.kind, i.title, i.at]), [['cut', 'Cut in two', 15]], 'a plain cut');
	eq(muted.items.map((i) => [i.title, i.detail]), [['Track A1', 'Volume -6 dB']], 'a track that is quieter');
	for (const [name, x] of Object.entries({ moved, removed, lifted, split, muted })) {
		// With a marker beside it, so that it is not simply "everything".
		const q = review(base, run(x.after, [{ op: 'add_marker', at: 1, name: 'x' }]), words), back = keep(q, new Set(q.items.filter((i) => i.title !== 'Marker').map((i) => i.id)), { words }).project;
		const plain = (s: Sequence) => clean([s.videoTracks, s.audioTracks]).map((l) => l.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, linkId: undefined })) })));
		eq(plain(activeSequence(back)), plain(was), `taken back: ${name}`);
	}
	const louder = one([{ op: 'set_param', id: 'm', effect: 'volume', param: 'level', value: -9 }], 'user');
	eq(louder.r.items.map((i) => [i.title, i.detail, i.audio]), [['song', 'Volume', true]], 'a louder song');
	ok(review(base, run(base, [{ op: 'set_sequence', width: 1080, height: 1920 }])).whole, 'another shape is kept or undone as a whole');
}

// ------------------------------------------------------------------ a real Auto Edit
const FROM = 'D:/ChumpsLabStudio/projects/_qa-auto2';
if (existsSync(`${FROM}/studio.raw.json`)) {
	const { AutoOptions, makeEdit } = await import('../server/auto-jobs'), { footageActivity } = await import('../server/activity');
	const before = Project.parse(JSON.parse(readFileSync(`${FROM}/studio.raw.json`, 'utf8'))), voice = JSON.parse(readFileSync(`${FROM}/words.json`, 'utf8')).words as TWord[], activity = new Map(), sounds: Record<string, { itemId: string; duration: number }[]> = {};
	for (const i of before.items) if (i.kind === 'video' && i.path && !/film\//.test(i.path)) activity.set(i.path.replace(/\\/g, '/'), await footageActivity(FROM, i.path.replace(/\\/g, '/')).catch(() => ({ step: 0.25, moved: [] })));
	for (const i of before.items) { const m = /media\/film\/fx-([a-z]+)[-\d]/.exec(i.path ?? ''); if (m) (sounds[m[1]] ??= []).push({ itemId: i.id, duration: i.duration! }); }
	const made = await makeEdit({ dir: FROM, project: before, words: voice, activity, options: AutoOptions.parse({ dir: FROM, style: 'pro-product-demo', model: 'off' }), sounds }), t0 = performance.now(), a = review(before, made.project, voice), ms = performance.now() - t0;
	const count = (k: string) => of(a, k).length, old = activeSequence(before), now = activeSequence(made.project), rec = (s: Sequence) => allTracks(s).filter((t) => old.videoTracks.concat(old.audioTracks).some((x) => x.id === t.id)).map((t) => ({ id: t.id, clips: clean(t.clips) }));
	console.log(`\nA real Auto Edit: ${Object.keys(REVIEW_KINDS).map((k) => [count(k), k]).filter(([n]) => n).map(([n, k]) => `${n} ${k}`).join(', ')} (${ms.toFixed(0)} ms)`);
	const spans = a.items.filter((i) => i.does.span);
	if (process.argv.includes('-v')) console.log(a.items.map((i) => `  ${i.at.toFixed(1).padStart(5)}  ${REVIEW_KINDS[i.kind].padEnd(16)} ${i.title} · ${i.detail}${i.does.sounds?.length ? ` (+${i.does.sounds.length} sound)` : ''}`).join('\n'), JSON.stringify({ pauses: made.report.pauses, retakes: made.report.retakes, faster: made.report.faster }));
	eq(spans.filter((i) => i.kind === 'cut').length, made.report.pauses + made.report.retakes.length, 'as many cuts as the report says');
	eq(spans.filter((i) => i.kind === 'speed').length, made.report.faster, 'as many faster parts');
	eq(count('change'), 0, 'nothing is left over that has no name');
	const shots = a.items.filter((i) => ['camera', 'text', 'picture', 'callout'].includes(i.kind));
	ok(shots.length >= made.report.shots.length, `every shot is on the list (${shots.length} of ${made.report.shots.length})`);
	eq(count('sound'), 0, 'every sound belongs to a shot or a cut');
	eq(clean(keep(a, new Set()).project), clean(made.project), 'kept as a whole it is the edit');
	const cutsBack = keep(a, new Set(spans.map((i) => i.id)), { words: voice }), whole = activeSequence(cutsBack.project);
	const bare = (l: ReturnType<typeof rec>) => l.map((t) => ({ id: t.id, clips: t.clips.filter((c: Clip) => c.itemId && !['ai'].includes(c.meta.origin) || old.videoTracks.concat(old.audioTracks).some((x) => x.clips.some((y) => y.id === c.id))).map((c: Clip) => [c.id, c.start, +c.duration.toFixed(3), +c.srcIn.toFixed(3), c.speed]) }));
	eq(bare(rec(whole)), bare(rec(old)), 'all cuts taken back: the recording is one clip again, as it was');
	const named = (p: Project) => allTracks(activeSequence(p)).flatMap((t) => t.clips).filter((c) => made.report.shots.length && !c.itemId).map((c) => c.name).sort();
	eq(named(cutsBack.project), named(made.project), 'and every scene keeps its name');
	let worst = 0, slowest = 0;
	for (const i of a.items) {
		const t = performance.now(), k = keep(a, new Set([i.id]), { words: voice }), s = activeSequence(k.project);
		slowest = Math.max(slowest, performance.now() - t);
		Project.parse(k.project);
		for (const tr of allTracks(s)) tr.clips.forEach((c, n) => { const prev = tr.clips[n - 1]; assert.ok(!prev || prev.start + prev.duration <= c.start + 0.002, `${i.title} (${i.detail}) taken back: ${prev?.name} runs into ${c.name} on ${tr.name}`); });
		for (const x of shots) if (x !== i) { const id = x.does.added![0], c = clip(k.project, id)!, w = clip(made.project, id)!, m = shown(s, c.start), n = shown(now, w.start); if (m !== null && n !== null) worst = Math.max(worst, Math.abs(m - n)); }
	}
	checks += a.items.length;
	ok(worst < 0.08, `whichever edit is taken back, every other shot starts at the same moment of the recording (worst ${worst.toFixed(3)} s)`);
	ok(slowest < 400, `the list answers quickly (${slowest.toFixed(0)} ms at most)`);
	console.log(`every one of ${a.items.length} edits taken back alone: nothing overlaps, shots stay on their words (${worst.toFixed(3)} s at most), ${slowest.toFixed(0)} ms at most`);
	// Any mixture has to be valid, too.
	let seed = 7; const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
	for (let n = 0; n < 25; n++) {
		const no = new Set(a.items.filter(() => dice() < 0.4).map((i: ReviewItem) => i.id)), k = keep(a, no, { words: voice }), s = activeSequence(k.project);
		Project.parse(k.project);
		for (const tr of allTracks(s)) tr.clips.forEach((c, m) => { const prev = tr.clips[m - 1]; assert.ok(!prev || prev.start + prev.duration <= c.start + 0.002, `mixture ${n}: ${prev?.name} runs into ${c.name} on ${tr.name}`); });
		const v = track(s, 'V1').clips.filter((c) => c.itemId);
		assert.ok(v.every((c, m) => !m || Math.abs(v[m - 1].start + v[m - 1].duration - c.start) < 0.04), `mixture ${n}: the recording has a hole`);
	}
	checks += 25;
}
console.log(`\nreview.test: ${checks} checks passed`);
