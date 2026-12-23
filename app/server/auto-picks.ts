/**
 * What a model decides for Auto Edit: which sentences carry the video, and where a new chapter begins. It answers with
 * sentence numbers and very short lines, inside a grammar, so a small local model manages it in one go. Without a model
 * the edit is built from the rules alone.
 */
import { z } from 'zod';
import { sentencesOf } from '../shared/pacing';
import type { SaidWord } from '../shared/scenes';
import type { Picks } from './auto-shots';
import { chatJson, grammarSchema, type ChatOptions } from './llm';

const SYSTEM = `You help edit a screen recording into a YouTube video. You get everything that is said, one numbered sentence per line.
You decide what a viewer must not miss. You never write new sentences.

strong: the sentences that carry the video: the promise, a surprise, a warning, the point of the whole thing. Few of them, spread out.
  text: 2 to 7 words of that sentence, exactly as they are said, that work alone in very large type.
weak: sentences that carry nothing: small talk, filler, "so let me just", things said twice.
Answer with JSON only.`;

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Is this short line really made of the words of that sentence, in their order? */
export function fromSentence(line: string, sentence: string): boolean {
	const said = plain(sentence).split(' '), own = plain(line).split(' ').filter(Boolean);
	let i = 0;
	for (const w of own) { const k = said.indexOf(w, i); if (k < 0) return false; i = k + 1; }
	return own.length >= 2;
}

export interface PickResult { picks: Picks; notes: string[]; ms: number; calls: number }
export async function askPicks(words: readonly SaidWord[], o: { route?: ChatOptions['route']; log?: (line: string) => void; cancelled?: () => boolean } = {}): Promise<PickResult> {
	const all = sentencesOf(words), line = (n: number) => all[n].map((w) => w.text).join(' '), t0 = Date.now(), picks: Picks = { strong: [], weak: [], chapters: [] }, notes: string[] = [];
	let calls = 0;
	const ask = async <T,>(content: string, schema: z.ZodType<T>, tokens: number): Promise<T> => {
		calls++;
		const text = await chatJson([{ role: 'system', content: SYSTEM }, { role: 'user', content }], { route: o.route, schemaName: 'picks', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), localEffort: 'off', temperature: 0.2, maxTokens: 1500, localMaxTokens: tokens, timeoutMs: 120000, reasoning: { enabled: false } });
		return schema.parse(JSON.parse(text));
	};
	const block = 45;
	for (let from = 0; from < all.length; from += block) {
		if (o.cancelled?.()) throw new Error('cancelled');
		const to = Math.min(all.length, from + block), length = all[to - 1].at(-1)!.end - all[from][0].start, most = Math.max(1, Math.round(length / 16)), n = z.number().int().min(from).max(to - 1);
		const schema = z.strictObject({ strong: z.array(z.strictObject({ n, text: z.string().min(3).max(52) })).min(1).max(most), weak: z.array(n).max(Math.ceil((to - from) / 3)) });
		const got = await ask(`${Array.from({ length: to - from }, (_, i) => `${from + i}. ${line(from + i)}`).join('\n')}\n\nChoose at most ${most} strong sentences${from === 0 ? '; the first one opens the video' : ''}, and the weak ones.`, schema, 700);
		for (const s of got.strong) picks.strong!.push({ n: s.n, text: fromSentence(s.text, line(s.n)) ? s.text.trim() : undefined });
		picks.weak!.push(...got.weak.filter((k) => !got.strong.some((s) => s.n === k)));
	}
	const length = all.at(-1)!.at(-1)!.end - all[0][0].start;
	// Chapters only help when there is something to find your way in.
	if (length > 100 && all.length > 14) {
		const most = Math.min(7, Math.max(2, Math.round(length / 75))), n = z.number().int().min(1).max(all.length - 3), short = all.map((s, i) => `${i}. ${s.slice(0, 11).map((w) => w.text).join(' ')}`).join('\n');
		const schema = z.strictObject({ chapters: z.array(z.strictObject({ n, title: z.string().min(3).max(30) })).min(2).max(most) });
		const got = await ask(`${short}\n\nWhere does something new begin? Give 2 to ${most} chapters. n: the sentence that opens it. title: 2 to 4 words a viewer would look for, such as "The while loop". No numbers, no "Introduction".`, schema, 500);
		let last = -99;
		for (const c of got.chapters.sort((a, b) => a.n - b.n)) { const at = all[c.n][0].start; if (at - last < 26 || at < 8) continue; last = at; picks.chapters!.push({ n: c.n, title: c.title.replace(/^\d+[.:)]\s*/, '').replace(/[.:]+$/, '').trim() }); }
		if (picks.chapters!.length < 2) picks.chapters = [];
	}
	if (picks.strong!.length) notes.push(`Strong lines: ${picks.strong!.map((s) => `“${s.text ?? line(s.n).slice(0, 40)}”`).join(', ')}`);
	if (picks.chapters!.length) notes.push(`Chapters: ${picks.chapters!.map((c) => c.title).join(' / ')}`);
	return { picks, notes, ms: Date.now() - t0, calls };
}
