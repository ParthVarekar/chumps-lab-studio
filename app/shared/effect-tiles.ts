/**
 * One-click effects of light, lens, film and print. A tile goes onto the selected clips, or onto the picture under the playhead;
 * a second click takes it off again. Everything can be changed afterwards in Effect Controls.
 */
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { fills } from './cuts';
import type { SeqOp } from './seqops';

export interface EffectTile { id: string; type: string; label: string; hint: string; params?: Record<string, number | string | boolean>; /** Looks best on titles and stickers. */ onTitles?: boolean }
const fx = (type: string, label: string, hint: string, params?: EffectTile['params'], id = type): EffectTile => ({ id: `fx-${id}`, type, label, hint, params });
export const LIGHT_TILES: EffectTile[] = [
	fx('frame', 'Framed', 'Your recording in a frame with round corners and a shadow, on a coloured background'),
	fx('frame', 'Framed, blurred', 'The same, on a blurred copy of the picture itself', { background: 'The Picture, Blurred', padding: 10 }, 'frame-blur'),
	fx('light_leak', 'Light leak', 'Warm light wanders over the picture'),
	fx('light_sweep', 'Light sweep', 'A gleam runs across a title or a picture'),
	fx('rgb_split', 'RGB split', 'Red and blue come apart, like a bad signal'),
	fx('old_film', 'Old film', 'Grain, dust and scratches'),
	fx('vhs', 'VHS tape', 'Colours bleed and lines shake'),
	fx('old_screen', 'Old screen', 'A tube television, with its lines and its curved glass'),
	fx('halftone', 'Halftone', 'Printed dots in two colours'),
	fx('mosaic', 'Mosaic', 'Large square tiles. Add a mask to hide a face or a key'),
	fx('handheld', 'Handheld', 'The gentle sway of a camera held in the hand'),
	fx('tilt_shift', 'Tilt-shift', 'Sharp in one band and soft around it, like a model'),
	fx('lens_distortion', 'Wide lens', 'Bends the picture like a wide lens'),
	fx('heat_haze', 'Heat haze', 'The air shimmers'),
	fx('mirror', 'Mirror', 'One half, mirrored onto the other'),
	fx('speed_lines', 'Speed lines', 'Lines shoot towards the middle, as in a comic'),
	{ ...fx('outline', 'Outline', 'A line around a title, a sticker or a keyed person'), onTitles: true },
];

/** What a tile would go onto: the selected pictures, or what is seen at this time (the picture that fills the frame before the small things on it). */
export function tileTargets(p: Project, seq: Sequence, tile: EffectTile, at: number, selection: string[] = []): Clip[] {
	const rows = seq.videoTracks.filter((t) => !t.hidden && !t.locked), chosen = rows.flatMap((t) => t.clips).filter((c) => selection.includes(c.id));
	if (chosen.length) return chosen;
	const seen = [...rows].reverse().flatMap((t) => t.clips.filter((c) => c.enabled && at >= c.start - 1e-3 && at < c.start + c.duration - 1e-3)).filter((c) => p.items.find((i) => i.id === c.itemId)?.kind !== 'adjustment' && c.component?.component !== 'Captions');
	const best = tile.onTitles ? seen.find((c) => !fills(p, c)) ?? seen[0] : seen.find((c) => fills(p, c)) ?? seen[0];
	return best ? [best] : [];
}
export const effectTileOps = (tile: EffectTile, on: Clip[]): SeqOp[] => {
	const has = (c: Clip) => c.effects.find((e) => e.type === tile.type && Object.entries(tile.params ?? {}).every(([k, v]) => e.params[k] === v) && (tile.params || e.params.background !== 'The Picture, Blurred'));
	if (on.length && on.every(has)) return on.map((c) => ({ op: 'remove_effect', id: c.id, effect: has(c)!.id }));
	// (another version of the same effect is replaced, not doubled)
	return on.filter((c) => !has(c)).flatMap((c): SeqOp[] => [...c.effects.filter((e) => e.type === tile.type).map((e): SeqOp => ({ op: 'remove_effect', id: c.id, effect: e.id })), { op: 'add_effect', ids: [c.id], type: tile.type, params: { ...tile.params } }]);
};
