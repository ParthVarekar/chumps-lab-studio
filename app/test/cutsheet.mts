// Every video cut between two different clips, on a QA project: `cutsheet.mts <_qa- project> <itemA> <itemB> [types…]` writes studio.json and times.txt (8 steps per cut).
import { readFileSync, writeFileSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';
import { TRANSITIONS } from '@cls/engine/src/seq/defs';
import { applySeqOps, type SeqOp } from '../shared/seqops';

const [dir, a, b, ...only] = process.argv.slice(2), file = `${dir}/studio.json`;
if (!/_qa-/.test(dir)) throw new Error('Only run this on a _qa- project.');
let p = JSON.parse(readFileSync(file, 'utf8')) as Project;
const run = (ops: unknown[]) => { const r = applySeqOps(p, ops as SeqOp[], 'user'); for (const n of r.notes) if (!n.ok) console.log('  refused:', n.message.slice(0, 160)); p = r.project; return r.notes; }, seq = () => p.sequences.find((s) => s.id === p.activeSequence)!;
run([{ op: 'delete', ids: [...seq().videoTracks, ...seq().audioTracks].flatMap((t) => t.clips.map((c) => c.id)), ripple: false }]);
const cuts = TRANSITIONS.filter((t) => t.kind === 'video' && (!only.length || only.includes(t.type))), len = 0.8, times: number[] = [];
cuts.forEach((t, i) => {
	run([{ op: 'add_clip', track: 'V1', at: i * 4, duration: 2, srcIn: 2, itemId: a, name: 'A' }, { op: 'add_clip', track: 'V1', at: i * 4 + 2, duration: 2, srcIn: 2, itemId: b, name: 'B' }]);
	const clip = seq().videoTracks.find((v) => v.id === 'V1')!.clips.find((c) => Math.abs(c.start - (i * 4 + 2)) < 0.02)!;
	run([{ op: 'set_transition', id: clip.id, side: 'in', type: t.type, duration: len, align: 'center' }]);
	for (let k = 0; k < 8; k++) times.push(+(i * 4 + 2 - len / 2 + (len * (k + 0.5)) / 8).toFixed(3));
});
writeFileSync(file, JSON.stringify(p)); writeFileSync(`${dir}/times.txt`, times.join(','));
console.log(cuts.map((t, i) => `${i + 1} ${t.name}`).join(' | '));
