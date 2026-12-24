/**
 * What becomes of a recording made here (server/record.ts): the screen on the first track with a pointer drawn by us, the camera
 * as a round picture in the corner, the sound of the PC on a track of its own, zooms to where was clicked, and the shortcuts that
 * were pressed. All of it is ordinary: every piece can be moved, changed or deleted.
 */
import { keysToShow, zoomsFromClicks, zoomsFromKeys, type ClickZoom, type PointerTrack } from '@cls/engine/src/seq/pointer';
import { sequenceDuration, type Clip, type Item, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { fills } from './cuts';
import { applySeqOps, type SeqOp } from './seqops';
import { zoomOps } from '../src/pro/quick';

/** Zooms with this reason were made from clicks. Auto Edit makes its own camera moves first and then puts these where nothing else happens. */
export const CLICK_REASON = 'Auto edit · zoom_hold · where you clicked';
/** These were asked for with a key press at that very moment: they stay, whatever Auto Edit does. */
export const KEY_REASON = 'Zoom by shortcut';
export interface ZoomWish { by: 'keys' | 'clicks' | 'none'; /** How long a zoom by shortcut lasts; 0: until the next press. */ seconds: number; /** 2: twice as large. */ amount: number }
const clickZoom = (p: Project, seq: Sequence, at: number, len: number, z: ClickZoom): SeqOp[] => zoomOps(p, seq, at, len, { x: z.view[0] * 100, y: z.view[1] * 100, w: z.view[2] * 100, h: z.view[3] * 100 }, z.clicks > 1 ? `Zoom · ${z.clicks} clicks` : 'Zoom · click').map((o) => (o.op === 'add_clip' ? { ...o, why: CLICK_REASON } : o));

/** What came with a recording on the first track and belongs to it: its camera, the shortcuts that were pressed. Nobody has laid them over it. */
export function companions(seq: Sequence): Set<string> {
	const main = new Set(seq.videoTracks[0]?.clips.map((c) => c.linkId).filter(Boolean));
	return new Set(seq.videoTracks.slice(1).flatMap((t) => t.clips).filter((c) => (c.linkId && main.has(c.linkId)) || c.component?.component === 'KeyCaps').map((c) => c.id));
}
/** `tracks`: the pointers of recordings, by item. */
type Tracks = ReadonlyMap<string, PointerTrack>;
const viewOf = (c: Clip) => JSON.stringify(c.effects.find((e) => e.type === 'zoom')?.params.to);
/** The zooms to clicks that are still as they were made. One that somebody has changed belongs to them. */
export function ownClickZooms(p: Project, seq: Sequence, tracks: Tracks): string[] {
	const made = new Set([...tracks].flatMap(([id, t]) => zoomsFromClicks(t, p.items.find((i) => i.id === id)?.duration ?? 0).flatMap((z) => clickZoom(p, seq, 0, 1, z).flatMap((o) => (o.op === 'add_clip' ? [JSON.stringify((o.effects as unknown as { type: string; params: { to?: unknown } }[] | undefined)?.find((e) => e.type === 'zoom')?.params.to)] : [])))));
	return seq.videoTracks.filter((t) => !t.locked).flatMap((t) => t.clips).filter((c) => !c.meta.locked && c.meta.reason === CLICK_REASON && made.has(viewOf(c)!)).map((c) => c.id);
}
/** Zooms to the clicks of all recordings on the first track, where the picture is otherwise left alone. */
export function clickZooms(project: Project, seqId: string, tracks: Tracks, author: 'ai' | 'user' = 'ai'): { project: Project; made: { at: number; end: number }[] } {
	let p = project; const made: { at: number; end: number }[] = [], seqNow = () => p.sequences.find((s) => s.id === seqId)!, first = seqNow(), with_ = companions(first), items = new Map(p.items.map((i) => [i.id, i]));
	const busy = first.videoTracks.slice(1).filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => c.enabled && !with_.has(c.id) && c.component?.component !== 'Captions' && c.component?.component !== 'FilmProgress' && (c.component || c.graphic || items.get(c.itemId ?? '')?.kind !== 'adjustment' || c.effects.some((e) => e.type === 'zoom'))).map((c) => [c.start - 0.5, c.start + c.duration + 0.5]);
	for (const c of first.videoTracks[0].clips) {
		const track = tracks.get(c.itemId ?? ''); if (!track || (track.by && track.by !== 'clicks') || !c.enabled || !fills(p, c)) continue;
		for (const z of zoomsFromClicks(track, items.get(c.itemId!)?.duration ?? 0)) {
			const a = Math.max(z.from, c.srcIn), b = Math.min(z.to, c.srcIn + c.duration * c.speed), at = c.start + (a - c.srcIn) / c.speed; let end = c.start + (b - c.srcIn) / c.speed;
			// A scene that comes a little later cuts the zoom short; one that is there already leaves no room for it.
			for (const [from, to] of [...busy, ...made.map((m) => [m.at, m.end])]) if (from < end && to > at) end = Math.min(end, from > at ? from : at);
			if (end - at < 1.3) continue;
			const r = applySeqOps(p, clickZoom(p, seqNow(), at, end - at, z), author); if (r.notes.some((n) => !n.ok)) continue;
			p = r.project; made.push({ at, end });
		}
	}
	return { project: p, made };
}

/** Nothing but type and colour: the recording cannot be seen in it, and who speaks doesn't have to be either. */
const typeOnly = (p: Project, c: Clip) => !!c.component && /^Film/.test(c.component.component) && c.component.component !== 'FilmWindow' && fills(p, c);
/**
 * Puts the camera picture and the shortcuts in front of what was made since: a zoom would enlarge the face, too, and a framed scene would hide it. Only scenes
 * of type alone come before them.
 */
export function keepInFront(project: Project, seqId: string, author: 'ai' | 'user' = 'ai'): Project {
	let p = project; const seqNow = () => p.sequences.find((s) => s.id === seqId)!, run = (ops: SeqOp[]) => { const r = applySeqOps(p, ops, author); if (r.notes.some((n) => !n.ok)) throw new Error(r.notes.find((n) => !n.ok)!.message); p = r.project; };
	const own = companions(seqNow()), rows = seqNow().videoTracks, rowOf = (has: (c: Clip) => boolean) => rows.map((t, i) => (t.clips.some(has) ? i : -1)).filter((i) => i > 0), mine = rowOf((c) => own.has(c.id)), behind = Math.max(0, ...rowOf((c) => !own.has(c.id) && !typeOnly(p, c)));
	if (!mine.length || behind < mine[0] || rows.some((t, i) => i > 0 && t.locked && t.clips.length)) return project;
	const top = Math.max(rows.length - 1, behind + mine.length), lift = (i: number, to: number, which: (c: Clip) => boolean) => { const ids = rows[i].clips.filter(which).map((c) => c.id); if (ids.length && to !== i) run([{ op: 'move', seq: seqId, ids, trackDelta: to - i, alone: true }]); };
	// The scenes of type go first, far up: they never lie over each other, so one track holds them all. Then there is room.
	for (const i of rowOf((c) => !own.has(c.id) && typeOnly(p, c))) if (i > mine[0]) lift(i, top + 1, (c) => !own.has(c.id) && typeOnly(p, c));
	[...mine].reverse().forEach((i, k) => { const to = behind + mine.length - k, name = rows[i].name; if (to === i) return; lift(i, to, (c) => own.has(c.id)); run([{ op: 'set_track', seq: seqId, id: rows[i].id, name: rows[i].id }, { op: 'set_track', seq: seqId, id: seqNow().videoTracks[to].id, name }]); });
	// What is empty now and lies in between only takes up room.
	run([...seqNow().videoTracks].reverse().filter((t, _, all) => !t.clips.length && all.length > 3 && !t.locked).slice(0, Math.max(0, seqNow().videoTracks.length - 3)).map((t) => ({ op: 'remove_track', seq: seqId, id: t.id })));
	return p;
}

export interface Taken {
	screen: string; camera?: string; sound?: string; // ids of the items
	track: PointerTrack | null;
	/** Seconds to leave out at the beginning and at the end. */
	skip: [number, number];
	zoom: ZoomWish; keys: boolean;
	/** Draw the pointer: the recording was made without it. */
	pointer: boolean;
	/** dB that make the voice as loud as it should be. */
	gain?: number;
	/** The sequence takes the size and speed of the recording: only in a project where nothing was yet. */
	fit: boolean; fps: number;
}

export function recordingOps(project: Project, seqId: string, r: Taken): SeqOp[] {
	let p = project;
	const all: SeqOp[] = [], seqNow = (): Sequence => p.sequences.find((s) => s.id === seqId)!, item = (id: string): Item => p.items.find((i) => i.id === id)!;
	const run = (ops: SeqOp[]) => { const done = applySeqOps(p, ops, 'ai'); for (const n of done.notes) if (!n.ok) throw new Error(n.message); p = done.project; all.push(...ops); };
	const screen = item(r.screen), from = Math.max(0, r.skip[0]), to = Math.max(from + 0.5, (screen.duration ?? 0) - Math.max(0, r.skip[1]));
	if (r.fit && screen.width && screen.height) run([{ op: 'set_sequence', seq: seqId, width: Math.min(7680, screen.width & ~1), height: Math.min(4320, screen.height & ~1), fps: r.fps }]);
	const at = Math.round(sequenceDuration(seqNow()) * seqNow().fps) / seqNow().fps, W = seqNow().width, H = seqNow().height;

	run([{ op: 'place', seq: seqId, itemId: r.screen, at, srcIn: from, srcOut: to, mode: 'overwrite', video: 'V1' }]);
	const clip = (id: string, kind: 'video' | 'audio') => seqNow()[kind === 'video' ? 'videoTracks' : 'audioTracks'].flatMap((t) => t.clips).filter((c) => c.itemId === id && Math.abs(c.start - at) < 0.05).at(-1);
	const main = clip(r.screen, 'video')!, long = main.duration, linked = [main.id];
	if (r.track && r.pointer) run([{ op: 'add_effect', seq: seqId, ids: [main.id], type: 'pointer' }]);
	const voice = clip(r.screen, 'audio'); if (voice && r.gain) run([{ op: 'set_param', seq: seqId, id: voice.id, effect: 'volume', param: 'gain', value: r.gain }]);

	if (r.sound) {
		// A track of its own, so that it can be made quieter than the voice.
		run([{ op: 'add_track', seq: seqId, kind: 'audio' }]);
		const track = seqNow().audioTracks.at(-1)!.id;
		run([{ op: 'set_track', seq: seqId, id: track, name: 'Sound of the PC' }, { op: 'place', seq: seqId, itemId: r.sound, at, srcIn: from, srcOut: Math.min(to, item(r.sound).duration ?? to), mode: 'overwrite', video: null, audio: track }]);
		const c = clip(r.sound, 'audio'); if (c) linked.push(c.id);
	}

	const zooms = (!r.track || r.zoom.by === 'none' ? [] : r.zoom.by === 'keys' ? zoomsFromKeys(r.track, to, r.zoom) : zoomsFromClicks(r.track, to, { amount: r.zoom.amount })).filter((z) => z.to > from + 0.4).map((z) => ({ ...z, from: Math.max(from, z.from) }));
	for (const z of zooms) {
		const len = Math.min(z.to, to) - z.from;
		if (len < 0.6) continue;
		run(clickZoom(p, seqNow(), at + z.from - from, len, z).map((o) => (o.op === 'add_clip' && r.zoom.by === 'keys' ? { ...o, name: 'Zoom · shortcut', why: KEY_REASON } : o)));
	}

	if (r.camera) {
		// Above the zooms, or they would enlarge it, too.
		run([{ op: 'add_track', seq: seqId, kind: 'video' }]);
		const track = seqNow().videoTracks.at(-1)!.id, cam = item(r.camera);
		run([{ op: 'set_track', seq: seqId, id: track, name: 'Camera' }, { op: 'place', seq: seqId, itemId: r.camera, at, srcIn: from, srcOut: Math.min(to, cam.duration ?? to), mode: 'overwrite', video: track, audio: null }]);
		const c = clip(r.camera, 'video')!, k = Math.min(W / (cam.width ?? W), H / (cam.height ?? H)), d = Math.min((cam.width ?? W) * k, (cam.height ?? H) * k), size = Math.min(W, H) * 0.27, edge = Math.min(W, H) * 0.04;
		run([
			{ op: 'add_effect', seq: seqId, ids: [c.id], type: 'mask', params: { shape: 'Ellipse', rect: [(W - d) / 2 / W, (H - d) / 2 / H, d / W, d / H], feather: 0 } },
			{ op: 'set_param', seq: seqId, id: c.id, effect: 'motion', param: 'scale', value: Math.round((size / d) * 1000) / 10 },
			{ op: 'set_param', seq: seqId, id: c.id, effect: 'motion', param: 'position', value: [Math.round(W - edge - size / 2), Math.round(H - edge - size / 2)] },
		]);
		linked.push(c.id);
	}

	if (r.track && r.keys) {
		const shown = keysToShow(r.track).filter((k) => k.t >= from && k.t < to - 0.4);
		if (shown.length) {
			run([{ op: 'add_track', seq: seqId, kind: 'video' }]);
			const track = seqNow().videoTracks.at(-1)!.id;
			run([{ op: 'set_track', seq: seqId, id: track, name: 'Shortcuts' }]);
			for (const [i, k] of shown.entries()) {
				const start = at + k.t - from, next = shown[i + 1] ? at + shown[i + 1].t - from : Infinity, len = Math.min(2.2, next - start, at + long - start);
				if (len < 0.4) continue;
				run([{ op: 'add_clip', seq: seqId, track, at: start, duration: len, name: k.keys.join(' + '), component: { component: 'KeyCaps', props: { keys: k.keys.slice(0, 5), note: '', dark: true }, box: { x: 30, y: 80, w: 40, h: 11, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } }]);
			}
		}
	}
	const sound = clip(r.screen, 'audio'); if (sound) linked.push(sound.id);
	if (linked.length > 1) run([{ op: 'link', seq: seqId, ids: linked }]);
	return all;
}
