// Open (and if needed migrate) a project's studio.json, print a summary.  node ../node_modules/tsx/dist/cli.mjs test/studio-open.mts <project-dir> [--remigrate]
import { activeSequence } from '@cls/engine/src/seq/schema';
import { loadStudio, remigrate } from '../server/studio';

const dir = process.argv[2];
const p = process.argv.includes('--remigrate') ? remigrate(dir) : loadStudio(dir).project;
const s = activeSequence(p);
console.log(`${p.name}: ${p.items.length} items, ${s.videoTracks.length} video / ${s.audioTracks.length} audio tracks`);
for (const t of [...s.videoTracks].reverse().concat(s.audioTracks)) console.log(`  ${t.name.padEnd(4)} ${t.clips.length} clips  ${t.clips.slice(0, 4).map((c) => c.name).join(' | ')}`);
