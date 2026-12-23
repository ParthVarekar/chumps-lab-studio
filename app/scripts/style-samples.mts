// Every style on the same recording: an Auto Edit per preset, what is in it, and a row of frames of each.
//   node ../node_modules/tsx/dist/cli.mjs scripts/style-samples.mts [id,id…|-] [out folder]     (from app/; reads projects/_qa-auto2, writes projects/_qa-styles)
// The measurements go to <out>/styles.json; test/styles.test.mts compares them (every style has to differ from its nearest neighbour).
import './lib/own-temp.mjs';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import { footageActivity } from '../server/activity';
import { activeOf } from '../server/auto-build';
import { AutoOptions, makeEdit } from '../server/auto-jobs';
import type { Activity } from '../shared/pacing';
import { STYLE_CATALOGUE } from '../shared/style';

const FROM = 'D:/ChumpsLabStudio/projects/_qa-auto2', DIR = 'D:/ChumpsLabStudio/projects/_qa-styles', OUT = process.argv[3] ?? 'D:/ChumpsLabStudio/cache/styles';
const ids = process.argv[2] && process.argv[2] !== '-' ? process.argv[2].split(',') : Object.keys(STYLE_CATALOGUE.presets);
if (!existsSync(DIR)) cpSync(FROM, DIR, { recursive: true, filter: (f) => !/history|renders|cache/.test(f) });
mkdirSync(OUT, { recursive: true });
const p = JSON.parse(readFileSync(`${FROM}/studio.raw.json`, 'utf8')) as Project, all: Project = { ...structuredClone(p), sequences: [], style: undefined } as Project;
const raw = structuredClone(activeOf(p)), words = JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')).words, activity = new Map<string, Activity>();
for (const i of p.items) if (i.kind === 'video' && i.path && !/film\//.test(i.path)) activity.set(i.path.replace(/\\/g, '/'), await footageActivity(DIR, i.path.replace(/\\/g, '/')).catch(() => ({ step: 0.25, moved: [] })));
const sounds: Record<string, { itemId: string; duration: number }[]> = {};
for (const i of p.items) { const m = /media\/film\/fx-([a-z]+)[-\d]/.exec(i.path ?? ''); if (m) (sounds[m[1]] ??= []).push({ itemId: i.id, duration: i.duration! }); }
interface Sample { id: string; seq: string; tall: boolean; perMin: number; seconds: number; devices: Record<string, number>; captions: string; cuts: number; times: number[]; look: string; zoomFrames: number; shots: { device: string; at: number; end: number }[] }
const samples: Sample[] = [];
for (const id of ids) {
	const style = STYLE_CATALOGUE.presets[id]!, tall = style.family === 'short', seq = { ...structuredClone(raw), id: `s-${id}`, name: id, ...(tall ? { width: 1080, height: 1920 } : {}) } as Sequence;
	for (const t of [...seq.videoTracks, ...seq.audioTracks]) for (const c of t.clips) c.id = `${id}-${c.id}`;
	seq.captionTracks = [];
	const made = await makeEdit({ dir: DIR, project: { ...structuredClone(p), style: undefined, sequences: [seq], activeSequence: seq.id } as Project, words, activity, options: AutoOptions.parse({ dir: DIR, style: id, model: 'off' }), sounds });
	// Each edit is made on its own copy (forty in one project would slow each other down) and then moved over: what it added gets the style's name in its id.
	const own = new Set([...made.project.items.filter((i) => !p.items.some((x) => x.id === i.id)).map((i) => i.id), ...made.project.sequences.filter((s) => s.id !== seq.id).map((s) => s.id)]);
	const moved = JSON.parse(JSON.stringify(made.project), (k, v) => (typeof v === 'string' && ['id', 'itemId', 'sequenceId'].includes(k) && own.has(v) ? `${id}~${v}` : v)) as Project, mine = moved.sequences.find((s) => s.id === seq.id)!;
	all.items.push(...moved.items.filter((i) => i.id.startsWith(`${id}~`))); all.sequences.push(...moved.sequences); all.activeSequence = mine.id;
	const shots = made.report.shots, seen = new Set<string>(), first = shots.filter((s) => s.device !== 'recap' && !seen.has(s.device) && seen.add(s.device)), more = shots.filter((s) => !first.includes(s) && s.device !== 'recap');
	const chosen = [...first, ...more].slice(0, 8).sort((a, b) => a.at - b.at), devices: Record<string, number> = {};
	for (const s of shots) devices[s.device] = (devices[s.device] ?? 0) + 1;
	samples.push({ id, seq: seq.id, tall, perMin: made.report.after.perMin, seconds: made.report.after.seconds, devices, captions: made.style.text.captions.mode, cuts: made.report.cuts, look: mine.look, zoomFrames: made.style.camera.zoom.inFrames, times: chosen.map((s) => +(s.at + (s.device === 'statement' ? (s.end - s.at) * 0.86 : Math.min((s.end - s.at) * 0.62, 1.7))).toFixed(2)), shots: shots.map(({ device, at, end }) => ({ device, at, end })) });
	console.log(`${id.padEnd(26)} ${String(made.report.after.perMin).padStart(5)}/min ${made.report.after.seconds} s  cuts ${made.report.cuts}  ${Object.entries(devices).map(([d, n]) => `${d} ${n}`).join(', ')}${made.report.skipped.length ? `  SKIPPED ${made.report.skipped[0].reason.slice(0, 80)}` : ''}`);
}
writeFileSync(`${DIR}/studio.json`, JSON.stringify(all)); writeFileSync(`${OUT}/styles.json`, JSON.stringify(samples, null, 1));
if (process.argv[4] === 'no-pictures') process.exit(0);
const go = promisify(execFile), engine = path.resolve('../engine'), draw = async (s: Sample) => { await go(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/film-sheet.ts', DIR, '--seq', s.seq, '--at', s.times.join(','), '--cols', String(s.times.length), '--scale', s.tall ? '0.12' : '0.17', '--jobs', '2', '--out', `${OUT}/${s.id}.jpg`], { cwd: engine, maxBuffer: 1 << 24 }).catch((e: Error) => console.log(`${s.id}: ${e.message.slice(0, 300)}`)); };
let next = 1; await draw(samples[0]); await Promise.all([0, 1].map(async () => { for (let i = next++; i < samples.length; i = next++) await draw(samples[i]); }));
process.exit(0);
