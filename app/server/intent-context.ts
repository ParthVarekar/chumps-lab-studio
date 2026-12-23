import { activeSequence, allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import type { IntentChoices, IntentName, IntentRegion } from '../shared/intents';
import { seqDuration } from '../shared/seqops';
import { pictureIn } from '../shared/shape';
import { placeWords } from '../shared/transcript';
import { COMBOS } from '../src/pro/combos';
import type { Ctx, OcrEl, Word } from './context';

export interface ClipCandidate { track: Track; clip: Clip; item?: Item }
export interface WordCandidate extends Word { id: string }
export interface ScreenCandidate extends OcrEl { clipId?: string; observedFrom?: number; observedTo?: number }
export interface IntentContext {
	sequence: Sequence;
	duration: number;
	clips: ClipCandidate[];
	words: WordCandidate[];
	screen: ScreenCandidate[];
	ocrStep: number;
	cuts: { id: string; clipId: string; track: string; at: number }[];
	time: number;
}

export const regions: Record<string, IntentRegion> = {
	'region:center': { x: 28, y: 26, w: 44, h: 48 },
	'region:left': { x: 2, y: 25, w: 44, h: 50 },
	'region:right': { x: 54, y: 25, w: 44, h: 50 },
	'region:top-left': { x: 2, y: 6, w: 44, h: 46 },
	'region:top-right': { x: 54, y: 6, w: 44, h: 46 },
	'region:bottom-left': { x: 2, y: 52, w: 44, h: 46 },
	'region:bottom-right': { x: 54, y: 52, w: 44, h: 46 },
};

export const filename = (item?: Item) => item?.path?.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';

function projectSpan(from: number, to: number, clip: Clip): [number, number] | undefined {
	const out = clip.srcIn + clip.duration * clip.speed;
	const lo = Math.max(from, clip.srcIn), hi = Math.min(to, out);
	if (hi <= lo) return undefined;
	const start = clip.reverse ? out - hi : lo - clip.srcIn;
	const stop = clip.reverse ? out - lo : hi - clip.srcIn;
	return [clip.start + start / clip.speed, clip.start + stop / clip.speed];
}

/** A place on a clip's picture as a place in the frame: how the clip is fitted, scaled and moved at that time. What lies outside the frame is cut off. */
function fitRegion(rect: IntentRegion, p: Project, s: Sequence, clip: Clip, t: number): IntentRegion {
	const r = pictureIn(p, s, clip, t, false);
	if (!r) return rect;
	const x = Math.max(0, r.x + (rect.x * r.w) / 100), y = Math.max(0, r.y + (rect.y * r.h) / 100);
	return { x, y, w: Math.max(0, Math.min(100, r.x + ((rect.x + rect.w) * r.w) / 100) - x), h: Math.max(0, Math.min(100, r.y + ((rect.y + rect.h) * r.h) / 100) - y) };
}

/** `onPicture`: places are given on the recording itself instead of in the frame. */
export function makeIntentContext(project: Project, context: Ctx, time = 0, o: { onPicture?: boolean } = {}): IntentContext {
	const sequence = activeSequence(project), duration = seqDuration(sequence);
	const items = new Map(project.items.map((item) => [item.id, item]));
	const clips = allTracks(sequence).flatMap((track) => track.clips.map((clip) => ({ track, clip, item: clip.itemId ? items.get(clip.itemId) : undefined })));
	const footprint = clips.filter(({ track, item }) => track.kind === 'video' && filename(item) === 'footage.mp4');
	const video = footprint.length ? footprint : clips.filter(({ track, item }) => track === sequence.videoTracks[0] && item?.kind === 'video');
	const words = placeWords(context.words, sequence, project.items).map(({ index, text, start, end }) => ({ id: `w${index}`, text, start, end }));
	const screen = mergeOcrRuns(context.ocr).flatMap((element) => video.filter(({ track, clip }) => !track.hidden && clip.enabled).flatMap(({ clip }) => {
		const span = projectSpan(element.from - context.ocrStep, element.to, clip);
		if (!span) return [];
		const observed = projectSpan(element.from, element.to, clip);
		const rect = o.onPicture ? element.rect : fitRegion(element.rect, project, sequence, clip, (span[0] + span[1]) / 2);
		return rect.w > 0 && rect.h > 0 ? [{ ...element, rect, from: span[0], to: span[1], clipId: clip.id, observedFrom: observed?.[0], observedTo: observed?.[1] }] : [];
	}));
	const cuts = clips.filter(({ track, clip }) => !track.locked && !clip.meta.locked).map(({ track, clip }) => ({ id: `cut:${clip.id}`, clipId: clip.id, track: track.id, at: clip.start }));
	return { sequence, duration, clips, words, screen, cuts, ocrStep: context.ocrStep, time: Math.max(0, Math.min(duration, time)) };
}

/** Edit-distance similarity in [0, 1] (1 = identical). */
function similarity(a: string, b: string) {
	if (a === b) return 1;
	const m = a.length, n = b.length;
	if (!m || !n) return 0;
	let prev = Array.from({ length: n + 1 }, (_, j) => j);
	for (let i = 1; i <= m; i++) {
		const row = [i];
		for (let j = 1; j <= n; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		prev = row;
	}
	return 1 - prev[n] / Math.max(m, n);
}
const overlap = (a: OcrEl['rect'], b: OcrEl['rect']) => {
	const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
	const inter = Math.max(0, w) * Math.max(0, h);
	return inter / (a.w * a.h + b.w * b.h - inter || 1);
};
const digits = (text: string) => text.replace(/\D/g, '');

/**
 * OCR reads a line that stays on screen as several elements when one sample misreads it ("Addres$ of var" between two
 * "Address of var" samples): same place, nearly the same text, back to back. Those runs become one element spanning
 * the whole time the line is visible, labelled with its longest-seen spelling, so a highlight lasts as long as the line
 * does and summaries don't quote an OCR typo. Only contiguous samples merge (a gap may be a real scene change), and the
 * digits must match: "Value: 10" then "Value: 11" is a real change, not a misread.
 */
export function mergeOcrRuns(elements: readonly OcrEl[]): OcrEl[] {
	const runs: { el: OcrEl; spellings: Map<string, number> }[] = [];
	for (const el of [...elements].sort((a, b) => a.from - b.from || a.to - b.to)) {
		const run = runs.find(({ el: r }) => Math.abs(r.to - el.from) < 0.01 && overlap(r.rect, el.rect) >= 0.7
			&& digits(r.text) === digits(el.text) && similarity(r.text.toLowerCase(), el.text.toLowerCase()) >= 0.85);
		if (run) {
			run.el = { ...run.el, to: Math.max(run.el.to, el.to) };
			run.spellings.set(el.text, (run.spellings.get(el.text) ?? 0) + el.to - el.from);
		} else runs.push({ el: { ...el }, spellings: new Map([[el.text, el.to - el.from]]) });
	}
	return runs.map(({ el, spellings }) => ({ ...el, text: [...spellings].sort((a, b) => b[1] - a[1])[0][0] }));
}

const round = (n: number) => +n.toFixed(2);
const tokens = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9_+#]{3,}/g) ?? []);
const proximity = (source: Iterable<string>, query: Set<string>) => [...source].reduce((score, token) => score + Number(query.has(token)), 0);
const closest = (time: number, from: number, to: number) => Math.max(0, from - time, time - to);
const location = (r: IntentRegion) => `${r.y + r.h / 2 < 40 ? 'top' : r.y + r.h / 2 > 65 ? 'bottom' : 'middle'} ${r.x + r.w / 2 < 38 ? 'left' : r.x + r.w / 2 > 62 ? 'right' : 'centre'}`;
const focusActions: ReadonlySet<IntentName> = new Set(['zoom_on', 'highlight', 'spotlight', 'label', 'blur', 'combo']);
const focusWords: Partial<Record<IntentName, RegExp>> = {
	zoom_on: /\b(?:zoom|punch|push)\b/i, highlight: /\b(?:highlight|circle|outline|underline)\b/i,
	spotlight: /\bspotlight\b/i, label: /\blabel\b/i, blur: /\bblur\b/i,
};
/** A line of code in any common language: a source file name, a keyword with code punctuation, a call, an assignment or a block opener. */
const codeText = /\.(?:cpp|c|h|py|js|ts|tsx|jsx|java|go|rs|cs|rb|php|html|css|sh)\b|\b(?:cout|include|int|main|return|while|for|if|elif|else|def|class|import|from|const|let|var|function|fn|func|public|print|console)\b.*[(){};<>=:]|^[\w.]+\([^)]*\)?;?$|^[\w.[\]]+\s*[-+*/]?=\s*\S|\bcode\b/i;
const quotes = /"([^"]+)"|“([^”]+)”|'([^'\r\n]+)'/g;
const clipActions: ReadonlySet<IntentName> = new Set(['delete_clip', 'set_text', 'move_clip', 'reposition']);
const clauseVerbs = 'add|put|insert|show|cut|split|trim|move|reposition|delete|remove|change|update|rename|highlight|circle|underline|label|zoom|punch|spotlight|blur|mute|unmute|set|place|give|speed|slow|caption|duck|lower|raise|turn|mark';
const clauseBreak = new RegExp(`(?:[,;.]\\s*(?:and\\s+)?(?:then\\s+)?|\\b(?:and\\s+(?:then\\s+)?|then\\s+))(?=(?:please\\s+)?(?:ripple\\s+)?(?:${clauseVerbs})\\b)`, 'i');
const withoutQuotes = (text: string) => text.replace(quotes, (quoted) => ' '.repeat(quoted.length));
const namedTime = (text: string) => /\b(?:at|around)\s+(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(withoutQuotes(text))?.[1];
const normalized = (text: string) => text.toLowerCase().replace(/[^\w]+/g, ' ').trim();

const fillerWords = new Set(['the', 'and', 'for', 'this', 'that', 'part', 'line', 'zoom', 'highlight', 'circle', 'underline', 'spotlight', 'blur', 'label', 'into', 'onto', 'with', 'when', 'where', 'over', 'please', 'show', 'code', 'text', 'screen', 'frame', 'video', 'clip', 'moment', 'say', 'says', 'said', 'talk', 'about', 'box', 'punch', 'push', 'right', 'here', 'now']);
const spokenNumbers: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const subjectWords = (text: string) => (text.toLowerCase().match(/[a-z_][a-z0-9_]*|\d+/g) ?? []).map((w) => spokenNumbers[w] ?? w).filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !fillerWords.has(w));

/**
 * What "zoom in on the while loop" points at: the lines on screen that share its words, best first, and the moment the
 * phrase is spoken. A small model picks from the right two or three lines instead of guessing among forty.
 */
export function namedSubject(context: IntentContext, clause: string): { lines: ScreenCandidate[]; spokenAt?: number } {
	const wanted = [...new Set(subjectWords(withoutQuotes(clause).replace(/\b(?:at|from|until|to|for)\s+\d+(?:\.\d+)?\s*(?:seconds?|secs?|s)?\b/gi, ' ')))];
	if (!wanted.length) return { lines: [] };
	const score = (text: string) => { const have = subjectWords(text); return wanted.reduce((sum, w) => sum + (have.includes(w) ? 1 : have.some((h) => h.length > 3 && w.length > 3 && (h.startsWith(w) || w.startsWith(h))) ? 0.6 : 0), 0); };
	const ranked = context.screen.map((line) => ({ line, points: score(line.text) + (codeText.test(line.text) ? 0.25 : 0) - (line.rect.x < 14 || line.rect.y < 6 ? 0.4 : 0) })).filter((r) => r.points >= 0.9).sort((a, b) => b.points - a.points || (b.line.to - b.line.from) - (a.line.to - a.line.from));
	const best = ranked[0]?.points ?? 0;
	const lines: ScreenCandidate[] = [];
	for (const { line, points } of ranked) if (points >= best - 0.3 && !lines.some((l) => l.id === line.id) && lines.length < 3) lines.push(line);
	let spokenAt: number | undefined, top = 0;
	context.words.forEach((word, i) => {
		const near = context.words.slice(i, i + 5).filter((w) => w.start - word.start < 2.5), said = near.flatMap((w) => subjectWords(w.text)), hits = wanted.filter((w) => said.includes(w)).length;
		if (hits > top && subjectWords(word.text).some((w) => wanted.includes(w))) { top = hits; spokenAt = word.start; }
	});
	return { lines, spokenAt: top >= Math.min(2, wanted.length) ? spokenAt : undefined };
}

export function intentClauses(request: string) {
	const clean = withoutQuotes(request);
	const clauses: string[] = [];
	let start = 0;
	for (const match of clean.matchAll(new RegExp(clauseBreak.source, 'gi'))) {
		clauses.push(request.slice(start, match.index).trim());
		start = match.index + match[0].length;
	}
	return [...clauses, request.slice(start).trim()];
}

/** Explicit repair commands keep their intent even if a weak classifier mistakes them for creating a new clip. */
export function explicitClipAction(clause: string): IntentName | undefined {
	const text = withoutQuotes(clause).trim();
	const verb = /^(?:please\s+|(?:can|could|would) you\s+|i want you to\s+)*(?:ripple\s+)?([a-z]+)\b/i.exec(text)?.[1].toLowerCase() ?? '';
	const namesClip = /\b(?:clip|overlay|title|code\s*block|ui\s*label|label|zoom|kinetic\s*word|graphic|badge)\b/i.test(text);
	const span = /\b(?:range|span|pause|silence)\b|\b(?:from|between)\s+\d+(?:\.\d+)?\s*(?:seconds?|secs?|s)?\s+(?:to|through|and)\s+\d/i.test(text);
	if (['delete', 'remove', 'lift'].includes(verb) && (namesClip || /^\s*(?:please\s+)?(?:delete|remove|lift)\s+(?:the\s+)?[“"']/i.test(clause)) && !span) return 'delete_clip';
	if (['change', 'update', 'edit', 'rename', 'replace', 'rewrite'].includes(verb) && (namesClip || /\btext\b/i.test(text)) && /\b(?:text|title|label|subtitle|say|says|read|reads|wording)\b/i.test(text)) return 'set_text';
	if (['move', 'reposition', 'shift', 'resize', 'nudge', 'raise', 'lower'].includes(verb) && namesClip) {
		return /\b(?:reposition|resize|higher|lower|left|right|up|down)\b|\b[xywh]\s*[=:]?\s*\d+(?:\.\d+)?\s*%|\b(?:width|height)\b/i.test(text) ? 'reposition' : 'move_clip';
	}
	return undefined;
}

function namedFrameRegion(request: string) {
	const plain = request.replace(/"[^"]*"|“[^”]*”/g, '');
	const matches = [...plain.matchAll(/\b(?:(top|upper|bottom|lower)[ -]+(left|right)|(?:the )?(center|centre)(?: of the frame)?)(?![\w-]|\s+of\s+(?!the frame\b))/gi)];
	if (matches.length !== 1) return undefined;
	const [, vertical, horizontal] = matches[0];
	return vertical ? 'region:' + vertical.toLowerCase().replace('upper', 'top').replace('lower', 'bottom') + '-' + horizontal.toLowerCase() : 'region:center';
}

/** Describe IDs near the request. Explicit seconds also influence the candidate window. */
export function intentCandidates(context: IntentContext, request: string, selection: string[], limit: number, actions: readonly IntentName[]) {
	const queries = tokens(request);
	const visualSteps = actions.filter((action) => focusActions.has(action));
	const focus = visualSteps.length > 0;
	const clauses = intentClauses(request);
	const focusClause = clauses.length === actions.length && focus && visualSteps.length === 1
		? clauses[actions.indexOf(visualSteps[0])]
		: clauses.find((clause) => focusWords[visualSteps[0]]?.test(withoutQuotes(clause))) ?? (clauses.length === 1 ? request : '');
	const namedRegion = visualSteps.length === 1 ? namedFrameRegion(focusClause) : undefined;
	const focusAtText = visualSteps.length === 1 ? namedTime(focusClause) : undefined;
	const focusAt = focusAtText === undefined ? undefined : Number(focusAtText);
	const clipRepair = actions.length === 1 && clipActions.has(actions[0]);
	const needsClips = focus || actions.some((action) => clipActions.has(action) || ['cut', 'speed', 'transition'].includes(action));
	const needsWords = !actions.every((action) => ['volume', 'mute', 'duck_music', 'speed', 'transition'].includes(action));
	const plain = withoutQuotes(request);
	// Times in another instruction ("… and speed up 20 to 23 s") say nothing about where to zoom.
	const timed = focus && visualSteps.length === actions.length && focusClause ? withoutQuotes(focusClause) : plain;
	const times = [...(focus && visualSteps.length === 1 && focusClause ? withoutQuotes(focusClause) : timed).matchAll(/\b(?:at|from|around|until|to)\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|secs?|s))?\b/gi)].map((match) => Number(match[1]));
	const anchors = times.length ? times : [context.time];
	const distances = (from: number, to: number) => Math.min(...anchors.map((t) => closest(t, from, to)));
	const selected = new Set(selection);
	const cutClause = actions.filter((action) => action === 'cut').length === 1
		? plain.match(/\b(?:cut|split)\b.*?(?=\s+(?:and|then)\b|$)/i)?.[0]
		: undefined;
	const explicitCutTime = cutClause?.match(/\bat\s+(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i)?.[1];
	const cutAt = explicitCutTime === undefined ? undefined : Number(explicitCutTime);
	const cutTrack = cutClause?.match(/\b[VA]\d+\b/i)?.[0].toUpperCase();
	const markerAt = times.length === 1 && actions.at(-1) === 'marker' && /\bmarker\s+there\b/i.test(plain) ? cutAt : undefined;
	const rate = (label: string, from: number, to: number) => proximity(tokens(label), queries) * 5 - Math.min(20, distances(from, to));
	const words = needsWords ? [...context.words].sort((a, b) => rate(b.text, b.start, b.end) - rate(a.text, a.start, a.end)).slice(0, limit) : [];
	const wantsCode = /\b(code|editor|program|loop|statement)\b/i.test(request);
	const quotedFocus = [...focusClause.matchAll(quotes)].map((match) => normalized(match[1] ?? match[2] ?? match[3]));
	const visible = (from: number, to: number) => focusAt === undefined || (from <= focusAt + 1e-6 && focusAt < to);
	const visibleText = (element: ScreenCandidate) => focusAt === undefined || (element.observedFrom !== undefined && element.observedTo !== undefined && visible(element.observedFrom, element.observedTo));
	const scoreExactText = (text: string) => quotedFocus.some((quote) => quote.length >= 2 && normalized(text).includes(quote)) ? 80 : 0;
	const exactTarget = focusAt !== undefined && !namedRegion && visualSteps.length === 1
		&& ['zoom_on', 'highlight', 'spotlight', 'blur'].includes(visualSteps[0]) && quotedFocus.some((quote) => quote.length >= 2);
	const wantsOutput = /\b(?:terminal|console)\s+output\b/i.test(focusClause);
	const terminalTarget = focusAt !== undefined && !namedRegion && !exactTarget && wantsOutput && visualSteps.length === 1;
	const terminalTabs = terminalTarget ? context.screen.filter((element) => /^(?:terminal|console)$/i.test(element.text.trim()) && element.observedFrom !== undefined) : [];
	const outputLine = (line: ScreenCandidate) => line.observedFrom !== undefined && /^[^\W_].{2,}/u.test(line.text.trim())
		&& !/\bstd::|^[>$]|^PS [A-Z]:|\\|^\d{1,2}:\d{2}$|^(?:ENG|terminal|console)$/i.test(line.text.trim())
		&& terminalTabs.some((tab) => tab.clipId === line.clipId && tab.observedFrom! <= line.observedFrom! && tab.to > line.observedFrom!
			&& line.rect.y >= tab.rect.y + tab.rect.h && line.rect.y < 91 && line.rect.x >= 12);
	const scopedText = exactTarget || terminalTarget;
	const textMatches = exactTarget ? context.screen.filter((element) => scoreExactText(element.text) > 0)
		: terminalTarget ? context.screen.filter(outputLine) : [];
	const exactScreen = textMatches.filter(visibleText);
	const upcoming = focusAt === undefined ? [] : textMatches.map((element) => element.observedFrom).filter((at): at is number => at !== undefined && at > focusAt);
	const missingTarget = focusAt !== undefined && scopedText && !exactScreen.length ? {
		at: focusAt, next: upcoming.length ? Math.min(...upcoming) : undefined, subject: terminalTarget ? 'the terminal output' : 'the requested text',
	} : undefined;
	const named_ = visualSteps.length === 1 && !namedRegion && !scopedText && focusClause ? namedSubject(context, focusClause) : { lines: [] as ScreenCandidate[], spokenAt: undefined };
	const subject = named_.lines.filter(visibleText);
	const screenRate = (el: ScreenCandidate) => rate(el.text, el.from, el.to) + scoreExactText(el.text) + (wantsCode && codeText.test(el.text) ? 8 : 0);
	const visibleCode = wantsCode && visualSteps.length === 1 && visualSteps[0] === 'zoom_on'
		? context.screen.filter((el) => visibleText(el) && (codeText.test(el.text) || scoreExactText(el.text) > 0) && (focusAt === undefined ? anchors : [focusAt]).some((time) => el.from <= time && el.to - time >= 0.65))
		: [];
	const screen = focus && !namedRegion
		? [...(scopedText ? exactScreen : subject.length ? subject : visibleCode.length ? visibleCode : context.screen)].filter(visibleText).sort((a, b) => screenRate(b) - screenRate(a)).slice(0, limit)
		: [];
	const clipSource = clipRepair && actions[0] === 'move_clip' ? plain.split(/\bto\b/i)[0] : plain;
	const sourceTrack = clipRepair ? clipSource.match(/\b(?:on|from)\s+(?:track\s+)?([VA]\d+)\b/i)?.[1].toUpperCase() : undefined;
	const sourceAt = clipRepair && namedTime(clipSource) !== undefined ? Number(namedTime(clipSource)) : undefined;
	const named = [...request.matchAll(quotes)].map((match) => normalized(match[1] ?? match[2] ?? match[3]));
	const info = ({ clip, item, track }: ClipCandidate) => `${clip.name} ${clip.component?.component ?? ''} ${item?.name ?? ''} ${track.id} ${Object.values(clip.component?.props ?? {}).filter((value) => typeof value === 'string').join(' ')}`;
	const score = (entry: ClipCandidate) => {
		const { clip, track } = entry;
		const start = clip.start, end = start + clip.duration;
		return rate(info(entry), start, end) + (selected.has(clip.id) ? 50 : 0) + (track === context.sequence.videoTracks[0] ? 2 : 0)
			+ (named.some((quote) => quote && normalized(info(entry)).includes(quote)) ? 65 : 0)
			+ (sourceAt !== undefined && start <= sourceAt + 0.08 && sourceAt < end ? 35 : 0);
	};
	const identifiers = clipRepair ? new Set(plain.match(/[\w-]+/g)) : undefined;
	const requestedId = identifiers && context.clips.find(({ clip }) => identifiers.has(clip.id))?.clip.id;
	const clips = needsClips ? context.clips.filter(({ clip, track }) => !track.locked && !clip.meta.locked
		&& (!requestedId || clip.id === requestedId) && (!sourceTrack || track.id === sourceTrack)
		&& (sourceAt === undefined || (clip.start <= sourceAt + 0.08 && sourceAt < clip.start + clip.duration))
		&& (!clipRepair || !['set_text', 'reposition'].includes(actions[0]) || clip.component || (actions[0] === 'set_text' && clip.graphic)))
		.sort((a, b) => score(b) - score(a)).slice(0, limit) : [];
	const nearCuts = actions.includes('transition') ? [...context.cuts].sort((a, b) => distances(a.at, a.at) - distances(b.at, b.at)).slice(0, limit) : [];
	const recipes = actions.includes('combo') ? COMBOS : [];
	const tracks = allTracks(context.sequence).filter((track) => !track.locked);
	const wholeClipBlur = actions.length === 1 && actions[0] === 'blur' && !namedRegion
		&& /\b(?:footage|(?:whole|entire)\s+clip)\b/i.test(request)
		&& !/\b(?:region|area|corner|face|sign)\b|\b(?:for|at|from|until)\s+\d/i.test(request);
	const videoClips = clips.filter(({ track, clip, item }) => track.kind === 'video' && !track.hidden && clip.enabled && !clip.component && item?.kind !== 'adjustment' && visible(clip.start, clip.start + clip.duration));
	const targets = namedRegion ? [namedRegion] : [
		...screen.map((el) => el.id),
		...(scopedText || subject.length || visibleCode.length ? [] : [...(focusAt !== undefined && screen.length && !wholeClipBlur ? [] : videoClips.map(({ clip }) => clip.id)), ...Object.keys(regions)]),
	];
	const choices: IntentChoices = {
		words: [...new Set(words.map((word) => word.id))],
		targets: [...new Set(targets)],
		clips: (wholeClipBlur ? videoClips : clips).filter(({ track }) => !cutTrack || actions.length > 1 || track.id === cutTrack).map(({ clip }) => clip.id),
		tracks: tracks.map((track) => track.id),
		audio: tracks.filter((track) => track.kind === 'audio').map((track) => track.id),
		cuts: nearCuts.map((cut) => cut.id),
		recipes: recipes.map((combo) => combo.id),
		wholeClipBlur,
		focusAtPlayhead: actions.length === 1 && focus && !times.length && /\b(?:right now|here|at (?:the )?playhead)\b/i.test(request),
		cutAt, cutTrack, markerAt, focusAt,
		clipRipple: /\bripple\b/i.test(plain) && !/\b(?:without|no|do not|don't)\s+(?:a\s+)?ripple/i.test(plain),
	};
	const summary = {
		seconds: round(context.duration), playhead: round(context.time), selection,
		tracks: tracks.map((track) => [track.id, track.name, track.kind, track.volume, track.clips[0]?.meta.audioType]),
		clips: clips.map(({ track, clip, item }) => [clip.id, track.id, clip.name || item?.name, round(clip.start), round(clip.start + clip.duration), item?.kind ?? clip.component?.component,
			...(clipRepair ? [[clip.component?.props.text ?? clip.component?.props.title ?? clip.component?.props.label, clip.component?.box,
				clip.graphic?.layers.flatMap((layer) => layer.type === 'text' ? [[layer.id, layer.text]] : [])]] : [])]),
		words: words.sort((a, b) => a.start - b.start).map((word) => [word.id, word.text, round(word.start)]),
		screen: screen.map((el) => [el.id, el.text, location(el.rect), round(focusAt === undefined ? el.from : el.observedFrom!), round(focusAt === undefined ? el.to : el.observedTo!)]),
		cuts: nearCuts.map((cut) => [cut.id, cut.track, round(cut.at)]),
		regions: focus ? targets.filter((target) => Object.hasOwn(regions, target)) : [],
		recipes: recipes.map((combo) => [combo.id, combo.label]),
	};
	return { choices, summary, missingTarget };
}
