// One row per look: the scenes and graphics that carry it, over the same recording. For judging and comparing looks.
//   node ../node_modules/tsx/dist/cli.mjs test/looksheet.mts [look,look…] [out.jpg]     (from app/; uses projects/_qa-sweep and its media)
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { LOOKS } from '@cls/engine/src/look/index';
import { ideaById, ideaProps } from '../shared/ideas';
import { makeScene, type SceneSource } from '../shared/scenes';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import * as Q from '../src/pro/quick';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-looks', names = process.argv[2] && process.argv[2] !== '-' ? process.argv[2].split(',') : Object.keys(LOOKS).filter((n) => LOOKS[n].film), out = process.argv[3] ?? 'D:/ChumpsLabStudio/cache/looks/looks.jpg';
if (!existsSync(`${DIR}/media`)) execFileSync(process.execPath, ['-e', `const f=require('fs');f.mkdirSync('${DIR}/media',{recursive:true});f.mkdirSync('D:/ChumpsLabStudio/cache/looks',{recursive:true});for(const n of ['countdown.mp4','light.mp4'])f.copyFileSync('D:/ChumpsLabStudio/projects/_qa-sweep/media/'+n,'${DIR}/media/'+n)`]);
let p = emptyProject('Looks', 1920, 1080, 30) as Project;
p.items = [['dark', 'countdown.mp4'], ['light', 'light.mp4']].map(([id, name]) => ({ id, name, kind: 'video', path: `media/${name}`, duration: 35.9, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true, binId: null })) as never;
const run = (ops: unknown[]) => { const r = applySeqOps(p, ops as SeqOp[], 'user'); for (const n of r.notes) if (!n.ok) throw new Error(n.message); p = r.project; }, seq = () => p.sequences[0], times: number[] = [];
const said = (text: string, at: number, step = 0.24) => text.split(' ').map((w, i) => ({ text: w, start: at + i * step, end: at + i * step + step * 0.9 }));
let t = 0;
for (const look of names) {
	const g = LOOKS[look].film?.ground ?? 'colour', on = (c: 'mango' | 'iris' | 'rose') => ({ ground: g === 'colour' ? c : g, accent: c }) as Pick<SceneSource, 'ground' | 'accent'>;
	const put = (content: Record<string, unknown>, len = 2.4, at = 1.7) => { run([{ op: 'add_clip', track: 'V1', at: t, duration: 3, itemId: 'dark', srcIn: 16, name: 'r' }, { op: 'add_clip', track: 'V2', at: t, duration: len, name: look, component: { ...content, look } }]); times.push(+(t + at).toFixed(2)); t += 3; };
	const scene = (s: SceneSource['scene'], c: 'mango' | 'iris' | 'rose') => { const m = makeScene(p, seq(), { start: t, duration: 2.4 }, { scene: s, ...on(c) }, []); put({ component: m.component, props: m.props, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } }); };
	scene({ type: 'statement', text: 'Loops, the reason\nyour computer *never gets bored*', size: 210, lines: 2 } as never, 'mango');
	scene({ type: 'switches', items: [{ label: 'No setup', on: 0.3, to: 'on' }, { label: 'Works offline', on: 0.6, to: 'on' }, { label: 'Free for students', on: 2.2, to: 'on' }] } as never, 'iris');
	scene({ type: 'stat', value: '1,204', unit: 'lines of code', art: 'none' } as never, 'rose');
	scene({ type: 'chapter', title: 'How a loop ends' } as never, 'mango');
	scene({ type: 'window', media: 'dark', from: 16, enter: 'cut', look: [{ on: 0.2, at: 'box:0.17,0.24,0.17,0.06', fill: 0.42 }], mark: [{ on: 0.5, at: 'box:0.182,0.27,0.16,0.045', label: 'the condition', side: 'right' }] } as never, 'iris');
	put(Q.componentContent('Title', { text: 'Every *single* time', uppercase: false }, Q.defaultBoxFor('Title'), 'screen'), 2.2);
	put(Q.componentContent('IdeaPicture', ideaProps(ideaById('rocket')!, {}), Q.defaultBoxFor('IdeaPicture'), 'screen'));
	put(Q.componentContent('Captions', { ...Q.CAPTION_STYLES[0].props, words: said('It runs until zero', t + 0.2) }, { x: 5, y: 66, w: 90, h: 26 }, 'screen'), 2.4, 1);
}
writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
execFileSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/film-sheet.ts', DIR, '--at', times.join(','), '--cols', '8', '--scale', '0.17', '--jobs', '3', '--out', out], { cwd: '../engine', stdio: ['ignore', 'inherit', 'inherit'] });
console.log(names.map((n, i) => `${i + 1} ${n}`).join(' | '));
process.exit(0);
