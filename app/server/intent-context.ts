import { activeSequence, allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import type { IntentChoices, IntentName, IntentRegion } from '../shared/intents';
import { seqDuration } from '../shared/seqops';
import { COMBOS } from '../src/pro/combos';
import type { Ctx, OcrEl, Word } from './context';

export interface ClipCandidate { track: Track; clip: Clip; item?: Item }
export interface WordCandidate extends Word { id: string }
export interface ScreenCandidate extends OcrEl { clipId?: string }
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

function fitRegion(rect: IntentRegion, s: Sequence, clip: Clip, item?: Item): IntentRegion {
	if (!item?.width || !item.height || clip.fit === 'stretch') return rect;
	const sx = s.width / item.width, sy = s.height / item.height;
	const scale = clip.fit === 'none' ? 1 : clip.fit === 'fill' ? Math.max(sx, sy) : Math.min(sx, sy);
	const w = item.width * scale / s.width, h = item.height * scale / s.height;
	const x = Math.max(0, (1 - w) * 50 + rect.x * w), y = Math.max(0, (1 - h) * 50 + rect.y * h);
	return { x, y, w: Math.max(0, Math.min(100, (1 - w) * 50 + (rect.x + rect.w) * w) - x), h: Math.max(0, Math.min(100, (1 - h) * 50 + (rect.y + rect.h) * h) - y) };
}

export function makeIntentContext(project: Project, context: Ctx, time = 0): IntentContext {
	const sequence = activeSequence(project), duration = seqDuration(sequence);
	const items = new Map(project.items.map((item) => [item.id, item]));
	const clips = allTracks(sequence).flatMap((track) => track.clips.map((clip) => ({ track, clip, item: clip.itemId ? items.get(clip.itemId) : undefined })));
	const narration = clips.filter(({ track, item }) => track.kind === 'audio' && /^narration\./.test(filename(item)));
	const footprint = clips.filter(({ track, item }) => track.kind === 'video' && filename(item) === 'footage.mp4');
	const video = footprint.length ? footprint : clips.filter(({ track, item }) => track === sequence.videoTracks[0] && item?.kind === 'video');
	const words = context.words.flatMap((word, index) => {
		const id = `w${index}`;
		if (!narration.length) return [{ ...word, id }];
		return narration.filter(({ clip }) => clip.enabled).flatMap(({ clip }) => {
			const span = projectSpan(word.start, word.end, clip);
			return span ? [{ id, text: word.text, start: span[0], end: span[1] }] : [];
		});
	}).sort((a, b) => a.start - b.start);
	const screen = context.ocr.flatMap((element) => video.filter(({ track, clip }) => !track.hidden && clip.enabled).flatMap(({ clip, item }) => {
		const span = projectSpan(element.from - context.ocrStep, element.to, clip);
		if (!span) return [];
		const rect = fitRegion(element.rect, sequence, clip, item);
		return rect.w > 0 && rect.h > 0 ? [{ ...element, rect, from: span[0], to: span[1], clipId: clip.id }] : [];
	}));
	const cuts = clips.filter(({ track, clip }) => !track.locked && !clip.meta.locked).map(({ track, clip }) => ({ id: `cut:${clip.id}`, clipId: clip.id, track: track.id, at: clip.start }));
	return { sequence, duration, clips, words, screen, cuts, ocrStep: context.ocrStep, time: Math.max(0, Math.min(duration, time)) };
}

const round = (n: number) => +n.toFixed(2);
const tokens = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9_+#]{3,}/g) ?? []);
const proximity = (source: Iterable<string>, query: Set<string>) => [...source].reduce((score, token) => score + Number(query.has(token)), 0);
const closest = (time: number, from: number, to: number) => Math.max(0, from - time, time - to);
const location = (r: IntentRegion) => `${r.y + r.h / 2 < 40 ? 'top' : r.y + r.h / 2 > 65 ? 'bottom' : 'middle'} ${r.x + r.w / 2 < 38 ? 'left' : r.x + r.w / 2 > 62 ? 'right' : 'centre'}`;
const focusActions: ReadonlySet<IntentName> = new Set(['zoom_on', 'highlight', 'spotlight', 'label', 'blur', 'combo']);
const codeText = /\.cpp\b|\b(cout|include|int|main|return|while|for)\b.*[();<]|\bcode\b/i;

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
	const namedRegion = visualSteps.length === 1 ? namedFrameRegion(request) : undefined;
	const needsClips = focus || actions.some((action) => ['cut', 'speed', 'transition'].includes(action));
	const needsWords = !actions.every((action) => ['volume', 'mute', 'duck_music', 'speed', 'transition'].includes(action));
	const plain = request.replace(/"[^"]*"|“[^”]*”/g, '');
	const times = [...plain.matchAll(/\b(?:at|from|around|until|to)\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|secs?|s))?\b/gi)].map((match) => Number(match[1]));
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
	const screenRate = (el: ScreenCandidate) => rate(el.text, el.from, el.to) + (wantsCode && codeText.test(el.text) ? 8 : 0);
	const visibleCode = wantsCode && visualSteps.length === 1 && visualSteps[0] === 'zoom_on'
		? context.screen.filter((el) => codeText.test(el.text) && anchors.some((time) => el.from <= time && el.to - time >= 0.65))
		: [];
	const screen = focus && !namedRegion
		? [...(visibleCode.length ? visibleCode : context.screen)].sort((a, b) => screenRate(b) - screenRate(a)).slice(0, limit)
		: [];
	const clips = needsClips ? context.clips.filter(({ clip, track }) => !track.locked && !clip.meta.locked).sort((a, b) => {
		const score = ({ clip, item, track }: ClipCandidate) => rate(`${clip.name} ${item?.name ?? ''} ${track.id}`, clip.start, clip.start + clip.duration) + (selected.has(clip.id) ? 50 : 0) + (track === context.sequence.videoTracks[0] ? 2 : 0);
		return score(b) - score(a);
	}).slice(0, limit) : [];
	const nearCuts = actions.includes('transition') ? [...context.cuts].sort((a, b) => distances(a.at, a.at) - distances(b.at, b.at)).slice(0, limit) : [];
	const recipes = actions.includes('combo') ? COMBOS : [];
	const tracks = allTracks(context.sequence).filter((track) => !track.locked);
	const wholeClipBlur = actions.length === 1 && actions[0] === 'blur' && !namedRegion
		&& /\b(?:footage|(?:whole|entire)\s+clip)\b/i.test(request)
		&& !/\b(?:region|area|corner|face|sign)\b|\b(?:for|at|from|until)\s+\d/i.test(request);
	const videoClips = clips.filter(({ track, clip }) => track.kind === 'video' && !track.hidden && clip.enabled && !clip.component);
	const targets = namedRegion ? [namedRegion] : [
		...screen.map((el) => el.id),
		...(visibleCode.length ? [] : [...videoClips.map(({ clip }) => clip.id), ...Object.keys(regions)]),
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
		cutAt, cutTrack, markerAt,
	};
	const summary = {
		seconds: round(context.duration), playhead: round(context.time), selection,
		tracks: tracks.map((track) => [track.id, track.name, track.kind, track.volume, track.clips[0]?.meta.audioType]),
		clips: clips.map(({ track, clip, item }) => [clip.id, track.id, clip.name || item?.name, round(clip.start), round(clip.start + clip.duration), item?.kind ?? clip.component?.component]),
		words: words.sort((a, b) => a.start - b.start).map((word) => [word.id, word.text, round(word.start)]),
		screen: screen.map((el) => [el.id, el.text, location(el.rect), round(el.from), round(el.to)]),
		cuts: nearCuts.map((cut) => [cut.id, cut.track, round(cut.at)]),
		regions: focus ? targets.filter((target) => Object.hasOwn(regions, target)) : [],
		recipes: recipes.map((combo) => [combo.id, combo.label]),
	};
	return { choices, summary };
}
