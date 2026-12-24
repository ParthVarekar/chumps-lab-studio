// Every tile, film scene and cut in every shape and look, as contact sheets (docs/effects/tile-sweep.md).
//   node ../node_modules/tsx/dist/cli.mjs test/sweep.mts [tiles|scenes|cuts] [tall|square|wide] [look] [only,these,ids]     (from app/; any argument may be left out with -)
// Uses its own project, _qa-sweep, and the promo recordings. Sheets go to D:\ChumpsLabStudio\cache\sweep.
import { execFile, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { TRANSITIONS } from '@cls/engine/src/seq/defs';
import type { Project } from '@cls/engine/src/seq/schema';
import { boxPlace } from '../shared/film';
import { ideaById, ideaProps } from '../shared/ideas';
import { placeScene, SCENE_TILES, type SaidWord } from '../shared/scenes';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { placeWords } from '../shared/transcript';
import { ADD_TILES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../src/ui/tiles';
import * as Q from '../src/pro/quick';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-sweep', OUT = process.env.SWEEP_OUT ?? 'D:/ChumpsLabStudio/cache/sweep', DEMO = 'D:/ChumpsLabStudio/promo/demo', arg = (i: number) => { const v = process.argv[2 + i]; return v && v !== '-' ? v.split(',') : undefined; };
const SHAPES = { tall: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] } as const, LOOKS = ['launch', 'footage-first', 'terminal-noir'] as const, groups = arg(0) ?? ['tiles', 'scenes', 'cuts'], shapes = (arg(1) ?? Object.keys(SHAPES)) as (keyof typeof SHAPES)[], looks = arg(2) ?? [...LOOKS], only = arg(3);
mkdirSync(`${DIR}/media/icons`, { recursive: true }); mkdirSync(OUT, { recursive: true });
for (const f of ['countdown.mp4', 'step-one.mp4', 'step-two.mp4']) if (!existsSync(`${DIR}/media/${f}`)) copyFileSync(`${DEMO}/${f}`, `${DIR}/media/${f}`);
// The same recording as a light theme: graphics have to work on both.
if (!existsSync(`${DIR}/media/light.mp4`)) spawnSync('ffmpeg', ['-v', 'error', '-i', `${DEMO}/countdown.mp4`, '-an', '-vf', 'negate,hue=h=180', '-c:v', 'libx264', '-crf', '20', `${DIR}/media/light.mp4`]);
if (!existsSync(`${DIR}/words.json`)) copyFileSync('D:/ChumpsLabStudio/projects/_qa-scenes/words.json', `${DIR}/words.json`);

const base = emptyProject('Sweep', 1920, 1080, 30) as Project, video = (id: string, name: string, duration: number) => ({ id, name, kind: 'video', path: `media/${name}`, duration, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true, binId: null });
base.items = [video('dark', 'countdown.mp4', 35.9), video('light', 'light.mp4', 35.9), video('one', 'step-one.mp4', 6.9), video('two', 'step-two.mp4', 6.9)] as never;
const jobs: { name: string; seq: string; times: number[]; cols: number; scale: number }[] = [], sequences: Project['sequences'] = [];
let items = base.items;
const raw = JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')).words ?? [];

for (const group of groups) for (const shape of shapes) for (const look of group === 'tiles' ? looks : ['launch']) {
	const [W, H] = SHAPES[shape]; let p = { ...structuredClone(base), items: structuredClone(items) } as Project;
	const s0 = p.sequences[0]; Object.assign(s0, { id: `${group}-${shape}-${look}`, name: `${group} ${shape} ${look}`, width: W, height: H }); p.activeSequence = s0.id;
	const run = (ops: unknown[]) => { const r = applySeqOps(p, ops as SeqOp[], 'user'); for (const n of r.notes) if (!n.ok) console.log('  refused:', n.message.slice(0, 160)); p = r.project; }, seq = () => p.sequences[0];
	run([{ op: 'set_sequence', seq: s0.id, look }]);
	while (seq().videoTracks.length < 5) run([{ op: 'add_track', kind: 'video' }]);
	// A screen recording in a tall or square frame is scaled up until it fills it, with the code in the middle.
	const k = Math.max(1, (H / W) * (16 / 9)) * 100, place = (at: number, len: number, itemId: string, srcIn: number) => run([{ op: 'add_clip', track: 'V1', at, duration: len, itemId, srcIn, name: itemId, ...(shape === 'wide' ? {} : { effects: [{ type: 'motion', params: { anchor: [W * 0.33, H / 2], position: [W / 2, H / 2], scale: k } }] }) }]);
	const times: number[] = [], names: string[] = [];
	if (group === 'tiles') {
		const extra: Tile[] = [
			{ id: 'idea', label: 'Idea picture', hint: '', placement: 'point', component: 'IdeaPicture', props: ideaProps(ideaById('rocket')!, look === 'launch' ? {} : { card: 'none' }), len: 2.2, size: Q.defaultBoxFor('IdeaPicture') },
			{ id: 'cap-pop', label: 'Captions pop', hint: '', placement: 'point', component: 'cap', props: { style: 'pop' }, len: 3 }, { id: 'cap-line', label: 'Captions line', hint: '', placement: 'point', component: 'cap', props: { style: 'line' }, len: 3 }, { id: 'cap-word', label: 'Captions word', hint: '', placement: 'point', component: 'cap', props: { style: 'word' }, len: 3 },
		];
		const tiles = [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES, ...extra].filter((t) => t.component && (!only || only.includes(t.id)));
		tiles.forEach((t, i) => {
			const at = i * 4 + 0.4; place(i * 4, 4, i % 2 ? 'light' : 'dark', 14 + (i % 5));
			if (t.component === 'cap') { const said = 'Look at how this works today'.split(' ').map((text, j) => ({ text, start: at + j * 0.3, end: at + j * 0.3 + 0.28 })); run(Q.captionWordsOps(p, seq(), said, Q.CAPTION_STYLES.find((c) => c.id === t.props!.style)!.props)); times.push(at + 0.8); names.push(t.label); return; }
			const size = Q.sizeIn(seq(), t.size ?? Q.defaultBoxFor(t.component!)), region = { x: Math.max(4, 50 - size.w / 2), y: Math.max(8, 46 - size.h / 2), w: size.w, h: size.h };
			run(Q.tileOps(p, seq(), t, { time: at + (t.placement === 'moment' && t.anchor !== 'start' ? (t.len ?? 1) / 2 : 0), region, point: { x: 50, y: 46 }, vector: { x0: 62, y0: 62, x1: 40, y1: 34 } }));
			names.push(t.label); times.push(+(at + Math.min((t.len ?? Q.defaultLenFor(t.component!)) * 0.55, 1.7)).toFixed(2));
		});
	} else if (group === 'scenes') {
		const tiles = SCENE_TILES.filter((t) => !t.montage && t.id !== 'sc-progress' && (!only || only.includes(t.id)));
		for (let i = 0; i * 35.9 < tiles.length * 8; i++) place(i * 35.9, 35.9, 'dark', 0);
		const said = placeWords(raw, seq(), p.items) as SaidWord[]; let t = 3.6;
		for (const tile of tiles) {
			const r = placeScene(p, seq(), tile, { time: t, words: said, place: tile.draw ? boxPlace({ x: 0.17, y: 0.2, w: 0.14, h: 0.06 }) : undefined, trackFor: () => ({ ops: [], track: 'V3' }) });
			if (r.error) { console.log(`  ${tile.id}: ${r.error}`); continue; }
			run(r.ops); const c = seq().videoTracks.flatMap((x) => x.clips).find((x) => x.id === r.id); if (!c) continue;
			for (const f of tile.id === 'sc-quiz' ? [0.25, 0.8] : tile.id === 'sc-through' || tile.id === 'sc-slice' ? [0.35, 0.74] : [0.72]) { names.push(tile.label); times.push(+(c.start + c.duration * f).toFixed(2)); } t = c.start + c.duration + 1.2;
		}
	} else {
		const cuts = TRANSITIONS.filter((x) => x.kind === 'video' && (!only || only.includes(x.type))), len = 0.8;
		cuts.forEach((c, i) => {
			place(i * 4, 2, 'one', 2); place(i * 4 + 2, 2, 'light', 14); const clip = seq().videoTracks[0].clips.find((x) => Math.abs(x.start - (i * 4 + 2)) < 0.02)!;
			run([{ op: 'set_transition', id: clip.id, side: 'in', type: c.type, duration: len, align: 'center' }]); names.push(c.name); for (const f of [0.3, 0.6]) times.push(+(i * 4 + 2 - len / 2 + len * f).toFixed(3));
		});
	}
	items = p.items; sequences.push(seq());
	const cols = shape === 'tall' ? 9 : shape === 'square' ? 8 : 5, rows = shape === 'tall' ? 2 : shape === 'square' ? 3 : 4, per = group === 'cuts' && cols % 2 ? cols - 1 : cols;
	for (let i = 0; i < times.length; i += per * rows) jobs.push({ name: `${group}-${shape}-${look}-${i / (per * rows) + 1}`, seq: s0.id, times: times.slice(i, i + per * rows), cols: per, scale: shape === 'tall' ? 0.26 : shape === 'square' ? 0.3 : 0.26 });
	console.log(`${group} ${shape} ${look}: ${names.map((n, i) => `${i + 1} ${n}`).join(' | ')}`);
}
const project = { ...base, items, sequences, activeSequence: sequences[0].id };
writeFileSync(`${DIR}/studio.json`, JSON.stringify(project));
if (process.env.SWEEP_PROJECT_ONLY) { console.log(`${sequences.length} sequences written, nothing drawn`); process.exit(0); } // (for test/fast-same.mts)
const go = promisify(execFile), t0 = Date.now(); let next = 1;
const draw = async (j: (typeof jobs)[number]) => { await go(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/film-sheet.ts', DIR, '--seq', j.seq, '--at', j.times.join(','), '--cols', String(j.cols), '--scale', String(j.scale), '--jobs', '2', '--out', `${OUT}/${j.name}.jpg`], { cwd: '../engine', maxBuffer: 1 << 24 }).catch((e: { stderr?: string; message: string }) => { console.log(`${j.name} failed: ${(e.stderr || e.message).trim().split('\n').slice(-14).join('\n').slice(0, 1800)}`); process.exit(1); }); };
// The first one alone: it may have to build the bundle.
if (jobs[0]) await draw(jobs[0]);
await Promise.all([0, 1].map(async () => { for (let i = next++; i < jobs.length; i = next++) await draw(jobs[i]); }));
console.log(`${jobs.length} sheets in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${jobs.map((j) => j.name).join(', ')}`);
process.exit(0);
