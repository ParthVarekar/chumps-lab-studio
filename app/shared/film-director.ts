/**
 * Everything a small model needs to direct a film, without the model: a short menu of scenes, checks in plain words,
 * and repairs that always end in a plan that plays.
 *
 * The model only decides what is said, which scene shows it and what to point at. Sizes, line breaks, colours, music,
 * chapter cards, the roadmap and the end card come from here; timing, layout, camera and sound from compileFilm().
 */
import { z } from 'zod';
import { CLIP_COLORS, plainText, type ClipColor } from '@cls/engine/src/film/kit';
import { TILE_KINDS } from '@cls/engine/src/film/tiles';
import { compileFilm, FilmPlan, phraseAt, voiceLines, type Beat, type FilmIssue, type FilmLibrary, type MediaEntry, type Scene, type Voice } from './film';

// ------------------------------------------------------------------ what the model writes
const Phrase = z.string().min(2).max(40).describe('1 to 4 words copied from "say", exactly as spoken there');
const Point = z.strictObject({ on: Phrase, at: z.string().max(80) });
/** The menu. Fewer fields than the real scenes: a weak model fills in only what changes the meaning. */
export const DirectorScenes = {
	statement: z.strictObject({ type: z.literal('statement'), text: z.string().min(2).max(64), icons: z.array(z.enum(TILE_KINDS)).max(6) }),
	window: z.strictObject({ type: z.literal('window'), media: z.string(), title: z.string().max(34).optional(), look: z.array(Point).max(3), mark: z.array(Point.extend({ label: z.string().max(22).optional() })).max(2) }),
	quiz: z.strictObject({ type: z.literal('quiz'), media: z.string(), question: z.string().max(40), reveal: z.string().max(120), answers: z.array(Point.extend({ label: z.string().max(22) })).min(1).max(3) }),
	ask: z.strictObject({ type: z.literal('ask'), prompt: z.string().max(70), answers: z.array(z.strictObject({ label: z.string().max(34), detail: z.string().max(10).optional().describe('a time or an amount, e.g. 0:09') })).min(2).max(4) }),
	switches: z.strictObject({ type: z.literal('switches'), text: z.string().max(34).optional(), items: z.array(z.strictObject({ label: z.string().max(24), on: Phrase, to: z.enum(['on', 'off']) })).min(2).max(4) }),
	rapid: z.strictObject({ type: z.literal('rapid'), items: z.array(z.strictObject({ label: z.string().max(14), on: Phrase, media: z.string(), at: z.string().max(80).optional() })).min(2).max(5) }),
	terminal: z.strictObject({ type: z.literal('terminal'), lines: z.array(z.strictObject({ cmd: z.string().max(44), result: z.string().max(40).optional(), on: Phrase })).min(1).max(4) }),
	stat: z.strictObject({ type: z.literal('stat'), value: z.string().max(5), unit: z.string().max(22), text: z.string().max(44).optional() }),
	element: z.strictObject({ type: z.literal('element'), element: z.string(), text: z.string().max(34).optional() }),
} as const;
export type DirectorSceneType = keyof typeof DirectorScenes;
export const DirectorScene = z.discriminatedUnion('type', [DirectorScenes.statement, DirectorScenes.window, DirectorScenes.quiz, DirectorScenes.ask, DirectorScenes.switches, DirectorScenes.rapid, DirectorScenes.terminal, DirectorScenes.stat, DirectorScenes.element]);
export type DirectorScene = z.infer<typeof DirectorScene>;
export const DirectorBeat = z.strictObject({ say: z.string().min(2).max(230), scene: DirectorScene });
export type DirectorBeat = z.infer<typeof DirectorBeat>;

export const Outline = z.strictObject({
	title: z.string().min(4).max(60),
	hook: z.string().min(4).max(70).describe('the first spoken line: a claim or a result, at most 9 words'),
	chapters: z.array(z.strictObject({ title: z.string().min(3).max(30), point: z.string().max(200), media: z.array(z.string()).max(4) })).min(2).max(7),
	question: z.string().max(100).describe('a question viewers can answer in one word or line, at most 10 words'),
});
export type Outline = z.infer<typeof Outline>;

/** The pictures of a chapter as the model sees them: what it is, and every place that can be pointed at. */
export const places = (m: MediaEntry): string[] => {
	const reads = [...(m.reads ?? [])].filter((r) => r.text.trim().length > 2 && r.text.length <= 60 && r.box.w > 0.02).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).slice(0, 14).map((r) => r.text.trim());
	return [...new Set([...Object.keys(m.regions ?? {}).filter((k) => !/^(clip|tick|style|accept)\d/.test(k)), ...reads])];
};

/** JSON schema for one chapter's beats in which only pictures and places that exist can be written. */
export function beatsSchema(lib: FilmLibrary, media: string[], count: { min: number; max: number }): unknown {
	const have = media.filter((id) => lib.media[id]), stills = have.length ? have : Object.keys(lib.media).slice(0, 6), at = [...new Set(['all', ...stills.flatMap((id) => places(lib.media[id]))])];
	const m = z.enum(stills as [string, ...string[]]), p = z.enum(at as [string, ...string[]]), point = z.strictObject({ on: Phrase, at: p }), D = DirectorScenes;
	const scenes = [
		D.statement, D.window.extend({ media: m, look: z.array(point).max(3), mark: z.array(point.extend({ label: z.string().max(22).optional() })).max(2) }),
		D.quiz.extend({ media: m, answers: z.array(point.extend({ label: z.string().max(22) })).min(1).max(3) }), D.ask, D.switches, D.terminal, D.stat,
		...(stills.length > 1 ? [D.rapid.extend({ items: z.array(z.strictObject({ label: z.string().max(14), on: Phrase, media: m, at: p.optional() })).min(2).max(5) })] : []),
		...(Object.keys(lib.elements ?? {}).length ? [D.element.extend({ element: z.enum(Object.keys(lib.elements!) as [string, ...string[]]) })] : []),
	];
	return z.toJSONSchema(z.strictObject({ idea: z.string().min(10).max(320), beats: z.array(z.strictObject({ say: z.string().min(2).max(230), scene: z.union(scenes as never) })).min(count.min).max(count.max) }), { unrepresentable: 'any' });
}

// ------------------------------------------------------------------ from the model's words to a plan
const COLORS = Object.keys(CLIP_COLORS) as ClipColor[];
const NUMBER = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const lineCount = (text: string) => text.split('\n').filter((l) => l.trim()).length;
/** The largest size that suits the length: two words fill the frame, a sentence stays readable. */
export const typeSize = (text: string, icons = 0) => { const longest = Math.max(...plainText2(text).map((l) => l.length), 4); return Math.round(Math.max(icons ? 130 : 140, Math.min(icons ? 190 : 330, (icons ? 1000 : 1660) / (0.53 * longest)))); };
const plainText2 = (text: string) => text.split('\n').map(plainText).filter(Boolean);
/** Short lines read faster than one long one: break a long statement near its middle, after a comma or before a small word. */
export const broken = (text: string) => {
	const t = text.replace(/\\n/g, '\n').trim();
	if (t.includes('\n') || plainText(t).length <= 18) return t;
	const words = t.split(/\s+/), total = plainText(t).length;
	let best = 0, score = Infinity, run = 0;
	for (let i = 0; i < words.length - 1; i++) { run += plainText(words[i]).length + 1; const s = Math.abs(run - total / 2) - (/[,.:;?!]\*?$/.test(words[i]) ? 7 : 0) + (words[i + 1].length <= 1 ? 3 : 0); if (s < score) { score = s; best = i + 1; } }
	// A *marked* run that crosses the break is marked on both sides.
	const a = words.slice(0, best).join(' '), b = words.slice(best).join(' '), open = (a.match(/\*/g)?.length ?? 0) % 2 === 1;
	return `${a}${open ? '*' : ''}\n${open ? '*' : ''}${b}`;
};

/** One beat from the model → one or two beats of the plan (a quiz asks, then answers). */
export function toBeats(id: string, b: DirectorBeat): Beat[] {
	const s = b.scene, say = b.say.trim();
	switch (s.type) {
		case 'statement': { const text = broken(s.text), tiles = s.icons.length >= 3 ? s.icons : []; return [{ id, say, scene: { type: 'statement', text, size: typeSize(text, tiles.length), lines: Math.min(4, Math.max(lineCount(text), tiles.length ? 3 : 1)), ...(tiles.length ? { tiles } : {}) } }]; }
		case 'window': return [{ id, say, hold: 0.3, scene: { type: 'window', media: s.media, ...(s.title ? { text: s.title } : {}), look: s.look.map((l) => ({ ...l, fill: l.at === 'all' ? undefined : 0.8 })), mark: s.mark } }];
		case 'quiz': return [
			{ id, say, hold: 3.35, scene: { type: 'quiz', media: s.media, question: s.question, seconds: 3 } },
			{ id: `${id}a`, say: s.reveal, hold: 0.9, scene: { type: 'quiz', media: s.media, question: s.question, seconds: 0, answers: s.answers } },
		];
		case 'ask': return [{ id, say, hold: 0.7, scene: { type: 'ask', prompt: s.prompt, typeOn: 0.1, edits: s.answers } }];
		case 'switches': return [{ id, say, hold: 0.3, scene: { type: 'switches', text: s.text, items: s.items } }];
		case 'rapid': return [{ id, say, hold: 0.5, scene: { type: 'rapid', items: s.items.map((i) => ({ label: i.label, on: i.on, media: i.media, crop: i.at && i.at !== 'all' ? i.at : undefined })) } }];
		case 'terminal': return [{ id, say, hold: 0.6, scene: { type: 'terminal', title: 'terminal', lines: s.lines } }];
		case 'stat': return [{ id, say, hold: 0.4, scene: { type: 'stat', value: s.value, unit: s.unit, sub: s.text } }];
		case 'element': return [{ id, say, hold: 0.4, scene: { type: 'element', element: s.element, text: s.text, size: 860 } }];
	}
}

/** `link`: where viewers should go; empty when there is nowhere to send them. */
export interface DirectorNotes { name: string; link: string }
/** Opening, numbered chapters, closing: the structure that every film gets, whoever wrote the words. */
export function assemble(outline: Outline, opening: DirectorBeat[], chapters: DirectorBeat[][], notes: DirectorNotes): FilmPlan {
	const n = outline.chapters.length, grounds = ['ink', ...COLORS.slice(0, 6)] as const, game = chapters.findIndex((c) => c.some((b) => b.scene.type === 'quiz'));
	// The second half of the claim is the half that matters: it gets the colour.
	const lines = broken(outline.hook).split('\n'), claim = lines.length > 1 && !outline.hook.includes('*') ? [...lines.slice(0, -1), `*${lines.at(-1)}*`].join('\n') : lines.join('\n');
	const hook: Beat = { id: 'h1', say: outline.hook.replace(/\*/g, ''), lead: 0, scene: { type: 'statement', text: claim, size: typeSize(claim, 0), lines: Math.max(1, lineCount(claim)) } };
	const open = opening.flatMap((b, i) => toBeats(`h${i + 2}`, b).map((x) => ({ ...x, ground: x.scene.type === 'statement' ? grounds[(i % 6) + 1] : undefined })));
	const visit = [...(game >= 0 ? [{ on: `Number ${NUMBER[game]}`, chapter: game + 1 }] : []), { on: `number ${NUMBER[n - 1]}#1`, chapter: n }].filter((v, i, a) => a.findIndex((w) => w.chapter === v.chapter) === i);
	const last = outline.chapters[n - 1].title.replace(/[.!?]+$/, ''), count = NUMBER[n - 1];
	const roadmap: Beat = { id: 'map', hold: 0.15, say: `${cap(count)} things. ${game >= 0 && game !== n - 1 ? `Number ${NUMBER[game]} is a game. ` : ''}And number ${count}: ${last.charAt(0).toLowerCase()}${last.slice(1)}.`, scene: { type: 'chapters', visit } };
	const question = `${outline.question.trim().replace(/[?.!\s]+$/, '')}?`;
	const initials = notes.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'CL';
	return {
		title: outline.title,
		chapters: [
			{ ground: 'ink', color: COLORS[(n - 1) % 7], mood: 'open', beats: [hook, ...open, roadmap] },
			...outline.chapters.map((c, i) => ({
				title: c.title.replace(/[.]+$/, ''), color: COLORS[i % 7], intro: `${i === n - 1 ? 'And number' : 'Number'} ${NUMBER[i]}. ${c.title.replace(/[.!?]+$/, '')}.`,
				mood: (i === game ? 'tense' : i === n - 1 ? 'reveal' : i % 2 ? 'drive' : 'light') as 'tense' | 'reveal' | 'drive' | 'light',
				beats: chapters[i].flatMap((b, k) => toBeats(`${'abcdefg'[i]}${k + 1}`, b)),
			})),
			{ ground: 'ink' as const, color: COLORS[(n - 1) % 7], mood: 'close' as const, beats: [{ id: 'end', say: `${notes.name}. ${notes.link ? 'The link is in the description. ' : ''}And tell me, ${question.charAt(0).toLowerCase()}${question.slice(1)}`, hold: 5.2, scene: { type: 'end' as const, name: notes.name.slice(0, 28), mark: initials, line: notes.link.slice(0, 50), ...(notes.link ? { lineOn: 'The link' } : {}), question } }] },
		],
	};
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ a stand-in voice, so a plan can be checked before anything is recorded
export function guessVoice(plan: FilmPlan): Voice {
	return Object.fromEntries(voiceLines(plan).map(({ id, say }) => {
		let t = 0.05; // measured on 69 lines of the film voice: within 0.2 s of the real length
		const words = say.split(/\s+/).filter(Boolean).map((text) => { const start = t, end = t + 0.03 + 0.0532 * text.length; t = end + (/[.?!]$/.test(text) ? 0.13 : /[,;:]$/.test(text) ? 0.1 : 0.022); return { text, start: +start.toFixed(3), end: +end.toFixed(3) }; });
		return [id, { file: '', duration: +t.toFixed(2), words, levels: [] }];
	}));
}

// ------------------------------------------------------------------ checks a director would make, in plain words
const HYPE = /\b(revolutioni[sz]\w*|game[- ]chang\w*|unlock\w*|seamless\w*|effortless\w*|elevat\w*|supercharg\w*|cutting[- ]edge|next[- ]level|unleash\w*|dive in|delve|harness\w*|empower\w*|state[- ]of[- ]the[- ]art|mind[- ]blowing|incredibl\w*|amazing\w*|say goodbye|look no further|transform your)\b/i;
/** Subjects of the worked example in the prompt. A small model likes to borrow them for films about something else. */
const BORROWED = [/key ?frames?/i, /\bAPI keys?\b/i, /personal e-?mail/i, /smart zoom/i, /tick(?:ed)? box/i];
const count = (s: string) => s.split(/\s+/).filter(Boolean).length;
const WORDS_TO_DIGITS: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', ninety: '90', hundred: '100', thousand: '1000', million: '1000000', billion: '1000000000' };
const numbersIn = (s: string) => new Set([...(s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')), ...s.toLowerCase().split(/[^a-z]+/).filter((w) => w in WORDS_TO_DIGITS).map((w) => WORDS_TO_DIGITS[w])]);

/** Craft problems in one chapter of model output. Each message says what to change. */
export function lintBeats(beats: DirectorBeat[], known: string, lib: FilmLibrary): { index: number; message: string }[] {
	const out: { index: number; message: string }[] = [], facts = numbersIn(known);
	beats.forEach((b, index) => {
		const add = (message: string) => out.push({ index, message }), s = b.scene, words = count(b.say);
		if (words > 34) add(`"say" has ${words} words. Keep it under 30, or split it into two beats.`);
		for (const w of BORROWED) if (w.test(b.say) && !w.test(known)) add(`"${w.exec(b.say)![0]}" comes from the example, not from this film. Talk about what is in FACTS.`);
		if (HYPE.test(b.say)) add(`"${HYPE.exec(b.say)![0]}" is an advertising word. Say what it does instead.`);
		for (const n of numbersIn(`${b.say} ${s.type === 'stat' ? s.value : ''}`)) if (!facts.has(n) && Number(n) > 3) add(`the number ${n} is not in the facts. Remove it or use a number from the facts.`);
		if (s.type === 'statement' && count(plainText(s.text)) > 9) add('the statement has too many words on screen. Pick the 2 to 7 that matter.');
		if (s.type === 'window' && !s.look.length && !s.mark.length && words > 8) add('nothing is pointed at. Add a "look" at the place you talk about, on the words that name it.');
		if (s.type === 'window') { const names = new Set(['all', ...places(lib.media[s.media] ?? { file: '', kind: 'image' })]); for (const p of [...s.look, ...s.mark]) if (!names.has(p.at)) add(`"${s.media}" has no place called "${p.at}". Its places: ${[...names].slice(0, 12).join(', ')}.`); }
		for (const p of pointsOf(s)) if (!said(p.on, s.type === 'quiz' ? s.reveal : b.say)) add(`"${p.on}" is not said in this beat. "on" must copy words from "${s.type === 'quiz' ? 'reveal' : 'say'}".`);
		if (s.type === 'window') {
			// Words about one thing over a picture of another: point at the picture that fits.
			const fits = (id: string) => overlapOf(b.say, `${lib.media[id]?.about ?? ''} ${places(lib.media[id] ?? { file: '', kind: 'image' }).join(' ')}`), mine = fits(s.media), better = Object.keys(lib.media).map((id) => ({ id, f: fits(id) })).sort((x, y) => y.f - x.f)[0];
			if (mine === 0 && better && better.f >= 2) add(`the picture "${s.media}" has nothing to do with these words. "${better.id}" fits better (${lib.media[better.id].about}).`);
		}
		if (index > 1 && [0, 1, 2].every((k) => beats[index - k].scene.type === 'statement')) add('three type-only scenes in a row. Show a picture here.');
		if (index > 0 && plainText(b.say).toLowerCase() === plainText(beats[index - 1].say).toLowerCase()) add('this repeats the line before it.');
	});
	return out;
}
const SMALL = new Set('the and that this with your you for from what when have has are was not can its it’s they them then than into over just only every each about before after more most very here there where which while will would does did done get got gets one two three nobody everybody something anything out all any how now new too see say way who why let put use try off yes day lot him her his she our own'.split(' '));
/** How many telling words a line shares with a description. */
const overlapOf = (say: string, about: string) => { const a = new Set(bare(about).split(/\s+/).filter((w) => w.length > 2 && !SMALL.has(w)).map((w) => w.slice(0, 5))); return new Set(bare(say).split(/\s+/).filter((w) => w.length > 2 && !SMALL.has(w) && a.has(w.slice(0, 5))).map((w) => w.slice(0, 5))).size; };
const pointsOf = (s: DirectorScene): { on: string }[] => (s.type === 'window' ? [...s.look, ...s.mark] : s.type === 'quiz' ? s.answers : s.type === 'switches' || s.type === 'rapid' ? s.items : s.type === 'terminal' ? s.lines : []);
const spoken = (say: string) => say.split(/\s+/).filter(Boolean).map((text, i) => ({ text, start: i, end: i + 1 }));
const said = (on: string, say: string) => !!phraseAt(spoken(say), on);

// ------------------------------------------------------------------ repairs: whatever the model left wrong is made to work
const bare = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim();
const overlap = (a: string, b: string) => { const x = new Set(bare(a).split(/\s+/).filter((w) => w.length > 1)), y = bare(b).split(/\s+/); return x.size ? y.filter((w) => x.has(w) || [...x].some((q) => q.length > 3 && (w.startsWith(q.slice(0, 4)) || q.startsWith(w.slice(0, 4))))).length / Math.max(x.size, 1) : 0; };

/** Words that are really spoken and mean the same moment: the closest run of words, or an even share of the line. */
export function nearestPhrase(on: string, say: string, part: number): string {
	if (said(on, say)) return on;
	const words = say.split(/\s+/).filter(Boolean);
	let best = '', score = 0;
	for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= words.length; i++) { const run = words.slice(i, i + n).join(' '), s = overlap(on, run) - n * 0.02; if (s > score && bare(run)) { score = s; best = run; } }
	if (score >= 0.3) return best;
	const at = Math.min(words.length - 1, Math.max(0, Math.round(part * (words.length - 1))));
	return words.slice(at, at + 2).find((w) => bare(w)) ?? words[0];
}
export function nearestPlace(at: string, m: MediaEntry): string {
	const names = places(m), all = [...Object.keys(m.regions ?? {}), ...(m.reads ?? []).map((r) => r.text)];
	if (at === 'all' || all.includes(at)) return at;
	const hit = names.map((n) => ({ n, s: Math.max(overlap(at, n), bare(n).length > 3 ? overlap(n, at) * 0.95 : 0, bare(n).includes(bare(at)) && bare(at).length > 2 ? 0.9 : 0) })).sort((a, b) => b.s - a.s)[0];
	return hit && hit.s >= 0.5 ? hit.n : 'all';
}
/** A beat that compiles: phrases that are said, places that exist, at least one move inside a long shot. */
export function mendBeat(b: DirectorBeat, lib: FilmLibrary): DirectorBeat {
	const scene = structuredClone(b.scene) as DirectorScene, clean = b.say.replace(/\s+/g, ' ').replace(/\*/g, '').trim();
	const line = scene.type === 'quiz' ? scene.reveal : clean, points = pointsOf(scene), media = 'media' in scene ? lib.media[scene.media] : undefined;
	points.forEach((p, i) => { p.on = nearestPhrase(p.on, line, (i + 0.6) / points.length); });
	if (media && (scene.type === 'window' || scene.type === 'quiz')) {
		for (const p of scene.type === 'window' ? [...scene.look, ...scene.mark] : scene.answers) p.at = nearestPlace(p.at, media);
		if (scene.type === 'window') {
			scene.mark = scene.mark.filter((p) => p.at !== 'all');
			// Two looks at the same moment fight over the camera; the order spoken wins.
			const when = (on: string) => phraseAt(spoken(line), on)?.start ?? 0;
			scene.look = scene.look.sort((x, y) => when(x.on) - when(y.on)).filter((p, i, a) => !i || (when(p.on) !== when(a[i - 1].on) && p.at !== a[i - 1].at));
			if (scene.look[0]?.at === 'all') scene.look.shift();
		} else scene.answers = scene.answers.filter((p) => p.at !== 'all');
		if (scene.type === 'quiz' && !scene.answers.length) return { say: clean, scene: { type: 'window', media: scene.media, look: [], mark: [] } };
	}
	if (scene.type === 'rapid') for (const i of scene.items) { const m = lib.media[i.media]; if (m && i.at) i.at = nearestPlace(i.at, m); }
	if (scene.type === 'statement') {
		scene.text = scene.text.replace(/\\n/g, '\n').replace(/\*\*/g, '*');
		// Four of the same drawing is a pattern; three of the same is a stutter.
		const kinds = [...new Set(scene.icons)];
		if (!(kinds.length === 1 && scene.icons.length === 4)) scene.icons = kinds.length >= 6 ? kinds.slice(0, 6) : kinds.length >= 4 ? kinds.slice(0, 4) : [];
	}
	// The right-hand column is for times and amounts. Words there are leftovers of a sentence.
	if (scene.type === 'ask') for (const a of scene.answers) if (a.detail && !/^[~+−-]?\d[\d:.,]*\s?[×x%a-zA-Z]{0,3}$/.test(a.detail.trim())) delete a.detail;
	if (scene.type === 'rapid') {
		// A tall, thin place shown as its own picture is a sliver: show the whole screen instead.
		for (const i of scene.items) { const m = lib.media[i.media], r = i.at ? m?.regions?.[i.at] ?? m?.reads?.find((x) => x.text === i.at)?.box : undefined; if (r && ((r.w * (m.aspect ?? 16 / 9)) / r.h < 0.9 || r.w < 0.12)) i.at = undefined; }
		// Names over one unchanging picture are a list, so draw them as a list.
		if (new Set(scene.items.map((i) => `${i.media}|${i.at ?? ''}`)).size === 1) return { say: clean, scene: { type: 'switches', items: scene.items.slice(0, 4).map((i) => ({ label: i.label, on: i.on, to: 'on' as const })) } };
	}
	return { say: clean, scene };
}

/** Compile the plan against the stand-in voice: what is still wrong, without recording a word. */
export function checkFilm(plan: FilmPlan, lib: FilmLibrary): { issues: FilmIssue[]; duration: number } {
	const film = compileFilm(FilmPlan.parse(plan), guessVoice(plan), lib);
	return { issues: film.issues, duration: film.duration };
}
export type { Scene };
