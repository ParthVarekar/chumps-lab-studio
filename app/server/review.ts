/**
 * Going through an edit: the last one that was saved, or one that is only proposed (`ops`). The editor and this file work
 * out the same list from the same two states (shared/review.ts), so only the names of the turned down edits travel.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isAnimated } from '@cls/engine/src/seq/keyframes';
import { activeSequence, allTracks, Project } from '@cls/engine/src/seq/schema';
import { keep, outside, review, type Review } from '../shared/review';
import type { SaidWord } from '../shared/scenes';
import { applySeqOps, SeqOp } from '../shared/seqops';
import { placeWords, type TWord } from '../shared/transcript';
import { loadContext } from './context';
import { pictureEnd, SCORE_REASON, speechSpans, writeScore, type Section } from './score';
import { stepStudioHistory, type StudioHistory } from './studio';

export const ReviewInput = z.object({ dir: z.string(), ops: z.array(SeqOp).min(1).max(5000).optional().describe('a proposal that is not saved yet; without it, the last saved edit') });
export const ReviewDecision = ReviewInput.extend({
	expectedRev: z.number().int(),
	reject: z.array(z.string()).max(5000).default([]).describe('ids of the edits to take back'),
	lock: z.array(z.string()).max(5000).default([]).describe('ids of edits the AI must not change later'),
	only: z.array(z.string()).max(5000).optional().describe('keep edits of these clips only (ids from before the edit)'),
	keepAudio: z.boolean().default(false).describe('leave the audio tracks as they were'),
	note: z.string().max(280).optional(),
});
export type ReviewDecision = z.infer<typeof ReviewDecision>;

export interface States { saved: boolean; before: Project; after: Project; note: string }
export function statesOf(project: Project, history: StudioHistory, ops?: z.infer<typeof SeqOp>[]): States {
	if (ops) {
		const r = applySeqOps(project, ops, 'ai'), bad = r.notes.find((n) => !n.ok);
		if (bad) throw new Error(`This proposal no longer fits the timeline: ${bad.message}`);
		return { saved: false, before: project, after: r.project, note: '' };
	}
	const last = history.undo.at(-1), before = stepStudioHistory(project, history, 'undo');
	if (!last || !before) throw new Error('There is no edit to go through yet.');
	return { saved: true, before, after: project, note: last.note };
}

/** Music written for the video is written again when time came back: the same parts, at the moments they belong to now. */
async function refitMusic(dir: string, p: Project, moved: (t: number) => number, words: readonly TWord[]): Promise<Project> {
	const seq = activeSequence(p), clip = allTracks(seq).flatMap((t) => t.clips).find((c) => c.meta.reason === SCORE_REASON), item = p.items.find((i) => i.id === clip?.itemId), id = item?.path?.match(/score-([0-9a-f]+)\.wav$/)?.[1], spec = path.join(dir, 'analysis', 'music', `${id}.json`);
	if (!clip || !item || !id || !existsSync(spec)) return p;
	const old = (JSON.parse(readFileSync(spec, 'utf8')) as { sections: Section[] }).sections, length = Math.round(pictureEnd(seq) * 1000) / 1000, at = (t: number) => Math.min(length, Math.round(moved(t) * 1000) / 1000);
	const sections = old.map((s, i) => ({ ...s, start: i ? at(s.start) : 0, end: i === old.length - 1 ? length : at(s.end) })).filter((s) => s.end - s.start > 0.5), file = await writeScore(dir, sections);
	const next = structuredClone(p), s = activeSequence(next), c = allTracks(s).flatMap((t) => t.clips).find((x) => x.id === clip.id)!;
	let known = next.items.find((i) => i.path?.replace(/\\/g, '/') === file.rel)?.id;
	if (!known) { let n = next.items.length + 1; while (next.items.some((i) => i.id === `i${n}`)) n++; known = `i${n}`; next.items.push({ ...structuredClone(item), id: known, path: file.rel, duration: file.seconds }); }
	Object.assign(c, { itemId: known, srcIn: 0, duration: Math.min(length, file.seconds) });
	if (item.id !== known) next.items = next.items.filter((i) => i.id !== item.id);
	// Quieter under every word, those that are back too.
	const level = c.effects.find((e) => e.type === 'volume'), v = level?.params.level, spans = speechSpans(placeWords(words, s, next.items) as SaidWord[]).filter(([a]) => a < c.duration);
	if (!level || !isAnimated(v) || !spans.length) return next;
	const values = v.kf.map((k) => Number(k.v)), top = Math.max(...values);
	level.params.level = top;
	return applySeqOps(next, [{ op: 'duck', ids: [c.id], spans, depthDb: Math.round((top - Math.min(...values)) * 10) / 10, attackMs: 180, releaseMs: 420 } as SeqOp], 'ai').project;
}

export interface Decided { project: Project; list: Review; out: Set<string>; kept: number }
/** The edit without what was turned down, ready to be saved. */
export async function decide(dir: string, s: States, d: ReviewDecision): Promise<Decided> {
	const words = loadContext(dir).words as readonly TWord[], list = review(s.before, s.after, words);
	if (list.whole) throw new Error(list.whole);
	const known = new Set(list.items.map((i) => i.id)), strange = [...d.reject, ...d.lock].find((id) => !known.has(id));
	if (strange) throw new Error(`There is no edit called "${strange}" in this review.`);
	const out = new Set([...d.reject, ...outside(list, { only: d.only, keepAudio: d.keepAudio })]), k = keep(list, out, { words, keepAudio: d.keepAudio, locked: new Set(d.lock) });
	const project = k.longer > 0.3 ? await refitMusic(dir, k.project, k.moved, words) : k.project;
	return { project: Project.parse(project), list, out, kept: list.items.length - out.size };
}
