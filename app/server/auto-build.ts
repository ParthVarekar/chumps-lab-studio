/**
 * Auto Edit, the building part: first the recording is tidied (retakes, still pauses, silent work), then the chosen shots
 * become clips. Every clip is made by the same code as the tile a person clicks, so it opens with the same controls.
 */
import { getLook } from '@cls/engine/src/look/index';
import { askedFor, projectStyleProfile, type StyleProfile } from '../shared/style';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { CUT_TILES, cutOps, cutsOf, type Cut, type CutTile } from '../shared/cuts';
import { ROLE_DB } from '../shared/film';
import { typeSize, broken } from '../shared/film-director';
import { ideaById, ideaProps } from '../shared/ideas';
import { pacingOf, sentencesOf, speedOps, type ActivityOf } from '../shared/pacing';
import { companions, KEY_REASON } from '../shared/recording';
import { closeOn, inFrame, windowCrop } from '../shared/reframe';
import { boxIn, captionBox, isTall, pictureBox } from '../shared/shape';
import { colourAt, footageAt, groundOf, marked, placeScene, refreshOps, sceneTile, type SaidWord, type SceneSource, type SceneTile } from '../shared/scenes';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { placeWords, type TWord } from '../shared/transcript';
import { componentContent, pickAudioTrack, pickTrack, zoomOps, propsIn } from '../src/pro/quick';
import type { Shot } from './auto-shots';

export const AUTO_REASON = 'Auto edit';
const CHAPTER_COLOURS: SceneSource['accent'][] = ['sky', 'mint', 'iris', 'rose', 'lime', 'ember', 'mango'];
export type Sounds = Record<string, { itemId: string; duration: number }[]>;
const r3 = (n: number) => Math.round(n * 1000) / 1000, end = (c: Clip) => c.start + c.duration;
export const activeOf = (p: Project): Sequence => p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0];
export function run(p: Project, ops: readonly SeqOp[]): Project {
	if (!ops.length) return p;
	const r = applySeqOps(p, [...ops], 'ai'), bad = r.notes.find((n) => !n.ok);
	if (bad) throw new Error(bad.message);
	return r.project;
}

// ------------------------------------------------------------------ tidying the recording
export interface Tidied { project: Project; retakes: string[]; pauses: number; faster: number; saved: number }
const AGAIN = /^(sorry[, ]|oops|whoops|wait,? (no|let me)|no,? wait|scratch that|let me (say|do|try|start) (that|this|it)?\s?(again|over)|(take|try) (two|three|that again)|one more time[.,]|(i'll|let me) (repeat|redo) (that|this))/i;
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').split(/\s+/).filter((w) => w.length > 2);
/** Two tries at the same sentence share most of their words. */
const alike = (a: string, b: string) => { const x = new Set(bare(a)), y = new Set(bare(b)), both = [...x].filter((w) => y.has(w)).length; return both / Math.max(1, Math.min(x.size, y.size)); };

/** What was said wrong and then again: the first try and the "sorry, let me say that again" (in timeline seconds). */
export function retakesIn(words: readonly SaidWord[]): { from: number; to: number; text: string }[] {
	const all = sentencesOf(words), out: { from: number; to: number; text: string }[] = [], say = (s: SaidWord[]) => s.map((w) => w.text).join(' ');
	for (let i = 1; i < all.length - 1; i++) {
		if (!AGAIN.test(say(all[i]))) continue;
		const next = say(all[i + 1]);
		// The try that is replaced is the nearest sentence before it that says much the same.
		const from = [i - 1, i - 2, i - 3].filter((k) => k >= 0).find((k) => alike(say(all[k]), next) >= 0.5) ?? i;
		out.push({ from: r3(Math.max(all[from - 1]?.at(-1)?.end ?? 0, all[from][0].start - 0.12)), to: r3(all[i + 1][0].start - 0.1), text: say(all[from]).slice(0, 60) });
	}
	return out;
}

/**
 * Retakes go, a pause in which nothing moves becomes a breath, and work without words plays faster. Everything on the
 * timeline moves up together. Works from the end to the beginning, so the times in front of it stay right.
 *
 * Where somebody zoomed with the shortcut or laid something over the picture there is something to look at, words or not: that piece stays as long as it is.
 */
export function tidy(p: Project, words: readonly TWord[], activity: ActivityOf, o: { /** the breath that stays of a pause; null leaves pauses alone */ maxPause: number | null; faster: boolean; retakes: boolean }): Tidied {
	const breath = o.maxPause ?? 0.6;
	const seq = activeOf(p), length = Math.max(0, ...seq.videoTracks.flatMap((t) => t.clips.map(end)), ...seq.audioTracks.flatMap((t) => t.clips.map(end)));
	const said = placeWords(words, seq, p.items), out: Tidied = { project: p, retakes: [], pauses: 0, faster: 0, saved: 0 };
	if (!said.length) return out;
	const busy = pacingOf(p, seq, activity).busy, works = (a: number, b: number) => busy.filter((t) => t > a && t < b).length * 0.25 / Math.max(0.25, b - a);
	type Job = { from: number; to: number; factor?: number; text?: string };
	const jobs: Job[] = o.retakes ? retakesIn(said) : [], gone = (t: number) => jobs.some((j) => !j.factor && t >= j.from && t <= j.to);
	const came = companions(seq), shown = seq.videoTracks.slice(1).filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => c.enabled && !came.has(c.id) && c.component?.component !== 'Captions' && c.component?.component !== 'FilmProgress')
		.flatMap((c) => (c.duration <= 12 ? [[c.start - 0.2, end(c) + 0.2]] : c.meta.reason === KEY_REASON ? [[c.start - 0.2, c.start + 5]] : [])).sort((a, b) => a[0] - b[0]); // (what lies over a whole video only gets shorter with it)
	const edges = [{ start: 0, end: 0 }, ...said.filter((w) => !gone((w.start + w.end) / 2)), { start: length, end: length }];
	for (let i = 0; i + 1 < edges.length; i++) {
		const a = edges[i].end, b = edges[i + 1].start, first = i === 0, last = i + 2 === edges.length;
		if (jobs.some((j) => j.from < b && j.to > a)) continue;
		let from = r3(a + (first ? 0 : last ? 1.4 : breath * 0.45)); const stop = r3(b - (first ? 0.25 : last ? 0 : breath * 0.55)), pieces: [number, number][] = [];
		for (const [x, y] of shown) { if (y <= from || x >= stop) continue; if (x > from) pieces.push([from, r3(x)]); from = r3(Math.max(from, y)); }
		if (from < stop) pieces.push([from, stop]);
		for (const [from, to] of pieces) {
			if (to - from < (first ? 0.4 : 0.35)) continue;
			if (works(from, to) < 0.12) { if (o.maxPause !== null) jobs.push({ from, to }); }
			else if (o.faster && to - from > 2.4) jobs.push({ from, to, factor: Math.min(8, Math.max(2, Math.round((to - from) / 1.6))) });
		}
	}
	for (const j of jobs.sort((a, b) => b.from - a.from)) {
		const now = activeOf(out.project);
		const ops = j.factor ? speedOps(out.project, now, j.from, j.to, j.factor) : [{ op: 'extract', from: j.from, to: j.to } as SeqOp];
		if (!ops.length) continue;
		out.project = run(out.project, ops);
		if (j.factor) { out.faster++; out.saved += (j.to - j.from) * (1 - 1 / j.factor); } else { out.saved += j.to - j.from; if (j.text) out.retakes.unshift(j.text); else out.pauses++; }
	}
	out.saved = r3(out.saved);
	return out;
}

// ------------------------------------------------------------------ shots → clips
export interface BuildInput {
	project: Project;
	words: readonly TWord[];
	shots: readonly Shot[];
	style: StyleProfile;
	sounds: Sounds;
	/** Settings of a logo clip; copies the logo into the project. */
	logo: (id: string, ink: boolean) => Record<string, unknown> | null;
	/** Settings of a sticker clip; copies the sticker into the project. */
	sticker?: (id: string) => Record<string, unknown> | null;
	/** Captions will run below: in a vertical frame a card stays above them. */
	captions?: boolean;
}
export interface Built { project: Project; made: { device: string; at: number; end: number; why: string }[]; skipped: { why: string; reason: string }[]; cuts: number }

/** The place in a scene where a phrase is said, as words when they are unmistakable there, else as seconds. */
function onWord(said: readonly SaidWord[], at: number, start: number): string | number {
	const w = said.find((x) => x.start >= at - 0.62 && x.start <= at + 0.1), clean = (s: string) => s.replace(/[.,!?;:"“”]+$/g, '').replace(/^["“”]+/, '');
	if (!w) return r3(Math.max(0.05, at - start));
	const word = clean(w.text), inside = said.filter((x) => clean(x.text).toLowerCase() === word.toLowerCase());
	return inside.length === 1 && word.length > 3 ? word : r3(Math.max(0.05, at - start));
}

/** A wish for other transitions, as the cuts there are. */
const ASKED_CUTS: Record<string, string[]> = { film_dissolve: ['cross_dissolve', 'dip_to_black'], whip: ['whip', 'cross_zoom'], cut: [], dip_to_black: ['dip_to_black'] };
/** Not a transition between two clips but a moment laid over the cut. */
const GLITCH: CutTile = { id: 'cut-glitch', type: 'glitch', label: 'Glitch', hint: 'The picture tears for a moment', len: 0.45, sound: { role: 'cut', at: 0, gain: 0 } };

export function build(input: BuildInput): Built {
	const { style, sounds } = input, out: Built = { project: input.project, made: [], skipped: [], cuts: 0 }, quiet = 1 - style.sound.sfx.density, /** against the launch film's edits */ louder = Math.min(4, Math.max(-4, style.sound.sfx.levelDb + 14));
	/** Capitals, where the look itself does not write in them. */
	const cased = (s: string) => (style.copy.case === 'upper' && !getLook(activeOf(input.project).look).film?.upper ? s.toUpperCase() : s);
	const flat = !!getLook(activeOf(input.project).look).flat, spoken = () => placeWords(input.words, activeOf(out.project), out.project.items) as SaidWord[];
	const lastSound = { at: -9 };
	/** A sound of a scene, a little further apart than a person would place them, so they stay special. */
	const hear = (role: string, at: number, gain: number, n: number): SeqOp[] => {
		const takes = sounds[role], take = takes?.[n % Math.max(1, takes.length)];
		if (!take || at < 0.05 || Math.abs(at - lastSound.at) < 0.22 + quiet * 0.5) return [];
		lastSound.at = at;
		const au = pickAudioTrack(activeOf(out.project), at, take.duration);
		return [...au.ops, { op: 'add_clip', track: au.track, at, duration: take.duration, itemId: take.itemId, name: role, audioType: 'sfx', effects: [{ type: 'volume', params: { level: gain + (ROLE_DB[role] ?? 0) + louder } }], why: `${AUTO_REASON} · sound` } as unknown as SeqOp];
	};
	const scene = (shot: Shot, id: string, source: (colour: SceneSource['accent'], ground: SceneSource['ground']) => SceneSource) => {
		const p = out.project, seq = activeOf(p), base = sceneTile(id)!, length = r3(shot.end - shot.at), tile: SceneTile = { ...base, into: undefined, write: (m) => ({ source: source(m.colour, groundOf(seq, m.colour)), length }) };
		const made = placeScene(p, seq, tile, { time: shot.at, words: spoken(), trackFor: (q, s, at, len) => pickTrack(q, s, at, len, 'screen') });
		if (made.error) throw new Error(made.error);
		const ops = made.ops.map((o) => (o.op === 'add_clip' ? { ...o, why: `${AUTO_REASON} · ${shot.device} · ${shot.why}`, ...(shot.kind === 'framed' ? { name: `Camera · ${shot.why.replace(/ on screen$/, '')}`.slice(0, 60) } : {}) } : o)) as SeqOp[];
		out.project = run(p, ops);
		for (const [i, s] of made.sounds.entries()) if (i < 6) out.project = run(out.project, hear(s.role, s.at, s.gain, i));
	};

	let chapters = 0;
	for (const [i, shot] of input.shots.entries()) {
		const before = out.project;
		try {
			const p = out.project, seq = activeOf(p), len = r3(shot.end - shot.at), said = spoken().filter((w) => w.start > shot.at - 0.2 && w.start < shot.end);
			switch (shot.kind) {
				case 'statement': {
					const line = cased(broken(marked(shot.text.replace(/\s+/g, ' ').trim().slice(0, 100))));
					scene(shot, shot.over ? 'sc-over' : shot.effect ? 'sc-slice' : 'sc-statement', (c, g) => ({ scene: { type: 'statement', text: line, size: typeSize(line), lines: Math.max(1, line.split('\n').length), ...(shot.over ? { over: true, align: 'center' as const } : {}), ...(shot.effect ? { effect: shot.effect, effectOn: r3(Math.max(0.5, len - 0.85)) } : {}) }, ground: g, accent: c }));
					break;
				}
				case 'stat': scene(shot, 'sc-stat', (c, g) => ({ scene: { type: 'stat', value: shot.value.slice(0, 5), unit: cased(shot.unit.slice(0, 24)), art: 'none' }, ground: g, accent: c })); break;
				case 'list': scene(shot, 'sc-switches', (c, g) => ({ scene: { type: 'switches', items: shot.items.map((x) => ({ label: cased(x.label.slice(0, 28)), on: r3(Math.max(0.05, x.at - shot.at)), to: 'on' as const })) }, ground: g, accent: c })); break;
				// Each chapter has its colour, and the scenes in it follow.
				case 'chapter': { const c = CHAPTER_COLOURS[chapters++ % CHAPTER_COLOURS.length]; scene(shot, 'sc-chapter', () => ({ scene: { type: 'chapter', title: cased(shot.title.slice(0, 34)) }, ground: c, accent: c })); break; }
				case 'framed': {
					const under = footageAt(p, seq, shot.at + 0.02);
					if (!under) throw new Error('there is no recording at this moment');
					// In a narrow frame the window is narrow too, and the camera goes right up to the place itself.
					const narrow = seq.width / seq.height < 1.5, look = shot.looks.map((l) => ({ on: r3(Math.max(0.12, l.at - shot.at)), at: narrow && l.mark ? l.mark.place : l.place, fill: narrow ? 0.74 : 0.86 })).slice(0, 6);
					const mark = shot.looks.filter((l) => l.mark).map((l) => ({ on: onWord(said, l.mark!.at, shot.at), at: l.mark!.place, label: l.mark!.label, side: l.mark!.side })).slice(0, 5);
					const crop = narrow ? windowCrop(p, seq, { media: under.itemId, look, mark }, shot.at + 0.02) : undefined;
					scene(shot, 'sc-frame', (c, g) => ({
						scene: { type: 'window', media: under.itemId, from: under.from, speed: under.clip.speed === 1 ? undefined : under.clip.speed, enter: 'cut', ...(crop ? { crop } : {}), look, mark },
						ground: g, accent: c,
					}));
					break;
				}
				case 'zoom': {
					// Places are known on the recording; in the frame they are wherever the recording was put. A frame that already shows little of it needs no zoom.
					const group = `auto-${i}`, ops: SeqOp[] = [], here = (b: { x: number; y: number; w: number; h: number }, t: number) => inFrame(p, seq, t, b), wide = here(shot.region, shot.at + Math.min(0.7, len / 2)), region = seq.width / seq.height > 1.6 ? wide : closeOn(wide);
					for (const mark of shot.marks) {
						const k = { ...mark, box: here(mark.box, mark.at + 0.1) };
						const long = r3(k.end - k.at), stage = pickTrack(run(p, ops), activeOf(run(p, ops)), k.at, long, 'stage');
						ops.push(...stage.ops, { op: 'add_clip', track: stage.track, at: k.at, duration: long, name: 'Outline', group, component: componentContent('Highlight', { shape: 'box' }, { x: Math.max(0, k.box.x - 0.6), y: Math.max(0, k.box.y - 0.9), w: k.box.w + 1.2, h: k.box.h + 1.8 }, 'stage'), why: `${AUTO_REASON} · outline · ${shot.why}` } as unknown as SeqOp);
					}
					const dry = run(p, ops), s2 = activeOf(dry), at = s2.videoTracks.findIndex((t) => t.clips.some((c) => c.groupId === group));
					const over = shot.end >= Math.max(...s2.videoTracks.flatMap((t) => t.clips.filter((c) => !c.component).map(end))) - 0.05;
					if (region) ops.push(...zoomOps(dry, s2, shot.at, len, region, 'Camera', undefined, over ? 0 : undefined, group, at >= 0 ? at + 1 : undefined).map((o) => (o.op === 'add_clip' ? { ...o, why: `${AUTO_REASON} · ${shot.device} · ${shot.why}` } : o)) as SeqOp[]);
					out.project = run(p, ops);
					if (region) out.project = run(out.project, hear('zoom', shot.at, -9, i));
					break;
				}
				case 'picture': {
					const item = shot.pic.kind === 'item' ? p.items.find((x) => x.id === shot.pic.id) : undefined, idea = shot.pic.kind === 'idea' ? ideaById(shot.pic.id) : undefined, logo = shot.pic.kind === 'icon' ? input.logo(shot.pic.id, flat) : null, sticker = shot.pic.kind === 'sticker' ? input.sticker?.(shot.pic.id) : null;
					if (!item?.path && !idea && !logo && !sticker) throw new Error('the picture could not be found');
					const box = pictureBox(seq, item?.width && item.height ? item.width / item.height : 1, 0.54), card = flat ? 'light' : 'none';
					const content = sticker ? componentContent('MemeSticker', sticker, boxIn(seq, { x: 38, y: 24, w: 24, h: 42 }), 'screen') : idea ? componentContent('IdeaPicture', ideaProps(idea, { card }), box, 'screen') : componentContent('PopImage', logo ? { ...logo, ...(flat ? { card } : {}) } : { src: item!.path, rounded: true }, box, 'screen');
					const tr = pickTrack(p, seq, shot.at, len, 'screen');
					out.project = run(p, [...tr.ops, { op: 'add_clip', track: tr.track, at: shot.at, duration: len, name: `Picture · ${shot.said.map((x) => x.text).join(' ').replace(/[.,!?;:]+$/, '').slice(0, 40)}`, component: content, why: `${AUTO_REASON} · ${shot.device} · ${shot.why}` } as SeqOp]);
					out.project = run(out.project, hear('mark', shot.at, -5, i));
					break;
				}
				case 'text': {
					const { w, h } = shot.size, box = boxIn(seq, { x: (shot.x ?? 50) - w / 2, y: shot.y - h / 2, w, h }), tr = pickTrack(p, seq, shot.at, len, 'screen');
					if (input.captions && isTall(seq)) box.y = Math.max(9, Math.min(box.y, captionBox(seq, box).y - 1 - box.h));
					out.project = run(p, [...tr.ops, { op: 'add_clip', track: tr.track, at: shot.at, duration: len, name: shot.why.slice(0, 48), component: componentContent(shot.component, propsIn(seq, shot.component, shot.props), box, 'screen'), why: `${AUTO_REASON} · ${shot.device} · ${shot.why}` } as SeqOp]);
					if (shot.sound) out.project = run(out.project, hear(shot.sound, shot.at, shot.sound === 'land' ? -6 : -7, i));
					break;
				}
			}
			out.made.push({ device: shot.device, at: shot.at, end: shot.end, why: shot.why });
		} catch (e) {
			out.project = before;
			out.skipped.push({ why: shot.why, reason: e instanceof Error ? e.message : String(e) });
		}
	}

	// A few strong cuts, where a scene gives way to the recording; every other change stays a plain cut.
	const cutStyle = style.devices.cut, asked = askedFor(style, (x) => x.transitions.betweenSections) ? ASKED_CUTS[style.transitions.betweenSections] ?? [style.transitions.betweenSections] : null;
	const budget = style.transitions.accentPerMin > 0 && (cutStyle?.weight || asked?.length) ? Math.max(1, Math.round(style.transitions.accentPerMin * (Math.max(...activeOf(out.project).videoTracks.flatMap((t) => t.clips.map(end)), 1) / 60))) : 0;
	const wanted = asked ?? (cutStyle?.recipe as { kinds?: string[] } | undefined)?.kinds ?? ['colour_block', 'colour_block', 'colour_block', 'card_over'], kinds = wanted.map((id) => (id === 'glitch' ? GLITCH : CUT_TILES.find((t) => t.id === `cut-${id}`))).filter((t): t is NonNullable<typeof t> => !!t);
	// Where a scene of its own ends first, then where the framed recording comes or goes.
	const rank = (c: Cut) => { const f = c.clip.component, name = f?.component ?? '', own = f?.props as { over?: boolean; effect?: string } | undefined; return (c.side === 'out' ? c.clip.tOut : c.clip.tIn) || own?.over || (own?.effect && own.effect !== 'none') ? 9 : /^Film(Statement|Stat|Switches)$/.test(name) ? (c.side === 'out' ? 0 : 3) : name === 'FilmWindow' ? (c.side === 'in' ? 1 : 2) : 9; };
	const used: number[] = [], gap = cutStyle?.minGapSec ?? 12;
	for (const at of cutsOf(out.project, activeOf(out.project)).filter((c) => rank(c) < 9 && c.at > 0.5).sort((a, b) => rank(a) - rank(b) || a.at - b.at).map((c) => c.at)) {
		if (!kinds.length || out.cuts >= budget) break;
		if (used.some((t) => Math.abs(t - at) < gap)) continue;
		const p = out.project, seq = activeOf(p), hit = cutsOf(p, seq).find((c) => Math.abs(c.at - at) < 0.02 && rank(c) < 9);
		if (!hit) continue;
		const tile = kinds[out.cuts % kinds.length], takes = tile.sound ? sounds[tile.sound.role] : undefined, take = takes?.[out.cuts % Math.max(1, takes.length)];
		try {
			if (tile === GLITCH) {
				const start = r3(Math.max(0, at - tile.len / 2)), tr = pickTrack(p, seq, start, tile.len, 'screen');
				out.project = run(p, [...tr.ops, { op: 'add_clip', track: tr.track, at: start, duration: tile.len, name: 'Glitch', component: componentContent('Glitch', {}, { x: 0, y: 0, w: 100, h: 100 }, 'screen'), why: `${AUTO_REASON} · cut` } as unknown as SeqOp]);
				if (take) out.project = run(out.project, hear(tile.sound!.role, start, 0, out.cuts));
			} else out.project = run(p, cutOps(p, seq, tile, hit, take && tile.sound ? { ...take, gain: (ROLE_DB[tile.sound.role] ?? 0) + louder, track: (ops, t, len) => pickAudioTrack(activeOf(run(p, ops)), t, len) } : undefined).map((o) => (o.op === 'add_clip' ? { ...o, why: `${AUTO_REASON} · cut` } : o)) as SeqOp[]);
			out.cuts++; used.push(at);
		} catch { /* this cut stays plain */ }
	}
	const p = out.project, seq = activeOf(p);
	out.project = run(p, refreshOps(p, seq, spoken()));
	return out;
}
export { colourAt, projectStyleProfile };
