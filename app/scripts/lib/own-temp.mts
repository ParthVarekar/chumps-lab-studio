// Import this first in a tool that renders many pictures. Remotion leaves a copy of every video it read in the temp folder, one per render: a morning
// of style samples left 46 GB. Here they go into a folder of this run, which is deleted when it ends.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'tmp');
const dir = (() => { try { mkdirSync(base, { recursive: true }); return mkdtempSync(path.join(base, 'render-')); } catch { return mkdtempSync(path.join(os.tmpdir(), 'cls-render-')); } })();
process.env.TEMP = process.env.TMP = dir;
process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* something still reads it */ } });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(130));
