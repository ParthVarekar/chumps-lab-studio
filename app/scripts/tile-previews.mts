// Makes the moving pictures on the cut, zoom, highlight, text, moment, mood, combo and caption tiles, in the launch look.
//   node ../node_modules/tsx/dist/cli.mjs scripts/tile-previews.mts [only,these | 1/2]     (from app/; uses projects/_qa-previews-tiles…)
import './lib/own-temp.mjs';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import { CUT_TILES, cutOps, cutsOf } from '../shared/cuts';
import { LIGHT_TILES } from '../shared/effect-tiles';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../src/ui/tiles';
import { COMBOS, compileComboOps } from '../src/pro/combos';
import * as Q from '../src/pro/quick';
import { film, type Shot } from './lib/previews.mjs';

const arg = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '', share = /^(\d)\/(\d)$/.exec(arg), only = arg && !share ? arg.split(',') : null;
const DIR = `D:/ChumpsLabStudio/projects/_qa-previews-tiles${share ? share[1] : ''}`, DEMO = 'D:/ChumpsLabStudio/promo/demo';
mkdirSync(`${DIR}/media`, { recursive: true });
for (const f of ['countdown.mp4', 'launch.mp4']) if (!existsSync(`${DIR}/media/${f}`)) copyFileSync(`${DEMO}/${f}`, `${DIR}/media/${f}`);
let p: Project = emptyProject('Tile previews', 1920, 1080, 15);
for (const [id, file, duration] of [['code', 'countdown.mp4', 35.9], ['launch', 'launch.mp4', 6]] as const) p.items.push({ id, name: file, kind: 'video', binId: null, path: `media/${file}`, duration, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
const seq = (): Sequence => p.sequences[0];
const run = (ops: SeqOp[] | string) => { if (typeof ops === 'string') throw new Error(ops); const r = applySeqOps(p, ops, 'user'), bad = r.notes.filter((n) => !n.ok); if (bad.length) throw new Error(bad.map((n) => n.message).join('; ')); p = r.project; };
run([{ op: 'set_sequence', look: 'launch' } as SeqOp]);

// ---- the footage under a tile
const GAP = 2 / 15, frames = (s: number) => Math.round(s * 15) / 15;
const put = (item: string, at: number, len: number, srcIn: number, effects?: unknown[]) => run([{ op: 'add_clip', track: 'V1', at, duration: len, srcIn, itemId: item, name: item, effects } as unknown as SeqOp]);
// Two lines of code, close enough to read on a tile: the marks go around them.
const LINES = { x: 0.187, y: 0.241, w: 0.152, h: 0.076 }, K = 2.7, REGION = { x: 50 - (LINES.w * K * 100) / 2 - 1, y: 50 - (LINES.h * K * 100) / 2 - 1, w: LINES.w * K * 100 + 2, h: LINES.h * K * 100 + 2 };
const under = {
	launch: (at: number, len: number) => put('launch', at, len, 1),
	code: (at: number, len: number) => put('code', at, len, 14),
	close: (at: number, len: number) => put('code', at, len, 14, [{ type: 'motion', params: { scale: K * 100, position: [960 + (0.5 - LINES.x - LINES.w / 2) * 1920 * K, 540 + (0.5 - LINES.y - LINES.h / 2) * 1080 * K] } }]),
	cut: (at: number, len: number) => { put('launch', at, frames(len / 2), 1); put('code', at + frames(len / 2), len - frames(len / 2), 14); },
};
type Make = { id: string; len: number; on: keyof typeof under; still?: number; ops: (at: number) => SeqOp[] | string };
const list: Make[] = [];

for (const t of CUT_TILES) list.push({ id: t.id, len: t.len + 0.8, on: 'cut', still: t.type === 'razor_slice' ? 0.43 : t.type === 'whip' ? 0.46 : t.type === 'cross_zoom' ? 0.42 : t.type === 'spin' ? 0.4 : t.type === 'defocus' || t.type === 'mosaic' ? 0.43 : 0.5, ops: (at) => cutOps(p, seq(), t, cutsOf(p, seq()).find((c) => Math.abs(c.at - at - (t.len + 0.8) / 2) < 0.1)!) });
for (const t of LIGHT_TILES) list.push({ id: t.id, len: t.type === 'light_sweep' ? 1.4 : 2, on: 'launch', still: t.type === 'light_sweep' ? 0.3 : 0.5, ops: (at) => t.onTitles
	? [{ op: 'add_clip', track: 'V2', at, duration: 2, name: 'Title', graphic: { layers: [{ id: 'o1', type: 'text', name: 'Words', text: 'Boom!', x: 960, y: 540, width: 1700, style: { font: 'Archivo Black', size: 430, weight: 900, color: '#121316', align: 'center' } }] }, effects: [{ type: t.type, params: { width: 26, color: '#FFB224' } }] } as unknown as SeqOp]
	: [{ op: 'add_effect', ids: [seq().videoTracks[0].clips.find((c) => Math.abs(c.start - at) < 0.01)!.id], type: t.type, params: { ...t.params, ...({ rgb_split: { amount: 16 }, halftone: { size: 22 }, mosaic: { size: 56 }, handheld: { amount: 130, speed: 220 }, heat_haze: { amount: 26, scale: 130 }, lens_distortion: { amount: 70 }, tilt_shift: { blur: 34, focus: 74, width: 22 }, vhs: { amount: 100 }, old_screen: { lines: 80, curve: 60 }, old_film: { dirt: 100 } } as Record<string, object>)[t.type] } }] });
const words: Record<string, [Record<string, unknown>, { w: number; h: number }?, { x: number; y: number }?]> = {
	title: [{ text: 'Your *title*' }, { w: 90, h: 34 }], 'big-word': [{ text: 'Boom.' }, { w: 90, h: 44 }], header: [{ text: 'Step one', align: 'center' }, { w: 70, h: 20 }], 'lower-third': [{ title: 'Ada Lovelace', subtitle: 'Programmer' }, { w: 84, h: 34 }, { x: 46, y: 74 }],
	'step-badge': [{ n: 1 }, { w: 26, h: 46 }], chip: [{ color: '#3BD9A8', label: 'mint' }, { w: 28, h: 50 }], code: [{}, { w: 74, h: 66 }], terminal: [{ command: 'npm start', output: ['ready'] }, { w: 84, h: 52 }], 'slide-title': [{ text: 'New section' }, { w: 84, h: 32 }],
	'tilted-label': [{ text: 'Operators', angle: -12 }, { w: 90, h: 50 }], 'typewriter-title': [{}, { w: 92, h: 30 }], stamp: [{}, { w: 80, h: 46 }], 'strike-replace': [{ oldText: 'Slow way', newText: 'Fast way' }, { w: 84, h: 56 }], 'counter-roll': [{ label: 'faster' }, { w: 60, h: 56 }],
	'toast-card': [{}, { w: 84, h: 34 }], 'diagram-flow': [{ fromLabel: 'You', arrowLabel: 'asks', toLabel: 'AI' }, { w: 90, h: 50 }], 'doc-highlight': [{}, { w: 84, h: 66 }], 'progress-bar': [{ label: 'Installing' }, { w: 84, h: 36 }],
};
const tile = (t: Tile, on: Make['on'], len: number, still?: number) => {
	const [props, size, point] = words[t.id] ?? [{}], big = { ...t, len: t.len && Math.min(t.len, len - 0.25), size: size ?? t.size, props: { ...t.props, ...props } } as Tile, at0 = t.placement === 'moment' && t.anchor !== 'start' ? len / 2 : 0.2;
	const box = size ? { x: 50 - size.w / 2, y: 50 - size.h / 2, ...size } : t.id === 'hl-underline' ? { ...REGION, y: REGION.y + REGION.h - 2, h: 5 } : t.id === 'cursor-glide' ? { x: 26, y: 24, w: 52, h: 60 } : t.id === 'bracket-callout' ? { ...REGION, y: REGION.y - 20, h: 40 } : REGION;
	list.push({ id: t.id, len, on, still, ops: (at) => Q.tileOps(p, seq(), big, { time: at + at0, point: point ?? { x: 50, y: 50 }, region: box, vector: { x0: 84, y0: 86, x1: 63, y1: 60 } }) });
};
for (const t of ADD_TILES) tile(t, 'launch', Math.min(2.6, Math.max(1.5, (t.len ?? 2) + 0.3)), t.id === 'chapter-card' || t.id === 'big-word' ? 0.55 : 0.72);
for (const t of EFFECT_TILES) tile(t, 'close', t.id === 'ripple' ? 1.2 : 2.2, t.id === 'ripple' ? 0.42 : t.id === 'cursor-glide' ? 0.44 : 0.72);
for (const t of TRANSITION_TILES) tile(t, t.placement === 'moment' && (t.len ?? 9) < 1.2 && !t.special ? 'cut' : 'launch', t.id === 'before-after' ? 2.4 : 1.8, t.id === 'whip' ? 0.5 : (t.len ?? 9) < 1.2 ? 0.42 : 0.6);

const ZOOMED = { x: LINES.x * 100 - 2, y: LINES.y * 100 - 5, w: LINES.w * 100 + 4, h: LINES.h * 100 + 10 };
list.push({ id: 'zoom', len: 2.4, on: 'code', still: 0.6, ops: (at) => Q.zoomOps(p, seq(), at + 0.25, 1.9, ZOOMED) });
list.push({ id: 'focus-spot', len: 2.4, on: 'code', still: 0.6, ops: (at) => Q.focusOps(p, seq(), 'spotlight', at + 0.2, ZOOMED) });
list.push({ id: 'focus-hl', len: 2.4, on: 'code', still: 0.6, ops: (at) => Q.focusOps(p, seq(), 'hl-box', at + 0.2, ZOOMED) });
list.push({ id: 'label', len: 2, on: 'close', still: 0.6, ops: (at) => Q.labelOps(p, seq(), at + 0.2, REGION, 'The loop') });
for (const m of Q.MOODS) list.push({ id: `mood-${m}`, len: 1.6, on: 'launch', still: 0.5, ops: (at) => Q.moodOps(p, seq(), m, at + 0.2, 1.2) });
// The punchline combo needs a meme of your own, so it keeps its icon.
for (const c of COMBOS.filter((x) => x.id !== 'meme-punchline')) list.push({ id: c.id, len: 2.6, on: c.id === 'type-then-push' || c.id === 'before-after-wipe' ? 'launch' : c.steps.some((s) => s.kind === 'zoom') ? 'code' : c.placement === 'moment' ? 'cut' : 'launch', still: c.placement === 'moment' ? 0.5 : 0.62, ops: (at) => compileComboOps(p, seq(), c, { time: at + (c.placement === 'moment' && c.anchor !== 'start' ? 1.3 : 0.2), region: c.id === 'type-then-push' ? { x: 31, y: 14, w: 26, h: 40 } : c.steps.some((s) => s.kind === 'zoom') ? ZOOMED : { x: 12, y: 22, w: 76, h: 56 }, point: { x: 50, y: 50 } }, () => null).ops });
const said = ['We', 'have', 'liftoff', 'now!'].map((text, i) => ({ text, start: 0.25 + i * 0.42, end: 0.62 + i * 0.42 }));
for (const c of CAPTION_STYLES) list.push({ id: `cap-${c.id}`, len: 2.2, on: 'launch', still: 0.5, ops: (at) => [{ op: 'add_clip', track: 'V3', at, duration: 2.2, name: 'Captions', component: Q.componentContent('Captions', { ...c.props, size: c.id === 'word' ? 0.3 : c.id === 'pop' ? 0.13 : 0.1, words: said.map((w) => ({ ...w, start: +(w.start + at).toFixed(3), end: +(w.end + at).toFixed(3) })) }, c.box ?? { x: 3, y: 58, w: 94, h: 38 }, 'screen') } as unknown as SeqOp] });

// ---- one after the other on one timeline
const wanted = list.filter((m) => !only || only.includes(m.id)), mine = share ? wanted.filter((_, i) => i % Number(share[2]) === Number(share[1]) - 1) : wanted, shots: Shot[] = [];
let t = 0;
for (const m of mine) {
	const len = frames(m.len);
	try { under[m.on](t, len); run(m.ops(t)); } catch (e) { console.log(`${m.id}: ${(e as Error).message.slice(0, 200)}`); }
	shots.push({ id: m.id, at: t, len, still: m.still }); t = frames(t + len + GAP);
}
console.log(`${shots.length} tiles, ${t.toFixed(0)} s`);
if (!process.argv.includes('--dry')) film(DIR, p, shots);
else { writeFileSync(`${DIR}/studio.json`, JSON.stringify(p)); writeFileSync(`${DIR}/times.txt`, shots.map((s) => (s.at + s.len * (s.still ?? 0.8)).toFixed(3)).join(',')); console.log(shots.map((s, i) => `${i + 1} ${s.id}`).join(' | ')); }
process.exit(0);
