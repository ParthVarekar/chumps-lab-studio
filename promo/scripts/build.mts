// Builds the film (promo/film.json) into its Studio project through the running editor's API.
//   node node_modules/tsx/dist/cli.mjs promo/scripts/build.mts [--fps 30]
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildFilm, clock } from '../../app/server/film.ts';
import type { FilmLibrary, MediaEntry } from '../../app/shared/film.ts';
import { api, PROJECTS, UI } from './lib.mts';

export const FILM = `${PROJECTS}/ai-edited-this`;
const DEMO = 'D:/ChumpsLabStudio/promo/demo', args = process.argv.slice(2), fps = Number(args.includes('--fps') ? args[args.indexOf('--fps') + 1] : 30);
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
type Rect = { x: number; y: number; w: number; h: number };
const pct = (r: Rect, pad = 0): Rect => ({ x: r.x / 100 - pad, y: r.y / 100 - pad, w: r.w / 100 + 2 * pad, h: r.h / 100 + 2 * pad });

// ---- what the plan can show
const regions = json(`${UI}/regions.json`) as Record<string, Record<string, Rect>>, media: Record<string, MediaEntry> = {};
const about: Record<string, string> = { 'zoom-2': 'Smart Zoom list', 'ai-4': 'Assistant preview', 'spy-2': 'Secret Inspector', 'text-2': 'Transcript', 'gfx-3': 'The element’s sliders', 'fx-drag': 'Drag a box', 'zoom-play': 'Smart Zoom playing', leak: 'A recording with a leak' };
for (const id of new Set([...Object.keys(regions), 'self-still', 'zoom-play', 'ai-type', 'ai-play', 'fx-drag', 'fx-play', 'color-play', 'cut-ripple', 'cut-roll', 'cut-slip', 'cut-slide', 'cut-razor'])) {
	const video = existsSync(`${UI}/${id}.mp4`), file = video ? `${UI}/${id}.mp4` : existsSync(`${UI}/${id}.png`) ? `${UI}/${id}.png` : `${UI}/${id}.jpg`;
	if (existsSync(file)) media[id] = { file, kind: video ? 'video' : 'image', about: about[id], aspect: 16 / 9, regions: { ...regions[id] } };
}
const borrow = (id: string, from: string) => { if (media[id]) media[id].regions = { ...regions[from], ...media[id].regions }; };
borrow('zoom-play', 'zoom-4'); borrow('ai-play', 'ai-5'); borrow('fx-play', 'fx-1'); borrow('color-play', 'color-1');
for (const t of ['ripple', 'roll', 'slip', 'slide', 'razor']) borrow(`cut-${t}`, 'cut-1');
const words = json(`${PROJECTS}/rocket-countdown/ocr.json`).elements as { text: string; from: number; to: number; rect: Rect }[], CODE_AT = 26.4;
media.code = { file: `${DEMO}/code.png`, kind: 'image', about: 'The tutorial’s code', aspect: 16 / 9, reads: words.filter((w) => w.from <= CODE_AT && CODE_AT < w.to && w.rect.w > 3).map((w) => ({ text: w.text, box: pct(w.rect) })) };
const leak = json(`${PROJECTS}/launch-site/ocr.json`).elements as typeof words, line = (t: string) => pct(leak.find((w) => w.text.includes(t))!.rect);
const key = line('API_KEY ='), mail = line('Author'), mailBox = { ...mail, x: mail.x + mail.w * 0.38, w: mail.w * 0.63 };
for (const id of ['leak', 'leak-fake', 'leak-blur']) media[id] = { file: `${DEMO}/${id}.png`, kind: 'image', about: about[id], aspect: 16 / 9, regions: { key, mail: mailBox, 'key-area': { x: key.x - 0.03, y: key.y - 0.12, w: key.w + 0.1, h: 0.3 } } };
media.narrator = { file: `${DEMO}/narration.wav`, kind: 'video', about: 'The tutorial’s own voice' };
media.launch = { file: `${DEMO}/launch.mp4`, kind: 'video', about: 'A rocket launch', aspect: 16 / 9 };
if (!media.self) media.self = { ...media['cut-1'], seconds: 18, regions: { ...regions['cut-1'], tracks: regions['cut-1'].lanes, track: regions['cut-1'].lanes } };
else media.self.seconds = json(`${UI}/self.json`).seconds;
const rocket = existsSync(`${UI}/rocket.json`) ? json(`${UI}/rocket.json`) : json('promo/script/rocket.json');
const library: FilmLibrary = { media, elements: { rocket: { spec: rocket.spec, params: rocket.params, about: 'A rocket drawn by the local model from one sentence' } } };

// ---- the project
if (!existsSync(`${FILM}/project.json`)) await api('/api/projects/new', { name: 'ai-edited-this', width: 1920, height: 1080, fps });
mkdirSync(`${FILM}/film/voice`, { recursive: true });
if (!existsSync(`${FILM}/film/voice/voice.json`) && existsSync('D:/ChumpsLabStudio/promo/film-work/voice')) cpSync('D:/ChumpsLabStudio/promo/film-work/voice', `${FILM}/film/voice`, { recursive: true }); // lines already recorded
const report = await buildFilm({
	plan: json('promo/film.json'), library, dir: FILM, fps, log: (s) => console.log(' ', s),
	studio: {
		open: async () => (await api('/api/v2/open', { dir: FILM, reload: true })).project,
		importMedia: async (paths) => { await api('/api/v2/import', { dir: FILM, paths }); },
		apply: async (ops, note) => (await api('/api/v2/ops', { dir: FILM, ops, note, author: 'ai' })).notes,
	},
});
for (const i of report.issues) console.log(`${i.level === 'error' ? '✗' : '!'} ${i.beat}: ${i.message}`);
console.log(`${clock(report.duration)} (${report.duration} s) · ${report.scenes} scenes · ${report.lines} lines · ${report.sounds} sounds`);
console.log(report.chapters.map((c) => `${c.at} ${c.name}`).join(' | '));
// Subtitles for the upload: the words as written, cut into short lines on the voice's own timing.
const lines = json(`${FILM}/film/voice/voice.json`).lines as Record<string, { words: { text: string; start: number; end: number }[] }>, srt: string[] = [], stamp = (s: number) => new Date(Math.max(0, s) * 1000).toISOString().slice(11, 23).replace('.', ',');
for (const v of report.film.voice) {
	let cue: { text: string; start: number; end: number }[] = [];
	const flush = () => { if (cue.length) srt.push(`${srt.length + 1}\n${stamp(v.at + cue[0].start)} --> ${stamp(v.at + cue[cue.length - 1].end + 0.12)}\n${cue.map((w) => w.text).join(' ')}\n`); cue = []; };
	for (const w of lines[v.id]?.words ?? []) { cue.push(w); const len = cue.map((x) => x.text).join(' ').length; if (len > 38 || (/[.?!]$/.test(w.text) && len > 12)) flush(); }
	flush();
}
writeFileSync(`${FILM}/film/captions.srt`, srt.join('\n'));
writeFileSync(`${FILM}/film/report.json`, JSON.stringify({ ...report, film: { ...report.film, clips: report.film.clips.map(({ props, ...c }) => (void props, c)) } }, null, 1));
writeFileSync(`${FILM}/film/library.json`, JSON.stringify(library, null, 1));
process.exitCode = report.issues.some((i) => i.level === "error") ? 1 : 0;
