// OpenTimelineIO export (server/otio.ts): a synthetic timeline that hits every mapping rule, checked against the
// OTIO JSON schemas' required fields and timing rules, then the real showcase edit.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/otio.test.mts
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { loadStudio } from '../server/studio';
import { exportOtio, toOtio } from '../server/otio';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log(`ok  ${name}`); };
const FPS = 30;

// ------------------------------------------------------------------ OTIO schema checks
const REQUIRED: Record<string, string[]> = {
	'Timeline.1': ['name', 'global_start_time', 'tracks', 'metadata'],
	'Stack.1': ['name', 'children', 'effects', 'markers', 'metadata', 'source_range'],
	'Track.1': ['name', 'kind', 'children', 'effects', 'markers', 'metadata', 'source_range'],
	'Clip.1': ['name', 'source_range', 'media_reference', 'effects', 'markers', 'metadata'],
	'Gap.1': ['name', 'source_range', 'effects', 'markers', 'metadata'],
	'Transition.1': ['name', 'transition_type', 'in_offset', 'out_offset', 'metadata'],
	'ExternalReference.1': ['name', 'target_url', 'available_range', 'metadata'],
	'GeneratorReference.1': ['name', 'generator_kind', 'parameters', 'available_range', 'metadata'],
	'LinearTimeWarp.1': ['name', 'effect_name', 'time_scalar', 'metadata'],
	'Marker.1': ['name', 'marked_range', 'color', 'metadata'],
	'TimeRange.1': ['start_time', 'duration'],
	'RationalTime.1': ['rate', 'value'],
};
const MARKER_COLORS = new Set(['PINK', 'RED', 'ORANGE', 'YELLOW', 'GREEN', 'CYAN', 'BLUE', 'PURPLE', 'MAGENTA', 'BLACK', 'WHITE']);
function validate(o: unknown, where = 'root'): void {
	if (Array.isArray(o)) { o.forEach((x, i) => validate(x, `${where}[${i}]`)); return; }
	if (!o || typeof o !== 'object') return;
	const j = o as J;
	if (typeof j.OTIO_SCHEMA === 'string') {
		const req = REQUIRED[j.OTIO_SCHEMA];
		assert.ok(req, `${where}: unexpected schema ${j.OTIO_SCHEMA}`);
		for (const k of req) assert.ok(k in j, `${where} (${j.OTIO_SCHEMA}) is missing "${k}"`);
		if (j.OTIO_SCHEMA === 'RationalTime.1') { assert.ok(j.rate > 0 && Number.isFinite(j.value), `${where}: bad RationalTime`); assert.ok(j.value >= -1e-9, `${where}: negative time`); }
		if (j.OTIO_SCHEMA === 'Track.1') assert.ok(j.kind === 'Video' || j.kind === 'Audio', `${where}: kind ${j.kind}`);
		if (j.OTIO_SCHEMA === 'Marker.1') assert.ok(MARKER_COLORS.has(j.color), `${where}: marker colour ${j.color}`);
		if (j.OTIO_SCHEMA === 'ExternalReference.1') assert.match(j.target_url, /^file:\/\/\//, `${where}: target_url`);
	}
	for (const [k, v] of Object.entries(j)) if (k !== 'metadata') validate(v, `${where}.${k}`);
}
const sec = (t: J) => t.value / t.rate;
const durOf = (item: J) => sec(item.source_range.duration);
/** OTIO timing rules for one track: no transition at an edge or next to another, offsets fit their neighbours. Returns its length. */
function trackLength(track: J): number {
	const ch: J[] = track.children;
	let len = 0;
	ch.forEach((c, i) => {
		if (c.OTIO_SCHEMA === 'Transition.1') {
			assert.ok(i > 0 && i < ch.length - 1, `${track.name}: transition at the edge of the track`);
			const prev = ch[i - 1], next = ch[i + 1];
			assert.notEqual(prev.OTIO_SCHEMA, 'Transition.1'); assert.notEqual(next.OTIO_SCHEMA, 'Transition.1');
			assert.ok(sec(c.in_offset) <= durOf(prev) + 1e-6 && sec(c.out_offset) <= durOf(next) + 1e-6, `${track.name}: transition offsets exceed their neighbours`);
		} else len += durOf(c);
	});
	return len;
}

// ------------------------------------------------------------------ a synthetic edit
function synthetic(): Project {
	const p = emptyProject('otio', 1920, 1080, FPS);
	p.items.push(
		{ id: 'foot', name: 'footage.mp4', kind: 'video', binId: null, path: 'media/footage.mp4', duration: 120, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 },
		{ id: 'narr', name: 'narration.m4a', kind: 'audio', binId: null, path: 'media/narration.m4a', duration: 60, width: null, height: null, fps: null, hasAudio: true, hasVideo: false, inPoint: null, outPoint: null, markers: [], created: 0 },
	);
	const ops: SeqOp[] = [
		{ op: 'place', itemId: 'foot', at: 0, srcIn: 10, srcOut: 14, audio: null, mode: 'overwrite' },
		{ op: 'place', itemId: 'foot', at: 5, srcIn: 40, srcOut: 43, audio: null, mode: 'overwrite' },
		{ op: 'place', itemId: 'foot', at: 8, srcIn: 70, srcOut: 72, audio: null, mode: 'overwrite' },
		{ op: 'place', itemId: 'narr', at: 0, srcIn: 0, srcOut: 11, video: null, audio: 'A1', mode: 'overwrite' },
		{ op: 'add_marker', at: 6, name: 'Chapter 2', color: 'red', comment: 'the twist' },
		{ op: 'add_clip', track: 'V2', at: 1, duration: 2, mode: 'overwrite', component: { component: 'Title', props: { text: 'BIG POINT' }, box: { x: 10, y: 40, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 8 } } },
	];
	const r = applySeqOps(p, ops);
	const bad = r.notes.filter((x) => !x.ok);
	assert.deepEqual(bad.map((x) => x.message), []);
	const q = ownCopy(r.project);
	const s = activeSequence(q);
	const v1 = s.videoTracks[0].clips.sort((a, b) => a.start - b.start);
	assert.equal(v1.length, 3);
	v1[1].speed = 2; v1[1].duration = 3; // 2x: 6 s of source over 3 s
	v1[2].tIn = { type: 'cross_dissolve', duration: 1, align: 'center', params: {} };
	v1[2].tOut = { type: 'dip_to_black', duration: 0.5, align: 'end', params: {} };
	// a zoom adjustment layer on V3, a disabled clip on a hidden V4
	q.items.push({ id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null, duration: null, width: null, height: null, fps: null, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 });
	while (s.videoTracks.length < 4) s.videoTracks.push({ ...s.videoTracks[0], id: `V${s.videoTracks.length + 1}`, name: `V${s.videoTracks.length + 1}`, clips: [] });
	s.videoTracks[2].clips.push({ ...v1[0], id: 'z1', name: 'Zoom', itemId: 'adj', start: 2, duration: 2, srcIn: 0, speed: 1, effects: [{ id: 'e0', type: 'zoom', enabled: true, params: { to: [0.2, 0.3, 0.4, 0.3], inFrames: 6, outFrames: 10 } }] });
	s.videoTracks[3].hidden = true;
	s.videoTracks[3].clips.push({ ...v1[0], id: 'off1', name: 'muted take', start: 0, duration: 2, enabled: false });
	s.captionTracks.push({ id: 'cap', name: 'Subtitle', enabled: true, segments: [{ id: 's1', start: 0.5, end: 2, text: 'Hello there' }, { id: 's2', start: 2.2, end: 4, text: 'Second line' }], style: {} as never });
	return q;
}

const p = synthetic();
const { otio, manifest } = toOtio(p, { projectDir: 'D:/ChumpsLabStudio/projects/otio-test' });
const tracks: J[] = (otio.tracks as J).children;
const v1 = tracks.find((t) => t.name === 'V1')!;

check('every object carries its schema\'s required fields; JSON round-trips', () => {
	validate(otio);
	assert.deepEqual(JSON.parse(JSON.stringify(otio)), otio);
});

check('V1: clip, gap, clip, dissolve, clip, fade, gap (in that order)', () => {
	assert.deepEqual(v1.children.map((c: J) => c.OTIO_SCHEMA), ['Clip.1', 'Gap.1', 'Clip.1', 'Transition.1', 'Clip.1', 'Transition.1', 'Gap.1']);
});

check('source ranges: in-points and record durations in sequence frames', () => {
	const [a, gap, b, , c] = v1.children;
	assert.equal(a.source_range.start_time.value, 10 * FPS); assert.equal(a.source_range.duration.value, 4 * FPS);
	assert.equal(gap.source_range.duration.value, 1 * FPS);
	assert.equal(b.source_range.start_time.value, 40 * FPS); assert.equal(b.source_range.duration.value, 3 * FPS);
	assert.equal(c.source_range.start_time.value, 70 * FPS); assert.equal(c.source_range.duration.value, 2 * FPS);
});

check('speed becomes a LinearTimeWarp; normal clips have none', () => {
	const [a, , b] = v1.children;
	assert.equal(a.effects.length, 0);
	assert.equal(b.effects[0].OTIO_SCHEMA, 'LinearTimeWarp.1'); assert.equal(b.effects[0].time_scalar, 2);
});

check('transitions: centred dissolve splits around the cut; fade to black ends at the cut', () => {
	const dis = v1.children[3], fade = v1.children[5];
	assert.equal(dis.transition_type, 'SMPTE_Dissolve'); assert.equal(dis.in_offset.value, 15); assert.equal(dis.out_offset.value, 15);
	assert.equal(fade.transition_type, 'Custom_Transition'); assert.equal(fade.name, 'dip_to_black'); assert.equal(fade.in_offset.value, 15); assert.equal(fade.out_offset.value, 0);
});

check('track lengths obey OTIO timing rules and never exceed the sequence', () => {
	for (const t of tracks) { const len = trackLength(t); assert.ok(len <= manifest.sequence.duration + 1e-6, `${t.name} is ${len} s, sequence ${manifest.sequence.duration} s`); }
	assert.equal(trackLength(tracks.find((t) => t.name === 'A1')!), 11);
});

check('media references are absolute file URLs with the available range', () => {
	const ref = v1.children[0].media_reference;
	assert.equal(ref.target_url, 'file:///D:/ChumpsLabStudio/projects/otio-test/media/footage.mp4');
	assert.equal(ref.available_range.duration.value, 120 * FPS);
	assert.equal(ref.metadata.chumps_lab.relative_path, 'media/footage.mp4');
});

check('title and zoom become coloured markers carrying the clip; sequence marker kept', () => {
	const marks: J[] = (otio.tracks as J).markers;
	const title = marks.find((m) => m.name.startsWith('CL component'));
	const zoom = marks.find((m) => m.name.startsWith('CL adjustment'));
	const chapter = marks.find((m) => m.name === 'Chapter 2');
	assert.ok(title && zoom && chapter);
	assert.equal(title.color, 'PURPLE'); assert.equal(title.marked_range.start_time.value, 1 * FPS); assert.equal(title.metadata.chumps_lab.clip.component.component, 'Title');
	assert.equal(zoom.color, 'CYAN'); assert.match(zoom.metadata.chumps_lab.detail, /zoom to x20 y30 w40 h30%/);
	assert.equal(chapter.color, 'RED'); assert.equal(chapter.metadata.chumps_lab.comment, 'the twist');
	assert.deepEqual(marks.map((m) => m.marked_range.start_time.value), [...marks.map((m) => m.marked_range.start_time.value)].sort((x, y) => x - y));
});

check('hidden tracks and disabled clips stay, switched off', () => {
	const v4 = tracks.find((t) => t.name === 'V4')!;
	assert.equal(v4.enabled, false);
	assert.equal(v4.children.find((c: J) => c.OTIO_SCHEMA === 'Clip.1').enabled, false);
});

check('manifest lists what did not travel and why', () => {
	assert.equal(manifest.notPortable.filter((x) => x.kind === 'component').length, 1);
	assert.equal(manifest.notPortable.filter((x) => x.kind === 'adjustment').length, 1);
	assert.equal(manifest.exported.transitions, 2);
	assert.equal(manifest.exported.mediaClips, 5);
	assert.deepEqual(manifest.media.map((m) => m.path).sort(), ['media/footage.mp4', 'media/narration.m4a']);
});

check('exportOtio writes .otio, manifest and .srt into renders/', () => {
	const dir = 'D:/ChumpsLabStudio/cache/otio-test';
	rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
	const m = exportOtio(p, dir, { name: 'synthetic' });
	assert.ok(m.files && existsSync(m.files.otio) && existsSync(m.files.manifest) && m.files.srt && existsSync(m.files.srt));
	const back = JSON.parse(readFileSync(m.files.otio, 'utf8'));
	validate(back);
	assert.match(readFileSync(m.files.srt, 'utf8'), /^1\n00:00:00,500 --> 00:00:02,000\nHello there\n/);
});

// ------------------------------------------------------------------ the real showcase edit
const SHOWCASE = 'D:/ChumpsLabStudio/projects/showcase';
if (existsSync(path.join(SHOWCASE, 'studio.json'))) {
	check('showcase: exports cleanly, every track obeys the timing rules', () => {
		const real = loadStudio(SHOWCASE).project;
		const r = toOtio(real, { projectDir: SHOWCASE });
		validate(r.otio);
		for (const t of (r.otio.tracks as J).children) trackLength(t);
		assert.ok(r.manifest.exported.mediaClips > 0);
		assert.ok(r.manifest.media.every((m) => m.exists), `missing media: ${r.manifest.media.filter((m) => !m.exists).map((m) => m.path)}`);
		console.log(`    showcase: ${r.manifest.exported.mediaClips} media clips, ${r.manifest.exported.transitions} transitions, ${r.manifest.notPortable.length} overlays as markers, ${r.manifest.approximations.length} approximations`);
	});
}

void fileURLToPath;
console.log(`otio: ${n} checks passed`);
