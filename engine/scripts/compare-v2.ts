// Does a migrated project render like the original? Renders the same moments through the v1 beat renderer and the v2
// sequence renderer and compares them (PSNR) — mid-zoom and mid-overlay moments, where the migration could drift.
//   npx tsx scripts/compare-v2.ts <project-dir> <out-dir> [count]
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Edd } from '../src/edd/schema';
import { migrateEdd, type Probe } from '../src/seq/migrate';
import { requireRemotionBrowser } from './lib/hw';
import { getBundle } from './lib/pipeline';
import { ffmpegPath, ffprobePath } from './lib/ffmpeg';
import { startMediaServer } from './lib/media-server';

const [dirArg, outArg, countArg] = process.argv.slice(2);
const dir = resolve(dirArg);
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const edd = Edd.parse(JSON.parse(readFileSync(join(dir, 'edd.json'), 'utf8')));
const fps = edd.format.fps;

const probe = (rel: string): Probe | null => {
	const f = join(dir, rel);
	if (!existsSync(f)) return null;
	const r = spawnSync(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', f], { encoding: 'utf8' });
	const j = JSON.parse(r.stdout || '{}');
	const v = j.streams?.find((s: { codec_type: string }) => s.codec_type === 'video');
	const kind: Probe['kind'] = /\.(png|jpe?g|webp|gif|svg)$/i.test(rel) ? 'image' : /\.(wav|mp3|m4a|aac|ogg|flac)$/i.test(rel) ? 'audio' : 'video';
	return { kind, duration: Number(j.format?.duration) || null, width: v?.width ?? null, height: v?.height ?? null, fps: null, hasAudio: !!j.streams?.some((s: { codec_type: string }) => s.codec_type === 'audio') };
};
const project = migrateEdd(edd, 'compare', probe);

// moments: the middle of each zoom's hold, the middle of some overlays, and a few plain ones
const times: number[] = [];
for (const b of edd.beats) for (const c of b.camera) times.push(b.start + c.at + c.inFrames / fps + c.hold / 2);
for (const b of edd.beats) for (const l of b.layers) if (!/^continues /.test(String(l.meta.reason ?? ''))) times.push(b.start + l.enter.at + 0.6);
const total = edd.beats[edd.beats.length - 1].end;
for (let k = 1; k <= 3; k++) times.push((total * k) / 4);
const n = Number(countArg ?? 10);
const pick = [...new Set(times.filter((t) => t < total - 0.1).map((t) => Math.round(t * fps) / fps))].sort((a, b) => a - b);
const chosen = pick.length <= n ? pick : Array.from({ length: n }, (_, i) => pick[Math.floor((i * pick.length) / n)]);

const { serveUrl } = await getBundle(true);
const browserExecutable = requireRemotionBrowser();
const media = await startMediaServer(dir);
const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions: { gl: 'angle' } });
const v2props = { project, assetBase: media.url, noAudio: true };
const v2comp = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps: v2props, puppeteerInstance: browser, logLevel: 'error' });
let worst = Infinity;
for (const t of chosen) {
	const beatIndex = Math.max(0, edd.beats.findIndex((b) => t >= b.start && t < b.end));
	const beat = edd.beats[beatIndex];
	const v1props = { edd, assetBase: media.url, beatIndex };
	const v1comp = await selectComposition({ serveUrl, id: 'EddBeat', inputProps: v1props, puppeteerInstance: browser, logLevel: 'error' });
	const a = join(out, `t${t.toFixed(2)}-v1.png`), b = join(out, `t${t.toFixed(2)}-v2.png`);
	await renderStill({ composition: v1comp, serveUrl, frame: Math.round((t - beat.start) * fps), output: a, inputProps: v1props, puppeteerInstance: browser, logLevel: 'error' });
	await renderStill({ composition: v2comp, serveUrl, frame: Math.round(t * fps), output: b, inputProps: v2props, puppeteerInstance: browser, logLevel: 'error' });
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' });
	const m = /average:([\d.]+|inf)/.exec(r.stderr ?? '');
	const psnr = m ? (m[1] === 'inf' ? 99 : Number(m[1])) : 0;
	worst = Math.min(worst, psnr);
	console.log(`t=${t.toFixed(2).padStart(7)}  PSNR ${psnr.toFixed(1).padStart(5)} dB  ${psnr >= 35 ? 'same' : psnr >= 28 ? 'close' : 'DIFFERENT'}`);
}
console.log(`worst ${worst.toFixed(1)} dB over ${chosen.length} frames`);
await browser.close({ silent: true });
await media.close();
process.exit(0);
