/**
 * Music for any timeline: written to its sections, quiet under the voice, over when the video is over.
 *
 * The music itself is made by sidecar/film_sound.py, as for films: synthesised here, so there is no licence to clear. This
 * file decides where it changes (chapters, else markers, else the length), puts it on a track of its own and dips it under
 * speech.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import type { Chapter } from '../shared/film';
import { sentencesOf } from '../shared/pacing';
import { sourceOf, type SaidWord } from '../shared/scenes';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { placeWords, type TWord } from '../shared/transcript';
import { pickAudioTrack } from '../src/pro/quick';
import { activeOf, run } from './auto-build';
import { binOps } from './film';
import { Jobs } from './jobs';
import { sidecar } from './sidecar';

type Mood = NonNullable<Chapter['mood']>;
export interface Section { mood: Mood; start: number; end: number }
export type Energy = 'calm' | 'normal' | 'driving';
export const SCORE_REASON = 'Music for this video';
/** What plays in the parts of a video: how it opens, what its parts take turns in, and what a dense part gets. */
const PALETTE: Record<Energy, { open: Mood; body: Mood[]; dense: Mood }> = {
	calm: { open: 'open', body: ['warm', 'light'], dense: 'light' },
	normal: { open: 'open', body: ['light', 'drive'], dense: 'drive' },
	driving: { open: 'light', body: ['drive', 'rapid'], dense: 'rapid' },
};
/** The same three energies for styles whose music has another character than the launch film's. */
const SOFT: typeof PALETTE = { calm: { open: 'warm', body: ['warm', 'light'], dense: 'light' }, normal: { open: 'warm', body: ['warm', 'light'], dense: 'light' }, driving: { open: 'warm', body: ['light', 'drive'], dense: 'drive' } };
const DARK: typeof PALETTE = { calm: { open: 'tense', body: ['tense', 'warm'], dense: 'light' }, normal: { open: 'tense', body: ['tense', 'light'], dense: 'drive' }, driving: { open: 'tense', body: ['drive', 'tense'], dense: 'rapid' } };
const ELECTRIC: typeof PALETTE = { calm: { open: 'light', body: ['light', 'reveal'], dense: 'drive' }, normal: { open: 'light', body: ['drive', 'light'], dense: 'rapid' }, driving: { open: 'drive', body: ['rapid', 'drive'], dense: 'rapid' } };
/** What a style calls its music → how it is written. */
export const paletteFor = (mood?: string): typeof PALETTE => (!mood ? PALETTE : /dark|tension|tense|dramatic|industrial/.test(mood) ? DARK : /lofi|piano|acoustic|soft|chill|ambient|warm|cinematic|minimal/.test(mood) && !/synth/.test(mood) ? SOFT : /synth|electronic|trap|sports|rock|hype|beat$/.test(mood) ? ELECTRIC : PALETTE);
const BEAT = 0.5, onBeat = (t: number) => Math.round(t / BEAT) * BEAT, end = (c: Clip) => c.start + c.duration, r3 = (n: number) => Math.round(n * 1000) / 1000;
/** How far down the music sits, and how much further while somebody speaks. In a tutorial it stays behind the voice, also in its pauses. */
const LEVELS: Record<Energy, { level: number; duck: number }> = { calm: { level: -16, duck: -8 }, normal: { level: -14, duck: -9 }, driving: { level: -12, duck: -10 } };

/** Where the picture ends: music and leftover sounds don't make a video longer. */
export const pictureEnd = (seq: Sequence) => Math.max(0, ...seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips.filter((c) => c.enabled).map(end)));
/** Where the music changes: at chapters, else at markers, else every half minute or so at the end of a sentence. */
export function sectionsFor(seq: Sequence, words: readonly SaidWord[], energy: Energy, changes: readonly number[] = [], mood?: string): Section[] {
	const length = pictureEnd(seq), pal = paletteFor(mood)[energy];
	if (length < 3) return [];
	const closing = length > 24 ? onBeat(Math.max(length - 9, length * 0.86)) : length;
	const chapters = seq.videoTracks.flatMap((t) => t.clips).filter((c) => sourceOf(c)?.scene.type === 'chapter').map((c) => c.start).sort((a, b) => a - b);
	const marks = chapters.length >= 2 ? chapters : seq.markers.map((m) => m.at).sort((a, b) => a - b);
	let cuts = marks.filter((t) => t > 5 && t < closing - 8);
	if (cuts.length < 2) {
		// No order given: the end of a sentence near every 32 seconds, after an opening of up to 12.
		const ends = sentencesOf(words).map((s) => s[s.length - 1].end + 0.2), near = (t: number) => ends.filter((e) => Math.abs(e - t) < 7).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0] ?? t;
		cuts = [];
		for (let t = Math.min(12, length * 0.2); t < closing - 14; t += 32) cuts.push(near(t));
	}
	const edges = [0, ...new Set(cuts.map(onBeat))].filter((t, i, l) => i === 0 || t - l[i - 1] >= 6), out: Section[] = [], rate = (a: number, b: number) => (changes.filter((t) => t >= a && t < b).length / Math.max(1, b - a)) * 60;
	const usual = rate(0, length);
	edges.forEach((start, i) => {
		const stop = edges[i + 1] ?? closing, turn = pal.body[(i - 1) % pal.body.length];
		out.push({ mood: length < 14 ? pal.body[0] : i === 0 ? pal.open : rate(start, stop) > usual * 1.35 ? pal.dense : turn, start, end: stop });
	});
	if (closing < length) out.push({ mood: 'close', start: closing, end: r3(length) });
	return out;
}
/** When somebody speaks, joined over short breaths so the music does not pump. */
export function speechSpans(words: readonly SaidWord[]): [number, number][] {
	const out: [number, number][] = [];
	for (const w of words) { const last = out[out.length - 1]; if (last && w.start - last[1] < 0.7) last[1] = Math.max(last[1], w.end); else out.push([w.start, w.end]); }
	return out.map(([a, b]) => [r3(Math.max(0, a - 0.08)), r3(b + 0.12)]);
}
/** Clips an earlier run made; one that was changed by hand is somebody's music now. */
const earlier = (seq: Sequence): Clip[] => seq.audioTracks.filter((t) => !t.locked).flatMap((t) => t.clips).filter((c) => c.meta.reason === SCORE_REASON && !c.meta.locked);

/** The ops that put the music file on the timeline, in place of what an earlier run made. */
export function scoreOps(p: Project, seq: Sequence, file: { rel: string; seconds: number }, words: readonly SaidWord[], energy: Energy = 'normal', /** a style that wants more or less of it, in dB */ offset = 0): SeqOp[] {
	const { duck } = LEVELS[energy], level = LEVELS[energy].level + offset, length = pictureEnd(seq), old = earlier(seq), ops: SeqOp[] = [], now = () => applySeqOps(p, ops, 'ai').project;
	if (old.length) ops.push({ op: 'delete', ids: old.map((c) => c.id), ripple: false, alone: true } as SeqOp);
	let item = p.items.find((i) => i.path?.replace(/\\/g, '/') === file.rel)?.id;
	if (!item) { let n = p.items.length + 1; while (p.items.some((i) => i.id === `i${n}`)) n++; item = `i${n}`; ops.push({ op: 'add_item', item: { id: item, name: 'Music for this video', kind: 'audio', path: file.rel, duration: file.seconds, hasAudio: true, hasVideo: false, binId: null } } as unknown as SeqOp); ops.push(...binOps(now(), 'Music', [file.rel])); }
	const s = activeOf(now()), duration = r3(Math.min(length, file.seconds)), track = pickAudioTrack(s, 0, duration);
	ops.push(...track.ops, { op: 'add_clip', track: track.track, at: 0, duration, itemId: item, name: 'Music', audioType: 'music', effects: [{ type: 'volume', params: { level } }], why: SCORE_REASON } as unknown as SeqOp);
	const clip = activeOf(now()).audioTracks.flatMap((t) => t.clips).find((c) => c.meta.reason === SCORE_REASON), spans = speechSpans(words).filter(([a]) => a < duration);
	if (clip && spans.length) ops.push({ op: 'duck', ids: [clip.id], spans, depthDb: duck, attackMs: 180, releaseMs: 420 } as unknown as SeqOp);
	return ops;
}

const seconds = (file: string) => { const b = readFileSync(file).subarray(0, 64); return (b.readUInt32LE(4) + 8 - 44) / b.readUInt32LE(28); };
/** Makes the sound file, or takes the one that was made for the same sections before. */
export async function writeScore(dir: string, sections: readonly Section[], o: { signal?: AbortSignal; log?: (s: string) => void } = {}): Promise<{ rel: string; seconds: number }> {
	const spec = JSON.stringify({ duration: sections[sections.length - 1].end, sections }), id = createHash('sha256').update(`3${spec}`).digest('hex').slice(0, 10), rel = `media/music/score-${id}.wav`, file = path.join(dir, rel);
	if (!existsSync(file)) {
		const work = path.join(dir, 'analysis', 'music'), json = path.join(work, `${id}.json`), wav = path.join(work, `${id}.wav`);
		mkdirSync(work, { recursive: true }); mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(json, spec);
		await sidecar(['cls_sidecar.film_sound', 'music', json, wav], o.log, { signal: o.signal });
		copyFileSync(wav, file);
	}
	return { rel, seconds: seconds(file) };
}

export interface ScoreReport { seconds: number; sections: Section[]; replaced: boolean; speech: number }
type Handler = (body: any, url: URL) => unknown;
export function scoreRoutes(deps: { safeDir: (d: string) => string; emit: (e: unknown) => void; open: (dir: string) => { project: Project; rev: number }; commit: (dir: string, next: Project, note: string) => void }): Record<string, Handler> {
	const jobs = new Jobs<ScoreReport>('score', deps.emit, 'Music is already being made for this project.');
	return {
		'POST /api/v2/score': (b) => {
			const o = z.object({ dir: z.string(), energy: z.enum(['calm', 'normal', 'driving']).default('normal') }).parse(b), dir = deps.safeDir(o.dir);
			return jobs.start(dir, async ({ log, signal }) => {
				const doc = deps.open(dir), seq = activeOf(doc.project), rev = doc.rev, list = path.join(dir, 'words.json');
				const words = existsSync(list) ? (placeWords((JSON.parse(readFileSync(list, 'utf8')) as { words: TWord[] }).words, seq, doc.project.items) as SaidWord[]) : [];
				const changes = (await import('../shared/pacing')).pacingOf(doc.project, seq).changes.map((c) => c.t), sections = sectionsFor(seq, words, o.energy, changes);
				if (!sections.length) throw new Error('There is no picture on this timeline yet. Music is written to the length of the video.');
				log(`Writing ${Math.round(sections[sections.length - 1].end)} seconds of music in ${sections.length} part${sections.length > 1 ? 's' : ''}`);
				const file = await writeScore(dir, sections, { signal });
				if (signal.aborted) throw new Error('cancelled');
				if (deps.open(dir).rev !== rev) throw new Error('The timeline changed while the music was made. Start it again; it will be quick.');
				log('Laying it under the voice');
				const replaced = earlier(seq).length > 0;
				deps.commit(dir, run(doc.project, scoreOps(doc.project, seq, file, words, o.energy)), 'Music for this video');
				return { seconds: file.seconds, sections, replaced, speech: words.length };
			}, (r) => `Music in ${r.sections.length} part${r.sections.length > 1 ? 's' : ''}${r.speech ? ', quiet under your voice' : ''}`);
		},
		'POST /api/v2/score/status': jobs.status,
		'POST /api/v2/score/cancel': jobs.cancel,
	};
}
