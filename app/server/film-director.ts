/**
 * The film director: a brief, facts and pictures → a film plan, written by a small local model.
 *
 *   outline → each chapter on its own → opening → read-through → repairs by code
 *
 * Every step is a short question with an answer the grammar can hold to what exists (picture names, places). A chapter
 * that breaks a craft rule goes back to the model with the reason, twice at most; what is left is mended by code
 * (film-director.ts in shared), so the result always plays.
 */
import { z } from 'zod';
import { assemble, beatsSchema, checkFilm, DirectorBeat, lintBeats, mendBeat, Outline, places, type DirectorNotes } from '../shared/film-director';
import type { FilmIssue, FilmLibrary, FilmPlan } from '../shared/film';
import { chatJson, grammarSchema, type ChatMessage, type ChatOptions } from './llm';

export interface DirectArgs {
	brief: string;
	/** What may be claimed. Numbers and features that are not here are treated as made up. */
	facts?: string[];
	library: FilmLibrary;
	seconds?: number;
	name: string;
	link?: string;
	route?: ChatOptions['route'];
	log?: (line: string) => void;
}
export interface Directed { plan: FilmPlan; outline: Outline; issues: FilmIssue[]; notes: string[]; seconds: number; ms: number; calls: number }

const EXAMPLE = {
	beats: [
		{ say: 'Tutorials lose people the second the code gets too small to read.', scene: { type: 'window', media: 'code', title: 'Can you *read* this?', look: [], mark: [] } },
		{ say: 'And one zoom by hand takes four keyframes. Every single time.', scene: { type: 'statement', text: 'One zoom.\nFour keyframes.\n*Every single time.*', icons: ['curve', 'curve', 'curve', 'curve'] } },
		{ say: 'Here you just talk. It hears the while loop, and the camera is already there.', scene: { type: 'window', media: 'zoom-play', look: [{ on: 'already there', at: 'picture' }], mark: [] } },
		{ say: "You get a list of zooms. Untick the ones you don't like. Hit apply. Done.", scene: { type: 'window', media: 'zoom-list', look: [{ on: 'list of zooms', at: 'Smart Zoom Preview' }, { on: 'Done', at: 'timeline' }], mark: [{ on: 'Hit apply', at: 'Apply' }] } },
		{ say: 'No keyframes. No guessing. Just what you said, matched to what is on screen.', scene: { type: 'switches', text: 'Just *what you said.*', items: [{ label: 'Keyframes', on: 'keyframes', to: 'off' }, { label: 'Guessing', on: 'guessing', to: 'off' }] } },
	],
};
const QUIZ = { say: 'Something in this recording should never go public. You have three seconds.', scene: { type: 'quiz', media: 'leak', question: 'What should *never* go public?', reveal: "Time's up. The API key. And a personal email.", answers: [{ on: 'API key', at: 'API_KEY = "launch_live"', label: 'API key' }, { on: 'personal email', at: 'maya@rocket.dev', label: 'Personal email' }] } };

const SYSTEM = `You write and direct short films for YouTube: product launches and explainers without a presenter. There is only a voice, big type and real screens.

HOW A FILM WORKS
A film is chapters. A chapter is beats. A beat is one thing that is said ("say") and one scene that shows it.
"on" copies 1 to 4 words from "say": the picture moves the moment they are spoken. "at" names a place on the picture, from its list of places.

HOW TO WRITE "say"
- Talk like a person showing a friend something good. Short sentences. Fragments are fine. Say "you".
- One idea per beat, 6 to 24 words. Every beat adds something new.
- A chapter goes: the annoying thing everybody knows. Then what this does about it, on a real screen. Then one detail that proves it.
- Use verbs for what happens on screen: "It zooms in, draws the box, and pulls back out."
- Only claim what is in FACTS. Never invent a number, a feature, a price or a customer.
- No advertising words (revolutionary, seamless, unlock, effortless, powerful). No "imagine", no "introducing", no "in this video".
- Never say "here you can see" or "this shows". Talk about the thing while the picture points at it.

SCENES. Pick the one that shows the idea, and vary them.
- window: a real screen from PICTURES. This is the most important scene: use it for every claim that a picture can prove. look = the camera goes to a place when those words are spoken. mark = an outline is drawn around a place. title = a short question or name above the screen (rare).
- statement: one thought in big type, for the problem or the punchline. text = the 2 to 7 words that matter, never the whole sentence. Put *asterisks* around the one word or phrase that hits. \\n breaks the line. icons = 4 or 6 small drawings, or [].
- switches: things that go off (what nobody needs any more) or on (what you get), as they are named.
- ask: something typed into a prompt bar, then its results land one by one. For AI, search and commands in plain words.
- rapid: 3 to 5 names said fast, each with its own picture.
- stat: one number from FACTS, very big, with its unit.
- terminal: commands being typed.
- quiz: the viewer gets three seconds to find something on a picture. "say" asks, "reveal" answers. Only when a picture really hides something.

EXAMPLE CHAPTER, "It zooms when you talk":
${JSON.stringify(EXAMPLE)}
EXAMPLE QUIZ BEAT:
${JSON.stringify(QUIZ)}

Answer with JSON only.`;

const pictures = (lib: FilmLibrary, ids: string[], full: boolean) => ids.filter((id) => lib.media[id]).map((id) => {
	const m = lib.media[id], p = places(m);
	return `- ${id}${m.kind === 'video' ? ` (video${m.duration ? `, ${m.duration.toFixed(0)} s` : ''})` : ''}: ${m.about ?? 'a screen'}.${full ? ` Places: ${p.length ? p.join(' | ') : 'only "all"'}` : p.length ? ` On it: ${p.slice(0, 5).join(', ')}` : ''}`;
}).join('\n');

/** A short answer to "what is this really about" before the writing starts: most of what thinking gives a small model, at a fixed cost. */
const Idea = z.string().min(20).max(320);

export async function directFilm(a: DirectArgs): Promise<Directed> {
	const t0 = Date.now(), log = a.log ?? (() => undefined), lib = a.library, ids = Object.keys(lib.media), seconds = Math.min(420, Math.max(30, a.seconds ?? 90));
	const facts = (a.facts?.length ? a.facts : a.brief.split(/(?<=[.!?])\s+|\n+/)).map((f) => f.trim()).filter((f) => f.length > 3);
	const known = [a.brief, ...facts, ...ids.flatMap((id) => [lib.media[id].about ?? '', ...places(lib.media[id])])].join('\n');
	const base = `BRIEF: ${a.brief.trim()}\n\nFACTS (the only things you may claim):\n${facts.map((f) => `- ${f}`).join('\n')}`;
	const n = Math.min(7, Math.max(2, Math.round((seconds - 18) / 30))), words = Math.round((3.36 * (seconds - 32 - 5.9 * n)) / n), notes: string[] = [];
	let calls = 0;
	const ask = async <T,>(what: string, content: string, schema: unknown, parse: (x: unknown) => T, o: { tokens?: number; history?: ChatMessage[]; temperature?: number } = {}): Promise<{ value: T; messages: ChatMessage[] }> => {
		const messages: ChatMessage[] = [{ role: 'system', content: SYSTEM }, ...(o.history ?? []), { role: 'user', content }];
		for (let attempt = 1; ; attempt++) {
			const t = Date.now();
			calls++;
			try {
				const text = await chatJson(messages, { route: a.route, schemaName: 'film', schema: {}, mode: 'json', strictSchema: grammarSchema(schema), localEffort: 'off', temperature: o.temperature ?? 0.6, maxTokens: 3500, localMaxTokens: o.tokens ?? 1800, timeoutMs: 240000, reasoning: { enabled: false } });
				const value = parse(JSON.parse(text));
				log(`${what} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
				return { value, messages: [...messages, { role: 'assistant', content: text }] };
			} catch (e) {
				if (attempt >= 3) throw new Error(`${what}: ${e instanceof z.ZodError ? e.issues[0]?.message : e instanceof Error ? e.message : e}`);
				log(`${what}: trying again (${e instanceof Error ? e.message.slice(0, 90) : e})`);
			}
		}
	};

	// 1. What the film is about, in order
	let game: { media: string; find: string } | null = null;
	const picture = z.enum(ids as [string, ...string[]]);
	const outlineSchema = z.toJSONSchema(z.strictObject({ idea: Idea, ...Outline.shape, game: z.union([z.strictObject({ media: picture, find: z.string().max(80) }), z.null()]), chapters: z.array(Outline.shape.chapters.element.extend({ media: z.array(picture).min(1).max(4) })).min(n).max(n) }), { unrepresentable: 'any' });
	const { value: outline } = await ask('Outline', `${base}\n\nPICTURES YOU HAVE:\n${pictures(lib, ids, false)}\n\nPlan a film of about ${seconds} seconds with exactly ${n} chapters. Each chapter is ONE thing it does for the viewer, and names the pictures (by id) that prove it. Put the strongest chapter first and the most surprising one last. Chapter titles are 2 to 5 plain words that say what happens ("It zooms when you talk"), never a category ("Smart zoom").
hook: the first line of the film. A claim the viewer has not heard before, in 4 to 9 words, that the film then proves.
idea: before anything else, one or two sentences: what does this viewer hate today, and which single thing here would make them stop scrolling?
game: one picture on which a viewer could find something in three seconds (a secret left on screen, a mistake, a difference), and what it is. null if no picture has such a thing. Do not force it.
question: a question viewers can answer in the comments in a few words.`, outlineSchema, (x) => { const { idea, game: g, ...rest } = x as { idea?: string; game?: { media: string; find: string } | null }; if (idea) notes.push(`Idea: ${idea}`); game = g ?? null; return Outline.parse(rest); }, { tokens: 1100 });
	notes.push(`Outline: ${outline.chapters.map((c) => c.title).join(' / ')}`);

	// 2. Chapter by chapter, checked and sent back at most twice
	const chapters: DirectorBeat[][] = [], Beats = z.object({ beats: z.array(DirectorBeat).min(1) });
	const write = async (what: string, task: string, media: string[], size: { min: number; max: number }): Promise<DirectorBeat[]> => {
		const schema = beatsSchema(lib, media, size), parse = (x: unknown) => Beats.parse(x).beats;
		let { value: beats, messages } = await ask(what, task, schema, parse);
		for (let round = 1; round <= 2; round++) {
			const wrong = lintBeats(beats, known, lib);
			if (!wrong.length) break;
			notes.push(...wrong.map((w) => `${what}, beat ${w.index + 1}: ${w.message}`));
			const fix = await ask(`${what}, fixing ${wrong.length} point${wrong.length > 1 ? 's' : ''}`, `Fix these and answer with all beats again, changing nothing else:\n${wrong.slice(0, 8).map((w) => `- Beat ${w.index + 1}: ${w.message}`).join('\n')}`, schema, parse, { history: messages.slice(1), temperature: 0.4 });
			if (lintBeats(fix.value, known, lib).length <= wrong.length) { beats = fix.value; messages = fix.messages; } else break;
		}
		return beats.map((b) => mendBeat(b, lib));
	};
	// Which chapter plays the game: the one that shows that picture, else the one closest to the middle.
	const g = game as { media: string; find: string } | null, gameAt = g && lib.media[g.media] ? (outline.chapters.findIndex((c) => c.media.includes(g.media)) + 1 || Math.ceil(n / 2) + 1) - 1 : -1;
	if (g && gameAt >= 0) { notes.push(`Game: ${g.find} (${g.media}, chapter ${gameAt + 1})`); outline.chapters[gameAt].media = [...new Set([g.media, ...outline.chapters[gameAt].media])].slice(0, 4); }
	const used = new Set<string>();
	/** One scene per chapter that is neither a screen nor plain type, matched to what the chapter is about. Without a nudge a small model writes the same two scenes forever. */
	const special = (c: Outline['chapters'][number], i: number): string => {
		const about = `${c.title} ${c.point}`.toLowerCase(), near = facts.filter((f) => f.toLowerCase().split(/\W+/).some((w) => w.length > 5 && about.includes(w))).join(' ');
		if (i === gameAt && g) return `the "quiz" scene on ${g.media}: the viewer has three seconds to find ${g.find}. Make it the first or second beat`;
		const options: [string, boolean, string][] = [
			['element', !!Object.keys(lib.elements ?? {}).length && /draw|graphic|animat|element/.test(about), 'an "element" scene right after the request that made it'],
			['ask', /type|ask|plain|english|prompt|assistant|command|search|describe|word/.test(about), 'an "ask" scene: the request as somebody would type it, then the results landing one by one'],
			['stat', /\d{2,}/.test(near), 'a "stat" scene with the number from FACTS that surprises most'],
			['rapid', (near.match(/,/g)?.length ?? 0) >= 3 && c.media.length > 1, 'a "rapid" scene that names them fast'],
			['switches', true, 'a "switches" scene with what nobody needs any more'],
		];
		const pick = options.find(([name, fits]) => fits && !used.has(name)) ?? options.at(-1)!;
		used.add(pick[0]);
		return pick[2];
	};
	for (const [i, c] of outline.chapters.entries()) {
		const media = [...new Set(c.media.filter((id) => lib.media[id]))];
		const before = chapters.length ? `The chapter before ended with: "${chapters[i - 1].at(-1)!.say}"\n` : '';
		chapters.push(await write(`Chapter ${i + 1}`, `${base}\n\nFILM: "${outline.title}". Chapters: ${outline.chapters.map((x, k) => `${k + 1}. ${x.title}`).join('  ')}\n\nPICTURES FOR THIS CHAPTER:\n${pictures(lib, media, true)}${Object.keys(lib.elements ?? {}).length ? `\nELEMENTS: ${Object.entries(lib.elements!).map(([id, e]) => `${id} (${e.about ?? e.spec.name})`).join(', ')}` : ''}

Write chapter ${i + 1}, "${c.title}": ${c.point}
${before}Do not say the title or a number; the chapter card already does. 4 or 5 beats, about ${Math.max(36, Math.min(90, words))} words in total. At least two "window" beats, each looking at the exact place it talks about. Use ${special(c, i)}. Not two scenes of the same type in a row unless they are windows.${i === gameAt ? '' : ' No quiz.'} The last beat lands: a short line people remember.
idea: first, in one or two sentences: the moment every viewer knows, and which place on which picture proves the answer.`, media, { min: 3, max: 5 }));
		// One game per film, and only where it was planned.
		let seen = i !== gameAt;
		chapters[i] = chapters[i].filter((b) => b.scene.type !== 'quiz' || (!seen && (seen = true)));
	}

	// 3. The opening comes last: only now is it known what there is to promise
	const best = [...new Set(outline.chapters.flatMap((c) => c.media))].slice(0, 6);
	const opening = await write('Opening', `${base}\n\nThe film is written:\n${outline.chapters.map((c, i) => `${i + 1}. ${c.title}: ${chapters[i].map((b) => b.say).join(' ')}`).join('\n')}\n\nPICTURES:\n${pictures(lib, best, true)}\n\nThe film opens with the line "${outline.hook}". Write the 3 beats that come right after it and prove it: each 4 to 14 words, fast, no two about the same thing. At least two are "window" beats on the most striking pictures. One of them says what this is called ("${a.name}") and who it is for.`, best, { min: 3, max: 3 });

	const plan = assemble(outline, opening, chapters, { name: a.name, link: a.link ?? 'Link in the description' } satisfies DirectorNotes);
	const { issues, duration } = checkFilm(plan, lib);
	return { plan, outline, issues, notes, seconds: duration, ms: Date.now() - t0, calls };
}
