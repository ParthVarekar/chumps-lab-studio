/** What the start screen needs: how long each project is, a picture of it, and opening its files in Windows. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { activeSequence, sequenceDuration, type Project } from '@cls/engine/src/seq/schema';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { resolveAppPaths } from '../shared/app-paths';
import { run } from './run';
import { listStudioProjects, STUDIO_FILE } from './studio';

/** Read once per saved version: a studio.json can be megabytes, and the start screen asks for all of them. */
const lengths = new Map<string, { at: number; seconds: number | undefined }>();
async function secondsOf(dir: string, at: number): Promise<number | undefined> {
	const known = lengths.get(dir);
	if (known?.at === at) return known.seconds;
	let seconds: number | undefined;
	try { seconds = Math.round(sequenceDuration(activeSequence(JSON.parse(await readFile(path.join(dir, STUDIO_FILE), 'utf8')) as Project)) * 10) / 10 || undefined; } catch { /* a project of the first editor, or one that is being written */ }
	lengths.set(dir, { at, seconds });
	return seconds;
}
export async function projectCards(root: string) {
	const out: { dir: string; name: string; modified: number; seconds?: number }[] = [];
	for (const p of listStudioProjects(root)) { const seconds = path.basename(p.dir).startsWith('_') ? undefined : await secondsOf(p.dir, p.modified); out.push({ ...p, ...(seconds ? { seconds } : {}) }); }
	return out;
}

// ------------------------------------------------------------------ pictures
const VIDEO = /\.(mp4|mov|m4v|mkv|webm|avi)$/i, SHOWN = /\.(mp4|mov|m4v|mkv|webm|avi|gif|png|jpe?g|webp|wav|mp3|m4a|flac|srt|vtt)$/i;
/** The newest finished video of a project; else the recording its timeline starts with. */
function subject(dir: string): { file: string; share: number } | null {
	const renders = path.join(dir, 'renders'), done = existsSync(renders) ? readdirSync(renders).filter((f) => /\.mp4$/i.test(f)).map((f) => { const file = path.join(renders, f), s = statSync(file); return { file, at: s.mtimeMs, size: s.size }; }).filter((f) => f.size > 20_000).sort((a, b) => b.at - a.at)[0] : undefined;
	if (done) return { file: done.file, share: 0.35 };
	try {
		const p = JSON.parse(readFileSync(path.join(dir, STUDIO_FILE), 'utf8')) as Project, items = new Map(p.items.map((i) => [i.id, i]));
		const used = activeSequence(p).videoTracks.flatMap((t) => t.clips).sort((a, b) => a.start - b.start).map((c) => items.get(c.itemId ?? '')?.path).find((f) => f && VIDEO.test(f)), file = used && path.resolve(dir, used);
		if (file && file.startsWith(dir + path.sep) && existsSync(file)) return { file, share: 0.3 };
	} catch { /* no timeline yet */ }
	return null;
}
/** Two at a time: a start screen full of projects must not take the whole PC. */
let running = 0;
const queue: (() => void)[] = [];
const turn = async <T,>(work: () => Promise<T>): Promise<T> => { if (running >= 2) await new Promise<void>((go) => queue.push(go)); running++; try { return await work(); } finally { running--; queue.shift()?.(); } };
const asked = new Map<string, Promise<string | null>>();
/** The file of a small picture for a project, made when it is asked for the first time. Null when there is nothing to show. */
export function poster(dir: string): Promise<string | null> {
	const from = subject(dir);
	if (!from) return Promise.resolve(null);
	const s = statSync(from.file), name = createHash('sha1').update(`${from.file}|${s.size}|${Math.round(s.mtimeMs)}`).digest('hex').slice(0, 20), out = path.join(resolveAppPaths().cacheDir, 'posters', `${name}.jpg`);
	if (existsSync(out)) return Promise.resolve(out);
	let p = asked.get(out);
	if (!p) {
		p = turn(async () => {
			mkdirSync(path.dirname(out), { recursive: true });
			const long = Number((await run(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', from.file], { timeout: 20_000, calm: true })).stdout.toString()) || 0;
			const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', (long * from.share).toFixed(2), '-i', from.file, '-frames:v', '1', '-vf', 'scale=480:270:force_original_aspect_ratio=increase,crop=480:270', '-q:v', '4', `${out}.part.jpg`], { timeout: 30_000, calm: true });
			if (r.status !== 0 || !existsSync(`${out}.part.jpg`)) return null;
			renameSync(`${out}.part.jpg`, out);
			return out;
		}).finally(() => asked.delete(out));
		asked.set(out, p);
	}
	return p;
}

// ------------------------------------------------------------------ files in Windows
/** Opens the folder of a file with the file marked, or plays it. Only files inside the studio's projects, and to play, only media. */
export function openInWindows(root: string, file: string, how: 'folder' | 'play'): void {
	const abs = path.resolve(file), base = path.resolve(root);
	if (!abs.startsWith(base + path.sep)) throw new Error('Only files of a project can be opened from here.');
	if (!existsSync(abs)) throw new Error('This file is not there any more.');
	if (how === 'play' && !SHOWN.test(abs)) throw new Error('Only videos, sounds and pictures can be played from here.');
	if (process.platform !== 'win32') throw new Error('This works on Windows only.');
	// Explorer reads its command line itself: the quotes have to stay where they are.
	const args = how === 'play' ? [`"${abs}"`] : statSync(abs).isDirectory() ? [`"${abs}"`] : [`/select,"${abs}"`];
	const child = spawn('explorer.exe', args, { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' });
	child.on('error', (e) => console.error('[home] explorer:', e.message));
	child.unref();
}
