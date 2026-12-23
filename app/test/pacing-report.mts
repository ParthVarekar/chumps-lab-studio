/** The pacing numbers of a project, without changing it: pacing-report.mts <project-dir> [calm|normal|dense] [--carries] */
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { icons } from '../server/library';
import { brandsIn } from '../shared/brands';
import { footageActivity } from '../server/activity';
import { flatStretches, pacingOf, planFixes, targetById, type Activity } from '../shared/pacing';
import { placeWords } from '../shared/transcript';
import type { Project } from '@cls/engine/src/seq/schema';

const [dir, wanted = 'normal'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const p = JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8')) as Project, seq = p.sequences.find((s) => s.id === p.activeSequence)!;
const seen = new Map<string, Activity>(), files = p.items.filter((i) => i.kind === 'video' && i.path).map((i) => i.path!.replace(/\\/g, '/'));
await Promise.all(files.map(async (f) => { seen.set(f, await footageActivity(dir, f, path.join(process.env.CLS_STUDIO_ROOT ?? os.tmpdir(), 'cache', 'activity')).catch(() => ({ step: 0.25, moved: [] }))); }));
let words: { text: string; start: number; end: number }[] = [];
try { words = placeWords(JSON.parse(readFileSync(path.join(dir, 'words.json'), 'utf8')).words, seq, p.items); } catch { /* no transcript */ }
const t0 = performance.now(), pace = pacingOf(p, seq, (f) => seen.get(f)), target = targetById(wanted), flats = flatStretches(pace, target.limit, words, process.argv.includes('--carries')), fixes = planFixes(p, seq, flats, words, { busy: pace.busy, brands: brandsIn(words, (id) => !!icons().icons[id]) }), ms = performance.now() - t0;
console.log(`${path.basename(dir)}: ${pace.length.toFixed(1)} s, ${pace.changes.length} changes, ${pace.perMin.toFixed(1)} a minute, median gap ${pace.median.toFixed(2)} s, ${(pace.slow * 100).toFixed(0)} % of the time in gaps over 5 s (${ms.toFixed(0)} ms)`);
const by = new Map<string, number>(); for (const c of pace.changes) by.set(c.what, (by.get(c.what) ?? 0) + 1);
console.log('  ' + [...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '));
for (const [i, f] of flats.entries()) console.log(`  flat ${f.start.toFixed(1)}–${f.end.toFixed(1)} (${(f.end - f.start).toFixed(1)} s)  “${f.said.map((w) => w.text).join(' ').slice(0, 60)}”  → ${fixes[i].map((x) => `${x.label}: ${x.why}`).join(' | ')}`);
