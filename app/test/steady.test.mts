// Camera footage whose shake is known: is it measured right, and is it gone in the exported video, without black edges?
//   node ../node_modules/tsx/dist/cli.mjs test/steady.test.mts [--keep]     (from app/; makes projects/_qa-steady, about half a minute)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { room, steadier, steadyAt, type Shake } from '@cls/engine/src/seq/steady';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { resolveAppPaths } from '../shared/app-paths';
import { applySeqOps } from '../shared/seqops';
import { buildSidecarEnv, resolveSidecarRunner } from '../server/packs';
import { sidecar } from '../server/sidecar';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-steady', W = 1280, H = 720, FPS = 30, N = 150; rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
// A landscape of soft noise, seen by a hand that pans slowly, trembles and turns a little. Something small moves on its own.
writeFileSync(`${DIR}/make.py`, `
import cv2, json, math, subprocess, sys
import numpy as np
r = np.random.default_rng(3); H, W = 1100, 2100; land = np.zeros((H, W, 3), np.float32)
for k in range(1, 9): s = 2 ** k; land += cv2.resize(r.random((H // (512 // s) + 2, W // (512 // s) + 2, 3), np.float32), (W, H), interpolation=cv2.INTER_CUBIC) * (1.6 ** -k)
land = cv2.normalize(land, None, 60, 235, cv2.NORM_MINMAX).astype(np.uint8); w, h, n = ${W}, ${H}, ${N}; path = []
out = subprocess.Popen([sys.argv[1], '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{w}x{h}', '-r', '${FPS}', '-i', '-', '-c:v', 'libx264' if 'x264' in subprocess.run([sys.argv[1], '-hide_banner', '-encoders'], capture_output=True, text=True).stdout else 'libopenh264', '-b:v', '14M', '-pix_fmt', 'yuv420p', '-g', '30', sys.argv[2]], stdin=subprocess.PIPE)
for i in range(n):
    t = i / ${FPS}; x = 34 * t + 9 * math.sin(2 * math.pi * 2.1 * t) + 5 * math.sin(2 * math.pi * 3.7 * t + 1) + 2 * math.sin(2 * math.pi * 7.3 * t); y = 7 * math.sin(2 * math.pi * 1.7 * t + 2) + 4 * math.sin(2 * math.pi * 4.3 * t); a = math.radians(0.55 * math.sin(2 * math.pi * 2.6 * t))
    c, s = math.cos(a), math.sin(a); X, Y = 420 + x, 190 + y; m = np.array([[c, -s, w / 2 - c * (X + w / 2) + s * (Y + h / 2)], [s, c, h / 2 - s * (X + w / 2) - c * (Y + h / 2)]])
    f = cv2.warpAffine(land, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT); cv2.circle(f, (200 + i * 5, 520), 60, (40, 60, 220), -1); f = np.clip(f + r.normal(0, 2.2, f.shape), 0, 255).astype(np.uint8)
    out.stdin.write(f.tobytes()); path.append([-x / w, -y / w, a])
out.stdin.close(); out.wait(); json.dump(path, open(sys.argv[3], 'w'))
`);
const runner = resolveSidecarRunner(), made = spawnSync(runner.command, [...runner.baseArgs, `${DIR}/make.py`, ffmpegPath(), `${DIR}/media/shaky.mp4`, `${DIR}/truth.json`], { cwd: runner.cwd || undefined, env: buildSidecarEnv(runner, resolveAppPaths(), {}), encoding: 'utf8' }); assert.equal(made.status, 0, made.stderr?.slice(-800));
const truth = JSON.parse(readFileSync(`${DIR}/truth.json`, 'utf8')) as number[][], look = async (file: string, name: string, w = W, h = H): Promise<Shake> => { await sidecar(['cls_sidecar.steady', file, `${DIR}/${name}.json`, '--width', String(w), '--height', String(h), '--fps', String(FPS), '--seconds', String(N / FPS)]); return JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8')) as Shake; };

let t = Date.now(); const shake = await look(`${DIR}/media/shaky.mp4`, 'before'); assert.ok(Math.abs(shake.path.length - N) <= 1, `${shake.path.length} pictures`);
const steps = (p: number[][], c: number) => p.slice(1).map((v, i) => v[c] - p[i][c]), rms = (a: number[]) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const off = [0, 1].map((c) => rms(steps(shake.path, c).map((v, i) => (v - steps(truth, c)[i]) * W))), turn = rms(steps(shake.path, 2).map((v, i) => v - steps(truth, 2)[i])) * (180 / Math.PI);
console.log(`measured in ${((Date.now() - t) / 1000).toFixed(1)} s, off by ${off.map((v) => v.toFixed(2)).join(' and ')} pixels and ${turn.toFixed(4)}° from picture to picture`); assert.ok(Math.max(...off) < 0.3 && turn < 0.03);

/** What trembles: the way without its slow part. */
const tremble = (s: Shake) => { const k = steadier(s, 0), edge = 12; return [0, 1, 2].map((c) => rms([...k.move[c]].slice(edge, -edge)) * (c < 2 ? W : 180 / Math.PI)); };
{
	const s = steadier(shake, 50), r = room(s, 0, N / FPS, W / H, 0.15); assert.ok(r.share === 1 && r.zoom > 1.01 && r.zoom < 1.1, JSON.stringify(r)); const little = room(s, 0, N / FPS, W / H, 0.01); assert.ok(little.zoom === 1.01 && little.share < 1);
	const left = shake.path.map((p, i) => { const m = steadyAt(s, i / FPS, r, W); return [p[0] * W + m.x, p[1] * W + m.y]; }), rough = (c: number) => rms(steps(left, c).slice(1).map((v, i) => v - steps(left, c)[i])); assert.ok(rough(0) < 0.05 && rough(1) < 0.05, 'the way that remains has no corners');
	assert.ok(rms([...steadier(shake, 100).move[0]]) > rms([...steadier(shake, 10).move[0]]), 'more smoothness moves more');
	const flat: Shake = { v: 1, fps: 30, from: 0, path: Array.from({ length: 60 }, (_, i) => [i * 0.01, 0, 0, 0]) }; assert.ok(Math.max(...steadier(flat, 60).move[0].map(Math.abs)) < 1e-9, 'an even pan is left alone');
}
// ---- in the exported video
let p = emptyProject('_qa-steady', W, H, FPS); p.items.push({ id: 'a', name: 'shaky', kind: 'video', binId: null, path: 'media/shaky.mp4', duration: N / FPS, width: W, height: H, fps: FPS, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
p = applySeqOps(p, [{ op: 'place', itemId: 'a', at: 0, audio: null }]).project; writeFileSync(`${DIR}/media/shake.json`, JSON.stringify(shake)); p = applySeqOps(p, [{ op: 'add_effect', ids: [p.sequences[0].videoTracks[0].clips[0].id], type: 'steady', params: { file: 'media/shake.json', smooth: 50 } }]).project;
writeFileSync(`${DIR}/project.json`, '{"name":"_qa-steady"}'); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p)); t = Date.now();
const done = spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', DIR, '--out', `${DIR}/steady.mp4`], { cwd: '../engine', encoding: 'utf8' }); assert.equal(done.status, 0, (done.stdout + done.stderr).slice(-800));
const after = await look(`${DIR}/steady.mp4`, 'after'), a = tremble(shake), b = tremble(after); console.log(`exported in ${((Date.now() - t) / 1000).toFixed(1)} s; what trembles, before and after: ${a.map((v, i) => `${v.toFixed(2)} → ${b[i].toFixed(2)}`).join(', ')} (pixels, pixels, degrees)`);
for (const [i, v] of a.entries()) assert.ok(b[i] < v * 0.12, `${i}: ${v} → ${b[i]}`);
const edges = spawnSync(ffmpegPath(), ['-v', 'error', '-i', `${DIR}/steady.mp4`, '-vf', `format=gray,split=4[a][b][c][d];[a]crop=2:${H}:0:0,scale=1:${H}[a1];[b]crop=2:${H}:${W - 2}:0,scale=1:${H}[b1];[c]crop=${W}:2:0:0,scale=${H}:1,transpose=1[c1];[d]crop=${W}:2:0:${H - 2},scale=${H}:1,transpose=1[d1];[a1][b1][c1][d1]hstack=4`, '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }).stdout; assert.ok(edges.length > N * H * 3); const dark = edges.reduce((m, v) => Math.min(m, v), 255); assert.ok(dark > 40, `something black at an edge (${dark})`);
if (!process.argv.includes('--keep')) rmSync(DIR, { recursive: true, force: true });
console.log('Steady camera: all checks passed'); process.exit(0);
