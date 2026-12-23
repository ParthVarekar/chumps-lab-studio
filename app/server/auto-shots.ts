/**
 * Auto Edit, the thinking part: what could be shown at every moment of a recording, and which of it is worth showing.
 *
 *   sentences + what is on screen + where something moves → candidates → a schedule that fits the style's pacing
 *
 * Everything a candidate shows is taken from the recording itself: words that are said, text that can be read, a place
 * where something moves. A model may say which sentences matter and name the chapters (`Picks`), but it never invents a
 * shot, so a weak model, or none, still gives a sound edit. Pure: no files, no network.
 */
import { askedFor } from '../shared/style';
import type { DeviceId, StyleProfile, StyleSection } from '@cls/engine/src/look/style-schema';
import type { Brand } from '../shared/brands';
import { boxPlace } from '../shared/film';
import { ideasIn } from '../shared/ideas';
import { sentencesOf } from '../shared/pacing';
import { listed, numberIn, type SaidWord } from '../shared/scenes';

export interface Box { x: number; y: number; w: number; h: number }
/** Text that can be read in the recording, in timeline seconds and percent of the recording's picture. */
export interface Reading { id: string; text: string; from: number; to: number; rect: Box }
/** What moves in the recording, in timeline seconds: a jump is a new picture, work is something small such as typing. */
export interface Movement { t: number; moved: number; fields: number[] }
export interface Material {
	duration: number;
	words: SaidWord[];
	readings: Reading[];
	movement: Movement[];
	brands: Brand[];
	/** Pictures of the project that can be shown on a word, by name. */
	pictures: { id: string; name: string }[];
	/** Animated stickers and the words they go with. */
	stickers?: { id: string; tags: string[] }[];
}
/** What a model may decide. Sentences are numbered from 0. */
export interface Picks { hook?: number; strong?: { n: number; text?: string }[]; chapters?: { n: number; title: string }[]; weak?: number[] }

export type Shot = { device: DeviceId; at: number; end: number; score: number; /** it hides the recording */ hides: boolean; n: number; why: string; /** its sentence names something on the screen */ refers?: boolean; /** moments of change besides its beginning and end */ beats: number[] } & (
	| { kind: 'statement'; text: string; over: boolean; effect?: 'slice'; said: SaidWord[] }
	| { kind: 'stat'; value: string; unit: string }
	| { kind: 'list'; items: { label: string; at: number }[] }
	| { kind: 'chapter'; title: string }
	| { kind: 'picture'; pic: { kind: 'icon' | 'idea' | 'item' | 'sticker'; id: string }; said: SaidWord[] }
	/** A graphic with words over the recording. `y`: where its middle stands, in percent of the height. */
	| { kind: 'text'; component: string; props: Record<string, unknown>; size: { w: number; h: number }; x?: number; y: number; sound?: 'mark' | 'land' | 'switch' }
	/** The recording in a frame; the camera goes from place to place, with an outline on what is meant. */
	| { kind: 'framed'; looks: { at: number; place: string; mark?: { place: string; label?: string; at: number; side?: 'top' | 'bottom' } }[]; title?: string }
	/** A camera move on the recording itself, with an outline when something exact is meant. */
	| { kind: 'zoom'; region: Box; marks: { box: Box; at: number; end: number }[] }
);

const r3 = (n: number) => Math.round(n * 1000) / 1000, clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const text = (w: readonly SaidWord[]) => w.map((x) => x.text).join(' ').trim();
const bare = (s: string) => s.replace(/[.,!?;:]+$/, '');

// ------------------------------------------------------------------ what is being talked about on the screen
const STOP = new Set('the and for with that this you your are was has have not but from they them then than its our out all can will just into over also very more some what when where which who how why here there now too get got one two let lets see look going want need like make made first next just about because would could should really actually okay well right thing things'.split(' '));
const SPOKEN: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twenty: '20', hundred: '100', equals: '=', plus: '+', minus: '-' };
/** Words and numbers of a line of code or of speech: "print(count)" → print, count; "setMaxSpeed" → set, max, speed. */
export function tokensOf(s: string): string[] {
	const parts = s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z]+|\d+/g) ?? [];
	return parts.map((t) => SPOKEN[t] && /^\d+$/.test(SPOKEN[t]) ? SPOKEN[t] : t).filter((t) => (t.length > 2 || /^\d+$/.test(t)) && !STOP.has(t));
}
const same = (a: string, b: string) => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 3);

/** One line that is being typed is read as several texts ("while", "while count > 0:"). They are one line. */
export function typedLines(readings: readonly Reading[]): Reading[] {
	const out: Reading[] = [], key = (s: string) => s.replace(/[|_\s]+/g, '').toLowerCase();
	for (const r of [...readings].sort((a, b) => a.from - b.from)) {
		const line = out.find((o) => Math.abs(o.rect.x - r.rect.x) < 1 && Math.abs(o.rect.y - r.rect.y) < 1.2 && r.from - o.to < 1.1 && (key(r.text).startsWith(key(o.text)) || key(o.text).startsWith(key(r.text))));
		if (!line) { out.push({ ...r, rect: { ...r.rect } }); continue; }
		if (key(r.text).length > key(line.text).length || r.rect.w > line.rect.w) { line.rect = { ...r.rect }; line.text = r.text; }
		line.to = Math.max(line.to, r.to);
	}
	return out.map((r) => ({ ...r, text: r.text.replace(/\s*[|]\s*$/, '').trim() }));
}
const MENU = /\b(file|edit|view|go|run|help|tools|window|tutorial|question|quiz|quizzes|project|projects|cheat|donate|sign in|log in|login|search|home|share|subscribe|menu)\b/i;
/** Menus, tabs, the address bar, a file list at the side, line numbers, ratings: there, but not what a sentence is about. */
export function frameOf(r: Reading, duration: number): boolean {
	const { x, y, w, h } = r.rect, t = r.text.trim(), words = t.split(/\s+/).length;
	if (y < 6 || y + h > 95.5 || x > 88 || /^[\W_]*$/.test(t) || /https?:|www\.|localhost:|\.(com|org|io|net)\b/i.test(t)) return true;
	// The status bar and the taskbar: line and column, encoding, clock, date.
	if (y > 90 && /\b(ln|col|spaces|tab size|utf-?8|crlf|lf|win32|eng|ins)\b|^\d{1,2}[:.]\d{2}|^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/i.test(t)) return true;
	if (y < 17.5 && words <= 4 && (h <= 3.3 || x < 22) && MENU.test(t)) return true;
	if (/^[★☆+\-]?\d{1,3}([.,]\d)?[kKmM]?$/.test(t) && w <= 4.5 && (x < 26 || /[★.,]/.test(t))) return true;
	return x + w < 18 && (r.to - r.from > duration * 0.4 || t.length <= 20 && x < 4);
}

export interface Target { reading: Reading; score: number; words: string[] }
/** The text on screen that a sentence names, if there is one. Rare words count for more than words that are everywhere. */
export function targetFor(said: readonly SaidWord[], readings: readonly Reading[], duration: number): Target | null {
	const from = said[0].start, to = said[said.length - 1].end, seen = readings.filter((r) => r.from < to - 0.3 && r.to > from + 0.8 && !frameOf(r, duration));
	if (!seen.length) return null;
	const spoken = tokensOf(text(said)), common = new Map<string, number>();
	for (const r of readings) for (const t of new Set(tokensOf(r.text))) common.set(t, (common.get(t) ?? 0) + 1);
	const weight = (t: string) => 1 / Math.sqrt(common.get(t) ?? 1) * (t.length > 4 || /\d/.test(t) ? 1.15 : 1);
	let best: Target | null = null;
	for (const r of seen) {
		const own = [...new Set(tokensOf(r.text))], hit = own.filter((t) => spoken.some((s) => same(s, t)));
		// Small numbers are everywhere on a screen, and one word in a paragraph means nothing.
		if (!hit.length || (hit.every((t) => /^\d$/.test(t)) && hit.length < 3) || (r.rect.w > 40 && hit.length < 2)) continue;
		const got = hit.reduce((a, t) => a + weight(t), 0), all = own.reduce((a, t) => a + weight(t), 0);
		// Something that appears while it is talked about is what is meant.
		const fresh = r.from > from - 1.6 && r.from < to + 0.4 ? 0.2 : 0;
		const score = 0.5 * (got / Math.max(0.5, all)) + 0.4 * Math.min(1, got / 1.3) + fresh - (r.rect.w > 42 ? 0.16 : 0) - (r.text.length > 70 && hit.length < 4 ? 0.12 : 0) + (/[{}();<>=]|#include/.test(r.text) ? 0.06 : 0);
		if (score > (best?.score ?? 0.44)) best = { reading: r, score: Math.min(1, score), words: hit };
	}
	return best;
}

const COLS = 16, ROWS = 9;
/** The clock in the taskbar and the tabs at the top change by themselves. */
const ownLife = (field: number) => field < COLS || (field >= COLS * (ROWS - 1) && field % COLS >= 8);
/** How long the picture stays as it is around a moment: from the last scroll or window switch to the next. */
export function stillAround(movement: readonly Movement[], t: number, duration: number): [number, number] {
	let a = 0, b = duration;
	for (const m of movement) if (m.moved >= 60) { if (m.t <= t) a = Math.max(a, m.t + 0.3); else { b = Math.min(b, m.t - 0.1); break; } }
	return [a, b];
}
/** Where something small moves between two moments (typing, a menu), as a region of the picture. */
export function workBetween(movement: readonly Movement[], from: number, to: number): Box | null {
	const count = new Uint16Array(COLS * ROWS);
	let steps = 0;
	for (const m of movement) if (m.t >= from && m.t < to && m.fields.length) { const own = m.fields.filter((f) => !ownLife(f)); if (own.length) steps++; for (const f of own) count[f]++; }
	if (steps < 2) return null;
	const most = Math.max(...count), hot = [...count].flatMap((c, i) => (c >= Math.max(1, most * 0.34) ? [i] : []));
	const xs = hot.map((i) => i % COLS), ys = hot.map((i) => Math.floor(i / COLS)), x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
	// Spread over the whole picture: no place to go to.
	if ((x1 - x0) / COLS > 0.62 || (y1 - y0) / ROWS > 0.62) return null;
	return { x: (x0 / COLS) * 100, y: (y0 / ROWS) * 100, w: ((x1 - x0) / COLS) * 100, h: ((y1 - y0) / ROWS) * 100 };
}
/** What the camera shows for a target: the thing with enough around it that the picture stays sharp and readable. */
export function around(r: Box, least = 40): Box {
	const w = clamp(Math.max(r.w * 1.35, least), least, 100), h = clamp(Math.max(r.h * 1.6, least), least, 100), side = Math.max(w, h);
	const x = clamp(r.x + r.w / 2 - side / 2, 0, 100 - side), y = clamp(r.y + r.h / 2 - side / 2, 0, 100 - side);
	return { x, y, w: side, h: side };
}
/** What the speaker calls it ("While loop"), for the tag next to the outline. Nothing when that only repeats what is outlined. */
export function nameOf(said: readonly SaidWord[], target: Target): string | undefined {
	const hit = said.findIndex((w) => tokensOf(w.text).some((t) => target.words.some((x) => same(x, t))));
	if (hit < 0) return undefined;
	const content = (i: number) => i >= 0 && i < said.length && tokensOf(said[i].text).length > 0, ends = (i: number) => /[.,!?;:]$/.test(said[i].text);
	let a = hit, b = hit;
	while (b + 1 < said.length && b - a < 2 && !ends(b) && content(b + 1)) b++;
	while (a > 0 && b - a < 2 && content(a - 1) && !ends(a - 1)) a--;
	const name = bare(text(said.slice(a, b + 1))), own = tokensOf(name), there = tokensOf(target.reading.text);
	if (b === a || name.length > 24 || own.every((t) => there.some((x) => same(x, t)))) return undefined;
	return name[0].toUpperCase() + name.slice(1);
}
/** Beside the outline unless the tag would run out of the camera's view there. */
const sideOf = (r: Box, view: Box): 'top' | 'bottom' | undefined => ((r.x + r.w - view.x) / view.w > 0.6 ? ((r.y - view.y) / view.h > 0.24 ? 'top' : 'bottom') : undefined);
const place = (r: Box) => boxPlace({ x: r.x / 100, y: r.y / 100, w: r.w / 100, h: r.h / 100 });

// ------------------------------------------------------------------ how much a sentence can carry
const HITS = /^(never|always|stop|don't|do not|nobody|everyone|everybody|here's the|that's it|the trick|the problem|the secret|but |why|what if|remember|no |not |forget|this is why|and that's)/i;
const FLAT_TALK = /^(so|okay|ok|now|um|uh|well|right|alright|let me|let's (go|start|get|see|do|take a look)|i'm going to|we're going to|basically|as you can see|here you can see)\b/i;
const GREETING = /^(hey|hi|hello|what's up|welcome|good (morning|evening)|in (this|today's) (video|tutorial|episode))\b/i;
export function strength(s: readonly SaidWord[], n: number, count: number): number {
	const line = text(s), k = s.length;
	let v = k <= 1 ? 0 : k <= 6 ? 0.52 : k <= 8 ? 0.44 : k <= 10 ? 0.26 : 0;
	if (HITS.test(line)) v += 0.16;
	if (/[!?]["”’)]?$/.test(line)) v += 0.1;
	if (/\b(not|no|never|only|every|worst|best|free|zero|nothing|everything)\b/i.test(line)) v += 0.07;
	if (FLAT_TALK.test(line)) v -= 0.3;
	if (GREETING.test(line)) v -= 0.5;
	// The first line opens the video: said in big type, then the picture slices open behind it.
	if (n === 0) v += 0.5; else if (n === count - 1) v += 0.36;
	return clamp(v, 0, 1);
}

// ------------------------------------------------------------------ words that carry a graphic of their own
const BAD = /^(fail(s|ed|ing|ure)?|wrong|broken|breaks?|errors?|crash(es|ed)?|dead|impossible|nightmare|worst|mistakes?|useless|stuck|lost|missing|bug|bugs|slow|terrible|awful|banned)$/i;
const GOOD = /^(works|working|done|fixed|solved|passed|success|finished|perfect|correct|won|ready|finally|easy|approved|saved|installed|complete|completed)$/i;
const LOUD = /^(never|always|every|everything|nothing|only|free|huge|massive|insane|crazy|instantly|forever|secret|stop|wait|zero|million|millions|billion|billions|best|exactly|impossible|finally|everyone|nobody|again|biggest|fastest|hundred|thousand|unlimited|fast|faster)$/i;
const NTH: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
const plainWord = (w: SaidWord) => w.text.replace(/^["“'(]+|["”’'.,!?;:)]+$/g, '');
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The height (middle, lower or upper part of the frame) that covers least of what can be read or moves there. */
export function quietHeight(m: Material, at: number, end: number, size: { w: number; h: number }, captions = false): number {
	const cost = (y: number) => {
		const box = { x: 50 - size.w / 2, y: y - size.h / 2, w: size.w, h: size.h }, cover = (r: Box) => Math.max(0, Math.min(r.x + r.w, box.x + box.w) - Math.max(r.x, box.x)) * Math.max(0, Math.min(r.y + r.h, box.y + box.h) - Math.max(r.y, box.y));
		return m.readings.filter((r) => r.from < end && r.to > at).reduce((a, r) => a + cover(r.rect), 0) / 100 + m.movement.filter((x) => x.t > at - 0.3 && x.t < end).flatMap((x) => x.fields).filter((f) => Math.abs((Math.floor(f / 16) + 0.5) * (100 / 9) - y) < size.h / 2 + 4).length * 0.6;
	};
	// Captions own the lower part.
	return (captions ? [44, 23] : [48, 72, 25]).map((y, i) => ({ y, c: cost(y) + i * 0.7 })).sort((a, b) => a.c - b.c)[0].y;
}
/** Graphics a style may put on single words and short lines. Each device has one simple rule for when it fits. */
function spokenGraphics(m: Material, s: readonly SaidWord[], n: number, o: { on: (d: DeviceId) => boolean; add: (s: Shot) => void; force: number; target: Target | null; brands: { at: number; count: number; name: string }[]; until: (b: number, extra: number, least: number) => number; style: StyleProfile; captions: boolean }) {
	const { on, add, until, style } = o, caps = style.copy.case === 'upper' || style.text.titles.case === 'upper', line = bare(text(s)), a = s[0].start, b = s[s.length - 1].end;
	const put = (device: DeviceId, component: string, props: Record<string, unknown>, size: { w: number; h: number }, at: number, end: number, score: number, why: string, more: Partial<Extract<Shot, { kind: 'text' }>> = {}) => add({ kind: 'text', device, component, props, size, at, end, score, hides: false, n, why, beats: [], y: quietHeight(m, at, end, size, o.captions), ...more, ...(o.captions && (more.y ?? 0) > 70 ? { y: 16 } : {}) } as Shot);
	const verdicts = s.map((w, i) => ({ w, i, word: plainWord(w) })).filter((x) => BAD.test(x.word) || GOOD.test(x.word)), loud = s.map((w) => ({ w, word: plainWord(w) })).filter((x) => LOUD.test(x.word) || BAD.test(x.word));
	if (on('stamp')) for (const { w, word } of verdicts.slice(-1)) put('stamp', 'Stamp', { text: word.toUpperCase(), color: BAD.test(word) ? '#FF453A' : 'accent', angle: Number(style.devices.stamp?.recipe?.angle ?? -8) }, { w: 44, h: 22 }, w.start - 0.05, Math.min(until(w.end, 1, 0.9), w.end + 1.2), 0.62, `“${word}” as a stamp`, { sound: 'land' });
	if (on('kinetic_caption')) for (const { w, word } of loud.slice(0, 1)) put('kinetic_caption', 'KineticWord', { text: caps ? word.toUpperCase() : upperFirst(word), uppercase: caps }, { w: 76, h: 26 }, w.start - 0.06, w.end + 0.8, 0.6, `“${word}” in big type`, { sound: 'mark' });
	if (on('typewriter_title') && s.length >= 2 && line.length <= 38 && o.force > 0.28) put('typewriter_title', 'TypewriterTitle', { text: caps ? line.toUpperCase() : line, charsPerSecond: Math.min(48, Math.max(9, Math.round(line.length / Math.max(0.5, (b - a) * 0.85)))), mono: !!style.devices.typewriter_title?.recipe?.mono }, { w: 76, h: 16 }, a - 0.1, until(b, 0.9, 0.5), o.force * 0.95, `“${line.slice(0, 40)}”, typed`);
	if (on('tilted_label')) for (const x of o.brands.slice(0, 1)) put('tilted_label', 'TiltedLabel', { text: caps ? x.name.toUpperCase() : x.name, angle: Number(style.devices.tilted_label?.recipe?.angle ?? -14) }, { w: 50, h: 24 }, s[x.at].start - 0.12, s[x.at].start + 1.8, 0.58, `the name “${x.name}”`, { sound: 'mark' });
	if (on('lower_third')) for (const x of o.brands.slice(0, 1)) put('lower_third', 'LowerThird', { title: x.name, subtitle: '' }, { w: 42, h: 14 }, s[x.at].start - 0.1, s[x.at].start + 3, 0.52, `“${x.name}” as a lower third`, { x: 27, y: 82 });
	const nth = NTH[plainWord(s[0]).toLowerCase()] ?? (/^step$/i.test(plainWord(s[0])) && s[1] ? NTH[plainWord(s[1]).toLowerCase()] ?? (Number({ one: 1, two: 2, three: 3, four: 4, five: 5 }[plainWord(s[1]).toLowerCase()] ?? plainWord(s[1])) || undefined) : undefined);
	if (on('step_badge') && nth && s.length > 3) { const rest = bare(text(s.slice(/^step$/i.test(plainWord(s[0])) ? 2 : 1))).replace(/^(of all|then|we|you|let's|i)[, ]+/i, ''); put('step_badge', 'LowerThird', { title: `Step ${nth}`, subtitle: upperFirst(rest).slice(0, 34) }, { w: 46, h: 15 }, a - 0.05, until(b, 1.2, 0.6), 0.76, `step ${nth}`, { x: 28, y: 81, sound: 'switch' }); }
	const num = numberIn([...s]);
	if (on('counter_roll') && num?.counted && !/^[01]$/.test(num.value) && Number.isFinite(Number(num.value.replace(/[,%$€£kKmM]/g, '')))) put('counter_roll', 'CounterRoll', { from: 0, to: Number(num.value.replace(/[,%$€£kKmM]/g, '')), suffix: /%/.test(num.value) || /^percent/i.test(num.unit) ? '%' : /[kKmM]$/.test(num.value) ? num.value.slice(-1) : '', label: upperFirst(num.unit), rollDuration: 0.9 }, { w: 34, h: 26 }, num.at.start - 0.35, num.at.start + 2.4, 0.72, `“${num.value} ${num.unit}” counted up`, { sound: 'land' });
	const versus = /\binstead of (?:the |a |an )?([\w' -]{3,24}?)[,.] ?(?:use |just |we |you )?([\w' -]{3,24})|\bnot (?:the |a |an )?([\w'-]{3,18}),? but (?:the |a |an )?([\w'-]{3,18})/i.exec(text(s));
	if (on('strike_replace') && versus) put('strike_replace', 'StrikeReplace', { oldText: (versus[1] ?? versus[3]).trim(), newText: (versus[2] ?? versus[4]).trim(), delay: 0.5 }, { w: 64, h: 28 }, a, until(b, 1, 0.6), 0.84, `“${(versus[1] ?? versus[3]).trim()}” → “${(versus[2] ?? versus[4]).trim()}”`, { sound: 'mark' });
	const done = verdicts.find((x) => /^(done|saved|installed|finished|works|fixed|passed|success|complete|completed|ready)$/i.test(x.word));
	if (on('toast_card') && done) put('toast_card', 'ToastCard', { kind: 'success', title: upperFirst(line).slice(0, 30), subtitle: '' }, { w: 40, h: 12 }, done.w.start - 0.05, done.w.end + 1.6, 0.6, `“${done.word}” as a notice`, { x: 76, y: 85, sound: 'switch' });
	const read = o.target?.reading.text.replace(/\s+/g, ' ').trim() ?? '';
	if (on('evidence_card') && o.target && o.target.reading.rect.w > 14 && read.length >= 24 && read.split(' ').length >= 5 && !/[{};=<>]|\w\(/.test(read)) {
		const quote = read.slice(0, 150), words = quote.split(' '), hit = words.map((w) => tokensOf(w).some((t) => o.target!.words.some((x) => same(x, t)))), i = hit.indexOf(true), j = hit.lastIndexOf(true);
		const site = m.readings.find((r) => r.from <= b && r.to >= a && /\b[\w-]+\.(com|org|io|net|dev|ai)\b/i.test(r.text))?.text.match(/\b[\w-]+\.(com|org|io|net|dev|ai)\b/i)?.[0];
		put('evidence_card', 'DocHighlightCard', { headline: site ?? 'On the page', quote, highlightText: i >= 0 && j - i < 9 ? words.slice(i, j + 1).join(' ') : '', badge: '' }, { w: 60, h: 36 }, Math.max(a - 0.2, o.target.reading.from + 0.2), until(b, 0.7, 0.4), 0.5 + o.target.score * 0.36, `“${quote.slice(0, 40)}” quoted from the screen`, { y: 47 });
	}
	if (on('meme') && style.copy.memes) for (const [i, w] of s.entries()) { const word = plainWord(w).toLowerCase(), hit = word.length > 2 ? m.stickers?.find((x) => x.tags.includes(word)) : undefined; if (hit) { add({ kind: 'picture', device: 'meme', pic: { kind: 'sticker', id: hit.id }, at: Math.max(a - 0.1, w.start - 0.15), end: w.end + 1.3, score: 0.56, hides: false, n, why: `the sticker “${hit.id}” on “${word}”`, beats: [], said: [s[i]] }); break; } }
}

/** Chapters where the speaker announces them: "Let's start with the for loop", "Next, the while loop". For styles that want chapters when no model names them. */
export function spokenChapters(sentences: readonly (readonly SaidWord[])[]): { n: number; title: string }[] {
	const out: { n: number; title: string }[] = [];
	for (const [n, s] of sentences.entries()) {
		const line = text(s), m = /^(?:(?:so|now|okay|ok|alright|right|and)[, ]+)*(?:let's|let us|we'll|we will|i'll|next|now)\b[^.!?]{0,24}?\b(?:start with|begin with|look at|move on to|talk about|get to|go to|is|comes?|to)\b (.{3,40}?)[.!?,]?$/i.exec(line) ?? /^(?:next|now|finally|then|lastly)[, ]+((?:the|a|an) .{3,34}?)[.!?,]?$/i.exec(line) ?? /^((?:the )?(?:first|second|third|fourth|fifth|last|next) (?:step|part|kind|type|way|tool|thing|one|loop|rule|reason)\b.{0,20}?)(?: is\b.*)?[.!?,]?$/i.exec(line);
		const title = m?.[1].replace(/\s+/g, ' ').replace(/\b(?:first|now|next|then)$/i, '').trim(), at = s[0].start, last = out.length ? sentences[out[out.length - 1].n][0].start : -99;
		if (title && title.split(' ').length <= 5 && title.length <= 30 && at > 6 && at - last > 14) out.push({ n, title: upperFirst(title) });
	}
	return out.length >= 2 ? out : [];
}

/** Two of something in a row are fine, three are a habit. */
const LIMITS = { sameInARow: 2 };

// ------------------------------------------------------------------ everything that could be shown
export function candidates(m: Material, style: StyleProfile, picks: Picks = {}, o: { captions?: boolean } = {}): Shot[] {
	const sentences = sentencesOf(m.words), out: Shot[] = [], lead = style.pacing.leadSec, on = (d: DeviceId) => (style.devices[d]?.weight ?? 0) > 0 && style.devices[d]?.maxPerMin !== 0;
	/** How much of the picture a close-up shows: the style's zooms, never so close that the words around are lost. */
	const near = clamp(96 / style.camera.zoom.scale[1], 34, 82);
	const lines = typedLines(m.readings), strong = new Map((picks.strong ?? []).map((s) => [s.n, s])), weak = new Set(picks.weak ?? []);
	/** Lines that appear while a scene would hide the recording: the viewer would miss what is explained. */
	const missed = (a: number, b: number) => Math.min(2, lines.filter((r) => r.from > a - 0.3 && r.from < b - 0.25 && !frameOf(r, m.duration) && m.movement.some((x) => x.fields.length && Math.abs(x.t - r.from) < 0.7)).length) * 0.2;
	const add = (s: Shot) => { if (s.hides && s.at > 1) s = { ...s, score: s.score - missed(s.at, s.end) }; if (on(s.device) && s.end - s.at > 0.8 && s.at < m.duration - 0.6) out.push({ ...s, refers: s.n >= 0 && !!targets[s.n], at: r3(Math.max(0, s.at)), end: r3(Math.min(m.duration, s.end)), score: clamp(s.score * (0.55 + 0.45 * style.devices[s.device]!.weight), 0, 1) }); };
	let index = 0;
	/** How long something stays after its last word: until just before the next sentence, but long enough to be read. */
	const until = (b: number, extra: number, least: number) => { const next = m.words.find((w) => w.start >= b - 0.01)?.start ?? m.duration; return Math.min(m.duration, Math.max(b + least, Math.min(b + extra, next - 0.14))); };
	const targets = sentences.map((s) => targetFor(s, lines, m.duration)), force = (n: number) => strength(sentences[n], n, sentences.length) + (picks.hook === n ? 0.35 : 0) + (strong.has(n) ? 0.34 : 0) - (weak.has(n) ? 0.3 : 0);
	// Sentences about things on the screen that follow each other share one framed shot: the camera goes from one to the next.
	for (let i = 0; i < sentences.length; i++) {
		if (!targets[i]) continue;
		let j = i;
		// A line that can stand alone in big type is not swallowed by the camera.
		while (j + 1 < sentences.length && targets[j + 1] && force(j + 1) < 0.62 && stillAround(m.movement, sentences[i][0].start + 0.4, m.duration)[1] > sentences[j + 1].at(-1)!.end - 0.4 && sentences[j + 1][0].start - sentences[j].at(-1)!.end < 1.3 && sentences[j + 1].at(-1)!.end - sentences[i][0].start < 8.5) j++;
		if (j === i) continue;
		const at = Math.max((sentences[i - 1]?.at(-1)?.end ?? -0.3) + 0.3, sentences[i][0].start - 0.25), looks: Extract<Shot, { kind: 'framed' }>['looks'] = [], beats: number[] = [];
		for (let k = i; k <= j; k++) {
			const t = targets[k]!, s = sentences[k], word = s.find((w) => tokensOf(w.text).some((x) => t.words.some((y) => same(x, y))))?.start ?? s[0].start, there = Math.max(word, t.reading.from + 0.1), known = looks.some((l) => l.mark?.place === place(t.reading.rect) || l.place === place(around(t.reading.rect, near)));
			if (known || looks.length >= 3 || (looks.length && there - looks[looks.length - 1].at < 1.4)) continue;
			looks.push({ at: k === i ? at + 0.3 : there - 0.25, place: place(around(t.reading.rect, near)), mark: t.reading.rect.w > 45 ? undefined : { place: place(t.reading.rect), label: nameOf(s, t), at: there + 0.4, side: sideOf(t.reading.rect, around(t.reading.rect)) } });
			beats.push(looks[looks.length - 1].at, there + 0.4);
		}
		const mean = targets.slice(i, j + 1).reduce((a, t) => a + t!.score, 0) / (j - i + 1);
		add({ kind: 'framed', device: 'go_to', at, end: until(sentences[j].at(-1)!.end, 0.45, 0.1), score: 0.6 + mean * 0.32, hides: false, n: i, why: targets.slice(i, j + 1).map((t) => `“${t!.reading.text.slice(0, 26)}”`).filter((x, k, l) => l.indexOf(x) === k).join(', ') + ' on screen', beats, looks });
	}
	for (const [n, s] of sentences.entries()) {
		const first = index, a = s[0].start, b = s[s.length - 1].end, before = sentences[n - 1]?.at(-1)?.end ?? 0, line = text(s), chosen = strong.get(n);
		index += s.length;
		// A line in big type, on its colour or over the picture.
		if (s.length >= 2 && (s.length <= 9 || chosen?.text) && force(n) > 0.3) {
			const said = bare(line).length <= 74 ? line : chosen?.text ?? line, beats = s.slice(1).map((w) => w.start), over = n > 0 && picks.hook !== n;
			add({ kind: 'statement', device: 'statement', at: a - 0.12, end: until(b, 0.72, 0.3), score: force(n), hides: !over, n, why: `“${bare(line).slice(0, 44)}”`, beats, text: said, over, effect: n === 0 && style.devices.statement?.recipe?.effect !== 'none' ? 'slice' : undefined, said: s });
		}
		const list = listed(s, 5);
		if (list.length >= 3) add({ kind: 'list', device: 'list', at: list[0].at - 0.55, end: until(list[list.length - 1].end, 0.9, 0.4), score: 0.93, hides: true, n, why: list.map((x) => x.label).join(', '), beats: list.map((x) => x.at), items: list.map((x) => ({ label: x.label, at: x.at })) });
		const num = numberIn(s);
		if (num?.counted && !/^[01]$/.test(num.value) && num.unit.length > 2) add({ kind: 'stat', device: 'number', at: num.at.start - 0.35, end: Math.max(num.at.start + 1.9, Math.min(b + 0.5, num.at.start + 3)), score: /\d/.test(num.at.text) ? 0.74 : 0.6, hides: true, n, why: `“${num.value} ${num.unit}”`, beats: [num.at.start], value: num.value, unit: num.unit });
		// A picture on the word: half a second early, but never before its sentence.
		const pic = (at: number, count: number, p: Extract<Shot, { kind: 'picture' }>['pic'], score: number, why: string) => { const w = s.slice(at, at + count); add({ kind: 'picture', device: 'word_illustration', at: Math.max(before, w[0].start - lead), end: Math.max(w[0].start + 1.1, w[w.length - 1].end + 1), score: score - (targets[n] ? 0.14 : 0), hides: false, n, why, beats: [], pic: p, said: w }); };
		for (const x of m.brands) if (x.at >= first && x.at < index) pic(x.at - first, x.count, { kind: 'icon', id: x.id }, 0.9, `the logo on “${bare(text(s.slice(x.at - first, x.at - first + x.count)))}”`);
		for (const h of ideasIn(s).slice(0, 3)) pic(h.at, h.count, { kind: 'idea', id: h.idea.id }, clamp(0.3 + h.score * 0.045, 0.4, 0.78), `a drawing on “${bare(text(s.slice(h.at, h.at + h.count)))}”`);
		for (const p of m.pictures) { const name = tokensOf(p.name.replace(/\.\w+$/, '')), i = s.findIndex((w) => tokensOf(w.text).some((t) => name.some((x) => x.length > 3 && same(x, t)))); if (i >= 0) pic(i, 1, { kind: 'item', id: p.id }, 0.95, `your picture “${p.name}”`); }
		spokenGraphics(m, s, n, { on, add, force: force(n), target: targets[n], brands: m.brands.filter((x) => x.at >= first && x.at < index).map((x) => ({ at: x.at - first, count: x.count, name: bare(text(s.slice(x.at - first, x.at - first + x.count))) })), until, style, captions: !!o.captions });
		// The camera: to the thing that is named, else to where something is being done.
		const target = targets[n], still = stillAround(m.movement, target ? Math.max(a + 0.5, target.reading.from + 0.2) : (a + b) / 2, m.duration);
		const end = Math.min(until(b, 0.45, 0.1), a + 6.5, still[1]), at = Math.max(n ? before + 0.3 : 0, a - 0.25, still[0]);
		const work = target ? null : workBetween(m.movement, a - 0.4, end);
		if (end - at > 1.7 && (target || work)) {
			const r = target ? target.reading.rect : work!, region = around(r, near), label = target ? nameOf(s, target) : undefined;
			const there = target ? Math.max(a, Math.min(end - 1.1, target.reading.from + 0.1, s.find((w) => tokensOf(w.text).some((t) => target.words.some((x) => same(x, t))))?.start ?? a)) : a, score = target ? 0.5 + target.score * 0.32 : 0.42, why = target ? `“${target.reading.text.slice(0, 34)}” on screen` : 'where something is being done';
			add({ kind: 'framed', device: 'go_to', at, end, score: score + 0.03, hides: false, n, why, beats: [at + 0.35, ...(target ? [there + 0.5] : [])], looks: [{ at: at + 0.3, place: place(region), mark: target && r.w <= 45 ? { place: place(r), label, at: there + 0.45, side: sideOf(r, region) } : undefined }] });
			add({ kind: 'zoom', device: 'zoom_hold', at, end, score, hides: false, n, why, beats: [], region, marks: target && r.w <= 45 ? [{ box: r, at: Math.max(at + 0.5, there + 0.2), end }] : [] });
		}
	}
	const chapters = picks.chapters?.length ? picks.chapters : (style.devices.chapter?.weight ?? 0) >= 0.95 ? spokenChapters(sentences) : [];
	for (const c of chapters) { const s = sentences[c.n]; if (s) add({ kind: 'chapter', device: 'chapter', at: Math.max(sentences[c.n - 1]?.at(-1)?.end ?? 0, s[0].start - 0.2), end: s[0].start + 2.5, score: 0.97, hides: true, n: c.n, why: `chapter “${c.title}”`, beats: [s[0].start + 0.9], title: c.title }); }
	return out;
}

// ------------------------------------------------------------------ choosing
export interface Pace { /** seconds without a change that are still fine, by moment */ limit: (t: number) => number; section: (t: number) => StyleSection }
/** `speed`: 1 is the style's own pace; below it calmer, above it denser. */
export function paceOf(duration: number, style: StyleProfile, speed = 1, plan?: { kind: StyleSection; startSec: number; endSec: number }[], /** give it to let the parts breathe in which the recording itself is at work */ working?: Material): Pace {
	const demo = (t: number) => !!working && working.movement.filter((x) => x.moved > 0 && Math.abs(x.t - t) < 3).length >= 5;
	const section = (t: number): StyleSection => demo(t) ? 'demo' : plan?.find((s) => t >= s.startSec && t < s.endSec)?.kind ?? (duration < 25 ? 'body' : t < Math.min(20, duration * 0.14) ? 'intro' : t > duration - Math.min(16, duration * 0.12) ? 'outro' : 'body');
	return { section, limit: (t) => { const [lo, hi] = style.pacing.visualsPerMin[section(t)], perMin = Math.min(40, ((lo + hi) / 2) * speed); return clamp((60 / perMin) * 1.35, 2.2, 14); } };
}

/** Changes the viewer already gets without us: jumps in the recording and cuts that show. */
export function schedule(m: Material, all: readonly Shot[], style: StyleProfile, pace: Pace, given: readonly number[] = [], taken: readonly { start: number; end: number }[] = []): Shot[] {
	const chosen: Shot[] = [], gap = style.pacing.minGapSec, jumps = m.movement.filter((x) => x.moved >= 60).map((x) => x.t);
	const fits = (s: Shot): boolean => {
		const cfg = style.devices[s.device]!;
		if (taken.some((x) => s.at < x.end && s.end > x.start)) return false;
		for (const c of chosen) {
			if (s.at < c.end - 0.02 && s.end > c.at + 0.02) return false;
			if (Math.abs(s.at - c.at) < gap) return false;
			if (c.device === s.device && Math.abs(s.at - c.at) < (cfg.minGapSec ?? 0)) return false;
			// The same drawing twice in a minute is once too often.
			if (s.kind === 'picture' && c.kind === 'picture' && c.pic.id === s.pic.id && Math.abs(c.at - s.at) < 60) return false;
		}
		const near = chosen.filter((c) => c.device === s.device && Math.abs(c.at - s.at) < 30);
		if (cfg.maxPerMin !== undefined && near.length >= Math.max(1, Math.ceil(cfg.maxPerMin))) return false;
		const order = [...chosen, s].sort((a, b) => a.at - b.at), i = order.indexOf(s);
		for (let k = Math.max(0, i - LIMITS.sameInARow); k <= i; k++) if (order.slice(k, k + LIMITS.sameInARow + 1).length > LIMITS.sameInARow && order.slice(k, k + LIMITS.sameInARow + 1).every((x) => x.device === s.device)) return false;
		if (s.hides && s.kind !== 'chapter') {
			// A tutorial shows the thing: no more than a third of any twenty seconds may hide it (half in the opening).
			const hidden = chosen.filter((c) => c.hides).reduce((sum, c) => sum + Math.max(0, Math.min(c.end, s.at + 10) - Math.max(c.at, s.at - 10)), 0) + (s.end - s.at);
			if (hidden > (pace.section(s.at) === 'intro' ? 9.5 : 6.8)) return false;
			// Never over the moment the recording shows something new, or while a line is being typed that nobody will see again.
			if (s.n > 0 && s.refers && jumps.some((t) => t > s.at + 0.3 && t < s.end - 0.2)) return false;
			if (s.n > 0 && m.movement.filter((x) => x.t > s.at && x.t < s.end && x.fields.length).length * 0.25 > (s.end - s.at) * 0.55 && s.score < 0.85) return false;
		}
		return true;
	};
	const take = (list: readonly Shot[]) => { for (const s of list) if (fits(s)) { chosen.push(s); } };
	// Chapters first: two or more give the video its order, a single one would only confuse.
	const chapters = all.filter((s) => s.kind === 'chapter').sort((a, b) => a.at - b.at);
	take(chapters);
	if (chapters.length && chosen.length < 2) return schedule(m, all.filter((s) => s.kind !== 'chapter'), style, pace, given, taken);
	// Then what is certain to be good, then whatever breaks up a stretch that would stand still.
	take(all.filter((s) => s.score >= 0.8 && s.kind !== 'chapter').sort((a, b) => b.score - a.score));
	// A page that scrolls by itself is movement, not an edit: seconds count for less there, but they do not count for nothing.
	let ownOnly = false;
	for (let round = 0; round < 600; round++) {
		const marks = [0, ...(ownOnly ? [] : [...given, ...jumps.filter((t, i) => i === 0 || t - jumps[i - 1] > 1.5)]), ...chosen.flatMap((c) => [c.at, c.end, ...c.beats]), m.duration].filter((t) => t >= 0 && t <= m.duration).sort((a, b) => a - b);
		const flats = marks.slice(1).map((t, i) => ({ a: marks[i], b: t })).filter((f) => f.b - f.a > pace.limit((f.a + f.b) / 2) * (ownOnly ? 1.25 : 1)).sort((x, y) => (y.b - y.a) - (x.b - x.a));
		let added = false;
		for (const f of flats) {
			const mid = (f.a + f.b) / 2, last = [...chosen].sort((x, y) => x.at - y.at).filter((c) => c.at < mid).at(-1);
			const best = all.filter((s) => !chosen.includes(s) && s.at >= f.a - 0.2 && s.at < f.b - 0.8 && s.score > 0.3)
				.map((s) => ({ s, v: s.score - Math.abs(s.at - mid) / Math.max(6, f.b - f.a) * 0.5 - (s.device === last?.device ? 0.14 : 0) })).sort((x, y) => y.v - x.v).find((x) => fits(x.s));
			if (best) { chosen.push(best.s); added = true; break; }
		}
		if (!added) { if (ownOnly) break; ownOnly = true; }
	}
	return chosen.sort((a, b) => a.at - b.at);
}

/** The part of the picture, 62 percent of it each way, that holds most of the text between two moments. */
function fullest(readings: readonly Reading[], from: number, to: number): Box | null {
	const side = 62, seen = readings.map((r) => ({ r: r.rect, k: r.rect.w * r.rect.h * Math.max(0, Math.min(to, r.to) - Math.max(from, r.from)) / (to - from) })).filter((x) => x.k > 0), all = seen.reduce((a, x) => a + x.k, 0);
	let best: Box | null = null, most = 0;
	for (let x = 0; x <= 38; x += 9.5) for (let y = 5; y <= 33; y += 7) {
		const got = seen.reduce((a, { r, k }) => a + (r.x >= x - 1 && r.x + r.w <= x + side + 1 && r.y >= y - 0.5 && r.y + r.h <= y + side + 0.5 ? k : 0), 0);
		if (got > most * 1.04) { most = got; best = { x, y, w: side, h: side }; }
	}
	// A column of text that runs on below is fine; text to the left and right of the view is not.
	const across = best ? seen.reduce((a, { r, k }) => a + (r.x >= best!.x - 1 && r.x + r.w <= best!.x + side + 1 ? k : 0), 0) : 0;
	return best && across > all * 0.62 && all > 24 ? best : null;
}
/**
 * Between the shots the camera stays close to the work, so code and menus can be read on a phone. It is already there when
 * a scene ends, and stays wide for a moment after the recording jumps to something new, so the viewer knows where they are.
 */
export function closeUps(m: Material, shots: readonly Shot[], style: StyleProfile, taken: readonly { start: number; end: number }[] = []): Shot[] {
	if (!(style.devices.zoom_hold?.weight ?? 0)) return [];
	const jumps = m.movement.filter((x) => x.moved >= 60).map((x) => x.t), lines = typedLines(m.readings).filter((r) => !frameOf(r, m.duration)), out: Shot[] = [];
	const busy = [...shots.map((s) => ({ start: s.at, end: s.end, over: s.kind !== 'picture' && s.kind !== 'zoom' && !(s.kind === 'statement' && s.over) })), ...taken.map((t) => ({ ...t, over: false }))].sort((a, b) => a.start - b.start);
	const gaps: { a: number; b: number; from: boolean; to: boolean }[] = [];
	let at = 0, covered = false;
	for (const x of [...busy, { start: m.duration, end: m.duration, over: false }]) { if (x.start - at > 1.4) gaps.push({ a: at, b: x.start, from: covered, to: x.over }); if (x.end > at) { at = x.end; covered = x.over; } }
	const sentences = sentencesOf(m.words), all = typedLines(m.readings);
	/** What is named while the camera is close gets its outline there. */
	const named = (from: number, to: number, r: Box) => sentences.filter((s) => s[0].start > from - 0.8 && s[0].start < to - 1.2).flatMap((s) => {
		const t = targetFor(s, all, m.duration), b = t?.reading.rect;
		if (!t || !b || b.w > 45 || b.x < r.x || b.y < r.y || b.x + b.w > r.x + r.w || b.y + b.h > r.y + r.h) return [];
		const word = s.find((w) => tokensOf(w.text).some((x) => t.words.some((y) => same(x, y))))?.start ?? s[0].start, at = Math.max(from + 0.4, word, t.reading.from + 0.15), end = Math.min(to, Math.max(s[s.length - 1].end + 0.5, at + 1.4));
		return end - at > 0.9 ? [{ box: b, at: r3(at), end: r3(end) }] : [];
	}).filter((x, k, l) => k === 0 || x.at >= l[k - 1].end - 0.05);
	/** Somebody asked for more zooms: go closer also where the text can be read already. */
	const eager = askedFor(style, (p) => p.devices.zoom_hold?.weight) && (style.devices.zoom_hold?.weight ?? 0) >= 0.9;
	let before: Box | null = null, seen = -99;
	const switches = m.movement.filter((x) => x.moved >= 380).map((x) => x.t);
	// Another window is another place: each part between two of them gets its own look.
	const parts = gaps.flatMap((g) => { const at = switches.filter((t) => t > g.a - 0.4 && t < g.b), edges = [g.a, ...at, g.b]; return edges.slice(1).map((b, k) => ({ a: k ? edges[k] + 0.9 : g.a, b: k === edges.length - 2 ? g.b : b - 0.05, from: k === 0 && g.from, to: k === edges.length - 2 && g.to, turned: k > 0 })); });
	for (const g of parts) {
		if (g.turned) before = null;
		if (g.b - g.a < 1.4) continue;
		const scrolls = jumps.some((t) => t > g.a + 0.1 && t < g.b), work = scrolls ? null : workBetween(m.movement, g.a - 0.3, g.b), fresh = scrolls ? [] : lines.filter((r) => r.from > g.a - 0.6 && r.from < g.b - 0.4).map((r) => r.rect);
		const seenNow: Box[] = [...(work ? [work] : []), ...fresh], union: Box | null = seenNow.length ? seenNow.reduce((a, r) => { const x = Math.min(a.x, r.x), y = Math.min(a.y, r.y); return { x, y, w: Math.max(a.x + a.w, r.x + r.w) - x, h: Math.max(a.y + a.h, r.y + r.h) - y }; }) : !scrolls && g.a - seen < 9 ? before : null;
		// Nothing is being done, or the page scrolls: lean in on the part of the picture with the most text, if that is small.
		const region = union && around(union, 50).w <= (eager ? 88 : 78) ? around(union, 50) : g.b - g.a > 1.8 ? fullest(lines, g.a, g.b) : null;
		if (union) { before = union; seen = g.b; }
		if (!region) continue;
		const inside = lines.filter((r) => r.from < g.b && r.to > g.a && r.rect.x >= region.x - 1 && r.rect.x + r.rect.w <= region.x + region.w + 1 && r.rect.y >= region.y - 1 && r.rect.y < region.y + region.h).map((r) => r.rect.h).sort((a, b) => a - b);
		// Large text needs no help.
		if (!inside.length || inside[Math.floor(inside.length / 2)] > (eager ? 9 : 5.4)) continue;
		// Its beginning and end hide behind the scenes around it.
		out.push({ kind: 'zoom', device: 'zoom_hold', at: r3(Math.max(0, g.a - (g.from ? 0.7 : 0))), end: r3(Math.min(m.duration, g.b + (g.to ? 0.7 : 0))), score: 0.4, hides: false, n: -1, why: union ? 'close to the work, so it can be read' : 'close to the text, so it can be read', beats: [], region, marks: scrolls ? [] : named(g.a, g.b, region) });
	}
	// A calm style moves its camera rarely: the longest of these stay.
	const [lo, hi] = style.pacing.visualsPerMin.body, few = askedFor(style, (p) => p.devices.zoom_hold?.maxPerMin) && !eager ? style.devices.zoom_hold?.maxPerMin ?? 99 : 99;
	const most = Math.max(1, Math.round(Math.min(((lo + hi) / 2) ** 2 / 19, few) * (m.duration / 60)));
	return out.length <= most ? out : [...out].sort((a, b) => (b.end - b.at) - (a.end - a.at)).slice(0, most).sort((a, b) => a.at - b.at);
}

/** No crumbs: a wide shot of a second between two shots looks like a mistake, so the camera shot next to it takes that time. */
export function joinUp(shots: readonly Shot[], duration: number): Shot[] {
	const out = shots.map((s) => ({ ...s })).sort((a, b) => a.at - b.at), camera = (s: Shot) => s.kind === 'framed' || s.kind === 'zoom';
	if (out[0] && out[0].at < 0.7) out[0].at = 0;
	for (let i = 0; i + 1 < out.length; i++) {
		const a = out[i], b = out[i + 1], gap = b.at - a.end;
		if (gap <= 0.02 || gap >= 1.45) continue;
		if (camera(a)) a.end = b.at; else if (camera(b)) b.at = a.end; else if (gap < 0.6) a.end = b.at;
	}
	const last = out[out.length - 1];
	if (last && duration - last.end < 1.2) last.end = duration;
	return out;
}
