/**
 * Scenes on the timeline: the building blocks of the launch film as ordinary clips.
 *
 * A scene clip keeps what it was written as in `props.source`: its words, lists and places, and the word each thing waits
 * for. Everything else (type size, camera, timing, layout) is worked out from that here, again after every change. A film
 * made by the AI and a scene placed by hand are therefore the same thing and are edited the same way.
 */
import { boardFor, plainText, WIDE, type BoardSize, type ClipColor, type GroundName } from '@cls/engine/src/film/kit';
import { getLook } from '@cls/engine/src/look/index';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { boxPlace, parseBox, compileOne, cuesFor, Scene, type FilmLibrary, type SoundCue } from './film';
import { fills } from './cuts';
import { broken, typeSize } from './film-director';
import { applySeqOps, type SeqOp } from './seqops';
import { seenOf } from './shape';

export interface SaidWord { text: string; start: number; end: number }
export type ChapterCard = { type: 'chapter'; title: string };
export type ProgressScene = { type: 'progress' };
export type AnyScene = Scene | ChapterCard | ProgressScene;
export interface SceneSource { scene: AnyScene; ground: GroundName; accent: ClipColor }

export const sourceOf = (c: Clip): SceneSource | null => { const s = (c.component?.props as { source?: SceneSource } | undefined)?.source; return s && typeof s === 'object' && 'scene' in s ? s : null; };
const typeOf = (c: Clip) => sourceOf(c)?.scene.type;
const all = (seq: Sequence): Clip[] => seq.videoTracks.flatMap((t) => t.clips);
const inOrder = (seq: Sequence, type: AnyScene['type']) => all(seq).filter((c) => typeOf(c) === type).sort((a, b) => a.start - b.start);
const r3 = (n: number) => +n.toFixed(3);

// ------------------------------------------------------------------ what a scene can draw on
/** Every picture and recording of the project, by item id. Paths are relative to the project, as clips store them. */
export function projectLibrary(p: Project): FilmLibrary {
	return { media: Object.fromEntries(p.items.filter((i) => i.path && (i.kind === 'video' || i.kind === 'image')).map((i) => [i.id, { file: i.path!.replace(/\\/g, '/'), kind: i.kind as 'video' | 'image', aspect: i.width && i.height ? i.width / i.height : 16 / 9, duration: i.duration ?? undefined, about: i.name }])) };
}
/** The words said during [at, at + length), counted from `at`. */
export const wordsDuring = (words: SaidWord[], at: number, length: number): SaidWord[] => words.filter((w) => w.end > at + 0.02 && w.start < at + length - 0.02).map((w) => ({ text: w.text, start: r3(Math.max(0, w.start - at)), end: r3(w.end - at) }));

/** The footage under a moment: the topmost picture that is not a scene, a title or an adjustment. */
export function footageAt(p: Project, seq: Sequence, t: number): { clip: Clip; itemId: string; from: number; left: number } | null {
	// The picture that fills the frame before a small one on it (the round camera picture of a recording).
	return footage(p, seq, t, true) ?? footage(p, seq, t, false);
}
function footage(p: Project, seq: Sequence, t: number, whole: boolean): ReturnType<typeof footageAt> {
	for (const track of [...seq.videoTracks].reverse()) {
		if (track.hidden) continue;
		const clip = track.clips.find((c) => c.enabled && !c.component && !c.graphic && t >= c.start - 1e-3 && t < c.start + c.duration - 1e-3), item = clip && p.items.find((i) => i.id === clip.itemId);
		if (clip && item?.path && (item.kind === 'video' || item.kind === 'image') && (!whole || fills(p, clip))) return { clip, itemId: item.id, from: r3(clip.srcIn + (t - clip.start) * clip.speed), left: clip.start + clip.duration - t };
	}
	return null;
}
export const sceneAt = (seq: Sequence, t: number, type?: AnyScene['type']): Clip | null => [...seq.videoTracks].reverse().flatMap((tr) => tr.clips).find((c) => c.enabled && t >= c.start - 1e-3 && t < c.start + c.duration - 1e-3 && sourceOf(c) && (!type || typeOf(c) === type)) ?? null;

/** The colour a new scene gets: the chapter it falls in, or a fresh one for a video without chapters. */
export function colourAt(seq: Sequence, t: number): ClipColor {
	const chapter = inOrder(seq, 'chapter').filter((c) => c.start <= t + 1e-3).at(-1);
	if (chapter) return sourceOf(chapter)!.accent;
	// Without chapters a video keeps the colour it last used, so one change carries on.
	const last = all(seq).filter((c) => c.start <= t + 1e-3 && sourceOf(c) && typeOf(c) !== 'progress').sort((a, b) => a.start - b.start).at(-1);
	return last ? sourceOf(last)!.accent : 'mango';
}
/** What a new scene stands on: its colour, or dark or light when the look sets its scenes that way. */
export const groundOf = (seq: Sequence, colour: ClipColor): GroundName => { const g = getLook(seq.look).film?.ground; return g === 'ink' || g === 'paper' ? g : colour; };
export const chapterList = (seq: Sequence): { title: string; color: ClipColor }[] => inOrder(seq, 'chapter').map((c) => { const s = sourceOf(c)!; return { title: (s.scene as ChapterCard).title, color: s.accent }; });

// ------------------------------------------------------------------ from what it says to what is drawn
export interface MadeScene { component: string; name: string; props: Record<string, unknown>; sounds: SoundCue[]; issues: string[] }
export function makeScene(p: Project, seq: Sequence, where: { id?: string; start: number; duration: number }, source: SceneSource, words: SaidWord[]): MadeScene {
	const said = wordsDuring(words, where.start, where.duration), scene = source.scene;
	const finish = (component: string, name: string, props: Record<string, unknown>, sounds: SoundCue[] = [], issues: string[] = []): MadeScene => ({ component, name, props: { ...props, source: JSON.parse(JSON.stringify(source)) }, sounds, issues });
	if (scene.type === 'chapter') {
		// Its number is its place in the video, so the list is read from the timeline every time.
		const others = inOrder(seq, 'chapter').filter((c) => c.id !== where.id), before = others.filter((c) => c.start < where.start).length;
		const list = others.map((c) => ({ title: (sourceOf(c)!.scene as ChapterCard).title, color: sourceOf(c)!.accent }));
		list.splice(before, 0, { title: scene.title, color: source.accent });
		const cues = cuesFor(scene.title, said, 0).map((c) => Math.max(0.35, c));
		return finish('FilmChapter', `${before + 1} · ${scene.title}`, { chapters: list, from: before - 1, to: before, diveAt: 0.95, cues, out: r3(where.duration - 0.3), time: r3(where.start) }, [{ role: 'dive', at: 0.02 }, { role: 'land', at: 1.14, gain: -4 }]);
	}
	if (scene.type === 'progress') {
		const cards = inOrder(seq, 'chapter'), end = where.start + where.duration;
		const sections = (cards.length ? cards : [{ start: where.start } as Clip]).map((c, i, a) => ({ start: r3(Math.max(c.start, where.start)), end: r3(a[i + 1]?.start ?? end), color: cards.length ? sourceOf(c)!.accent : source.accent })).filter((s) => s.end > s.start + 0.05);
		return finish('FilmProgress', 'Progress', { sections, hide: all(seq).filter((c) => ['chapter', 'chapters', 'end'].includes(typeOf(c) ?? '') || c.component?.component === 'FilmLiveTimeline').sort((a, b) => a.start - b.start).map((c) => ({ from: r3(c.start), to: r3(c.start + c.duration) })).filter((h) => h.to > where.start + 0.02 && h.from < end - 0.02) });
	}
	const chapters = chapterList(seq);
	const made = compileOne({ scene, words: said, length: where.duration, ground: source.ground, accent: source.accent, lib: { ...projectLibrary(p), board: boardFor(seq.width, seq.height) }, at: where.start, chapters });
	return finish(made.component, made.name, made.props, made.sounds, made.issues.map((i) => i.message));
}

/** The ops that change what a scene says. A setting the new version does not have is taken away (null). */
export function rewriteOps(p: Project, seq: Sequence, clip: Clip, source: SceneSource, words: SaidWord[]): SeqOp[] {
	const made = makeScene(p, seq, clip, source, words), old = clip.component!.props as Record<string, unknown>, props: Record<string, unknown> = { ...made.props };
	for (const k of Object.keys(old)) if (!(k in props)) props[k] = null;
	return [{ op: 'set_clip', id: clip.id, props, name: made.name } as SeqOp];
}
/**
 * Do two versions of a scene look the same? Clips snap to whole frames and the voice does not, so times may be a frame
 * apart: that is no change. Everything else has to match.
 */
export function sameLook(a: unknown, b: unknown): boolean {
	if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 0.045;
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameLook(x, b[i]));
	if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
		const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
		return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => k === 'source' || sameLook(x[k], y[k]));
	}
	return a === b;
}
/** Was this scene laid out for another shape of frame? */
const otherShape = (c: Clip, seq: Sequence) => { const t = typeOf(c), b = boardFor(seq.width, seq.height), own = (c.component!.props as { board?: BoardSize }).board ?? WIDE; return t === 'window' && (own.W !== b.W || own.H !== b.H); };
/** Scenes that depend on the whole video (chapter cards, roadmap, progress, end card), on the shape of the frame or on the words under them, brought up to date. */
export function refreshOps(p: Project, seq: Sequence, words: SaidWord[], which: 'linked' | 'all' = 'linked'): SeqOp[] {
	const linked = new Set(['chapter', 'chapters', 'progress', 'end']);
	return all(seq).filter((c) => { const t = typeOf(c); return t && (which === 'all' || linked.has(t) || otherShape(c, seq)); }).flatMap((c) => {
		const made = makeScene(p, seq, c, sourceOf(c)!, words), old = c.component!.props as Record<string, unknown>;
		return sameLook(old, made.props) ? [] : rewriteOps(p, seq, c, sourceOf(c)!, words);
	});
}

// ------------------------------------------------------------------ the tiles
export interface Moment { words: SaidWord[]; footage: ReturnType<typeof footageAt>; /** the part of the footage in view, when a square or vertical frame shows only part of it */ view?: string; colour: ClipColor; /** what the scene stands on */ ground?: GroundName; name: string; duration: number }
export interface SceneTile {
	id: string; label: string; hint: string; group: 'Type' | 'Your screen' | 'Lists and proof' | 'Structure';
	/** 'place': a box is drawn on the picture first. */
	draw?: 'place';
	/** Adds to the framed screen under the playhead instead of making a new scene. */
	into?: 'window';
	needs?: 'footage';
	/** Not one scene but a montage (shared/recap.ts). */
	montage?: boolean;
	write: (m: Moment, place?: string) => { source: SceneSource; length: number; shift?: number };
}

const ENDS = /[.?!]["”’)]?$/, WEAK = new Set('a an the and or but to of in on at for with from by as is are was be it its this that then so if we you i'.split(' '));
/**
 * The sentence being said from here on. A leftover word ("0.") is passed over for the sentence after it; a long sentence
 * is cut at a comma, or before the small words that would leave it hanging ("print the …").
 */
export function sentence(words: SaidWord[], max = 9): SaidWord[] {
	for (let from = 0; from < words.length;) {
		let end = from;
		while (end < words.length - 1 && !ENDS.test(words[end].text) && words[end + 1].start - words[end].end < 0.75) end++;
		const whole = words.slice(from, end + 1);
		if (whole.length < 2 && end < words.length - 1) { from = end + 1; continue; }
		if (whole.length <= max) return whole;
		const comma = whole.findLastIndex((w, k) => k < max && k > 1 && /[,;:]$/.test(w.text));
		const cut = whole.slice(0, comma > 0 ? comma + 1 : max);
		while (cut.length > 2 && WEAK.has(cut[cut.length - 1].text.toLowerCase().replace(/[^a-z]/g, ''))) cut.pop();
		return cut;
	}
	return words.slice(0, 1);
}
const text = (w: SaidWord[]) => w.map((x) => x.text).join(' ').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The last telling word carries the weight, so it gets the mark. */
export const marked = (line: string) => { const w = line.split(/\s+/); let i = w.length - 1; while (i > 0 && w[i].replace(/[^\w]/g, '').length < 3) i--; return w.map((x, k) => (k === i ? `*${x}*` : x)).join(' '); };
const DIGITS: Record<string, string> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', ninety: '90', hundred: '100' };
export const numberIn = (words: SaidWord[]) => {
	const i = words.findIndex((w) => /\d/.test(w.text) || w.text.toLowerCase().replace(/[^a-z]/g, '') in DIGITS);
	if (i < 0) return null;
	const raw = words[i].text.replace(/[.,!?]+$/, ''), clean = (w: SaidWord) => w.text.replace(/[.,!?;:]+$/, '');
	// What is counted comes after the number ("eight workspaces"), or before it when the number ends the sentence ("the count to 10.").
	const after: string[] = [];
	if (!/[.,!?;:]$/.test(words[i].text)) for (const w of words.slice(i + 1, i + 3)) { if (WEAK.has(clean(w).toLowerCase())) break; after.push(clean(w)); if (/[.,!?;:]$/.test(w.text)) break; }
	const before = words.slice(Math.max(0, i - 5), i).reverse().find((w) => clean(w).length > 3 && !ENDS.test(w.text));
	return { value: (/\d/.test(raw) ? raw : DIGITS[raw.toLowerCase().replace(/[^a-z]/g, '')]).slice(0, 5), unit: after.join(' ') || (before ? clean(before) : ''), counted: after.length > 0, at: words[i] };
};
/** Things named one after the other: "Ripple. Roll. Slip." or "fast, cheap and simple". Anything looser is not a list. */
export function listed(words: SaidWord[], max: number): { label: string; at: number; end: number }[] {
	const parts: SaidWord[][] = [[]];
	for (const w of words) { if (/^(and|or)$/i.test(w.text) && parts[parts.length - 1].length) { parts.push([]); continue; } parts[parts.length - 1].push(w); if (/[.,;:!?]$/.test(w.text)) parts.push([]); }
	const short = (p: SaidWord[]) => p.length > 0 && p.length <= 3;
	for (let i = 0; i < parts.length; i++) {
		let n = 0;
		while (i + n < parts.length && short(parts[i + n]) && (!n || parts[i + n][0].start - parts[i + n - 1][parts[i + n - 1].length - 1].end < 1.1)) n++;
		if (n >= 3) return parts.slice(i, i + Math.min(n, max)).map((p) => { const w = p.filter((x, k) => k || p.length === 1 || !WEAK.has(x.text.toLowerCase())); return { label: cap(text(w).replace(/[.,;:!?]+$/, '')), at: w[0].start, end: w[w.length - 1].end }; });
	}
	return [];
}

const say = (m: Moment, max: number, fallback: string) => { const s = sentence(m.words, max); return { line: s.length ? cap(text(s)) : fallback, from: s[0]?.start ?? 0, to: s.length ? s[s.length - 1].end : 0 }; };
const src = (scene: AnyScene, m: Moment, ground: GroundName = scene.type === 'chapter' ? m.colour : m.ground ?? m.colour): SceneSource => ({ scene, ground, accent: m.colour });
const statement = (m: Moment, max: number, extra: Partial<Extract<Scene, { type: 'statement' }>>, ground?: GroundName) => {
	const s = say(m, max, 'Say one thing.'), t = broken(marked(s.line.slice(0, 100)));
	return { source: src({ type: 'statement', text: t, size: typeSize(t), lines: Math.max(1, t.split('\n').length), ...extra } as Scene, m, ground), length: Math.max(1.5, s.to - s.from + 0.85), shift: Math.max(0, s.from - 0.12) };
};
const frame = (m: Moment, extra: Partial<Extract<Scene, { type: 'window' }>> = {}) => ({ source: src({ type: 'window', media: m.footage?.itemId ?? '', from: m.footage?.from, speed: m.footage?.clip.speed === 1 ? undefined : m.footage?.clip.speed, crop: m.view, ...extra } as Scene, m), length: Math.min(6, Math.max(2, m.footage?.left ?? 5)) });

/** Something small is marked from close by: the camera goes there first, or nobody can read it. */
const small = (place: string) => { const b = parseBox(place); return !!b && b.w < 0.42 && b.h < 0.42; };
const near = (place: string): { look?: { on: number; at: string; fill: number }[] } => (small(place) ? { look: [{ on: 0.12, at: place, fill: 0.46 }] } : {});

export const SCENE_TILES: SceneTile[] = [
	// ---- type
	{ id: 'sc-statement', group: 'Type', label: 'Big statement', hint: 'What you say here, filling the frame on a colour. Words land as they are spoken', write: (m) => statement(m, 9, {}) },
	{ id: 'sc-over', group: 'Type', label: 'Big words over video', hint: 'The same, over your footage, which dims behind the type', write: (m) => statement(m, 7, { over: true, align: 'center' }) },
	{ id: 'sc-slice', group: 'Type', label: 'Statement, sliced', hint: 'A razor cuts the frame in two and your video is behind it', write: (m) => { const s = statement(m, 6, { effect: 'slice' }); (s.source.scene as { effectOn?: number }).effectOn = r3(Math.max(0.5, s.length - 0.85)); return s; } },
	{ id: 'sc-through', group: 'Type', label: 'Fly through a letter', hint: 'The camera dives through an “o” into your video. Works when the words contain an o', write: (m) => { const s = statement(m, 6, { effect: 'through' }); const sc = s.source.scene as { effectOn?: number; text: string }; if (!/o/i.test(sc.text)) sc.text = 'Zoom *in.*'; sc.effectOn = r3(Math.max(0.5, s.length - 0.64)); return s; } },
	{ id: 'sc-grow', group: 'Type', label: 'Type that grows', hint: 'The words swell past the edge of the frame', write: (m) => { const s = statement(m, 5, { effect: 'grow' }); (s.source.scene as { effectOn?: number }).effectOn = r3(s.length * 0.55); return s; } },
	{ id: 'sc-icons', group: 'Type', label: 'Statement + drawings', hint: 'A line beside six small moving drawings', write: (m) => statement(m, 9, { tiles: ['bars', 'ring', 'clips', 'toggle', 'curve', 'wave'], size: 150, lines: 3 }) },
	// ---- your screen
	{ id: 'sc-frame', group: 'Your screen', label: 'Framed screen', hint: 'Your footage in a window on a colour, with a slow camera', needs: 'footage', write: (m) => frame(m) },
	{ id: 'sc-frame-title', group: 'Your screen', label: 'Framed screen + headline', hint: 'The window with a short line above it', needs: 'footage', write: (m) => frame(m, { text: marked(say(m, 5, 'Look at this').line).slice(0, 60) }) },
	{ id: 'sc-go', group: 'Your screen', label: 'Camera to a place', hint: 'Draw a box: the camera travels there. Works inside a framed screen, as often as you like', draw: 'place', into: 'window', needs: 'footage', write: (m, place) => frame(m, { enter: 'cut', look: [{ on: 0.35, at: place!, fill: 0.72 }] }) },
	{ id: 'sc-mark', group: 'Your screen', label: 'Outline + tag', hint: 'Draw a box: an outline draws itself around it, with a name', draw: 'place', into: 'window', needs: 'footage', write: (m, place) => frame(m, { enter: 'cut', ...near(place!), mark: [{ on: small(place!) ? 0.9 : 0.35, at: place!, label: 'This' }] }) },
	{ id: 'sc-dim', group: 'Your screen', label: 'Only this', hint: 'Draw a box: everything else goes dark', draw: 'place', into: 'window', needs: 'footage', write: (m, place) => frame(m, { enter: 'cut', ...near(place!), mark: [{ on: small(place!) ? 0.9 : 0.35, at: place!, dim: true }] }) },
	{ id: 'sc-pointer', group: 'Your screen', label: 'Named pointer', hint: 'Draw a box: a pointer with a name tag glides there and clicks', draw: 'place', into: 'window', needs: 'footage', write: (m, place) => frame(m, { enter: 'cut', ...near(place!), pointer: 'You', click: [{ on: small(place!) ? 1.6 : 1.2, at: place! }] }) },
	{ id: 'sc-quiz', group: 'Your screen', label: 'Find it: 3 second game', hint: 'Draw a box around the answer. The viewer gets three seconds, then it is shown', draw: 'place', needs: 'footage', write: (m, place) => ({ source: src({ type: 'quiz', media: m.footage?.itemId ?? '', from: m.footage?.from, crop: m.view, question: 'Can you *spot it?*', seconds: 3, clockOn: 1.2, answers: [{ at: place!, label: 'There', on: 4.4 }] }, m), length: 6.5 }) },
	// ---- lists and proof
	{ id: 'sc-stat', group: 'Lists and proof', label: 'Big number', hint: 'The number you say, rolling into place', write: (m) => { const n = numberIn(m.words); return { source: src({ type: 'stat', value: n?.value ?? '100', unit: n?.unit || 'percent', art: 'none' }, m), length: 3, shift: n ? Math.max(0, n.at.start - 0.35) : 0 }; } },
	{ id: 'sc-switches', group: 'Lists and proof', label: 'Switch list', hint: 'Things that switch off or on as you name them', write: (m) => { const l = listed(m.words, 5), items = (l.length ? l.map((w) => ({ label: w.label.slice(0, 26), on: r3(w.at) })) : ['No setup', 'No account', 'No waiting'].map((label, i) => ({ label, on: r3(0.6 + i * 0.7) }))).map((i) => ({ ...i, to: 'on' as const })); return { source: src({ type: 'switches', items }, m), length: Math.max(3, (l.at(-1)?.end ?? 2.2) + 0.9) }; } },
	{ id: 'sc-rapid', group: 'Lists and proof', label: 'Fast list + pictures', hint: 'Words on the left, each with its own picture on the right', needs: 'footage', write: (m) => { const l = listed(m.words, 5), names = l.length ? l.map((w) => ({ label: w.label.slice(0, 14), on: r3(w.at) })) : ['First', 'Second', 'Third'].map((label, i) => ({ label, on: r3(0.1 + i * 0.8) })); return { source: src({ type: 'rapid', items: names.map((n, i) => ({ ...n, media: m.footage?.itemId ?? '', from: r3((m.footage?.from ?? 0) + i * 1.5), crop: m.view })) }, m), length: Math.max(3, (l.at(-1)?.end ?? 2.4) + 0.9) }; } },
	{ id: 'sc-ask', group: 'Lists and proof', label: 'Prompt + results', hint: 'Something is typed, and the results land one by one', write: (m) => ({ source: src({ type: 'ask', prompt: say(m, 12, 'Make it shorter and add captions').line.slice(0, 88), edits: [{ label: 'First result' }, { label: 'Second result' }, { label: 'Third result' }] }, m), length: 5 }) },
	{ id: 'sc-terminal', group: 'Lists and proof', label: 'Typed commands', hint: 'A terminal that types itself and shows what came back', write: (m) => ({ source: src({ type: 'terminal', title: 'terminal', lines: [{ cmd: 'npm install', result: 'done in 2 s', on: 0.3 }, { cmd: 'npm start', on: 1.7 }] }, m, 'ink'), length: 4 }) },
	{ id: 'sc-meter', group: 'Lists and proof', label: 'Levels settle', hint: 'Uneven bars that all land on one line', write: (m) => ({ source: src({ type: 'meter', value: '−14', unit: 'LUFS', label: 'YouTube level', on: 1 }, m), length: 3.5 }) },
	{ id: 'sc-vote', group: 'Lists and proof', label: 'A, B or C?', hint: 'Three caption styles side by side, for a vote in the comments', needs: 'footage', write: (m) => ({ source: src({ type: 'vote', media: m.footage?.itemId ?? '', from: m.footage?.from, sample: say(m, 5, 'Which one is best?').line.slice(0, 58), ask: 'A, B or C? *Tell me below.*', options: [{ letter: 'A', name: 'Pop', style: 'pop', on: 0.4 }, { letter: 'B', name: 'Clean', style: 'line', on: 0.7 }, { letter: 'C', name: 'Karaoke', style: 'karaoke', on: 1 }] }, m), length: 5 }) },
	// ---- structure
	{ id: 'sc-chapter', group: 'Structure', label: 'Chapter dive', hint: 'The camera dives into the next chapter. Numbers and colours keep themselves in order', write: (m) => ({ source: src({ type: 'chapter', title: (() => { const w = sentence(m.words, 6); return w.length >= 2 && ENDS.test(w[w.length - 1].text) && text(w).length <= 34 && w[0].start < 2 ? cap(text(w).replace(/[.?!,]+$/, '')) : 'Next chapter'; })() }, m), length: 2.75 }) },
	{ id: 'sc-roadmap', group: 'Structure', label: 'Roadmap', hint: 'All chapters as clips on a timeline', write: (m) => ({ source: src({ type: 'chapters' }, m, 'ink'), length: 3.5 }) },
	{ id: 'sc-progress', group: 'Structure', label: 'Progress strip', hint: 'A thin timeline along the bottom that fills up, chapter by chapter', write: (m) => ({ source: src({ type: 'progress' }, m, 'ink'), length: Math.max(4, m.duration) }) },
	{ id: 'sc-recap', group: 'Structure', label: 'Recap', hint: 'Five to eight of the best moments before the playhead, cut on your words. For a conclusion over a still screen', needs: 'footage', montage: true, write: (m) => frame(m) },
	{ id: 'sc-end', group: 'Structure', label: 'End card', hint: 'Name, link and a question for the comments, with room for YouTube’s end screen', write: (m) => ({ source: src({ type: 'end', name: cap(m.name.replace(/^_qa[-_]/, '').replace(/[-_]+/g, ' ')).slice(0, 28), mark: m.name.replace(/^_qa[-_]/, '').split(/[\s_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'CL', line: 'Link in the description', question: 'What should I make *next?*' }, m, 'ink'), length: 8 }) },
];
export const sceneTile = (id: string) => SCENE_TILES.find((t) => t.id === id);

export interface Placed { ops: SeqOp[]; id?: string; sounds: { role: string; at: number; gain: number }[]; issues: string[]; error?: string }
/**
 * Put a tile's scene at `time` (or add to the framed screen that is already there). `trackFor` finds a free track above
 * everything it covers. Linked scenes are brought up to date in the same step.
 */
export function placeScene(p: Project, seq: Sequence, tile: SceneTile, o: { time: number; words: SaidWord[]; /** exactly these words, counted in sequence time (picked in the transcript) */ said?: SaidWord[]; place?: string; trackFor: (p: Project, seq: Sequence, at: number, len: number) => { ops: SeqOp[]; track: string } }): Placed {
	const end = Math.max(0, ...seq.videoTracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)), ...seq.audioTracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
	const footage = footageAt(p, seq, o.time), colour = colourAt(seq, o.time);
	const host = tile.into ? sceneAt(seq, o.time, tile.into) : null;
	const after = (ops: SeqOp[]) => { const q = applySeqOps(p, ops, 'user').project; return { q, s: q.sequences.find((x) => x.id === seq.id)! }; };
	if (host && o.place) {
		// Another move inside the same framed screen, at the playhead.
		const source = structuredClone(sourceOf(host)!), w = source.scene as Extract<Scene, { type: 'window' }>, on = r3(Math.max(0.05, o.time - host.start));
		const add = tile.write({ words: [], footage: footage ?? { clip: host, itemId: w.media, from: 0, left: 5 }, colour, name: p.name, duration: end }, o.place).source.scene as typeof w;
		if (add.look && !add.mark && !add.click) w.look = [...(w.look ?? []), { ...add.look[0], on }].slice(-6);
		if (add.mark) w.mark = [...(w.mark ?? []), { ...add.mark[0], on }].slice(-5);
		if (add.click) { w.click = [...(w.click ?? []), { ...add.click[0], on: r3(on + 0.6) }].slice(-4); w.pointer ??= add.pointer; }
		const made = makeScene(p, seq, host, source, o.words);
		return { ops: rewriteOps(p, seq, host, source, o.words), id: host.id, sounds: [], issues: made.issues };
	}
	if (tile.needs === 'footage' && !footage) return { ops: [], sounds: [], issues: [], error: `${tile.label} shows your footage. Put the playhead on a recording or a picture first.` };
	if (tile.id === 'sc-roadmap' && !chapterList(seq).length) return { ops: [], sounds: [], issues: [], error: 'The roadmap shows your chapters. Add a “Chapter dive” or two first.' };
	// A word that was already being said belongs to the sentence before.
	const seen = footage && boardFor(seq.width, seq.height) !== WIDE ? seenOf(p, seq, footage.clip, o.time) : null;
	const moment: Moment = { view: seen ? boxPlace(seen) : undefined, words: wordsDuring(o.said ?? o.words.filter((w) => w.start > o.time - 0.2), o.time, o.said ? 60 : 14), footage, colour, ground: groundOf(seq, colour), name: p.name, duration: end - (inOrder(seq, 'chapter')[0]?.start ?? 0) };
	const { source, length, shift = 0 } = tile.write(moment, o.place), fps = seq.fps, snap = (t: number) => Math.round(t * fps) / fps;
	const at = tile.id === 'sc-progress' ? snap(inOrder(seq, 'chapter')[0]?.start ?? 0) : snap(o.time + shift), duration = Math.max(2 / fps, snap(length));
	const made = makeScene(p, seq, { start: at, duration }, source, o.words), tr = o.trackFor(p, seq, at, duration);
	const add: SeqOp[] = [...tr.ops, { op: 'add_clip', track: tr.track, at, duration, name: made.name, label: LABELS[source.accent], component: { component: made.component, props: made.props, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } }, why: `${tile.label} (scene)` } as unknown as SeqOp];
	const { q, s } = after(add), links = refreshOps(q, s, o.words), id = s.videoTracks.flatMap((t) => t.clips).find((c) => Math.abs(c.start - at) < 1.5 / fps && c.component?.component === made.component && !all(seq).some((x) => x.id === c.id))?.id;
	return { ops: [...add, ...links], id, sounds: made.sounds.map((x) => ({ role: x.role, at: r3(at + x.at), gain: x.gain ?? 0 })), issues: made.issues };
}
const LABELS: Record<ClipColor, string> = { mango: 'mango', iris: 'iris', rose: 'rose', ember: 'tan', mint: 'caribbean', sky: 'cerulean', lime: 'yellow' };
export { plainText };
