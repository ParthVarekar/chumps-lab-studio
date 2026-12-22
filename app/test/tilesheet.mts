// Every title, highlight and moment tile in a look, on a QA project: `tilesheet.mts <_qa- project> <look>` writes studio.json and times.txt for film-sheet.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { ADD_TILES, EFFECT_TILES, TRANSITION_TILES } from '../src/ui/tiles';
import * as Q from '../src/pro/quick';

const [dir, look = 'launch'] = process.argv.slice(2), file = `${dir}/studio.json`;
if (!/_qa-/.test(dir)) throw new Error('Only run this on a _qa- project.');
let p = JSON.parse(readFileSync(file, 'utf8')) as Project;
const run = (ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'); for (const n of r.notes) if (!n.ok) console.log('  refused:', n.message.slice(0, 160)); p = r.project; }, seq = () => p.sequences.find((s) => s.id === p.activeSequence)!;
run([{ op: 'delete', ids: [...seq().videoTracks, ...seq().audioTracks].flatMap((t) => t.clips.map((c) => c.id)), ripple: false } as SeqOp, { op: 'set_sequence', seq: seq().id, look } as SeqOp]);
const tiles = [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES].filter((t) => t.component), item = p.items.find((i) => i.kind === 'video' && (i.duration ?? 0) > 20)!;
for (let i = 0; i * item.duration! < tiles.length * 4; i++) run([{ op: 'place', itemId: item.id, at: i * item.duration!, video: 'V1', audio: 'A1' } as unknown as SeqOp]);
const names: string[] = [], times: string[] = [];
tiles.forEach((t, i) => {
	const at = i * 4 + 0.4, size = t.size ?? Q.defaultBoxFor(t.component!), region = { x: Math.max(4, 50 - size.w / 2), y: Math.max(8, 46 - size.h / 2), w: size.w, h: size.h };
	run(Q.tileOps(p, seq(), t, { time: at + (t.placement === 'moment' && t.anchor !== 'start' ? (t.len ?? 1) / 2 : 0), region, point: { x: 50, y: 46 }, vector: { x0: 62, y0: 62, x1: 40, y1: 34 } }));
	const len = t.len ?? Q.defaultLenFor(t.component!);
	names.push(t.label); times.push((at + Math.min(len * 0.55, 1.7)).toFixed(2));
});
writeFileSync(file, JSON.stringify(p)); writeFileSync(`${dir}/times.txt`, times.join(','));
console.log(names.map((n, i) => `${i + 1} ${n}`).join(' | '));
