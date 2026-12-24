/**
 * What becomes of a recording made here (server/record.ts): the screen on the first track with a pointer drawn by us, the camera
 * as a round picture in the corner, the sound of the PC on a track of its own, zooms to where was clicked, and the shortcuts that
 * were pressed. All of it is ordinary: every piece can be moved, changed or deleted.
 */
import { keysToShow, zoomsFromClicks, type PointerTrack } from '@cls/engine/src/seq/pointer';
import { sequenceDuration, type Item, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { applySeqOps, type SeqOp } from './seqops';
import { zoomOps } from '../src/pro/quick';

/** Auto Edit replaces what carries this reason: it moves the camera itself (server/auto-jobs.ts). */
export const CLICK_REASON = 'Auto edit · where you clicked';

export interface Taken {
	screen: string; camera?: string; sound?: string; // ids of the items
	track: PointerTrack | null;
	/** Seconds to leave out at the beginning and at the end. */
	skip: [number, number];
	zooms: boolean; keys: boolean;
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
	if (r.track) run([{ op: 'add_effect', seq: seqId, ids: [main.id], type: 'pointer' }]);

	if (r.sound) {
		// A track of its own, so that it can be made quieter than the voice.
		run([{ op: 'add_track', seq: seqId, kind: 'audio' }]);
		const track = seqNow().audioTracks.at(-1)!.id;
		run([{ op: 'set_track', seq: seqId, id: track, name: 'Sound of the PC' }, { op: 'place', seq: seqId, itemId: r.sound, at, srcIn: from, srcOut: Math.min(to, item(r.sound).duration ?? to), mode: 'overwrite', video: null, audio: track }]);
		const c = clip(r.sound, 'audio'); if (c) linked.push(c.id);
	}

	const zooms = r.track && r.zooms ? zoomsFromClicks(r.track, to).filter((z) => z.to > from + 0.4).map((z) => ({ ...z, from: Math.max(from, z.from) })) : [];
	for (const z of zooms) {
		const len = Math.min(z.to, to) - z.from, [x, y, w, h] = z.view;
		if (len < 0.6) continue;
		run(zoomOps(p, seqNow(), at + z.from - from, len, { x: x * 100, y: y * 100, w: w * 100, h: h * 100 }, z.clicks > 1 ? `Zoom · ${z.clicks} clicks` : 'Zoom · click').map((o) => (o.op === 'add_clip' ? { ...o, why: CLICK_REASON } : o)));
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
