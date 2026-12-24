/** What follows from what was heard (server/sound-tools.ts) and from the transcript: the changes to the timeline. Pure, so it can be tested without a browser. */
import type { Clip, Effect, Sequence } from '@cls/engine/src/seq/schema';
import type { SeqOp } from './seqops';

interface Said { text: string; start: number; end: number }
const end = (c: Clip) => c.start + c.duration, r3 = (x: number) => Math.round(x * 1000) / 1000;

// ------------------------------------------------------------------ words that say nothing
export type FillerKind = 'um' | 'twice' | 'phrase';
export interface Filler { kind: FillerKind; /** the words, counted in the transcript */ from: number; to: number; text: string; /** what to take out, in seconds */ start: number; end: number }
export const FILLER_NAMES: Record<FillerKind, string> = { um: 'Um and uh', twice: 'Said twice', phrase: 'You know, basically…' };
const UM = /^(u+h*m+|u+h+|e+r+m*|e+h*m+|h+m+|m{2,}|ä+h*m*|ö+h*m*|eu+h*)$/;
/** Little words that people stumble over. "Very very" and "no no" are meant. */
const STUMBLE = new Set('the a an i we you he she it they to of in on is are was and so but or this that if my your our for with at from can will i\'m it\'s we\'re you\'re let\'s'.split(' '));
const PHRASES = ['you know', 'i mean', 'basically', 'literally', 'sort of', 'kind of', 'you know what i mean', 'to be honest', 'at the end of the day'].map((p) => p.split(' '));
const bare = (w: string) => w.toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}']+/gu, '');

/** What of a pause stays when the word in it goes: enough to breathe, less than the two pauses together. */
const BREATH = 0.13;
export function fillersIn(words: readonly Said[]): Filler[] {
	const w = words.map((x) => bare(x.text)), out: Filler[] = [];
	const add = (kind: FillerKind, from: number, to: number) => {
		const before = words[from - 1], after = words[to + 1], first = words[from], last = words[to];
		// Up to the next word, but not a long pause that has nothing to do with it.
		const a = before && first.start - before.end < 0.7 ? Math.min(first.start, before.end + BREATH / 2) : Math.max(0, first.start - 0.05), b = after && after.start - last.end < 0.7 ? Math.max(last.end, after.start - BREATH / 2) : last.end + 0.05;
		if (b - a > 0.04) out.push({ kind, from, to, text: words.slice(from, to + 1).map((x) => x.text).join(' '), start: r3(a), end: r3(b) });
	};
	for (let i = 0; i < w.length; i++) {
		if (UM.test(w[i])) { let j = i; while (j + 1 < w.length && UM.test(w[j + 1]) && words[j + 1].start - words[j].end < 0.7) j++; add('um', i, j); i = j; continue; }
		// The first try goes, the second stays: that is the one the sentence goes on from.
		if (STUMBLE.has(w[i]) && w[i] === w[i + 1] && w[i] !== 'that' && words[i + 1].start - words[i].end < 0.7 && !/[.!?]$/.test(words[i].text)) { add('twice', i, i); continue; }
		const p = PHRASES.filter((q) => q.every((x, k) => w[i + k] === x)).sort((a, b) => b.length - a.length)[0];
		// "Kind of" and "sort of" after "a", "this", "what" mean something.
		if (p && !(/^(kind|sort)$/.test(p[0]) && /^(a|the|this|that|what|which|some|any|every|same|one|other)$/.test(w[i - 1] ?? ''))) { add('phrase', i, i + p.length - 1); i += p.length - 1; }
	}
	return out;
}
/** Takes them out, the last one first, so that the times of the others stay right. */
export const fillerOps = (list: readonly Filler[]): SeqOp[] => {
	const spans: [number, number][] = [];
	for (const f of [...list].sort((a, b) => a.start - b.start)) { const last = spans[spans.length - 1]; if (last && f.start <= last[1] + 0.02) last[1] = Math.max(last[1], f.end); else spans.push([f.start, f.end]); }
	return spans.reverse().map(([from, to]) => ({ op: 'extract', from, to }));
};

// ------------------------------------------------------------------ two recordings of the same moment
/** Lays `clip` so that its first second is heard where `offset` says, counted from the beginning of `ref`. Exact to a fraction of a frame: two microphones a frame apart sound like a tin. `long`: how much there is of the recording. */
export function matchOps(seq: Sequence, ref: Clip, clip: Clip, offset: number, long = Infinity): SeqOp[] {
	const ops: SeqOp[] = []; let to = ref.start + offset, start = clip.start;
	if (to < 0) { const cut = Math.ceil(-to * seq.fps - 1e-6) / seq.fps; ops.push({ op: 'trim', id: clip.id, edge: 'in', delta: cut }); start += cut; to += cut; }
	const frame = Math.ceil(to * seq.fps - 1e-4) / seq.fps, rest = frame - to;
	if (Math.abs(frame - start) > 1e-6) ops.push({ op: 'move', ids: [clip.id], delta: frame - start });
	if (rest > 0.0005 && clip.srcIn + clip.duration * clip.speed + rest > long) ops.push({ op: 'trim', id: clip.id, edge: 'out', delta: -1 / seq.fps }); // (used to its very end: the last frame makes room)
	if (rest > 0.0005) ops.push({ op: 'slip', id: clip.id, delta: rest, exact: true });
	return ops;
}

// ------------------------------------------------------------------ the beats of a song
export const BEAT = 'beat';
export const beatMarks = (seq: Sequence) => seq.markers.filter((m) => m.comment === BEAT || m.comment === `${BEAT} 1`);
/** `beats`: seconds in the file. The first of each bar gets another colour. */
export function beatOps(seq: Sequence, clip: Clip, beats: readonly number[], first: number): SeqOp[] {
	const at = beats.map((b, i) => ({ t: r3(clip.start + (b - clip.srcIn) / clip.speed), one: (i - first) % 4 === 0 })).filter((b) => b.t >= clip.start - 1e-3 && b.t < end(clip));
	return [...beatMarks(seq).map((m): SeqOp => ({ op: 'remove_marker', id: m.id })), ...at.map((b): SeqOp => ({ op: 'add_marker', at: Math.max(0, b.t), color: b.one ? 'orange' : 'cyan', comment: b.one ? `${BEAT} 1` : BEAT }))];
}
/** Moves each cut to the beat that is nearest to it. What is before and after stays where it is; only the place where one picture gives way to the next moves. */
export function cutsToBeats(seq: Sequence, selection: readonly string[] = []): { ops: SeqOp[]; cuts: number } {
	const beats = beatMarks(seq).map((m) => m.at).sort((a, b) => a - b), ops: SeqOp[] = []; let cuts = 0;
	if (beats.length < 2) return { ops, cuts };
	const reach = Math.min(0.6, (beats[beats.length - 1] - beats[0]) / (beats.length - 1) / 2 + 0.02);
	for (const t of seq.videoTracks) if (!t.locked && !t.hidden) t.clips.forEach((c, i) => {
		const next = t.clips[i + 1], at = end(c); if (!next || Math.abs(next.start - at) > 1e-3 || (selection.length > 1 && !(selection.includes(c.id) && selection.includes(next.id)))) return;
		const best = beats.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a)), d = Math.round((best - at) * seq.fps) / seq.fps; if (Math.abs(best - at) > reach) return;
		cuts++; if (Math.abs(d) > 1e-6) ops.push({ op: 'roll', id: c.id, delta: d });
	});
	return { ops, cuts };
}

// ------------------------------------------------------------------ a voice
export interface VoiceNeeds { above: number; hum: 0 | 50 | 60; rumble: boolean; sharp: boolean; uneven: boolean; level: number }
/** What helps, as effects with their settings. Little where little is needed: a cleaner that has nothing to clean only takes away. */
export function voiceHelp(n: VoiceNeeds): { type: string; params: Effect['params']; why: string }[] {
	return [
		{ type: 'highpass', params: { cutoff: n.rumble ? 100 : 75 }, why: n.rumble ? 'less rumble' : '' },
		...(n.hum ? [{ type: 'dehum', params: { frequency: `${n.hum} Hz` }, why: 'no mains hum' }] : []),
		...(n.above < 48 ? [{ type: 'denoise', params: { amount: n.above < 24 ? 65 : n.above < 34 ? 45 : n.above < 42 ? 30 : 15 }, why: 'less noise' }] : []),
		...(n.sharp ? [{ type: 'deesser', params: { amount: 50 }, why: 'a softer S' }] : []),
		{ type: 'compressor', params: { threshold: Math.max(-40, Math.min(-10, n.level + (n.uneven ? 1 : 5))), ratio: n.uneven ? 3 : 2, attack: 8, release: 120 }, why: n.uneven ? 'more even' : '' },
	];
}
export const voiceOps = (clips: readonly Clip[], n: VoiceNeeds): SeqOp[] => voiceHelp(n).flatMap((h) => clips.flatMap((c): SeqOp[] => [...(c.effects.some((e) => e.type === h.type) ? [{ op: 'remove_effect', id: c.id, effect: h.type } as SeqOp] : []), { op: 'add_effect', ids: [c.id], type: h.type, params: h.params as never }]));
export function voiceWords(n: VoiceNeeds): string {
	const did = voiceHelp(n).map((h) => h.why).filter(Boolean), quality = n.above >= 48 ? 'The recording is clean' : n.above >= 34 ? 'There is a little noise behind the voice' : n.above >= 24 ? 'There is noise behind the voice' : 'There is a lot of noise behind the voice';
	return `${quality} (${n.above} dB below it). ${did.length ? `Set: ${did.join(', ')}.` : 'It needed almost nothing.'}`;
}
