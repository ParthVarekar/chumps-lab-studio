// Recordings say in different ways how their colours are meant, or not at all. The fast export has to show each like the editor and like the
// export by screenshots, on the graphics card and on the processor.
//   node ../node_modules/tsx/dist/cli.mjs test/colour-labels.test.mts     (from app/; makes projects/_qa-labels, about a minute)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps } from '../shared/seqops';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-labels'; rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
const ff = (...a: string[]) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
const src = (s: string) => ['-f', 'lavfi', '-t', '1', '-i', `testsrc2=s=${s}:r=30`], x = ['-c:v', 'libx264', '-crf', '10', '-g', '15', '-pix_fmt', 'yuv420p'];
ff(...src('1280x720'), ...x, `${DIR}/media/none.mp4`);
ff(...src('1280x720'), '-vf', 'scale=out_color_matrix=bt709', ...x, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', `${DIR}/media/hd.mp4`);
ff(...src('1280x720'), ...x, '-x264-params', 'colormatrix=smpte170m:colorprim=smpte170m:transfer=smpte170m', `${DIR}/media/tv.mp4`);
ff('-i', `${DIR}/media/none.mp4`, '-c', 'copy', '-bsf:v', 'h264_metadata=matrix_coefficients=6:colour_primaries=6:transfer_characteristics=6', `${DIR}/media/inside.mp4`); // labelled in the pictures only
ff(...src('640x480'), ...x, `${DIR}/media/small.mp4`);
let p = emptyProject('_qa-labels', 1280, 720, 30); const names = ['none', 'hd', 'tv', 'inside', 'small'];
for (const n of names) p.items.push({ id: n, name: n, kind: 'video', binId: null, path: `media/${n}.mp4`, duration: 1, width: n === 'small' ? 640 : 1280, height: n === 'small' ? 480 : 720, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
p = applySeqOps(p, names.map((n, i) => ({ op: 'place', itemId: n, at: i, audio: null }) as never)).project; p = applySeqOps(p, p.sequences[0].videoTracks[0].clips.map((c) => ({ op: 'add_effect', ids: [c.id], type: 'timecode' }) as never)).project;
writeFileSync(`${DIR}/project.json`, '{"name":"_qa-labels"}'); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
for (const cpu of [false, true]) {
	const env = { ...process.env, ...(cpu ? { CLS_FORCE_CPU: '1' } : {}) }, go = (way: string) => { const out = `${DIR}/${way}.mp4`, r = spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', DIR, '--way', way, '--no-cache', '--crf', '12', '--out', out], { cwd: '../engine', env, encoding: 'utf8' }); if (r.status) throw new Error(r.stdout.slice(-600) + r.stderr.slice(-600)); return out; };
	const a = go('fast'), b = go('shots');
	const near = names.map((n, i) => { const e = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(i + 0.4), '-t', '0.2', '-i', a, '-ss', String(i + 0.4), '-t', '0.2', '-i', b, '-filter_complex', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return Number(/average:([\d.]+)/.exec(e)?.[1] ?? 99); });
	console.log(`${cpu ? 'processor    ' : 'graphics card'} ${names.map((n, i) => `${n} ${near[i].toFixed(1)} dB`).join(', ')}`);
	names.forEach((n, i) => assert.ok(near[i] > 36, `${n}: ${near[i]} dB`));
}
rmSync(DIR, { recursive: true, force: true });
console.log('Colour labels: all checks passed');
process.exit(0);
