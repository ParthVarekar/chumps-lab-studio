/**
 * What a model decides for Auto Edit: which sentences carry the video, and where a new chapter begins. It answers with
 * sentence numbers and very short lines, inside a grammar, so a small local model manages it in one go. Without a model
 * the edit is built from the rules alone.
 */
import { z } from 'zod';
import { sentencesOf } from '../shared/pacing';
import type { SaidWord } from '../shared/scenes';
import type { Picks } from './auto-shots';
import { chatJson, grammarSchema, type ChatMessage, type ChatOptions } from './llm';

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

/** Only the local model is held to the form of the answer word by word. The others now and then give one line too many or a number that doesn't exist: what is usable of their answer is used. */
const usable = (raw: unknown, lists: Record<string, { item: z.ZodType; most: number; tidy?: (x: Record<string, unknown>) => unknown }>) => Object.fromEntries(Object.entries(lists).map(([name, { item, most, tidy }]) => {
	const list = (raw as Record<string, unknown> | null)?.[name];
	return [name, (Array.isArray(list) ? list : []).map((x) => (tidy && x && typeof x === 'object' ? tidy(x as Record<string, unknown>) : x)).filter((x) => item.safeParse(x).success).slice(0, most)];
}));
const short = (v: unknown, words: number, letters: number) => { let s = String(v ?? '').split(/\s+/).slice(0, words); while (s.length > 1 && s.join(' ').length > letters) s = s.slice(0, -1); return s.join(' '); };

export interface PickResult { picks: Picks; notes: string[]; ms: number; calls: number }
export async function askPicks(words: readonly SaidWord[], o: { route?: ChatOptions['route']; log?: (line: string) => void; cancelled?: () => boolean; /** Somebody else than llm.ts answers: messages and the form of the answer in, JSON out. */ ask?: (messages: ChatMessage[], schema: unknown) => Promise<string> } = {}): Promise<PickResult> {
	const all = sentencesOf(words), line = (n: number) => all[n].map((w) => w.text).join(' '), t0 = Date.now(), picks: Picks = { strong: [], weak: [], chapters: [] }, notes: string[] = [];
	let calls = 0;
	const ask = async <T,>(content: string, schema: z.ZodType<T>, tokens: number, lists: Parameters<typeof usable>[1]): Promise<T> => {
		calls++;
		const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content }], form = grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), text = o.ask ? await o.ask(messages, form) : await chatJson(messages, { route: o.route, schemaName: 'picks', schema: {}, mode: 'json', strictSchema: form, localEffort: 'off', temperature: 0.2, maxTokens: 1500, localMaxTokens: tokens, timeoutMs: 120000, reasoning: { enabled: false } });
		try { return schema.parse(usable(JSON.parse(text), lists)); } catch { throw new Error('the answer was not in the form that was asked for'); }
	};
	const block = 45;
	for (let from = 0; from < all.length; from += block) {
		if (o.cancelled?.()) throw new Error('cancelled');
		const to = Math.min(all.length, from + block), length = all[to - 1].at(-1)!.end - all[from][0].start, most = Math.max(1, Math.round(length / 16)), n = z.number().int().min(from).max(to - 1);
		const one = z.strictObject({ n, text: z.string().min(3).max(52) }), weakest = Math.ceil((to - from) / 3), schema = z.strictObject({ strong: z.array(one).min(1).max(most), weak: z.array(n).max(weakest) });
		const got = await ask(`${Array.from({ length: to - from }, (_, i) => `${from + i}. ${line(from + i)}`).join('\n')}\n\nChoose at most ${most} strong sentences${from === 0 ? '; the first one opens the video' : ''}, and the weak ones.`, schema, 700, { strong: { item: one, most, tidy: (x) => ({ n: x.n, text: short(x.text, 7, 52) }) }, weak: { item: n, most: weakest } });
		for (const s of got.strong) picks.strong!.push({ n: s.n, text: fromSentence(s.text, line(s.n)) ? s.text.trim() : undefined });
		picks.weak!.push(...got.weak.filter((k) => !got.strong.some((s) => s.n === k)));
	}
	const length = all.at(-1)!.at(-1)!.end - all[0][0].start;
	// Chapters only help when there is something to find your way in.
	if (length > 100 && all.length > 14) {
		const most = Math.min(7, Math.max(2, Math.round(length / 75))), n = z.number().int().min(1).max(all.length - 3), openings = all.map((s, i) => `${i}. ${s.slice(0, 11).map((w) => w.text).join(' ')}`).join('\n');
		const one = z.strictObject({ n, title: z.string().min(3).max(30) }), schema = z.strictObject({ chapters: z.array(one).min(2).max(most) });
		// The edit is good without chapters too: if they fail it goes on without them, and says so.
		const got = await ask(`${openings}\n\nWhere does something new begin? Give 2 to ${most} chapters. n: the sentence that opens it. title: 2 to 4 words a viewer would look for, such as "The while loop". No numbers, no "Introduction".`, schema, 500, { chapters: { item: one, most, tidy: (x) => ({ n: x.n, title: short(x.title, 5, 30) }) } }).catch((e: Error) => { if (o.cancelled?.()) throw e; notes.push(`No chapters this time (${e.message.split('\n')[0].slice(0, 120)})`); return { chapters: [] }; });
		let last = -99;
		for (const c of got.chapters.sort((a, b) => a.n - b.n)) { const at = all[c.n][0].start; if (at - last < 26 || at < 8) continue; last = at; picks.chapters!.push({ n: c.n, title: c.title.replace(/^\d+[.:)]\s*/, '').replace(/[.:]+$/, '').trim() }); }
		if (picks.chapters!.length < 2) picks.chapters = [];
	}
	if (picks.strong!.length) notes.push(`Strong lines: ${picks.strong!.map((s) => `“${s.text ?? line(s.n).slice(0, 40)}”`).join(', ')}`);
	if (picks.chapters!.length) notes.push(`Chapters: ${picks.chapters!.map((c) => c.title).join(' / ')}`);
	return { picks, notes, ms: Date.now() - t0, calls };
}
