// Frames of a v2 sequence through the real renderer, as one contact sheet or as single files.
//   npx tsx scripts/film-sheet.ts <project-dir> --at 1,2.5,4 | --from 0 --to 12 --every 0.5
//        [--seq id] [--scale 0.33] [--cols 5] [--jobs 5] [--out sheet.jpg] [--single]   (--single: one file per frame, <out>-<seconds>.jpg)
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Project } from '../src/seq/schema';
import { runFfmpeg } from './lib/ffmpeg';
import { probeHardware, requireRemotionBrowser } from './lib/hw';
import { startMediaServer } from './lib/media-server';
import { getBundle } from './lib/pipeline';

const args = process.argv.slice(2);
const flag = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const dir = resolve(args[0]);
const project = Project.parse(JSON.parse(readFileSync(join(dir, 'studio.json'), 'utf8')));
const seq = project.sequences.find((s) => s.id === (flag('--seq') ?? project.activeSequence)) ?? project.sequences[0];
const every = Number(flag('--every') ?? 1), from = Number(flag('--from') ?? 0), to = Number(flag('--to') ?? from + 10);
const times = flag('--at') ? flag('--at')!.split(',').map(Number) : Array.from({ length: Math.floor((to - from) / every + 1e-6) + 1 }, (_, i) => from + i * every);
const scale = Number(flag('--scale') ?? 0.33), cols = Number(flag('--cols') ?? 5), jobs = Number(flag('--jobs') ?? 5), single = args.includes('--single');
const out = resolve(flag('--out') ?? join(dir, 'renders', 'sheet.jpg'));

const t0 = performance.now();
const { serveUrl } = await getBundle(true);
const t1 = performance.now();
const hw = await probeHardware({ outputDir: dir, skipChromeGl: true });
const chromiumOptions = { gl: hw.chromeGl };
const media = await startMediaServer(dir);
const browser = await openBrowser('chrome', { browserExecutable: requireRemotionBrowser(), chromiumOptions });
const inputProps = { project, sequenceId: seq.id, assetBase: media.url, noAudio: true };
const tmp = `${out}.frames`;
mkdirSync(tmp, { recursive: true });
mkdirSync(dirname(out), { recursive: true });
try {
	const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, chromiumOptions, logLevel: 'error' });
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(jobs, times.length) }, async () => {
		for (let i = next++; i < times.length; i = next++) {
			const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round(times[i] * composition.fps)));
			const file = single ? out.replace(/(\.\w+)$/, `-${times[i].toFixed(2)}$1`) : join(tmp, `f${String(i).padStart(4, '0')}.jpg`);
			await renderStill({ composition, serveUrl, frame, output: file, inputProps, scale, imageFormat: 'jpeg', jpegQuality: 90, chromiumOptions, puppeteerInstance: browser, logLevel: 'error', offthreadVideoCacheSizeInBytes: 200 * 1024 ** 2 });
		}
	}));
	if (!single) runFfmpeg(['-framerate', '1', '-i', join(tmp, 'f%04d.jpg'), '-vf', `tile=${cols}x${Math.ceil(times.length / cols)}:padding=6:margin=6:color=0x3a3a3a`, '-frames:v', '1', '-q:v', '3', out]);
	console.log(`${times.length} frames in ${((performance.now() - t1) / 1000).toFixed(1)} s (bundle ${((t1 - t0) / 1000).toFixed(1)} s) → ${single ? `${out.replace(/(\.\w+)$/, '-*$1')}` : out}`);
} finally {
	rmSync(tmp, { recursive: true, force: true });
	await browser.close({ silent: true });
	await media.close();
}
process.exit(0);
