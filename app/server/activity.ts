/**
 * How much moves in a recording, four times a second: the pacing check needs to tell a still desktop from somebody typing.
 * One quick pass over a tiny grey version of the file, kept next to the other analyses, so it runs once per file.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';

export const ACTIVITY_STEP = 0.25;
const W = 160, H = 90, SIZE = W * H;
/** `moved[i]`: share of the picture that changed during step i, in thousandths. */
export interface Activity { step: number; moved: number[] }

const running = new Map<string, Promise<Activity>>();
export function footageActivity(dir: string, rel: string, keepIn = path.join(dir, 'analysis', 'activity')): Promise<Activity> {
	const file = path.resolve(dir, rel);
	if (!file.startsWith(path.resolve(dir) + path.sep) || !existsSync(file)) return Promise.resolve({ step: ACTIVITY_STEP, moved: [] });
	const st = statSync(file), cache = path.join(keepIn, `${rel.replace(/[\\/:]/g, '_')}-${st.size}-${Math.round(st.mtimeMs)}.json`);
	if (existsSync(cache)) { try { return Promise.resolve(JSON.parse(readFileSync(cache, 'utf8')) as Activity); } catch { /* unreadable: measure again */ } }
	const known = running.get(cache);
	if (known) return known;
	const job = measure(file).then((a) => {
		mkdirSync(path.dirname(cache), { recursive: true });
		writeFileSync(`${cache}.part`, JSON.stringify(a));
		renameSync(`${cache}.part`, cache);
		return a;
	}).finally(() => running.delete(cache));
	running.set(cache, job);
	return job;
}

function measure(file: string): Promise<Activity> {
	return new Promise((resolve, reject) => {
		const p = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-an', '-sn', '-vf', `fps=${1 / ACTIVITY_STEP},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
		const moved: number[] = [];
		let rest = Buffer.alloc(0), last: Buffer | null = null, error = '';
		p.stdout.on('data', (chunk: Buffer) => {
			let data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
			while (data.length >= SIZE) {
				const now = data.subarray(0, SIZE);
				if (last) { let n = 0; for (let i = 0; i < SIZE; i++) if (Math.abs(now[i] - last[i]) > 10) n++; moved.push(Math.round((n / SIZE) * 1000)); } else moved.push(0);
				last = Buffer.from(now);
				data = data.subarray(SIZE);
			}
			rest = Buffer.from(data);
		});
		p.stderr.on('data', (d: Buffer) => { error = (error + d.toString()).slice(-600); });
		p.on('error', reject);
		p.on('close', (code) => (code === 0 || moved.length ? resolve({ step: ACTIVITY_STEP, moved }) : reject(new Error(`The recording could not be read: ${error.trim() || `ffmpeg stopped (${code})`}`))));
	});
}
