// Puts every film scene on a QA project with the code the Effects panel uses, then draws a contact sheet of each.
//   node ../node_modules/tsx/dist/cli.mjs test/scenesheet.mts <project dir> [only,these,ids]      (from app/; the project's timeline is replaced)
import { readFileSync, writeFileSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';
import { boxPlace } from '../shared/film';
import { placeScene, SCENE_TILES, type SaidWord } from '../shared/scenes';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { placeWords } from '../shared/transcript';

const [dir, only] = process.argv.slice(2), file = `${dir}/studio.json`;
if (!/_qa-/.test(dir)) throw new Error('Only run this on a _qa- project: it replaces the timeline.');
let p = JSON.parse(readFileSync(file, 'utf8')) as Project;
const run = (ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'); for (const n of r.notes) if (!n.ok) console.log('  refused:', n.message.slice(0, 200)); p = r.project; }, seq = () => p.sequences.find((s) => s.id === p.activeSequence)!;
const item = p.items.find((i) => i.kind === 'video' && i.duration && i.duration > 20)!;
run([{ op: 'delete', ids: [...seq().videoTracks, ...seq().audioTracks].flatMap((t) => t.clips.map((c) => c.id)), ripple: false } as SeqOp]);
while (seq().videoTracks.length < 4) run([{ op: 'add_track', kind: 'video' } as SeqOp]);
const tiles = SCENE_TILES.filter((t) => !only || only.split(',').includes(t.id)), D = item.duration!, times: string[] = [];
for (let i = 0; i * D < tiles.length * 8; i++) run([{ op: 'place', itemId: item.id, at: i * D, video: 'V1', audio: 'A1' } as unknown as SeqOp]);
const raw = JSON.parse(readFileSync(`${dir}/words.json`, 'utf8')), spoken = placeWords(raw.words ?? raw, seq(), p.items) as SaidWord[];
let t = 3.6;
for (const tile of tiles) {
	const r = placeScene(p, seq(), tile, { time: t, words: spoken, place: tile.draw ? boxPlace({ x: 0.17, y: 0.2, w: 0.14, h: 0.06 }) : undefined, trackFor: () => ({ ops: [], track: tile.id === 'sc-progress' ? 'V4' : 'V3' }) });
	if (r.error) { console.log(`${tile.id}: ${r.error}`); continue; }
	run(r.ops);
	const c = seq().videoTracks.flatMap((x) => x.clips).find((x) => x.id === r.id);
	if (!c) { console.log(`${tile.id}: not placed`); continue; }
	console.log(`${tile.id.padEnd(15)} ${c.start.toFixed(2)} + ${c.duration.toFixed(2)}  "${(c.name ?? '').slice(0, 44)}" ${r.sounds.length} sounds${r.issues.length ? `  ! ${r.issues[0].slice(0, 110)}` : ''}`);
	if (tile.id !== 'sc-progress') { times.push(...[0.06, 0.3, 0.55, 0.78, 0.96].map((f) => (c.start + c.duration * f).toFixed(2))); t = c.start + c.duration + 1.2; }
}
writeFileSync(file, JSON.stringify(p, null, 1));
writeFileSync(`${dir}/times.txt`, times.join(','));
