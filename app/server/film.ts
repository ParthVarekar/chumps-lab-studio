/**
 * Builds a film plan (shared/film.ts) into a Studio project: records the voice, scores the music, and lays every scene,
 * line and sound on tracks as ordinary clips. The result is a normal edit: open it, move things, undo it.
 *
 *   plan ── film_voice.py ──▶ voice + a time for every word
 *        ── compileFilm() ──▶ scenes, cues, sounds, sections
 *        ── film_sound.py ──▶ music written to those sections, and the sound set
 *        ── ops ──────────▶ studio.json (one undo step)
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readWhole, writeWhole } from './safe-file';
import { boardFor, WIDE, type ClipColor } from '@cls/engine/src/film/kit';
import type { CamKey, R } from '@cls/engine/src/film/stage';
import type { Project } from '@cls/engine/src/seq/schema';
import { BEAT, boxPlace, compileFilm, FilmPlan, placeBox, ROLE_DB, voiceLines, type CompiledFilm, type FilmClip, type FilmLibrary, type Voice } from '../shared/film';
import type { SceneSource } from '../shared/scenes';
import type { SeqNote, SeqOp } from '../shared/seqops';
import { anchorWords, type TWord } from '../shared/transcript';
import { sidecar } from './sidecar';

const LABEL: Record<ClipColor, string> = { mango: 'mango', iris: 'iris', rose: 'rose', ember: 'tan', mint: 'caribbean', sky: 'cerulean', lime: 'yellow' };
export const FILM_VOICE = { name: 'af_heart', speed: 1.06 };

export interface FilmFiles { voice: Voice; voiceDir: string; soundDir: string; sounds: Record<string, { file: string; duration: number }[]> }

type SoundSet = Record<string, { file: string; duration: number }[]>;
/** The film's own sounds (cuts, clicks, landings…), made once per project. */
export async function soundSet(soundDir: string, log?: (s: string) => void): Promise<SoundSet> {
	const list = path.join(soundDir, 'sounds.json');
	if (!existsSync(list)) await sidecar(['cls_sidecar.film_sound', 'sounds', soundDir], log);
	return JSON.parse(readFileSync(list, 'utf8')) as SoundSet;
}

/** Record every line of the plan (only what changed) and make the sound set once. */
export async function filmFiles(plan: FilmPlan, workDir: string, log?: (s: string) => void): Promise<FilmFiles> {
	const voiceDir = path.join(workDir, 'voice'), soundDir = path.join(workDir, 'sounds'), lines = path.join(workDir, 'lines.json');
	mkdirSync(voiceDir, { recursive: true });
	const voice = plan.voice ?? FILM_VOICE;
	writeFileSync(lines, JSON.stringify({ voice: voice.name, speed: voice.speed, lines: voiceLines(plan) }, null, 1));
	await sidecar(['cls_sidecar.film_voice', lines, voiceDir, '--jobs', '3'], log);
	await soundSet(soundDir, log);
	return {
		voiceDir, soundDir,
		voice: JSON.parse(readFileSync(path.join(voiceDir, 'voice.json'), 'utf8')).lines as Voice,
		sounds: JSON.parse(readFileSync(path.join(soundDir, 'sounds.json'), 'utf8')),
	};
}

/** Background music written to the film's sections; reused while the timing stays the same. */
export async function filmMusic(film: CompiledFilm, workDir: string, log?: (s: string) => void): Promise<string> {
	const spec = JSON.stringify({ duration: film.duration, sections: film.sections.map(({ mood, start, end }) => ({ mood, start, end })) });
	const file = path.join(workDir, `music-${createHash('sha256').update(`3${spec}`).digest('hex').slice(0, 10)}.wav`);
	if (!existsSync(file)) {
		const json = path.join(workDir, 'sections.json');
		writeFileSync(json, spec);
		await sidecar(['cls_sidecar.film_sound', 'music', json, file], log);
	}
	return file;
}

const wavSeconds = (file: string) => { const b = readFileSync(file).subarray(0, 64); return (b.readUInt32LE(4) + 8 - 44) / b.readUInt32LE(28); };

/** Which track a scene sits on: product footage low, type above it, chapter cards on top, so the timeline reads at a glance. */
const trackFor = (component: string) => (component === 'FilmChapter' || component === 'FilmEndCard' ? 'V3' : ['FilmWindow', 'FilmQuiz', 'FilmLiveTimeline', 'FilmRapid', 'FilmListen', 'FilmVote'].includes(component) ? 'V1' : 'V2');

/** Items that a tool brought along go into a bin of their own, so the user's own media stays easy to find. */
export function binOps(project: Project, name: string, paths: Iterable<string>): SeqOp[] {
	const set = new Set(paths), items = project.items.filter((i) => !i.binId && set.has(i.path?.replace(/\\/g, '/') ?? ''));
	if (!items.length) return [];
	let n = project.bins.length + 1; while (project.bins.some((b) => b.id === `bin${n}`)) n++;
	const have = project.bins.find((b) => b.name === name)?.id;
	return [...(have ? [] : [{ op: 'add_bin', name } as SeqOp]), ...items.map((i) => ({ op: 'set_item', id: i.id, binId: have ?? `bin${n}` }) as SeqOp)];
}

/**
 * A scene in the plan's words → the same scene in the project's own terms: item ids instead of picture names, drawn boxes
 * instead of named places. That is what the scene controls edit. Scenes without controls get none.
 */
export function editable(c: FilmClip, lib: FilmLibrary, itemFor: (rel: string) => string): SceneSource | undefined {
	if (!c.written) return undefined;
	const s = structuredClone(c.written.scene) as Record<string, any>, item = (id: string) => itemFor(lib.media[id].file), WHOLE = { x: 0, y: 0, w: 1, h: 1 };
	const box = (id: string, at: string) => (at === 'all' ? 'all' : boxPlace(placeBox(lib.media[id], at) ?? WHOLE)), done = (): SceneSource => ({ scene: s as unknown as SceneSource['scene'], ground: c.written!.ground, accent: c.written!.accent });
	switch (s.type) {
		case 'chapter': case 'chapters': case 'statement': case 'switches': case 'ask': case 'stat': case 'meter': case 'end': return done();
		case 'window': {
			const id = s.media as string, slab = (c.props.slabs as { r: R; crop?: R; enter: string }[])[0], cam = (c.props.camera as CamKey[])[0];
			for (const k of [...(s.look ?? []), ...(s.mark ?? []), ...(s.click ?? [])]) k.at = box(id, k.at);
			for (const k of [...(s.click ?? []), ...(s.swap ?? [])]) if (k.to) k.to = item(k.to);
			if (s.start) s.start = box(id, s.start);
			if (s.crop) s.crop = box(id, s.crop);
			if (slab.enter === 'none') s.enter = 'cut';
			// It went on from the camera of the scene before: keep that view as its own beginning.
			if (!s.start && cam.z > 1.02) { const q = slab.crop ?? WHOLE, b = lib.board ?? WIDE, w = (0.72 * b.W) / cam.z / slab.r.w, h = (0.72 * b.H) / cam.z / slab.r.h; s.start = boxPlace({ x: q.x + ((cam.x - slab.r.x) / slab.r.w - w / 2) * q.w, y: q.y + ((cam.y - slab.r.y) / slab.r.h - h / 2) * q.h, w: w * q.w, h: h * q.h }); }
			s.media = item(id);
			return done();
		}
		case 'quiz': for (const a of s.answers ?? []) a.at = box(s.media, a.at); if (c.props.enter === 'none') s.goesOn = true; s.clockOn ??= c.props.startAt; s.media = item(s.media); return done();
		case 'vote': s.media = item(s.media); return done();
		case 'rapid': for (const i of s.items) { if (i.crop) i.crop = box(i.media, i.crop); i.media = item(i.media); } return done();
		case 'terminal': if (s.media) { if (s.crop) s.crop = box(s.media, s.crop); for (const l of s.lines) if (l.to) l.to = item(l.to); s.media = item(s.media); } return done();
		default: return undefined;
	}
}

/**
 * The ops that turn a compiled film into the active sequence (which is emptied first). Media must already be registered
 * in the project; `itemFor` maps a file's path in the project to its item id.
 */
export function filmOps(film: CompiledFilm, library: FilmLibrary, project: Project, files: { music: string; voice: (id: string) => string; sound: (role: string, take: number) => { file: string; duration: number } }, itemFor: (rel: string) => string): SeqOp[] {
	const seq = project.sequences.find((s) => s.id === project.activeSequence)!, ops: SeqOp[] = [];
	const old = [...seq.videoTracks, ...seq.audioTracks].flatMap((t) => t.clips.map((c) => c.id));
	if (old.length) ops.push({ op: 'delete', ids: old, ripple: false } as SeqOp);
	if (seq.markers.length) ops.push({ op: 'remove_marker', id: 'all' } as SeqOp);
	const more = (kind: 'video' | 'audio', want: number, have: number) => { if (have < want) ops.push({ op: 'add_track', kind, count: want - have } as SeqOp); };
	more('video', 4, seq.videoTracks.length);
	more('audio', 5, seq.audioTracks.length);
	const names: [string, string][] = [['V1', 'Product'], ['V2', 'Type'], ['V3', 'Chapters'], ['V4', 'Progress'], ['A1', 'Voice'], ['A2', 'SFX 1'], ['A3', 'SFX 2'], ['A4', 'SFX 3'], ['A5', 'Music']];
	for (const [id, name] of names) ops.push({ op: 'set_track', id, name } as SeqOp);
	const chapterLabel = (i: number) => LABEL[film.strip.sections.find((s) => film.clips.some((c) => c.chapter === i && c.at >= s.start - 1e-6 && c.at < s.end))?.color ?? 'lime'];
	for (const c of film.clips) {
		const source = editable(c, library, itemFor);
		ops.push({
			op: 'add_clip', track: trackFor(c.component), at: c.at, duration: c.duration, name: c.name, mode: 'overwrite', label: chapterLabel(c.chapter), why: `film: ${c.id}`,
			component: { component: c.component, props: JSON.parse(JSON.stringify(source ? { ...c.props, source } : c.props)), box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } },
		} as unknown as SeqOp);
	}
	if (film.strip.sections.length) {
		const a = film.strip.sections[0].start, b = film.strip.sections.at(-1)!.end;
		ops.push({ op: 'add_clip', track: 'V4', at: a, duration: b - a, name: 'Progress', mode: 'overwrite', why: 'film: progress', component: { component: 'FilmProgress', props: { sections: film.strip.sections, hide: film.strip.hide.filter((h) => h.to > a && h.from < b), source: { scene: { type: 'progress' }, ground: 'ink', accent: film.strip.sections[0].color } }, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } } as unknown as SeqOp);
	}
	const audio = (rel: string, track: string, at: number, duration: number, gain: number, tag: string, name: string, srcIn?: number) => ops.push({
		op: 'add_clip', track, at: Math.max(0, +at.toFixed(4)), duration: +duration.toFixed(4), itemId: itemFor(rel), name, mode: 'overwrite', audioType: tag, why: 'film', ...(srcIn ? { srcIn } : {}), effects: [{ type: 'volume', params: { level: gain } }],
	} as unknown as SeqOp);
	for (const v of film.voice) audio(files.voice(v.id), 'A1', v.at, v.duration, 0, 'dialogue', v.from === undefined ? `Voice ${v.id}` : `Recording ${v.id}`, v.from);
	const free = new Map([['A2', 0], ['A3', 0], ['A4', 0]]), taken = new Map<string, number>();
	for (const s of film.sounds) {
		const n = taken.get(s.role) ?? 0, snd = files.sound(s.role, n), track = [...free].find(([, until]) => until <= s.at + 1e-3)?.[0];
		taken.set(s.role, n + 1);
		if (!track || s.at >= film.duration) continue; // three sounds at once are enough
		audio(snd.file, track, s.at, Math.min(snd.duration, film.duration - s.at), (s.gain ?? 0) + (ROLE_DB[s.role] ?? 0), 'sfx', s.role);
		free.set(track, s.at + snd.duration + 0.002);
	}
	audio(files.music, 'A5', 0, Math.min(film.duration, wavSecondsCache.get(files.music) ?? film.duration), MUSIC_DB, 'music', 'Music');
	ops.push({ op: 'duck', track: 'A5', under: 'A1', spans: speech(film), depthDb: -11, attackMs: 180, releaseMs: 420 } as unknown as SeqOp);
	for (const m of film.markers) ops.push({ op: 'add_marker', at: m.at, name: m.name, color: 'orange' } as SeqOp);
	return ops;
}
/** Music sits about 14 dB under the voice while it speaks and comes up in the gaps. */
const MUSIC_DB = -10.5;
const wavSecondsCache = new Map<string, number>();

/** Stretches of speech, with short gaps closed so the music does not pump between sentences. */
const speech = (film: CompiledFilm): [number, number][] => {
	const out: [number, number][] = [];
	for (const v of film.voice) { const last = out.at(-1); if (last && v.at - last[1] < 0.9) last[1] = v.at + v.duration; else out.push([v.at, v.at + v.duration]); }
	return out;
};

export interface FilmStudio {
	open: () => Promise<Project>;
	importMedia: (rel: string[]) => Promise<void>;
	/** Returns the editor's note for every edit, so an edit it refused is never lost in silence. */
	apply: (ops: SeqOp[], note: string) => Promise<SeqNote[]>;
}
export interface FilmReport { duration: number; scenes: number; lines: number; sounds: number; issues: CompiledFilm['issues']; chapters: { at: string; name: string }[]; film: CompiledFilm }

/** Everything, end to end. Stops before touching the project when the plan has errors. */
export async function buildFilm(o: { plan: unknown; library: FilmLibrary; dir: string; studio: FilmStudio; mediaRoot?: string; fps?: number; log?: (s: string) => void }): Promise<FilmReport> {
	const plan = FilmPlan.parse(o.plan), log = o.log ?? (() => undefined), work = path.join(o.dir, 'film'), media = path.join(o.dir, 'media', 'film');
	mkdirSync(media, { recursive: true });
	const copies = new Set<string>();
	/** Copy a source file into the project under a name that changes with its content, so nothing stale is ever rendered. */
	const adopt = (file: string, prefix = '') => {
		const abs = path.isAbsolute(file) ? file : path.join(o.mediaRoot ?? o.dir, file), hash = createHash('sha256').update(readFileSync(abs)).digest('hex').slice(0, 8);
		const name = `${prefix}${path.basename(abs, path.extname(abs))}-${hash}${path.extname(abs)}`, to = path.join(media, name);
		if (!existsSync(to)) copyFileSync(abs, to);
		copies.add(`media/film/${name}`);
		return `media/film/${name}`;
	};
	const used = new Set(JSON.stringify(plan).match(/"(?:media|to|still)":"([^"]+)"/g)?.map((m) => m.split(':')[1].slice(1, -1)) ?? []);
	const library: FilmLibrary = { ...o.library, media: Object.fromEntries(Object.entries(o.library.media).map(([id, m]) => [id, used.has(id) ? { ...m, file: adopt(m.file, 'ui-') } : m])) };
	const files = await filmFiles(plan, work, log);
	let project = await o.studio.open();
	const into = project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0];
	library.board = boardFor(into.width, into.height);
	const film = compileFilm(plan, files.voice, library);
	const chapters = film.markers.map((m) => ({ at: clock(m.at), name: m.name }));
	const report = { duration: film.duration, scenes: film.clips.length, lines: film.voice.length, sounds: film.sounds.length, issues: film.issues, chapters, film };
	if (film.issues.some((i) => i.level === 'error')) return report;
	const music = adopt(await filmMusic(film, work, log));
	wavSecondsCache.set(music, wavSeconds(path.join(o.dir, music)));
	const voicePath = new Map(film.voice.map((v) => [v.id, v.from === undefined ? adopt(path.join(files.voiceDir, v.file), 'vo-') : v.file]));
	const soundPath = new Map(Object.entries(files.sounds).map(([role, takes]) => [role, takes.map((t) => ({ file: adopt(path.join(files.soundDir, t.file), 'fx-'), duration: t.duration }))]));
	project = await o.studio.open();
	const known = () => new Map(project.items.map((i) => [i.path?.replace(/\\/g, '/') ?? '', i.id]));
	const missing = [...copies].filter((c) => !known().has(c));
	if (missing.length) { await o.studio.importMedia(missing); project = await o.studio.open(); }
	const ids = known();
	const ops = filmOps(film, library, project, {
		music, voice: (id) => voicePath.get(id)!, sound: (role, n) => { const t = soundPath.get(role)!; return t[n % t.length]; },
	}, (rel) => { const id = ids.get(rel); if (!id) throw new Error(`${rel} was not imported.`); return id; });
	// A picture is called what it shows, in the project and on its clips.
	const named = Object.values(library.media).flatMap((m): SeqOp[] => { const it = m.about ? project.items.find((i) => i.path?.replace(/\\/g, '/') === m.file) : undefined; return it && it.name !== m.about ? [{ op: 'set_item', id: it.id, name: m.about } as SeqOp] : []; });
	const notes = await o.studio.apply([...binOps(project, 'Film media', copies), ...named, { op: 'set_sequence', seq: project.activeSequence, name: plan.title, fps: o.fps ?? 30, look: 'launch' } as SeqOp, ...ops], `Film: ${plan.title}`), refused = notes.filter((n) => !n.ok);
	if (refused.length) throw new Error(`The editor refused ${refused.length} of ${notes.length} edits: ${[...new Set(refused.map((n) => n.message))].slice(0, 4).join(' | ')}. If the scenes were just changed, restart the editor's server.`);
	// The script is the transcript: words can be found, cut and shown again, and the scene controls know what is said where.
	const file = path.join(o.dir, 'words.json'), had = readWhole<{ words?: TWord[] }>(file) ?? {}, main = project.sequences.find((s) => s.id === project.activeSequence)!;
	const others = (had.words ?? []).filter((w) => !w.media?.startsWith('media/film/')), tied = others.some((w) => !w.media) ? [...others.filter((w) => w.media), ...anchorWords(others.filter((w) => !w.media), project.sequences.find((s) => s.id !== main.id) ?? main, project.items)] : others;
	const said: TWord[] = film.voice.filter((v) => v.from === undefined).flatMap((v) => (files.voice[v.id]?.words ?? []).map((w) => ({ text: w.text, start: +(v.at + w.start).toFixed(3), end: +(v.at + w.end).toFixed(3), media: voicePath.get(v.id), src: [w.start, w.end] as [number, number] })));
	writeWhole(file, JSON.stringify({ ...had, words: [...tied, ...said] }));
	writeFileSync(path.join(work, 'film.json'), JSON.stringify(plan, null, 1));
	log(`${film.clips.length} scenes, ${clock(film.duration)}`);
	return report;
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
export { BEAT };
