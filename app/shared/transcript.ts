/**
 * Where every spoken word sits on the timeline *now*.
 *
 * A word belongs to a place in a recording, not to a time on the timeline: when the edit changes, the word moves with
 * its clip, disappears with it, or shows up twice. Transcribing stores that place once (`anchorWords`); everything that
 * shows or uses words asks `placeWords` for their current times.
 */
import { allTracks, type Clip, type Item, type Sequence } from '@cls/engine/src/seq/schema';

export interface TWord {
	text: string;
	start: number;
	end: number;
	/** The media file the word was spoken in, and when in that file. */
	media?: string;
	src?: [number, number];
}
export interface PlacedWord extends TWord { index: number }

const base = (p?: string) => p?.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';

/** Media seconds → timeline seconds through one clip (undefined: not in the clip). */
export function throughClip(from: number, to: number, clip: Clip): [number, number] | undefined {
	const out = clip.srcIn + clip.duration * clip.speed;
	const lo = Math.max(from, clip.srcIn), hi = Math.min(to, out);
	if (hi <= lo) return undefined;
	const start = clip.reverse ? out - hi : lo - clip.srcIn, stop = clip.reverse ? out - lo : hi - clip.srcIn;
	return [clip.start + start / clip.speed, clip.start + stop / clip.speed];
}

const sounding = (seq: Sequence, items: readonly Item[]) => {
	const byId = new Map(items.map((i) => [i.id, i]));
	const solo = seq.audioTracks.some((t) => t.solo);
	return seq.audioTracks.filter((t) => !t.muted && (!solo || t.solo)).flatMap((track) => track.clips.filter((c) => c.enabled && c.itemId).map((clip) => ({ clip, item: byId.get(clip.itemId!) }))).filter((x) => x.item?.path && x.clip.meta.audioType !== 'music' && x.clip.meta.audioType !== 'sfx');
};

/** Words just transcribed from the timeline's sound → the same words tied to the recordings they were spoken in. */
export function anchorWords(words: readonly TWord[], seq: Sequence, items: readonly Item[]): TWord[] {
	const clips = sounding(seq, items);
	return words.map((w) => {
		const mid = (w.start + w.end) / 2, hit = clips.find(({ clip }) => mid >= clip.start && mid < clip.start + clip.duration);
		if (!hit) return { text: w.text, start: w.start, end: w.end };
		const { clip, item } = hit, at = (t: number) => +(clip.reverse ? clip.srcIn + (clip.duration - (t - clip.start)) * clip.speed : clip.srcIn + (t - clip.start) * clip.speed).toFixed(3);
		const a = at(w.start), b = at(w.end);
		return { text: w.text, start: w.start, end: w.end, media: item!.path, src: [Math.min(a, b), Math.max(a, b)] };
	});
}

/** The words at their current timeline positions, in order. `index` stays the word's place in the transcript. */
export function placeWords(words: readonly TWord[], seq: Sequence, items: readonly Item[]): PlacedWord[] {
	const byId = new Map(items.map((i) => [i.id, i]));
	const audio = seq.audioTracks.flatMap((t) => t.clips.filter((c) => c.enabled && c.itemId).map((clip) => ({ clip, item: byId.get(clip.itemId!) })));
	// Projects made before words were tied to media: their transcript is in the time of the narration file.
	const legacy = allTracks(seq).filter((t) => t.kind === 'audio').flatMap((t) => t.clips).filter((c) => c.enabled && /^narration\./.test(base(byId.get(c.itemId ?? '')?.path)));
	return words.flatMap((word, index): PlacedWord[] => {
		const clips = word.media && word.src ? audio.filter(({ item }) => item?.path === word.media).map(({ clip }) => clip) : legacy;
		if (!word.media && !legacy.length) return [{ ...word, index }];
		const [from, to] = word.src ?? [word.start, word.end];
		return clips.flatMap((clip) => {
			const span = throughClip(from, to, clip);
			// A word that lost more than half of itself to a cut is gone.
			return span && (span[1] - span[0]) * clip.speed >= (to - from) * 0.5 ? [{ ...word, index, start: +span[0].toFixed(3), end: +span[1].toFixed(3) }] : [];
		});
	}).sort((a, b) => a.start - b.start);
}
