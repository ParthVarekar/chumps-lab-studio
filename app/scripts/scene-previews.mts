// Makes the moving pictures on the Film Scenes tiles: every scene with a short sample, rendered by the real renderer.
//   node ../node_modules/tsx/dist/cli.mjs scripts/scene-previews.mts [only,these]     (from app/; uses projects/_qa-previews and the promo recordings)
import './lib/own-temp.mjs';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';
import { boxPlace, type Scene } from '../shared/film';
import { makeScene, refreshOps, SCENE_TILES, type AnyScene, type SceneSource } from '../shared/scenes';
import { ideaById, ideaProps } from '../shared/ideas';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { film } from './lib/previews.mjs';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-previews', DEMO = 'D:/ChumpsLabStudio/promo/demo', only = process.argv[2]?.split(',');
mkdirSync(`${DIR}/media`, { recursive: true });
const files: [string, string, number][] = [['code', 'countdown.mp4', 35.9], ['launch', 'launch.mp4', 0], ['one', 'step-one.mp4', 0], ['two', 'step-two.mp4', 0]];
const seconds = (f: string) => Number(/Duration: 00:(\d\d):(\d\d\.\d\d)/.exec(spawnSync('ffmpeg', ['-i', f], { encoding: 'utf8' }).stderr)!.slice(1).reduce((a, b) => String(Number(a) * 60 + Number(b)), '0'));
for (const f of files) { if (!existsSync(`${DIR}/media/${f[1]}`)) copyFileSync(`${DEMO}/${f[1]}`, `${DIR}/media/${f[1]}`); f[2] = seconds(`${DIR}/media/${f[1]}`); }
const blank = { version: 2, name: 'Previews', componentLibrary: 'cls-motion@0.3.0', items: files.map(([id, name, duration]) => ({ id, name, kind: 'video', path: `media/${name}`, duration, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, binId: null })), bins: [], sequences: [{ id: 'seq1', name: 'Previews', width: 1920, height: 1080, fps: 15, look: 'footage-first', loudness: -14, videoTracks: ['V1', 'V2', 'V3'].map((id) => ({ id, name: id, kind: 'video', clips: [], transitions: [] })), audioTracks: [{ id: 'A1', name: 'A1', kind: 'audio', clips: [], transitions: [] }], captionTracks: [], markers: [] }], activeSequence: 'seq1' };

const code = boxPlace({ x: 0.187, y: 0.241, w: 0.152, h: 0.076 }), S = (scene: AnyScene, ground: SceneSource['ground'] = 'mango', accent: SceneSource['accent'] = (ground === 'ink' || ground === 'paper' ? 'lime' : ground) as SceneSource['accent']): SceneSource => ({ scene, ground, accent });
const say = (text: string, size: number, extra: object = {}) => ({ type: 'statement', text, size, lines: Math.max(1, text.split('\n').length), ...extra }) as Scene, win = (extra: object, media = 'code', from = 14) => ({ type: 'window', media, from, ...extra }) as Scene;
const samples: Record<string, [SceneSource, number]> = {
	'sc-statement': [S(say('Words\nthat *land.*', 330)), 2.2], 'sc-over': [S(say('Over\nyour *video.*', 300, { over: true, align: 'center' }), 'ink', 'mango'), 2.2],
	'sc-slice': [S(say('Every *cut.*', 330, { effect: 'slice', effectOn: 1 }), 'iris'), 2.2], 'sc-through': [S(say('Zoom in.', 380, { effect: 'through', effectOn: 1 }), 'rose'), 2.1], 'sc-grow': [S(say('*Bigger.*', 300, { effect: 'grow', effectOn: 0.9, align: 'center' }), 'ember'), 2.2],
	'sc-icons': [S(say('Live\n*drawings*', 200, { tiles: ['bars', 'ring', 'clips', 'toggle', 'curve', 'wave'], lines: 3 }), 'mint'), 2.6],
	'sc-frame': [S(win({}, 'launch', 1), 'sky'), 2.6], 'sc-frame-title': [S(win({ text: 'Look at *this*' }, 'launch', 1), 'mint'), 2.6],
	'sc-go': [S(win({ enter: 'cut', look: [{ on: 0.5, at: code, fill: 0.7 }] })), 2.6], 'sc-mark': [S(win({ enter: 'cut', start: code, mark: [{ on: 0.4, at: code, label: 'This' }] }), 'iris'), 2.4], 'sc-dim': [S(win({ enter: 'cut', start: code, mark: [{ on: 0.4, at: code, dim: true }] }), 'ember'), 2.4],
	'sc-pointer': [S(win({ enter: 'cut', pointer: 'AI', start: code, click: [{ on: 1.2, at: code }] }), 'ink', 'lime'), 2.6], 'sc-quiz': [S({ type: 'quiz', media: 'code', from: 26, question: 'Spot *it?*', seconds: 2, clockOn: 0.4, answers: [{ at: code, label: 'There', on: 2.5 }] } as Scene, 'ember'), 3.8],
	'sc-stat': [S({ type: 'stat', value: '35', unit: 'billion', art: 'laptop' } as Scene, 'iris'), 2.4], 'sc-switches': [S({ type: 'switches', items: [{ label: 'No setup', on: 0.5, to: 'on' }, { label: 'No account', on: 1, to: 'on' }, { label: 'No waiting', on: 1.5, to: 'on' }] } as Scene, 'mint'), 2.6],
	'sc-rapid': [S({ type: 'rapid', items: [{ label: 'Cut', on: 0, media: 'one' }, { label: 'Color', on: 0.8, media: 'launch', from: 2 }, { label: 'Sound', on: 1.6, media: 'two' }] } as Scene, 'sky'), 2.6], 'sc-ask': [S({ type: 'ask', prompt: 'Add captions', typeOn: 0.1, edits: [{ label: 'Captions' }, { label: 'Styled' }] } as Scene, 'iris'), 2.8],
	'sc-terminal': [S({ type: 'terminal', title: 'terminal', lines: [{ cmd: 'npm start', result: 'ready', on: 0.3 }] } as Scene, 'ink', 'lime'), 2.2], 'sc-meter': [S({ type: 'meter', value: '−14', unit: 'LUFS', label: 'YouTube', on: 0.7 } as Scene, 'sky'), 2.4],
	'sc-vote': [S({ type: 'vote', media: 'launch', sample: 'We have liftoff!', ask: 'A, B or *C?*', options: [{ letter: 'A', name: 'Pop', style: 'pop', on: 0.3 }, { letter: 'B', name: 'Clean', style: 'line', on: 0.6 }, { letter: 'C', name: 'Karaoke', style: 'karaoke', on: 0.9 }] } as Scene, 'mint'), 2.8],
	'sc-roadmap': [S({ type: 'chapters', visit: [{ on: 0.9, chapter: 2 }] } as Scene, 'ink'), 2.6], 'sc-chapter': [S({ type: 'chapter', title: 'The big one' }, 'rose'), 2.6], 'sc-end': [S({ type: 'end', name: 'Your name', mark: 'YN', line: 'Link in the description', question: 'What is *next?*' } as Scene, 'ink'), 3.4],
};
let p = blank as unknown as Project, t = 0;
const run = (ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'); for (const n of r.notes) if (!n.ok) throw new Error(n.message); p = r.project; }, seq = () => p.sequences[0], at: [string, number, number][] = [];
const add = (track: string, start: number, source: SceneSource, duration: number) => { const m = makeScene(p, seq(), { start, duration }, source, []); if (m.issues.length) console.log(m.name, m.issues); run([{ op: 'add_clip', track, at: start, duration, name: m.name, component: { component: m.component, props: m.props, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } } as unknown as SeqOp]); };
// Three chapters stand far behind the samples, so the roadmap, the dive and the end card have something to show.
for (const [i, [title, c]] of ([['It zooms', 'mango'], ['It listens', 'iris']] as const).entries()) add('V2', 200 + i * 5, S({ type: 'chapter', title }, c), 3);
const names = Object.keys(samples).filter((k) => !only || only.includes(k));
for (const id of names) { const [source, d] = samples[id]; const start = id === 'sc-chapter' ? 210 : t; add('V3', start, source, d); at.push([id, start, d]); if (id !== 'sc-chapter') { run([{ op: 'place', itemId: 'launch', at: t, srcIn: 1, srcOut: 1 + d, video: 'V1', audio: null } as unknown as SeqOp]); t += Math.ceil(d * 15 + 2) / 15; } }
run(refreshOps(p, seq(), []));
// The progress strip is a hairline in a real video: here it is tall enough to see on a tile.
if (!only || only.includes('sc-progress')) {
	const len = 2.6, sections = (['mango', 'iris', 'rose'] as const).map((color, i) => ({ start: +(t + i * 0.86).toFixed(3), end: +(t + (i + 1) * 0.86).toFixed(3), color }));
	run([{ op: 'add_clip', track: 'V3', at: t, duration: len, name: 'Progress', component: { component: 'FilmProgress', props: { sections, hide: [], height: 92 }, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } } as unknown as SeqOp, { op: 'place', itemId: 'launch', at: t, srcIn: 1, srcOut: 1 + len, video: 'V1', audio: null } as unknown as SeqOp]);
	at.push(['sc-progress', t, len]);
}
// The recap: earlier moments with their pictures, cut quickly after each other.
if (!only || only.includes('sc-recap')) {
	const start = 300, len = 2.7, cuts = [0, 0.6, 1.15, 1.75, 2.25, len], from = [['launch', 2], ['code', 9], ['one', 0.6], ['code', 27], ['two', 0.5]] as const, box = { x: 34, y: 18, w: 32, h: 56.9, rotation: 0 };
	from.forEach(([item, src], i) => {
		run([{ op: 'add_clip', track: 'V1', at: start + cuts[i], duration: +(cuts[i + 1] - cuts[i]).toFixed(3), itemId: item, srcIn: src, name: `r${i}`, effects: [{ type: 'motion', params: { scale: { kf: [{ t: 0, v: 118, i: 'linear' }, { t: 0.6, v: 128, i: 'linear' }] } } }] } as unknown as SeqOp]);
		const idea = ['', 'repeat', '', 'rocket', ''][i];
		if (idea) run([{ op: 'add_clip', track: 'V3', at: start + cuts[i], duration: +(cuts[i + 1] - cuts[i]).toFixed(3), name: idea, component: { component: 'IdeaPicture', props: ideaProps(ideaById(idea)!, { draw: false }), box, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } } as unknown as SeqOp]);
	});
	at.push(['sc-recap', start, len]);
}
film(DIR, p, at.map(([id, start, len]) => ({ id, at: start, len, still: ['sc-slice', 'sc-through'].includes(id) ? 0.44 : 0.8 })));
process.exit(0);
