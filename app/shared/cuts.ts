/**
 * One-click cuts: the transitions worth reaching for, each with the length and the sound that suit it.
 * A tile goes on the cut nearest the playhead (or on the selected clip's own), whatever track it is on.
 */
import type { Clip, Project, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from './seqops';

export interface CutTile { id: string; type: string; label: string; hint: string; len: number; sound?: { role: string; at: number; gain: number } }
const cut = (type: string, label: string, hint: string, len: number, role?: string, at = 0, gain = -4): CutTile => ({ id: `cut-${type}`, type, label, hint, len, sound: role ? { role, at, gain } : undefined });
/** `at`: when the sound starts, as a share of the cut's length. */
export const CUT_TILES: CutTile[] = [
	cut('razor_slice', 'Razor slice', 'A blade cuts the picture in two and the halves part on the next one', 0.9, 'cut', 0.06, 2),
	cut('dive', 'Dive', 'The camera flies into this picture and out into the next one', 0.9, 'dive', 0.05),
	cut('colour_block', 'Colour block', 'A flat colour sweeps the old picture away and leaves the new one', 0.8, 'slide', 0.24, 0),
	cut('card_over', 'Card over', 'The next picture slides over this one like a card', 0.75, 'slide', 0.24, 0),
	cut('whip', 'Whip', 'A fast pan with real motion blur', 0.55, 'zoom', 0.1, 0),
	cut('push', 'Push', 'The next picture pushes this one out', 0.65, 'slide', 0.24, 0),
	cut('split', 'Split', 'This picture opens like a curtain', 0.8, 'slide', 0.24, 0),
	cut('cross_zoom', 'Zoom blur', 'Rushes into this picture and out of the next one', 0.6, 'zoom', 0.1, 0),
	cut('iris_round', 'Circle', 'The next picture grows from the middle', 0.75, 'slide', 0.24, -2),
	cut('band_wipe', 'Bands', 'The next picture arrives in stripes', 0.75, 'slide', 0.24, -2),
	cut('wipe', 'Wipe', 'A straight edge reveals the next picture', 0.65, 'slide', 0.24, -2),
	cut('clock_wipe', 'Clock', 'Sweeps round like a clock hand', 0.85, 'slide', 0.24, -2),
	cut('cross_dissolve', 'Dissolve', 'One picture melts into the next', 0.6),
	cut('dip_to_black', 'Through black', 'Down to black and up again', 0.8),
];
export const cutTile = (id: string) => CUT_TILES.find((t) => t.id === id);

export interface Cut { track: Track; before: Clip; after: Clip; at: number }
const EPS = 1e-3, end = (c: Clip) => c.start + c.duration, r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Every place where two clips touch on a video track. Scenes and other graphics count when they touch, too. */
export function cutsOf(seq: Sequence): Cut[] {
	return seq.videoTracks.filter((t) => !t.locked && !t.hidden).flatMap((track) => {
		const clips = track.clips.filter((c) => c.enabled).sort((a, b) => a.start - b.start);
		return clips.flatMap((after, i): Cut[] => (i && Math.abs(end(clips[i - 1]) - after.start) < EPS ? [{ track, before: clips[i - 1], after, at: after.start }] : []));
	});
}
/** The cut a tile means: at either end of the selected clip, otherwise the one nearest to `time`. */
export function cutNear(seq: Sequence, time: number, selection: readonly string[] = []): Cut | undefined {
	const all = cutsOf(seq), mine = all.filter((c) => selection.includes(c.after.id) || selection.includes(c.before.id));
	return (mine.length ? mine : all).sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
}

export const CUT_SOUND = 'cut sound';
/**
 * The ops that put a tile on a cut: the transition, no longer than its clips allow, and its sound in place of the one
 * that an earlier tile left there. `sound` names the file (none: a silent cut).
 */
export function cutOps(p: Project, seq: Sequence, tile: CutTile, at: Cut, sound?: { itemId: string; duration: number; gain: number; track: (ops: SeqOp[], at: number, len: number) => { ops: SeqOp[]; track: string } }): SeqOp[] {
	const len = r3(Math.max(2 / seq.fps, Math.min(tile.len, at.before.duration * 0.9, at.after.duration * 0.9)));
	const old = seq.audioTracks.filter((t) => !t.locked).flatMap((t) => t.clips).filter((c) => c.meta.reason === CUT_SOUND && Math.abs(c.start - at.at) < 0.75);
	const ops: SeqOp[] = [{ op: 'set_transition', seq: seq.id, id: at.after.id, side: 'in', type: tile.type, duration: len, align: 'center' } as SeqOp];
	if (old.length) ops.push({ op: 'delete', seq: seq.id, ids: old.map((c) => c.id), ripple: false } as SeqOp);
	if (sound && tile.sound) {
		const start = r3(Math.max(0, at.at - len / 2 + tile.sound.at * len)), tr = sound.track(ops, start, sound.duration);
		ops.push(...tr.ops, { op: 'add_clip', seq: seq.id, track: tr.track, at: start, duration: sound.duration, itemId: sound.itemId, name: tile.label, audioType: 'sfx', effects: [{ type: 'volume', params: { level: tile.sound.gain + sound.gain } }], why: CUT_SOUND } as unknown as SeqOp);
	}
	return ops;
}
