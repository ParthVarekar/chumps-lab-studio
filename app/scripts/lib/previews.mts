// Turns stretches of a sequence into the small films on the effect tiles: `<id>.webp` (a loop) and `<id>.still.webp`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';

export interface Shot { id: string; at: number; len: number; /** where in it the still is taken, 0-1 */ still?: number }
export const OUT = 'src/pro/previews', FPS = 15;
const ff = (args: string[]) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };

/** `dir`: the project folder the sequence is written to. Neighbouring shots are rendered together, so one hiccup costs a part and not everything. */
export function film(dir: string, project: Project, shots: Shot[], part = 15, width = 240, quality = 62) {
	mkdirSync(OUT, { recursive: true });
	writeFileSync(`${dir}/project.json`, JSON.stringify({ name: dir.split('/').pop() })); writeFileSync(`${dir}/studio.json`, JSON.stringify(project));
	const groups: Shot[][] = [];
	for (const s of [...shots].sort((a, b) => a.at - b.at)) { const g = groups.at(-1); if (g && s.at + s.len - g[0].at <= part) g.push(s); else groups.push([s]); }
	for (const [k, g] of groups.entries()) {
		const from = g[0].at, to = Math.max(...g.map((s) => s.at + s.len)), mp4 = `${dir}/part-${k}.mp4`;
		for (let tries = 1; ; tries++) {
			const r = spawnSync('node', ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', dir, '--range', `${from.toFixed(3)}-${to.toFixed(3)}`, '--out', mp4, '--scale', '0.2', '--concurrency', '3', '--crf', '14', '--no-cache'], { cwd: '../engine', encoding: 'utf8' });
			if (!r.status) break;
			if (tries === 3) throw new Error(r.stderr.slice(-400));
		}
		for (const s of g) {
			const at = s.at - from;
			ff(['-ss', at.toFixed(3), '-t', s.len.toFixed(3), '-i', mp4, '-an', '-vf', `fps=${FPS},scale=${width}:-1:flags=lanczos`, '-c:v', 'libwebp_anim', '-quality', String(quality), '-loop', '0', `${OUT}/${s.id}.webp`]);
			ff(['-ss', (at + s.len * (s.still ?? 0.8)).toFixed(3), '-i', mp4, '-frames:v', '1', '-vf', `scale=${width}:-1:flags=lanczos`, '-c:v', 'libwebp', '-quality', '78', `${OUT}/${s.id}.still.webp`]);
		}
		console.log(`${k + 1}/${groups.length}: ${g.map((s) => `${s.id} ${(statSync(`${OUT}/${s.id}.webp`).size / 1024).toFixed(0)}`).join(', ')} KB`);
	}
}
