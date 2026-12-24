// One frame through the fast export (engine/scripts/lib/fast.ts), and how near it comes to a picture made the other way.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { buildFastPage, openFast } from '@cls/engine/scripts/lib/fast';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { isForceCpu, requireRemotionBrowser } from '@cls/engine/scripts/lib/hw';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { sequenceDuration, type Project } from '@cls/engine/src/seq/schema';

const { serveUrl } = await getBundle(true);
if (process.env.CLS_FAST_PAGE !== 'keep') await buildFastPage(serveUrl);

export interface Still { nv12: Buffer; stride: number; w: number; h: number; under: boolean }
/** The given frames of a sequence. */
export async function fastStills(dir: string, project: Project, sequenceId: string, frames: number[], scale = 1): Promise<Still[]> {
	const seq = project.sequences.find((s) => s.id === sequenceId)!, w = Math.round((seq.width * scale) / 2) * 2, h = Math.round((seq.height * scale) / 2) * 2;
	const s = await openFast({ bundle: serveUrl, browser: requireRemotionBrowser(), projectDir: path.resolve(dir), props: { project, sequenceId }, width: seq.width, height: seq.height, fps: seq.fps, frames: Math.round(sequenceDuration(seq) * seq.fps), outWidth: w, outHeight: h, software: isForceCpu() });
	try {
		const out: Still[] = [];
		for (const f of frames) { let nv12 = Buffer.alloc(0); const spent = await s.render(f, f + 1, (parts) => { nv12 = Buffer.concat(parts); }); out.push({ nv12, stride: s.stride, w, h, under: spent.under > 0 }); }
		return out;
	} finally { await s.close(); }
}
/** A PNG as the pixels an encoder gets, the same way the fast export makes them. */
export function pngNv12(file: string, s: Still): Buffer {
	const r = spawnSync(ffmpegPath(), ['-v', 'error', '-i', file, '-vf', `scale=${s.w}:${s.h}:flags=accurate_rnd+full_chroma_int+full_chroma_inp+area:out_color_matrix=bt709:out_range=tv,pad=${s.stride}:${s.h},format=nv12`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
	if (r.status !== 0) throw new Error(r.stderr.toString().slice(0, 300));
	return r.stdout;
}
/** Brightness only, in dB: 99 = the same. And the worst 16 × 16 block, which shows a missing detail that an average hides. */
export function near(a: Buffer, b: Buffer, s: Still): { db: number; worst: number; at: [number, number] } {
	let sum = 0, worst = 0, at: [number, number] = [0, 0];
	for (let y = 0; y + 16 <= s.h; y += 16) for (let x = 0; x + 16 <= s.w; x += 16) {
		let e = 0; for (let j = 0; j < 16; j++) { const o = (y + j) * s.stride + x; for (let i = 0; i < 16; i++) { const d = a[o + i] - b[o + i]; e += d * d; } }
		sum += e; if (e > worst) { worst = e; at = [x, y]; }
	}
	const db = (e: number, n: number) => (e === 0 ? 99 : 10 * Math.log10((255 * 255) / (e / n)));
	return { db: db(sum, s.w * s.h), worst: db(worst, 256), at };
}
/** Writes what the encoder would get as a picture to look at. */
export function savePng(s: Still, file: string) { spawnSync(ffmpegPath(), ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'nv12', '-s', `${s.stride}x${s.h}`, '-colorspace', 'bt709', '-color_range', 'tv', '-i', '-', '-vf', `crop=${s.w}:${s.h}:0:0,scale=in_color_matrix=bt709:in_range=tv,format=rgb24`, '-frames:v', '1', file], { input: s.nv12 }); }
