/**
 * Auto Edit as a background job of the editor: a raw recording in, an edited sequence out, one undo step.
 *
 *   listen → read the screen → see where something moves → tidy → choose → build → save
 *
 * Nothing is saved before the edit is complete: stopping it, or an error on the way, leaves the timeline as it was. Clips
 * a person made or changed stay; clips of an earlier Auto Edit are replaced.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PointerTrack } from '@cls/engine/src/seq/pointer';
import { allTracks, type Clip, type Project, type Track } from '@cls/engine/src/seq/schema';
import { brandsIn } from '../shared/brands';
import { CUT_SOUND } from '../shared/cuts';
import { flatStretches, pacingOf, type Activity } from '../shared/pacing';
import { recapOps } from '../shared/recap';
import { fillFrame, type Point } from '../shared/reframe';
import { clickZooms, companions, keepInFront, ownClickZooms } from '../shared/recording';
import type { SaidWord } from '../shared/scenes';
import type { SeqOp } from '../shared/seqops';
import { askedFor, composeStyle, projectStyleProfile, STYLE_CATALOGUE, type StyleProfile } from '../shared/style';
import { isTall, pictureIn } from '../shared/shape';
import { placeWords, throughClip, type TWord } from '../shared/transcript';
import { captionWordsOps, pickTrack } from '../src/pro/quick';
import { footageActivity } from './activity';
import { activeOf, AUTO_REASON, build, run, tidy, type Sounds } from './auto-build';
import { userEditedClips } from './auto-edit';
import { askPicks } from './auto-picks';
import { candidates, closeUps, joinUp, paceOf, schedule, type Material, type Movement, type Picks, type Reading } from './auto-shots';
import { invalidateContext, loadContext, savedWords } from './context';
import { makeIntentContext } from './intent-context';
import { icons, iconOp, memeCatalog, stickerOp } from './library';
import { listen, stopListening } from './listen';
import { explainCloudError, keyName, qwenOnly, qwenState } from './llm';
import { askSubscription, subscriptionReady, subscriptions, subscriptionsAllowed } from './subscriptions';
import { scoreOps, sectionsFor, writeScore } from './score';

/** How much louder or quieter than in the launch film's edits a style has its music. */
export const musicOffset = (style: StyleProfile) => Math.min(3, Math.max(-6, style.sound.music.duckDb + 22));
import { ensureScreenText } from './smartzoom';

type Handler = (body: any, url: URL) => unknown;
export interface AutoReport {
	before: { perMin: number; seconds: number }; after: { perMin: number; seconds: number; flat: number };
	shots: { device: string; at: number; end: number; why: string }[]; skipped: { why: string; reason: string }[];
	retakes: string[]; pauses: number; faster: number; saved: number; cuts: number; model: string | null; notes: string[]; kept: number;
}
export interface AutoJob { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; log: string[]; startedAt: number; message?: string; code?: string; packId?: string; report?: AutoReport }

export const AutoOptions = z.object({
	dir: z.string(),
	style: z.string().default('current').describe('a style preset, or "current" for the style of the project'),
	pace: z.enum(['calm', 'normal', 'dense']).default('normal'),
	pauses: z.boolean().default(true).describe('take out pauses in which nothing moves'),
	faster: z.boolean().default(true).describe('play work without words faster'),
	retakes: z.boolean().default(true).describe('take out sentences that were said again'),
	captions: z.enum(['style', 'none', 'line', 'pop', 'karaoke']).default('style').describe('"style": what the style uses'),
	music: z.enum(['style', 'none', 'calm', 'normal', 'driving']).default('style').describe('write music for the finished edit; "style": as the style wants it'),
	model: z.enum(['auto', 'off', 'qwen', 'claude-code', 'codex', 'key']).default('auto').describe('who chooses the lines that matter. off: fixed rules; qwen: Qwen on this PC; claude-code, codex: the subscription of the owner; key: the online model with a key; auto: Qwen if this PC has it, otherwise the rules. Whoever is named decides, or nothing is changed: nobody else takes over'),
	dryRun: z.boolean().default(false).describe('build and report, save nothing'),
});
export type AutoOptions = z.infer<typeof AutoOptions>;
const SPEED = { calm: 0.6, normal: 1, dense: 1.75 };

interface Doc { dir: string; project: Project; rev: number }
export interface AutoDeps {
	safeDir: (d: string) => string;
	emit: (e: unknown) => void;
	open: (dir: string) => Doc;
	/** Saves a whole project as one undo step. */
	commit: (dir: string, next: Project, note: string) => void;
}
const jobs = new Map<string, { job: AutoJob; cancelled: boolean; stop: AbortController }>();

/** Clips that an earlier Auto Edit made and nobody touched since. */
export function leftovers(dir: string, p: Project): string[] {
	const edited = userEditedClips(dir, p), ours = (track: Track, c: Clip) => !track.locked && !c.meta.locked && c.meta.origin === 'ai' && !edited.has(c.id) && (c.meta.reason?.startsWith(AUTO_REASON) || c.meta.reason === CUT_SOUND || / \(scene sound\)$/.test(c.meta.reason ?? ''));
	return allTracks(activeOf(p)).flatMap((t) => t.clips.filter((c) => ours(t, c)).map((c) => c.id));
}

/** Where the pointer was and clicked, for the recordings that were made here. */
function pointersOf(dir: string, p: Project): Map<string, PointerTrack> {
	const out = new Map<string, PointerTrack>();
	for (const i of p.items) if (i.pointer) try { out.set(i.id, PointerTrack.parse(JSON.parse(readFileSync(path.join(dir, i.pointer), 'utf8')))); } catch { /* the notes are gone: then without them */ }
	return out;
}

/** The recording as the planner sees it: words, readable text and movement, all in timeline seconds. */
export function materialOf(dir: string, p: Project, words: readonly TWord[], activity: ReadonlyMap<string, Activity>): Material {
	const seq = activeOf(p), mine = companions(seq), said = placeWords(words, seq, p.items) as SaidWord[], items = new Map(p.items.map((i) => [i.id, i]));
	const grounded = makeIntentContext(p, loadContext(dir), 0, { onPicture: true }), movement: Movement[] = [];
	const shown = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips.filter((c) => c.enabled && !c.component && !mine.has(c.id) && items.get(c.itemId ?? '')?.kind === 'video')); // (who is seen in the corner moves all the time)
	for (const c of shown) {
		const a = activity.get(items.get(c.itemId!)!.path!.replace(/\\/g, '/'));
		if (!a) continue;
		for (let i = Math.ceil(c.srcIn / a.step); i * a.step < c.srcIn + c.duration * c.speed && i < a.moved.length; i++) { const at = throughClip(i * a.step, (i + 1) * a.step, c); if (at) movement.push({ t: at[0], moved: a.moved[i], fields: a.where?.[i] ?? [] }); }
	}
	return {
		duration: Math.max(0, ...allTracks(seq).flatMap((t) => t.clips.map((c) => c.start + c.duration))), words: said, movement: movement.sort((a, b) => a.t - b.t),
		readings: grounded.screen.map((s): Reading => ({ id: s.id, text: s.text, from: s.observedFrom ?? s.from, to: s.to, rect: s.rect })),
		brands: brandsIn(said, (id) => Object.hasOwn(icons().icons, id)),
		pictures: p.items.filter((i) => i.kind === 'image' && i.path && !/^media\/(icons|memes|film)\//.test(i.path.replace(/\\/g, '/'))).map((i) => ({ id: i.id, name: i.name })),
	};
}

export function styleFor(p: Project, wanted: string): { profile: StyleProfile; ops: SeqOp[] } {
	if (wanted === 'current') return { profile: projectStyleProfile(p), ops: [] };
	if (!STYLE_CATALOGUE.presets[wanted]) throw new Error(`There is no style called "${wanted}".`);
	const profile = composeStyle({ preset: wanted }), look = typeof profile.look === 'string' ? profile.look : undefined, ops: SeqOp[] = [];
	if (p.style?.inputs.preset !== wanted) ops.push({ op: 'set_style', style: { inputs: { preset: wanted, traits: [], knobs: [] } } } as SeqOp);
	if (look && activeOf(p).look !== look) ops.push({ op: 'set_sequence', look } as SeqOp);
	return { profile, ops };
}

const GRADES: Record<string, string> = { 'warm-film': 'Warm Film', 'cool-teal': 'Cool Teal', 'bleach-bypass': 'Bleach Bypass', 'mono-contrast': 'Mono Contrast', 'faded-pastel': 'Faded Pastel', 'teal-orange': 'Teal & Orange', 'night-blue': 'Night Blue' };
/** The colour of a style: one adjustment layer right above the recording, so scenes and titles keep their own. Text on a screen has to stay readable, so it is held back. */
function gradeOps(p: Project, style: StyleProfile, duration: number): SeqOp[] {
	const { mood, grain, vignette } = style.color, look = GRADES[mood], effects: object[] = [];
	if (look) effects.push({ type: 'lumetri', params: { look, intensity: look === 'Mono Contrast' ? 100 : 55 } });
	if (grain > 0.02) effects.push({ type: 'noise', params: { amount: Math.round(grain * 34) } });
	if (vignette > 0.02) effects.push({ type: 'vignette', params: { amount: Math.round(vignette * 60) } });
	if (!effects.length) return [];
	const seq = activeOf(p), known = p.items.find((x) => x.kind === 'adjustment'), id = known?.id ?? 'adj', tr = pickTrack(p, seq, 0, duration, 'stage');
	return [...(known ? [] : [{ op: 'add_item', item: { id, name: 'Adjustment Layer', kind: 'adjustment', binId: null, duration: null, width: seq.width, height: seq.height, fps: seq.fps, hasAudio: false, hasVideo: true } } as SeqOp]), ...tr.ops, { op: 'add_clip', track: tr.track, at: 0, duration, itemId: id, name: 'Colour of the style', effects, why: `${AUTO_REASON} · colour` } as unknown as SeqOp];
}

export interface MakeInput { dir: string; project: Project; words: readonly TWord[]; activity: ReadonlyMap<string, Activity>; options: AutoOptions; sounds: Sounds; picks?: (said: SaidWord[]) => Promise<{ picks: Picks; notes: string[]; model: string } | null>; log?: (line: string) => void }
/** The whole edit on a copy of the project. */
export async function makeEdit(i: MakeInput): Promise<{ project: Project; report: AutoReport; style: StyleProfile }> {
	const log = i.log ?? (() => undefined), o = i.options, know = (path: string) => i.activity.get(path);
	const pointers = pointersOf(i.dir, i.project), old = [...new Set([...leftovers(i.dir, i.project), ...ownClickZooms(i.project, activeOf(i.project), pointers)])], chosen = styleFor(i.project, o.style), start = pacingOf(i.project, activeOf(i.project), know);
	let p = run(i.project, [...(old.length ? [{ op: 'delete', ids: old, ripple: false, alone: true } as SeqOp] : []), ...chosen.ops]);
	const style = chosen.profile;

	const wants = o.pauses || o.faster || o.retakes ? tidy(p, i.words, know, { maxPause: o.pauses && style.pacing.deadAir.trim ? style.pacing.deadAir.maxPauseSec : null, faster: o.faster, retakes: o.retakes }) : null;
	if (wants) { p = wants.project; const did = [wants.retakes.length ? `${wants.retakes.length} retake${wants.retakes.length > 1 ? 's' : ''}` : '', wants.pauses ? `${wants.pauses} pause${wants.pauses > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and '); log(did || wants.faster ? `${did ? `Took out ${did}` : 'Tidied'}${wants.faster ? `, ${wants.faster} silent part${wants.faster > 1 ? 's' : ''} play${wants.faster > 1 ? '' : 's'} faster` : ''}: ${wants.saved.toFixed(1)} s shorter` : 'Nothing to take out'); }

	const seq = activeOf(p), material = materialOf(i.dir, p, i.words, i.activity);
	if (!material.words.length) throw new Error('Nobody speaks in this sequence. Auto Edit follows the voice, so it needs a recording with speech.');
	if (style.devices.meme?.weight) { try { material.stickers = memeCatalog().memes.map((x) => ({ id: x.id, tags: x.tags })); } catch { /* the sticker library is not installed */ } }
	let picked: { picks: Picks; notes: string[]; model: string } | null = null;
	if (i.picks) picked = await i.picks(material.words);
	const captionMode = o.captions === 'style' ? style.text.captions.mode : o.captions, captions = captionMode !== 'none' || seq.captionTracks.some((t) => t.enabled && t.segments.length > 0);
	const base = pacingOf(p, seq, know), all = candidates(material, style, picked?.picks ?? {}, { captions });
	// Whatever a person put on top of the recording stays, and nothing is laid over it.
	const cameWith = companions(seq), taken = seq.videoTracks.slice(1).filter((t) => !t.hidden).flatMap((t) => t.clips.filter((c) => c.enabled && !cameWith.has(c.id) && c.component?.component !== 'Captions' && c.component?.component !== 'FilmProgress')).map((c) => ({ start: c.start, end: c.start + c.duration }));
	const main = joinUp(schedule(material, all, style, paceOf(material.duration, style, SPEED[o.pace], undefined, askedFor(style, (x) => x.pacing.visualsPerMin.demo) ? material : undefined), base.changes.map((c) => c.t), taken), material.duration), close = closeUps(material, main, style, taken), shots = [...main, ...close].sort((a, b) => a.at - b.at);
	// A landscape recording in a vertical or square frame: it fills the frame, and the frame goes where the shots are about and where something happens.
	if (seq.width / seq.height < 1.6) {
		// Not placed by a person yet: bars above and below, or simply cut in the middle.
		const small = (c: Clip) => { const r = !c.meta.locked && pictureIn(p, seq, c, c.start + c.duration / 2, false), mo = c.effects.find((e) => e.type === 'motion')?.params ?? {}; return !!r && !mo.position && (mo.scale === undefined || mo.scale === 100) && (r.w < 98 || r.h < 98 || (c.fit === 'fill' && r.w > 115)); };
		if (seq.videoTracks.some((t) => !t.hidden && t.clips.some((c) => c.enabled && !c.component && !c.graphic && small(c)))) {
			log('Following what happens, for this shape of video');
			const points = shots.flatMap((s): Point[] => (s.kind === 'zoom' ? [{ at: s.at, end: s.end, x0: Math.max(0, (s.region.x + s.region.w / 2) / 100 - 0.06), x1: Math.min(1, (s.region.x + s.region.w / 2) / 100 + 0.06) }, ...s.marks.map((m) => ({ at: m.at, end: m.end, x0: m.box.x / 100, x1: (m.box.x + m.box.w) / 100 }))] : []));
			p = structuredClone(p);
			fillFrame(p, activeOf(p), { know, points, lines: material.readings.map((r) => ({ at: r.from, end: r.to, x0: r.rect.x / 100, x1: (r.rect.x + r.rect.w) / 100 })), only: small });
		}
	}
	p = run(p, gradeOps(p, style, material.duration));
	log(`Building ${shots.length} shots from ${all.length} ideas`);
	const built = build({ project: p, words: i.words, shots, style, captions, sounds: i.sounds, logo: (id, ink) => { try { return (iconOp(i.dir, id, 0, undefined, ink) as { props: Record<string, unknown> }).props; } catch { return null; } }, sticker: (id) => { const m = memeCatalog().memes.find((x) => x.id === id); return m ? (stickerOp(i.dir, m, 0) as { props: Record<string, unknown> }).props : null; } });
	p = built.project;
	// A long video that ends over a still screen gets its best moments back there.
	{
		const now = activeOf(p), last = flatStretches(pacingOf(p, now, know), 4.6).filter((f) => f.start > material.duration * 0.84 && f.start > 60
			&& !shots.some((s) => s.n >= 0 && s.at < f.end - 0.3 && s.end > f.start + 0.3) && material.movement.filter((x) => x.t > f.start && x.t < f.end && x.moved > 0).length * 0.25 < (f.end - f.start) * 0.2).at(-1);
		if (last && style.devices.go_to?.weight) {
			const said = placeWords(i.words, now, p.items) as SaidWord[], r = recapOps(p, now, last.start + 0.2, said, (q, s, at, len) => pickTrack(q, s, at, len, 'screen'), { activity: know, longest: last.end - last.start - 0.3 });
			if (r.ops.length) { p = run(p, r.ops.map((x) => ('why' in x ? { ...x, why: `${AUTO_REASON} · recap` } : x)) as SeqOp[]); built.made.push({ device: 'recap', at: last.start + 0.2, end: last.start + 0.2 + r.seconds, why: `${r.shots} earlier moments` }); }
		}
	}

	// Where the edit leaves the picture alone, the camera goes to the clicks.
	if (pointers.size && style.devices.zoom_hold?.weight !== 0) {
		const c = clickZooms(p, activeOf(p).id, pointers); p = c.project;
		built.made.push(...c.made.map((m) => ({ device: 'zoom_hold', at: m.at, end: m.end, why: 'where you clicked' })));
		if (c.made.length) log(`${c.made.length} zoom${c.made.length > 1 ? 's' : ''} to where you clicked`);
	}

	p = keepInFront(p, activeOf(p).id);

	// Captions that were made for a landscape frame would sit under the title and the buttons of the app.
	if (isTall(activeOf(p))) p = run(p, activeOf(p).captionTracks.filter((t) => t.style.position === 'bottom' && t.style.offset < 20).map((t) => ({ op: 'set_captions', track: t.id, style: { offset: 22, size: Math.max(t.style.size, Math.round(activeOf(p).width * 0.06)) } }) as SeqOp));
	if (captionMode !== 'none') {
		const now = activeOf(p), had = now.captionTracks.some((t) => t.segments.length) || now.videoTracks.some((t) => t.clips.some((c) => c.component?.component === 'Captions'));
		if (!had) {
			const c = style.text.captions, said = placeWords(i.words, now, p.items).map((w) => ({ text: w.text, start: w.start, end: w.end }));
			p = run(p, captionWordsOps(p, now, said, { style: captionMode, position: c.position, uppercase: c.case === 'upper', maxWords: Math.min(10, c.maxWords), color: c.highlight ? 'accent' : 'text' }, material.duration).map((x) => (x.op === 'add_clip' ? { ...x, why: `${AUTO_REASON} · captions` } : x)) as SeqOp[]);
		}
	}
	const after = pacingOf(p, activeOf(p), know), limit = o.pace === 'calm' ? 10 : o.pace === 'dense' ? 3.5 : 6;
	return {
		project: p, style,
		report: {
			before: { perMin: +start.perMin.toFixed(1), seconds: +start.length.toFixed(1) }, after: { perMin: +after.perMin.toFixed(1), seconds: +after.length.toFixed(1), flat: flatStretches(after, limit).length },
			shots: built.made, skipped: built.skipped, retakes: wants?.retakes ?? [], pauses: wants?.pauses ?? 0, faster: wants?.faster ?? 0, saved: +(wants?.saved ?? 0).toFixed(1), cuts: built.cuts, model: picked?.model ?? null, notes: picked?.notes ?? [], kept: taken.length,
		},
	};
}

export function autoRoutes(routes: Record<string, Handler>, deps: AutoDeps): Record<string, Handler> {
	const call = async <T,>(route: string, body: unknown) => (await routes[`POST ${route}`](body, new URL('http://local/'))) as T;
	class Problem extends Error { constructor(message: string, readonly code?: string, readonly packId?: string) { super(message); } }
	const work = async (id: string, o: AutoOptions, dir: string) => {
		const entry = jobs.get(id)!, { job } = entry;
		const log = (line: string) => { if (entry.cancelled) throw new Error('cancelled'); job.step = line; job.log.push(line); deps.emit({ type: 'auto', jobId: id, state: 'progress', step: line }); };
		try {
			let doc = deps.open(dir);
			const seq = activeOf(doc.project), recordings = [...new Set(seq.videoTracks.flatMap((t) => t.clips.flatMap((c) => { const it = doc.project.items.find((x) => x.id === c.itemId); return it?.kind === 'video' && it.path ? [it.path.replace(/\\/g, '/')] : []; })))];
			if (!recordings.length) throw new Problem('Put a screen recording on the timeline first. Auto Edit works on what is there.');
			if (!savedWords(dir)) {
				log('Listening to what is said');
				const r = await listen(dir, doc.project, deps.emit, (share) => { job.step = `Listening to what is said, ${Math.round(share * 100)} %`; deps.emit({ type: 'auto', jobId: id, state: 'progress', step: job.step }); });
				if (r.error) throw new Problem(r.error, r.code, r.packId);
			}
			// Whoever was asked for gets ready while the screen is read (Qwen has to load). If they cannot be had at all, that is said now and not after minutes.
			const mind = o.model !== 'auto' ? o.model : ['on', 'starts'].includes((await qwenState()).state) ? 'qwen' : 'off', ready: Promise<string> | null = mind === 'off' ? null : mind === 'qwen' ? qwenOnly({ signal: entry.stop.signal }) : mind === 'key' ? Promise.resolve(keyName()).then((n) => n ?? Promise.reject(new Error('No online model is set up. Add your key in Settings > AI models, or choose another way.'))) : subscriptionReady(mind); ready?.catch(() => undefined);
			try { await Promise.race([ready, new Promise((r) => setTimeout(r, 2500))]); } catch (e) { throw new Problem((e as Error).message); }
			log('Reading the screen');
			// Without the reading pack the camera still follows what moves.
			await ensureScreenText(dir, doc.project, { signal: entry.stop.signal, done: (part) => { job.step = `Reading the screen, ${Math.round(part * 100)} %`; deps.emit({ type: 'auto', jobId: id, state: 'progress', step: job.step }); } }).catch((e: Error) => { job.log.push(`The text on the screen could not be read, so the camera follows movement instead (${e.message.split('\n')[0].slice(0, 120)})`); });
			invalidateContext(dir);
			log('Looking where something happens');
			const activity = new Map<string, Activity>();
			for (const r of recordings) activity.set(r, await footageActivity(dir, r).catch(() => ({ step: 0.25, moved: [] })));
			const { sounds } = await call<{ sounds: Sounds }>('/api/v2/film/sounds', { dir });
			doc = deps.open(dir);
			const rev = doc.rev, words = savedWords<TWord>(dir) ?? [];
			log('Taking out what nobody needs');
			let name = '';
			if (ready) { if (mind === 'qwen') log('Waiting for Qwen'); try { name = await ready; } catch (e) { if (entry.cancelled) throw e; throw new Problem((e as Error).message); } }
			const made = await makeEdit({
				dir, project: doc.project, words, activity, options: o, sounds, log,
				picks: name ? async (said) => {
					log(`${name} chooses the lines that matter`);
					// Once more if it stumbles. Then nobody else takes over: no other model, and not the rules in secret.
					for (let attempt = 1; ; attempt++) try { const r = await askPicks(said, { route: mind === 'key' ? 'cloud' : 'local', cancelled: () => entry.cancelled, ...(mind === 'claude-code' || mind === 'codex' ? { ask: (m, form) => askSubscription(mind, m, form, entry.stop.signal) } : {}) }); return { picks: r.picks, notes: r.notes, model: `${name}: ${r.calls} question${r.calls > 1 ? 's' : ''}, ${(r.ms / 1000).toFixed(0)} s` }; } catch (e) {
						if (entry.cancelled) throw e;
						const said = (mind === 'key' ? explainCloudError(e) : (e as Error).message).split('\n')[0].slice(0, 220).replace(/[.\s]+$/, ''), hopeless = /limit of|its limit|not signed in|not installed|not accept the key/.test(said);
						if (attempt > 1 || hopeless) throw new Problem(hopeless ? `${said}.` : `${name} could not choose: ${said}. Nothing was changed. Try again, or choose another way.`);
						log(`Asking ${name} once more`);
					}
				} : undefined,
			});
			if (entry.cancelled) throw new Error('cancelled');
			const wanted = made.style.sound.music, energy = o.music !== 'style' ? o.music : wanted.presence === 'none' ? 'none' : wanted.energy < 0.4 ? 'calm' : wanted.energy < 0.72 ? 'normal' : 'driving';
			if (energy !== 'none') {
				log('Writing the music');
				const seq = activeOf(made.project), said = placeWords(words, seq, made.project.items) as SaidWord[], parts = sectionsFor(seq, said, energy, pacingOf(made.project, seq).changes.map((c) => c.t), o.music === 'style' ? wanted.mood : undefined);
				made.project = run(made.project, scoreOps(made.project, seq, await writeScore(dir, parts), said, energy, o.music === 'style' ? musicOffset(made.style) : 0));
				log('Saving');
			}
			if (deps.open(dir).rev !== rev) throw new Problem('The timeline changed while Auto Edit was working. Nothing was saved; start it again.');
			if (!o.dryRun) deps.commit(dir, made.project, 'Auto Edit');
			job.report = made.report;
			job.state = 'done';
			job.step = `${made.report.shots.length} shots, ${made.report.after.perMin.toFixed(0)} changes a minute (before: ${made.report.before.perMin.toFixed(0)})`;
			deps.emit({ type: 'auto', jobId: id, state: 'done', step: job.step });
		} catch (e) {
			job.state = entry.cancelled ? 'cancelled' : 'failed';
			job.message = job.step = entry.cancelled ? 'Stopped. Nothing was changed.' : e instanceof Error ? e.message : String(e);
			if (e instanceof Problem) { job.code = e.code; job.packId = e.packId; }
			deps.emit({ type: 'auto', jobId: id, state: job.state, step: job.step });
		}
	};
	const find = (b: unknown) => { const j = jobs.get(z.object({ jobId: z.string() }).parse(b).jobId); if (!j) throw new Error('That Auto Edit is not known any more.'); return j; };
	return {
		'GET /api/v2/auto-edit/minds': async () => ({ qwen: await qwenState(), key: keyName(), plans: subscriptionsAllowed() ? await subscriptions() : null }),
		'POST /api/v2/auto-edit': (b) => {
			const o = AutoOptions.parse(b), dir = deps.safeDir(o.dir);
			if ([...jobs.values()].some((j) => j.job.state === 'running')) throw new Error('An Auto Edit is already running. Wait for it, or stop it first.');
			const jobId = randomUUID();
			jobs.set(jobId, { cancelled: false, stop: new AbortController(), job: { jobId, dir, state: 'running', step: 'Starting', log: [], startedAt: Date.now() } });
			if (jobs.size > 16) jobs.delete(jobs.keys().next().value!);
			void work(jobId, o, dir);
			return { jobId };
		},
		'POST /api/v2/auto-edit/status': (b) => find(b).job,
		'POST /api/v2/auto-edit/cancel': (b) => { const j = find(b); if (j.job.state === 'running') { j.cancelled = true; j.stop.abort(); stopListening(j.job.dir); j.job.step = 'Stopping'; } return { ok: true }; },
	};
}
