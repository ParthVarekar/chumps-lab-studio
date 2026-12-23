/**
 * Film plans: how a person or a small model says what a video should be, without touching a timeline.
 *
 * A plan is chapters of beats. A beat is one thing said (`say`) and one scene that shows it. Moments inside a scene are
 * tied to spoken phrases ("on": "while loop"), places are tied to named regions of a picture ("at": "apply button"),
 * and everything else (timing on the beat, layout, camera, colour, reveals, sound) is decided here, the same way every
 * time. That is what lets a weak model produce a strong edit: it only makes the choices it is good at.
 *
 *   plan + voice timings + media manifest  →  compileFilm()  →  clips for the timeline, sounds, chapters, music sections
 */
import { z } from 'zod';
import { CLIP_COLORS, GROUNDS, isNarrow, safeOf, tokens, WIDE as WIDE_BOARD, type BoardSize, type ClipColor, type GroundName } from '@cls/engine/src/film/kit';
import { fitBox, frameRegion, type CamKey, type R } from '@cls/engine/src/film/stage';
import { TILE_KINDS } from '@cls/engine/src/film/tiles';
import { ElementSpec } from '@cls/engine/src/element/spec';

// ------------------------------------------------------------------ the plan
const colors = Object.keys(CLIP_COLORS) as [ClipColor, ...ClipColor[]];
const On = z.union([z.string(), z.number()]).describe('a word or short phrase that is spoken in this beat ("while loop"; "bigger#2" means the second time it is said), or seconds after the beat starts');
const Place = z.string().describe('name of a region of the picture (from the media list), "a+b" for two of them together, or "all"');
const Ground = z.enum(GROUNDS);

const Look = z.strictObject({ on: On, at: Place, fill: z.number().min(0.2).max(1).optional().describe('how much of the frame the region fills (default 0.72)'), tilt: z.number().min(-14).max(14).optional(), dur: z.number().optional() });
const Mark = z.strictObject({ on: On, at: Place, label: z.string().max(34).optional(), dim: z.boolean().optional(), until: On.optional(), side: z.enum(['top', 'bottom', 'left', 'right']).optional() });
const Click = z.strictObject({ on: On, at: Place, to: z.string().optional().describe('media shown after the click') });

export const Scenes = {
	statement: z.strictObject({
		type: z.literal('statement'), text: z.string().min(2).max(110), sub: z.string().max(90).optional(), align: z.enum(['left', 'center']).optional(), place: z.enum(['middle', 'top', 'bottom']).optional(),
		size: z.number().optional(), lines: z.number().int().min(1).max(4).optional(), over: z.boolean().optional().describe('over the video instead of on a colour'), dim: z.number().min(0).max(0.9).optional().describe('how much the video darkens behind the type'), tiles: z.array(z.enum(TILE_KINDS)).max(6).optional(), effect: z.enum(['slice', 'through', 'grow']).optional().describe('slice: a razor cuts the frame; through: flies into a letter o; grow: the type gets much bigger'), effectOn: On.optional(), to: Ground.optional(),
	}),
	window: z.strictObject({
		type: z.literal('window'), media: z.string(), crop: Place.optional().describe('show only this region of the picture, as its own panel'), layout: z.enum(['wide', 'left', 'right']).optional(), start: Place.optional().describe('begin close on this region'),
		look: z.array(Look).max(6).optional(), mark: z.array(Mark).max(5).optional(), click: z.array(Click).max(4).optional(), swap: z.array(z.strictObject({ on: On, to: z.string() })).max(4).optional(), text: z.string().max(70).optional(), sub: z.string().max(80).optional(),
		from: z.number().optional(), speed: z.number().optional(), delay: z.number().optional(), pointer: z.string().max(14).optional().describe('name tag on the pointer, e.g. AI'), enter: z.enum(['rise', 'cut']).optional(), startTilt: z.number().optional(),
	}),
	listen: z.strictObject({ type: z.literal('listen'), media: z.string(), line: z.string().describe('the text on screen that is matched'), heard: z.string().describe('the spoken phrase it matches'), read: On, match: On, zoom: On }),
	ask: z.strictObject({ type: z.literal('ask'), prompt: z.string().max(90), advice: z.array(z.string()).max(9).optional(), edits: z.array(z.strictObject({ label: z.string().max(40), detail: z.string().max(18).optional(), on: On.optional() })).max(4).optional(), text: z.string().max(60).optional(), typeOn: On.optional() }),
	switches: z.strictObject({ type: z.literal('switches'), text: z.string().max(50).optional(), items: z.array(z.strictObject({ label: z.string().max(28), on: On, to: z.enum(['on', 'off']).optional() })).min(1).max(5) }),
	transcript: z.strictObject({ type: z.literal('transcript'), before: z.string(), cut: z.string(), after: z.string(), select: On, remove: On }),
	terminal: z.strictObject({ type: z.literal('terminal'), lines: z.array(z.strictObject({ cmd: z.string().max(90), result: z.string().max(60).optional(), on: On, to: z.string().optional().describe('media that shows the app after this command') })).min(1).max(7), title: z.string().optional(), media: z.string().optional(), crop: Place.optional() }),
	quiz: z.strictObject({ type: z.literal('quiz'), media: z.string(), crop: Place.optional().describe('show only this part of the picture'), from: z.number().optional().describe('seconds into the recording: that frame is shown'), question: z.string().max(48), goesOn: z.boolean().optional().describe('the picture is already there from the scene before'), seconds: z.number().int().min(0).max(9).optional(), clockOn: On.optional(), answers: z.array(z.strictObject({ at: Place, label: z.string().max(26), on: On, go: z.boolean().optional() })).max(4).optional(), verdict: z.string().max(18).optional(), verdictOn: On.optional() }),
	vote: z.strictObject({ type: z.literal('vote'), media: z.string(), from: z.number().optional(), sample: z.string().max(60), options: z.array(z.strictObject({ letter: z.string().max(2), name: z.string().max(14), style: z.enum(['pop', 'line', 'karaoke']), on: On })).min(2).max(3), ask: z.string().max(50), askOn: On.optional() }),
	rapid: z.strictObject({ type: z.literal('rapid'), keysOn: On.optional().describe('when the shortcut keys appear'), items: z.array(z.strictObject({ label: z.string().max(16), key: z.string().max(3).optional(), on: On, media: z.string(), crop: Place.optional(), from: z.number().optional() })).min(2).max(7), size: z.number().optional() }),
	element: z.strictObject({ type: z.literal('element'), element: z.string().describe('id of an element from the media list'), text: z.string().max(50).optional(), startOn: On.optional(), size: z.number().optional(), knobs: z.array(z.strictObject({ key: z.string(), label: z.string().max(14), on: On, from: z.union([z.number(), z.string()]), to: z.union([z.number(), z.string()]), kind: z.enum(['param', 'size', 'speed']).optional(), min: z.number().optional(), max: z.number().optional() })).max(4).optional() }),
	meter: z.strictObject({ type: z.literal('meter'), value: z.string().max(5), unit: z.string().max(8), label: z.string().max(16), on: On, text: z.string().max(50).optional() }),
	stat: z.strictObject({ type: z.literal('stat'), value: z.string().max(5).optional(), unit: z.string().max(24).optional(), sub: z.string().max(60).optional(), subOn: On.optional(), text: z.string().max(60).optional(), art: z.enum(['laptop', 'none']).optional(), cloudOn: On.optional().describe('a cloud appears and its cable is cut on this phrase') }),
	timeline: z.strictObject({ type: z.literal('timeline'), media: z.string(), pull: On, dive: On, live: On, back: On.optional(), facts: z.array(z.strictObject({ value: z.string().max(9).describe('digits, or {clips} / {sounds} for the real counts of this film'), label: z.string().max(22), on: On })).max(4).optional(), still: z.string().optional() }),
	chapters: z.strictObject({ type: z.literal('chapters'), visit: z.array(z.strictObject({ on: On, chapter: z.number().int().min(1).max(9) })).max(5).optional() }),
	end: z.strictObject({ type: z.literal('end'), name: z.string().max(28), mark: z.string().max(3), line: z.string().max(50), lineOn: On.optional(), question: z.string().max(110).optional(), questionOn: On.optional() }),
} as const;
export type SceneType = keyof typeof Scenes;
export const Scene = z.discriminatedUnion('type', [Scenes.statement, Scenes.window, Scenes.listen, Scenes.ask, Scenes.switches, Scenes.transcript, Scenes.terminal, Scenes.quiz, Scenes.vote, Scenes.rapid, Scenes.element, Scenes.meter, Scenes.stat, Scenes.timeline, Scenes.chapters, Scenes.end]);
export type Scene = z.infer<typeof Scene>;

export const Beat = z.strictObject({
	id: z.string().min(1).max(24),
	say: z.string().max(420).default('').describe('what the voice says during this scene; empty for a silent beat'),
	spoken: z.string().optional().describe('phonetic text for the voice when it differs from `say`'),
	scene: Scene,
	ground: Ground.optional().describe('background; default: the chapter colour'),
	hold: z.number().min(0).max(12).optional().describe('extra seconds after the voice'),
	lead: z.number().min(0).max(4).optional().describe('seconds before the voice starts'),
	sounds: z.boolean().optional(),
	play: z.strictObject({ media: z.string(), from: z.number(), to: z.number(), at: z.number().optional().describe('seconds after the beat starts; default: after the voice') }).optional().describe('sound from a recording that is heard in this beat, e.g. the tutorial’s own narrator'),
});
export type Beat = z.infer<typeof Beat>;
export const Chapter = z.strictObject({
	title: z.string().max(34).optional().describe('shown big when the camera dives into the chapter; omit for an opening or a closing'),
	color: z.enum(colors).optional(),
	intro: z.string().max(90).optional().describe('what the voice says over the chapter title, e.g. "Number one. It zooms when you talk."'),
	ground: Ground.optional(),
	mood: z.enum(['open', 'drive', 'light', 'tense', 'rapid', 'reveal', 'warm', 'close']).optional().describe('music for this chapter'),
	beats: z.array(Beat).min(1).max(14),
});
export type Chapter = z.infer<typeof Chapter>;
export const FilmPlan = z.strictObject({
	title: z.string().max(90),
	voice: z.strictObject({ name: z.string(), speed: z.number() }).optional(),
	chapters: z.array(Chapter).min(1).max(12),
});
export type FilmPlan = z.infer<typeof FilmPlan>;

// ------------------------------------------------------------------ what the plan refers to
export interface MediaEntry { file: string; kind: 'image' | 'video'; about?: string; aspect?: number; duration?: number; regions?: Record<string, R>; reads?: { text: string; box: R }[]; /** time area of a timeline screenshot, in seconds */ seconds?: number }
export interface ElementEntry { spec: z.infer<typeof ElementSpec>; params?: Record<string, unknown>; about?: string }
export interface FilmLibrary { media: Record<string, MediaEntry>; elements?: Record<string, ElementEntry>; /** The board the scenes are laid out on (film/kit.tsx); left out: 1920×1080. */ board?: BoardSize }
export interface VoiceLine { file: string; duration: number; words: { text: string; start: number; end: number }[]; levels?: number[] }
export type Voice = Record<string, VoiceLine>;

export interface SoundCue { role: SoundRole; at: number; gain?: number }
export type SoundRole = 'dive' | 'slide' | 'cut' | 'fly' | 'key' | 'click' | 'tick' | 'time' | 'mark' | 'land' | 'switch' | 'zoom' | 'send';
/** Balance of the sound set against the voice (dB): small clicks up, anything that hits hard down. */
export const ROLE_DB: Record<string, number> = { time: -7, land: -2, click: 4, switch: 3, mark: 3, zoom: 3, send: 3, slide: 2, dive: 2 };
export interface FilmClip { id: string; chapter: number; name: string; component: string; at: number; duration: number; props: Record<string, unknown>; /** what it was written as, in the words of the plan */ written?: { scene: Scene | { type: 'chapter'; title: string }; ground: GroundName; accent: ClipColor } }
export interface CompiledFilm {
	clips: FilmClip[];
	voice: { id: string; at: number; duration: number; file: string; from?: number }[];
	sounds: SoundCue[];
	sections: { mood: NonNullable<Chapter['mood']>; start: number; end: number; title?: string }[];
	markers: { at: number; name: string }[];
	strip: { sections: { start: number; end: number; color: ClipColor }[]; hide: { from: number; to: number }[] };
	duration: number;
	issues: FilmIssue[];
}
export interface FilmIssue { beat: string; level: 'error' | 'warn'; message: string }

/** 120 BPM: a beat is half a second, so cuts land on the music by rounding. */
export const BEAT = 0.5;
const HALF = BEAT / 2;
/** Pictures move a frame or two before the word: late reads as a mistake, early reads as intent. */
const EARLY = 0.05;

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');
const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const same = (a: string, b: string) => { const x = norm(a), y = norm(b); return x === y || NUMBERS[x] === y || NUMBERS[y] === x; };

/** When a phrase is spoken, in seconds of the voice line. */
export function phraseAt(words: VoiceLine['words'], phrase: string, after = -1): { start: number; end: number } | undefined {
	const nth = /^(.+)#(\d)$/.exec(phrase.trim());
	if (nth) { let hit = phraseAt(words, nth[1]); for (let k = 1; hit && k < Number(nth[2]); k++) { const next = phraseAt(words, nth[1], hit.start); if (!next || next.start <= hit.start) break; hit = next; } return hit; }
	const want = phrase.split(/\s+/).filter((w) => norm(w));
	if (!want.length) return undefined;
	for (let i = 0; i + want.length <= words.length; i++) {
		if (words[i].start <= after) continue;
		if (want.every((w, k) => same(words[i + k].text, w))) return { start: words[i].start, end: words[i + want.length - 1].end };
	}
	return after > -1 ? phraseAt(words, phrase) : undefined;
}

/** A time for every word on screen: the moment it is spoken when it is spoken, otherwise right after the word before it. */
export function cuesFor(text: string, words: VoiceLine['words'], lead: number): number[] {
	const shown = tokens(text).flat().map((k) => k.text);
	let from = 0, hits = 0;
	const cues = shown.map((w) => {
		if (!norm(w)) return NaN;
		for (let j = from; j < words.length; j++) if (same(words[j].text, w)) { from = j + 1; hits++; return Math.max(0, lead + words[j].start - EARLY); }
		return NaN;
	});
	if (hits < Math.max(1, shown.length * 0.4)) return [];
	// Words that are never spoken arrive with their spoken neighbour, never seconds early.
	const first = cues.findIndex((c) => !Number.isNaN(c));
	for (let i = 0; i < first; i++) cues[i] = Math.max(0, cues[first] - (first - i) * 0.05);
	for (let i = 1; i < cues.length; i++) if (Number.isNaN(cues[i])) cues[i] = cues[i - 1] + 0.05;
	// A word matched long before the rest of its sentence would stand alone: it waits for its neighbour.
	for (let i = cues.length - 2; i >= 0; i--) if (cues[i + 1] - cues[i] > 1.6 && !/[.?!,:;…]$/.test(shown[i])) cues[i] = Math.max(0, cues[i + 1] - 0.3);
	return cues.map((c) => +c.toFixed(3));
}

const round = (n: number, d = 3) => +n.toFixed(d);
/**
 * A picture that is taller than its place, cut to fill it: the top stays (that is where a page, a file or a face begins),
 * unless something further down is pointed at.
 */
export function filled(crop: R | undefined, aspect: number, want: number, places: R[] = []): R | undefined {
	const c = crop ?? { x: 0, y: 0, w: 1, h: 1 }, h = (c.w * aspect) / want;
	if (h >= c.h * 0.98) return crop;
	const lo = Math.min(...places.map((r) => r.y)), hi = Math.max(...places.map((r) => r.y + r.h));
	return { ...c, y: round(places.length && hi > c.y + h ? Math.min(c.y + c.h - h, Math.max(c.y, (lo + hi) / 2 - h / 2)) : c.y, 4), h: round(h, 4) };
}
const WIDE: R = { x: 110, y: 60, w: 1700, h: 960 };

interface Ctx { beat: Beat; chapter: Chapter; index: number; accent: ClipColor; ground: GroundName; line?: VoiceLine; lead: number; length: number; at: number; lib: FilmLibrary; issue: (level: FilmIssue['level'], message: string) => void; sound: (role: SoundRole, at: number, gain?: number) => void; prev?: { scene: Scene; cam?: CamKey; slab?: R; crop?: string; media?: string } }

/** Compile a plan. Missing phrases, regions and media become issues with the fix in plain words, never a crash. */
export function compileFilm(plan: FilmPlan, voice: Voice, lib: FilmLibrary): CompiledFilm {
	const clips: FilmClip[] = [], spoken: CompiledFilm['voice'] = [], sounds: SoundCue[] = [], issues: FilmIssue[] = [], markers: CompiledFilm['markers'] = [];
	const sections: CompiledFilm['sections'] = [], strip: CompiledFilm['strip'] = { sections: [], hide: [] };
	const titled = plan.chapters.map((c, i) => ({ c, i })).filter(({ c }) => c.title);
	const entries = titled.map(({ c }) => ({ title: c.title!, color: c.color ?? 'mango' }));
	let t = 0, inside = -1, prev: Ctx['prev'];

	plan.chapters.forEach((chapter, ci) => {
		const start = t, accent = chapter.color ?? 'mango', number = titled.findIndex(({ i }) => i === ci);
		const ground: GroundName = chapter.ground ?? (chapter.title ? accent : 'ink');
		if (chapter.title) {
			const id = `ch${number + 1}`, line = voice[id], lead = 0.12, speech = line?.duration ?? 1.6, dive = 0.95;
			const len = Math.max(2.25, Math.ceil((lead + speech + 0.5) / HALF) * HALF);
			const cues = line ? cuesFor(chapter.title, line.words, lead) : [];
			clips.push({ id, chapter: ci, name: `${number + 1} · ${chapter.title}`, component: 'FilmChapter', at: t, duration: len, props: { chapters: entries, from: inside, to: number, diveAt: dive, cues: cues.map((c) => Math.max(0.35, c)), out: round(len - 0.3), time: round(t) }, written: { scene: { type: 'chapter', title: chapter.title }, ground: accent, accent } });
			if (line) spoken.push({ id, at: t + lead, duration: line.duration, file: line.file });
			else issues.push({ beat: id, level: 'warn', message: `Chapter "${chapter.title}" has no intro line, so its title appears in silence.` });
			sounds.push({ role: 'dive', at: t + 0.02 }, { role: 'land', at: t + dive * 1.24 - 0.04, gain: -4 });
			markers.push({ at: t, name: chapter.title });
			strip.hide.push({ from: t, to: t + len });
			t += len; inside = number; prev = undefined;
		}
		for (const beat of chapter.beats) {
			const line = beat.say.trim() ? voice[beat.id] : undefined;
			const issue: Ctx['issue'] = (level, message) => issues.push({ beat: beat.id, level, message });
			if (beat.say.trim() && !line) issue('error', 'has no recorded voice yet.');
			const clip = beat.play, heard = clip ? clip.to - clip.from : 0, clipAt = clip ? clip.at ?? (line ? 0.12 + line.duration + 0.18 : 0.12) : 0;
			const lead = beat.lead ?? 0.12, speech = Math.max(line?.duration ?? 0, clip ? clipAt + heard - lead : 0), tail = beat.say.trim() || clip ? 0.26 : 0;
			const length = Math.max(0.75, Math.ceil((lead + speech + tail + (beat.hold ?? 0)) / HALF - 0.02) * HALF);
			const at = t;
			const ctx: Ctx = { beat, chapter, index: ci, accent, ground: beat.ground ?? ground, line, lead, length, at, lib, issue, prev, sound: (role, when, gain) => { if (beat.sounds !== false) sounds.push({ role, at: round(at + Math.max(0, when)), gain }); } };
			const made = compileScene(ctx, entries, titled.map(({ i }) => i));
			clips.push({ id: beat.id, chapter: ci, name: made.name, component: made.component, at, duration: length, props: made.props, written: { scene: beat.scene as Scene, ground: beat.ground ?? ground, accent } });
			if (line) spoken.push({ id: beat.id, at: at + lead, duration: line.duration, file: line.file });
			if (clip) { const m = lib.media[clip.media]; if (m) spoken.push({ id: `${beat.id}·${clip.media}`, at: at + clipAt, duration: heard, file: m.file, from: clip.from }); else issue('error', `there is no recording called "${clip.media}".`); }
			prev = { scene: beat.scene as Scene, ...made.state };
			if (beat.scene.type === 'timeline' || beat.scene.type === 'end' || beat.scene.type === 'chapters') strip.hide.push({ from: at, to: at + length });
			t += length;
		}
		sections.push({ mood: chapter.mood ?? (chapter.title ? 'light' : ci === 0 ? 'open' : 'close'), start, end: t, title: chapter.title });
		if (chapter.title) strip.sections.push({ start, end: t, color: accent });
	});
	// Numbers a film gives about itself are counted, never typed: every scene, line and sound, plus the music and the progress strip.
	const counts: Record<string, string> = { '{clips}': String(clips.length + spoken.length + sounds.length + 1 + (strip.sections.length ? 1 : 0)), '{sounds}': String(sounds.length) };
	for (const clip of clips) if (Array.isArray(clip.props.facts)) clip.props.facts = (clip.props.facts as { value: string }[]).map((f) => ({ ...f, value: counts[f.value] ?? f.value }));
	return { clips, voice: spoken, sounds: sounds.sort((a, b) => a.at - b.at), sections, markers, strip, duration: t, issues };
}

// ------------------------------------------------------------------ one scene
function compileScene(c: Ctx, entries: { title: string; color: ClipColor }[], order: number[]): { component: string; name: string; props: Record<string, unknown>; state?: { cam?: CamKey; slab?: R; crop?: string; media?: string } } {
	const s = c.beat.scene as Scene, words = c.line?.words ?? [];
	const base = { ground: c.ground, accent: c.accent }, B = c.lib.board ?? WIDE_BOARD, narrow = isNarrow(B), safe = safeOf(B);
	/** Seconds in the scene for "on": a phrase, or a number of seconds. */
	const when = (on: string | number | undefined, fallback: number, what: string): number => {
		if (on === undefined) return round(fallback);
		if (typeof on === 'number') return round(on);
		const hit = phraseAt(words, on);
		if (!hit) { c.issue('error', `${what} waits for "${on}", but that phrase is not in what is said ("${c.beat.say}"). Use words from the voice line.`); return round(fallback); }
		return round(Math.max(0, c.lead + hit.start - EARLY));
	};
	const media = (id: string): MediaEntry => { const m = c.lib.media[id]; if (!m) { c.issue('error', `there is no media called "${id}". Use one of: ${Object.keys(c.lib.media).join(', ')}.`); return { file: '', kind: 'image' }; } return m; };
	const region = (m: MediaEntry, id: string, name: string): R => {
		const r = placeBox(m, name);
		if (!r) { c.issue('error', `"${id}" has no region called "${name}". Use one of: ${[...Object.keys(m.regions ?? {}), 'all'].join(', ')}.`); return { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }; }
		return r;
	};
	const cues = (text: string) => cuesFor(text, words, c.lead);
	/** Big type on an empty ground: the first word is already arriving on the cut, because an empty frame reads as a mistake. */
	const opening = (list: number[]) => (list.length && list[0] <= 0.95 ? [c.at === 0 ? -0.6 : -0.14, ...list.slice(1)] : list);
	const src = (m: MediaEntry, extra: Record<string, unknown> = {}) => ({ src: m.file, kind: m.kind, ...extra });
	const slide = (at = 0) => c.sound('slide', at, -6);

	switch (s.type) {
		case 'statement': {
			const effectAt = s.effect ? when(s.effectOn, c.length - 0.72, 'the effect') : 0;
			if (s.effect === 'slice') { c.sound('cut', effectAt - 0.02); } else if (s.effect === 'through') c.sound('fly', effectAt - 0.05); else if (s.effect === 'grow') c.sound('dive', effectAt - 0.05, -2);
			const arrive = opening(cues(s.text));
			if (arrive[0] > 0.95 && !s.tiles?.length) c.issue('warn', `the frame is empty for ${arrive[0].toFixed(1)} s, because its first words are only said then. Put the words that are said first on the first line, or use a scene with a picture.`);
			return { component: 'FilmStatement', name: s.text.replace(/[*\n]+/g, ' ').trim().slice(0, 40), props: { ...base, text: s.text, over: s.over, dim: s.dim, sub: s.sub, align: s.align ?? 'left', place: s.place ?? 'middle', size: s.size ?? 178, lines: s.lines ?? 2, tiles: s.tiles ?? [], cues: arrive, effect: s.effect ?? 'none', effectAt, to: s.to } };
		}
		case 'window': {
			const m = media(s.media), aspect = m.aspect ?? 16 / 9, layout = s.layout ?? 'wide';
			// On a narrow board the line of type always stands above the window.
			const head = narrow && s.text ? Math.min(430, safe.h * 0.34) : 0;
			const room: R = narrow ? { x: 56, y: safe.y + head, w: B.W - 112, h: safe.h - head } : layout === 'right' ? { x: 800, y: 100, w: 1030, h: 880 } : layout === 'left' ? { x: 90, y: 100, w: 1030, h: 880 } : s.text ? { x: 160, y: 236, w: 1600, h: 790 } : s.crop && s.crop !== 'all' ? { x: 150, y: 84, w: 1620, h: 912 } : WIDE;
			const part = s.crop && s.crop !== 'all' ? region(m, s.media, s.crop) : undefined, cropBox = head ? filled(part, aspect, room.w / room.h, [...(s.look ?? []), ...(s.mark ?? []), ...(s.click ?? [])].filter((l) => l.at !== 'all').map((l) => region(m, s.media, l.at))) : part;
			const slab = fitBox(cropBox ? aspect * (cropBox.w / cropBox.h) : aspect, room);
			const cont = c.prev?.scene.type === 'window' && s.enter === undefined && (c.prev.crop ?? '') === (s.crop ?? '') && !!c.prev.slab && Math.abs(c.prev.slab.x - slab.x) + Math.abs(c.prev.slab.w - slab.w) < 1 && c.prev.media === s.media;
			const inside = (r: R): R => (cropBox ? { x: (r.x - cropBox.x) / cropBox.w, y: (r.y - cropBox.y) / cropBox.h, w: r.w / cropBox.w, h: r.h / cropBox.h } : r);
			const keys: CamKey[] = [cont && c.prev?.cam ? { ...c.prev.cam, t: 0, dur: 0 } : s.start && s.start !== 'all' ? { ...frameRegion(slab, inside(region(m, s.media, s.start)), { t: 0, dur: 0, board: B }), rx: s.startTilt ? 24 : 0, ry: s.startTilt ?? 0, rz: s.startTilt ? -s.startTilt * 0.55 : 0 } : { t: 0, dur: 0, x: B.W / 2, y: B.H / 2, z: 1 }];
			// A close-up near the edge of the window slides back until the picture fills the frame.
			const full = <K extends CamKey>(k: K): K => { const hw = B.W / 2 / k.z, hh = B.H / 2 / k.z; const e = 6; return { ...k, x: slab.w > hw * 2 + 2 * e ? Math.min(slab.x + slab.w - hw - e, Math.max(slab.x + hw + e, k.x)) : slab.x + slab.w / 2, y: slab.h > hh * 2 + 2 * e ? Math.min(slab.y + slab.h - hh - e, Math.max(slab.y + hh + e, k.y)) : slab.y + slab.h / 2 }; };
			if (!s.startTilt && !(cont && c.prev?.cam)) keys[0] = keys[0].z > 1.02 ? full(keys[0]) : keys[0];
			let textOut: number | undefined;
			for (const l of s.look ?? []) {
				const at = when(l.on, 0.6, 'the camera'), z0 = keys[keys.length - 1].z;
				const k = l.at === 'all' ? { t: at, dur: l.dur ?? 0.95, x: B.W / 2, y: B.H / 2, z: 1, rx: 0, ry: 0, rz: 0 } : frameRegion(slab, inside(region(m, s.media, l.at)), { t: at, fill: l.fill, max: narrow && !cropBox ? 5 : 3.4, board: B });
				if (!l.tilt && k.z > 1.02) Object.assign(k, full(k));
				if (s.text && l.at !== 'all') textOut ??= Math.max(0.8, at - 0.1);
				const travel = Math.abs(Math.log(k.z / z0));
				keys.push({ ...k, dur: l.dur ?? round(0.62 + 0.42 * travel), rx: l.tilt ? 18 : 0, ry: l.tilt ?? 0, rz: 0 });
				if (travel > 0.25) c.sound('zoom', at, -9);
			}
			const swaps = [...(s.click ?? []).filter((k) => k.to).map((k) => ({ on: k.on, to: k.to!, late: 0.1 })), ...(s.swap ?? []).map((k) => ({ ...k, late: 0 }))].map((k) => ({ t: round(when(k.on, 1, 'the change') + k.late), media: src(media(k.to)) })).sort((a, b) => a.t - b.t);
			const clicks = (s.click ?? []).map((k) => { const r = region(m, s.media, k.at), at = when(k.on, 1, 'the click'); c.sound('click', at); return { t: at, x: round(r.x + r.w * 0.55, 4), y: round(r.y + r.h * 0.6, 4), click: true }; });
			const first = clicks[0], cursor = first ? [{ t: Math.max(0.05, first.t - 0.95), x: round(Math.min(0.96, first.x + 0.09), 4), y: round(Math.min(0.96, first.y + 0.14), 4) }, ...clicks] : [];
			const marks = (s.mark ?? []).map((k) => { const at = when(k.on, 0.8, 'the outline'); c.sound('mark', at, -5); return { t: at, until: k.until === undefined ? undefined : when(k.until, c.length, 'the outline'), region: region(m, s.media, k.at), label: k.label, dim: k.dim, side: k.side ?? (k.label && region(m, s.media, k.at).h < 0.09 && region(m, s.media, k.at).x + region(m, s.media, k.at).w < 0.82 ? 'right' : undefined) }; });
			if (!cont && s.enter !== 'cut') slide(0);
			const box = narrow ? { x: safe.x, y: round(slab.y - 48), w: safe.w, size: B.H > 1250 ? 124 : 92, lines: 3, up: true } : layout === 'right' ? { x: 112, y: 330, w: 640, size: 112, lines: 4 } : layout === 'left' ? { x: 1180, y: 330, w: 640, size: 112, lines: 4 } : { x: 160, y: 84, w: 1600, size: 104, lines: 1 };
			return {
				component: 'FilmWindow', name: m.about?.slice(0, 40) ?? s.media,
				props: { ...base, board: narrow ? B : undefined, slabs: [{ media: src(m, { from: s.from, speed: s.speed, delay: s.delay }), r: slab, crop: cropBox, radius: cropBox ? 18 : 16, enter: cont || s.enter === 'cut' ? 'none' : 'rise', swaps }], camera: keys, marks, cursor, cursorName: s.pointer, text: s.text, textBox: box, textOut, cues: s.text ? cues(s.text) : [], sub: s.sub, focus: !!s.startTilt },
				state: { cam: { ...keys[keys.length - 1] }, slab, crop: s.crop, media: swaps.length ? undefined : s.media },
			};
		}
		case 'listen': {
			const m = media(s.media), reads = (m.reads ?? []).filter((r) => r.text.length > 2), index = reads.findIndex((r) => r.text.toLowerCase().includes(s.line.toLowerCase()));
			if (index < 0) c.issue('error', `"${s.line}" is not among the text read from "${s.media}": ${reads.map((r) => r.text).join(' / ')}`);
			const levels = [...Array(Math.round(c.lead * 30)).fill(0), ...(c.line?.levels ?? [])], readAt = when(s.read, 1.8, 'reading'), matchAt = when(s.match, 3.4, 'the match'), zoomAt = when(s.zoom, 4.4, 'the zoom');
			slide(readAt - 0.5); c.sound('mark', matchAt); c.sound('zoom', zoomAt, -3);
			return { component: 'FilmListen', name: `Hears “${s.heard}”`, props: { ...base, media: src(m), aspect: m.aspect ?? 16 / 9, words: words.map((w) => ({ ...w, start: round(w.start + c.lead), end: round(w.end + c.lead) })), levels, reads: reads.map((r) => ({ box: r.box, text: r.text })), readAt, matchAt, zoomAt, match: { word: s.heard, read: Math.max(0, index) }, heard: s.heard } };
		}
		case 'ask': {
			const typeAt = when(s.typeOn, 0.25, 'typing'), room = c.length - typeAt, cps = Math.min(48, Math.max(20, s.prompt.length / Math.max(0.7, Math.min(1.7, room * 0.38)))), sendAt = typeAt + s.prompt.length / cps + 0.18;
			keys(c, typeAt, s.prompt.length, cps); c.sound('send', sendAt);
			const edits = (s.edits ?? []).map((e, i) => { const t = round(Math.max(when(e.on, 0, 'the edit'), sendAt + 0.35 + i * 0.34)); c.sound('mark', t + 0.4, -6); return { label: e.label, detail: e.detail, t }; });
			return { component: 'FilmAsk', name: `Ask: ${s.prompt}`.slice(0, 40), props: { ...base, prompt: s.prompt, typeAt, cps: round(cps, 1), sendAt: round(sendAt), advice: s.advice ?? [], actions: edits, text: s.text, cues: s.text ? cues(s.text) : [] } };
		}
		case 'switches': {
			const items = s.items.map((i, k) => { const t = when(i.on, 0.6 + k * 0.5, 'the switch'); c.sound('switch', t + 0.08); return { label: i.label, t, to: i.to ?? 'off' }; });
			return { component: 'FilmSwitches', name: s.text ?? s.items.map((i) => i.label).join(', ').slice(0, 40), props: { ...base, text: s.text, cues: s.text ? cues(s.text) : [], items } };
		}
		case 'transcript': {
			const selectAt = when(s.select, 1.4, 'the selection'), cutAt = when(s.remove, 2.6, 'the deletion');
			c.sound('click', selectAt, -4); c.sound('cut', cutAt, -3); c.sound('land', cutAt + 0.72, -8);
			return { component: 'FilmTranscript', name: 'Delete words, cut video', props: { ...base, before: s.before, cut: s.cut, after: s.after, selectAt, cutAt } };
		}
		case 'terminal': {
			const m = s.media ? media(s.media) : undefined, crop = m && s.crop ? region(m, s.media!, s.crop) : undefined, cps = 40;
			const lines = s.lines.map((l, i) => { const t = when(l.on, 0.3 + i * 1.2, 'the command'); keys(c, t, l.cmd.length, cps, -5); if (l.result) c.sound('mark', t + l.cmd.length / cps + 0.12, -9); return { cmd: l.cmd, result: l.result, t, media: l.to ? src(media(l.to)) : undefined }; });
			slide(0);
			return { component: 'FilmShell', name: `Terminal: ${s.lines[0].cmd}`.slice(0, 40), props: { ...base, ground: c.beat.ground ?? 'ink', lines, title: s.title ?? 'agent', cps, media: m ? src(m) : undefined, mediaAspect: m?.aspect ?? 16 / 9, mediaCrop: crop } };
		}
		case 'quiz': {
			const m = media(s.media), seconds = s.seconds ?? 3, startAt = when(s.clockOn, c.lead + (c.line?.duration ?? 1) + 0.1, 'the clock');
			if (seconds > 0) { for (let i = 0; i < seconds; i++) c.sound('tick', startAt + i); c.sound('time', startAt + seconds); }
			const answers = (s.answers ?? []).map((a) => { const t = when(a.on, 1, 'the answer'); c.sound('mark', t); return { box: region(m, s.media, a.at), label: a.label, t, focus: a.go === false ? undefined : round(Math.max(0, t - 0.25)) }; });
			const verdictAt = s.verdict ? when(s.verdictOn, 0.5, 'the verdict') : undefined;
			if (verdictAt !== undefined) c.sound('land', verdictAt);
			// The same question again (the round goes on): it stays where it is instead of arriving twice.
			const again = s.goesOn ?? c.prev?.scene.type === 'quiz', kept = s.goesOn ?? (again && (c.prev?.scene as { question?: string } | undefined)?.question === s.question);
			if (!again) slide(0);
			return { component: 'FilmQuiz', name: s.question.replace(/\*/g, ''), props: { media: src(m, s.from === undefined ? {} : { from: s.from, until: s.from }), accent: c.accent, question: s.question, seconds, startAt, answers, verdict: s.verdict, verdictAt, cues: kept ? s.question.split(/\s+/).map(() => -2) : cues(s.question), enter: again ? 'none' : 'drop', aspect: Math.abs((m.aspect ?? 16 / 9) - 16 / 9) > 0.02 ? m.aspect : undefined, crop: ((part) => (narrow ? filled(part, m.aspect ?? 16 / 9, (B.W - 80) / (safe.h - 230), (s.answers ?? []).map((a) => region(m, s.media, a.at))) : part))(s.crop && s.crop !== 'all' ? region(m, s.media, s.crop) : undefined) } };
		}
		case 'vote': {
			const m = media(s.media), sample = s.sample.split(/\s+/), options = s.options.map((o, i) => { const t = when(o.on, 0.6 + i * 0.4, 'the option'); c.sound('switch', t); return { letter: o.letter, name: o.name, style: o.style, t }; });
			const step = 0.36, loop = sample.length * step, reps = Math.ceil((c.length + 0.5) / loop);
			slide(0);
			return { component: 'FilmVote', name: s.ask.replace(/\*/g, ''), props: { ground: c.ground, media: src(m, { from: s.from }), words: Array.from({ length: reps }, (_, r) => sample.map((w, i) => ({ text: w, start: round(0.1 + r * loop + i * step), end: round(0.1 + r * loop + (i + 1) * step - 0.02) }))).flat(), options, ask: s.ask, askAt: when(s.askOn, 0.3, 'the question'), cues: cues(s.ask) } };
		}
		case 'rapid': {
			const rows = s.items.length, size = s.size ?? 118, want = (B.W - 80) / Math.min(700, safe.h - 50 - rows * Math.min(size * 1.3, (safe.h * 0.5) / rows));
			const items = s.items.map((i, k) => { const m = media(i.media), t = when(i.on, 0.2 + k * 0.6, 'the item'); c.sound(k ? 'click' : 'slide', t, k ? -3 : -6); return { label: i.label, key: i.key, t: k ? t : Math.min(t, 0.05), media: src(m, { from: i.from }), crop: ((part) => (narrow ? filled(part, m.aspect ?? 16 / 9, want) : part))(i.crop && i.crop !== 'all' ? region(m, i.media, i.crop) : undefined), aspect: m.aspect ?? 16 / 9 }; });
			const keysAt = s.keysOn === undefined ? undefined : when(s.keysOn, c.length - 1.5, 'the keys');
			if (keysAt !== undefined) items.forEach((i, k) => { if (i.key) c.sound('key', keysAt + k * 0.09 + 0.1, 5); });
			return { component: 'FilmRapid', name: s.items.map((i) => i.label).join(' '), props: { ...base, items, keysAt, size: s.size ?? 118 } };
		}
		case 'element': {
			const e = c.lib.elements?.[s.element];
			if (!e) c.issue('error', `there is no element called "${s.element}". Use one of: ${Object.keys(c.lib.elements ?? {}).join(', ') || 'none yet'}.`);
			const startAt = when(s.startOn, 0, 'the element');
			c.sound('land', startAt + 0.05, -5);
			const knobs = (s.knobs ?? []).map((k) => { const t = when(k.on, 0.8, 'the slider'); c.sound('switch', t + 0.1, -4); return { key: k.key, label: k.label, t, from: k.from, to: k.to, min: k.min, max: k.max, scale: k.kind === 'size' || undefined, rate: k.kind === 'speed' || undefined }; });
			return { component: 'FilmKnobs', name: `Element: ${e?.spec.name ?? s.element}`, props: { ...base, spec: e?.spec, params: e?.params ?? {}, startAt, size: s.size ?? 760, knobs, text: s.text, cues: s.text ? cues(s.text) : [], center: !knobs.length } };
		}
		case 'meter': {
			const at = when(s.on, 1.2, 'the level'); c.sound('land', at + 0.5, -4);
			return { component: 'FilmMeter', name: `${s.value} ${s.unit}`, props: { ground: c.ground, levels: [], levelAt: at, value: s.value, unit: s.unit, label: s.label, text: s.text, cues: s.text ? cues(s.text) : [] } };
		}
		case 'stat': {
			const cloudAt = s.cloudOn === undefined ? undefined : when(s.cloudOn, 1.6, 'the cloud');
			if (cloudAt !== undefined) c.sound('cut', cloudAt, -4);
			if (s.value) c.sound('land', 0.9, -6);
			return { component: 'FilmStat', name: s.text ?? `${s.value} ${s.unit ?? ''}`.trim(), props: { ...base, value: s.value, unit: s.unit, sub: s.sub, subAt: when(s.subOn, 1.2, 'the small line'), text: s.text, cues: s.text ? cues(s.text) : [], art: s.art ?? 'laptop', cloudAt } };
		}
		case 'timeline': {
			const m = media(s.media), pullAt = when(s.pull, 0.1, 'the pull-back'), diveAt = when(s.dive, 2, 'the timeline close-up'), liveAt = when(s.live, 4, 'the playhead');
			if (diveAt > 0) { c.sound('dive', pullAt); c.sound('zoom', diveAt, -4); c.sound('mark', liveAt); }
			return { component: 'FilmLiveTimeline', name: 'The timeline of this video', props: { accent: c.accent, media: src(m), still: s.still ? media(s.still).file : undefined, monitor: region(m, s.media, 'picture'), track: region(m, s.media, 'track'), duration: m.seconds ?? 300, begin: s.pull === 0 && s.dive === 0 ? 'track' : 'picture', pullAt, diveAt, liveAt, backAt: s.back === undefined ? undefined : when(s.back, c.length - 1.4, 'the pull-back'), facts: (s.facts ?? []).map((f) => ({ value: f.value, label: f.label, t: when(f.on, 1, 'the fact') })) } };
		}
		case 'chapters': {
			const stops = (s.visit ?? []).map((v) => { const t = when(v.on, 1, 'the chapter'); c.sound('mark', t + 0.45, -3); return { t, index: v.chapter - 1 }; });
			for (let i = 0; i < Math.min(8, entries.length); i++) c.sound('switch', 0.1 + i * 0.07, -10);
			void order;
			return { component: 'FilmChapter', name: 'All chapters', props: { chapters: entries, from: -1, to: -1, stops, time: round(c.at) } };
		}
		case 'end': {
			for (let i = 0; i < entries.length; i++) c.sound('switch', 0.18 + i * 0.05, -11);
			return { component: 'FilmEndCard', name: 'End card', props: { name: s.name, mark: s.mark, line: s.line, lineAt: when(s.lineOn, 1.2, 'the link line'), question: s.question, questionAt: when(s.questionOn, 2.6, 'the question'), cues: cues(s.name), chapters: entries.map((e) => e.color) } };
		}
	}
}

/** What a place name stands for on a picture: everything, a drawn box, a named region, two of them together, or text that is on it. */
export function placeBox(m: MediaEntry, name: string): R | undefined {
	if (name === 'all') return { x: 0, y: 0, w: 1, h: 1 };
	const drawn = parseBox(name);
	if (drawn) return drawn;
	if (m.regions?.[name]) return m.regions[name];
	if (name.includes('+')) {
		const p = name.split('+').map((n) => placeBox(m, n.trim()));
		if (p.every(Boolean)) { const r = p as R[], x = Math.min(...r.map((q) => q.x)), y = Math.min(...r.map((q) => q.y)); return { x, y, w: Math.max(...r.map((q) => q.x + q.w)) - x, h: Math.max(...r.map((q) => q.y + q.h)) - y }; }
	}
	return m.reads?.find((x) => x.text.toLowerCase().includes(name.toLowerCase()))?.box;
}
/** "box:0.2,0.3,0.4,0.1": a place drawn on the picture by hand, as fractions of it. */
export const boxPlace = (r: R) => `box:${[r.x, r.y, r.w, r.h].map((v) => +v.toFixed(4)).join(',')}`;
export function parseBox(place: string): R | undefined {
	const m = /^box:(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)$/.exec(place);
	return m ? { x: Number(m[1]), y: Number(m[2]), w: Math.max(0.005, Number(m[3])), h: Math.max(0.005, Number(m[4])) } : undefined;
}

export interface OneScene { scene: Scene; words: VoiceLine['words']; length: number; ground: GroundName; accent: ClipColor; lib: FilmLibrary; say?: string; at?: number; chapters?: { title: string; color: ClipColor }[] }
/** One scene on its own, for a clip on somebody's timeline: `words` are what is said during it, in seconds from its start. */
export function compileOne(o: OneScene): { component: string; name: string; props: Record<string, unknown>; sounds: SoundCue[]; issues: FilmIssue[] } {
	const sounds: SoundCue[] = [], issues: FilmIssue[] = [], say = o.say ?? o.words.map((w) => w.text).join(' ');
	const line: VoiceLine | undefined = o.words.length ? { file: '', duration: o.words[o.words.length - 1].end, words: o.words } : undefined;
	const beat = { id: 'scene', say, scene: o.scene, ground: o.ground } as Beat, chapter = { color: o.accent, beats: [beat] } as Chapter;
	const made = compileScene({
		beat, chapter, index: 0, accent: o.accent, ground: o.ground, line, lead: 0, length: o.length, at: o.at ?? 1, lib: o.lib,
		issue: (level, message) => issues.push({ beat: 'scene', level, message }), sound: (role, at, gain) => { if (at < o.length) sounds.push({ role, at: round(Math.max(0, at)), gain }); },
	}, o.chapters ?? [], []);
	return { component: made.component, name: made.name, props: JSON.parse(JSON.stringify(made.props)), sounds, issues };
}

/** One soft key sound per few characters: enough to feel typed, never a machine gun. */
function keys(c: Ctx, at: number, chars: number, cps: number, gain = 0) {
	const every = Math.max(0.085, 2 / cps);
	for (let t = at, i = 0; t < at + chars / cps && i < 26; t += every * (0.85 + ((i * 7) % 5) * 0.08), i++) c.sound('key', t, gain - ((i * 3) % 4));
}

/** The lines the voice has to record for a plan. */
export function voiceLines(plan: FilmPlan): { id: string; say: string; spoken?: string }[] {
	let n = 0;
	return plan.chapters.flatMap((c) => [...(c.title ? [{ id: `ch${++n}`, say: c.intro ?? c.title }] : []), ...c.beats.filter((b) => b.say.trim()).map((b) => ({ id: b.id, say: b.say.trim(), ...(b.spoken && { spoken: b.spoken }) }))]);
}
