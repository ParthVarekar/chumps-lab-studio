/**
 * Recording the screen, a camera and the microphone. The page records and encodes (src/pro/record/) and sends what it has every
 * second; here it goes straight to the disk, so that an hour needs no memory and a crash costs a second. A helper notes where the
 * pointer is meanwhile (sidecar/src/cls_sidecar/pointer.py). At the end the files are put in order and move into the project.
 *
 * While it runs, everything lies in <project>/cache/recording-<id>/. A folder that is still there later is a recording that
 * was cut off, and can be saved.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { pointerTrack } from '@cls/engine/src/seq/pointer';
import { resolveAppPaths } from '../shared/app-paths';
import { buildSidecarEnv, resolveSidecarRunner } from './packs';
import { run } from './run';

const FILES = ['screen', 'camera', 'sound'] as const;
type FileName = (typeof FILES)[number];
interface Going { id: string; dir: string; folder: string; helper: ChildProcess | null; pointer: boolean; writing: Promise<unknown> }
const going = new Map<string, Going>();

export const StartRecording = z.object({ dir: z.string(), target: z.string().max(200).default('').describe('what is recorded, as Chrome names it: screen:0:0 or window:<handle>:0'), pointer: z.boolean().default(true), keys: z.boolean().default(false) });
export const FinishRecording = z.object({
	id: z.string(), name: z.string().min(1).max(120),
	began: z.number().describe('when the first picture was taken, seconds since 1970'),
	pauses: z.array(z.tuple([z.number(), z.number()])).default([]).describe('from, to: seconds since 1970'),
	files: z.array(z.enum(FILES)).min(1), width: z.number().int().positive(), height: z.number().int().positive(),
	fullRange: z.boolean().default(false).describe('what the browser says about the colours it wrote'),
});
export type Recorded = { files: { kind: FileName; path: string; name: string }[]; pointer: string | null; clicks: number };

/** The helper that follows the pointer. Without it (no Python part, not Windows) the recording simply keeps the system's pointer. */
function startHelper(folder: string, target: string, keys: boolean): Promise<ChildProcess | null> {
	const runner = resolveSidecarRunner();
	if (!runner.available || process.platform !== 'win32' || !/^(screen|window):-?\d+/.test(target)) return Promise.resolve(null);
	return new Promise((done) => {
		const child = spawn(runner.command, [...runner.baseArgs, '-m', 'cls_sidecar.pointer', path.join(folder, 'pointer.jsonl'), '--target', target, ...(keys ? ['--keys'] : [])], { cwd: runner.cwd || path.join(resolveAppPaths().repoRoot, 'sidecar'), env: buildSidecarEnv(runner, resolveAppPaths()), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
		const late = setTimeout(() => { child.kill(); done(null); }, 6000);
		child.once('error', () => { clearTimeout(late); done(null); });
		child.once('exit', () => { clearTimeout(late); done(null); });
		child.stdout!.on('data', (d: Buffer) => { if (String(d).includes('ready')) { clearTimeout(late); done(child); } });
		child.stdin!.on('error', () => {});
	});
}
const stopHelper = (g: Going) => new Promise<void>((done) => {
	const h = g.helper; g.helper = null;
	if (!h || h.exitCode !== null) return done();
	const late = setTimeout(() => { h.kill(); done(); }, 2000);
	h.once('exit', () => { clearTimeout(late); done(); });
	h.stdin!.end('stop\n');
});

export async function startRecording(b: z.input<typeof StartRecording>, dir: string): Promise<{ id: string; pointer: boolean }> {
	const { target, pointer, keys } = StartRecording.parse(b), id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, folder = path.join(dir, 'cache', `recording-${id}`);
	mkdirSync(folder, { recursive: true });
	const helper = pointer ? await startHelper(folder, target, keys) : null;
	going.set(id, { id, dir, folder, helper, pointer: !!helper, writing: Promise.resolve() });
	writeFileSync(path.join(folder, 'about.json'), JSON.stringify({ id, target, started: Date.now() / 1000 }));
	return { id, pointer: !!helper };
}

const find = (id: string): Going => going.get(id) ?? (() => { throw new Error('This recording is not running any more.'); })();
/** The next bytes of a file, in the order they were asked for. */
export function writeRecording(id: string, file: string, body: IncomingMessage): Promise<void> {
	const g = find(id), name = FILES.find((f) => f === file);
	if (!name) throw new Error('unknown file of a recording');
	const mine = g.writing.then(() => pipeline(body, createWriteStream(path.join(g.folder, `${name}.mp4`), { flags: 'a' })));
	g.writing = mine.catch(() => {});
	return mine;
}

export async function cancelRecording(id: string): Promise<{ ok: boolean }> {
	const g = going.get(id);
	if (!g) return { ok: false };
	going.delete(id);
	await stopHelper(g); await g.writing;
	rmSync(g.folder, { recursive: true, force: true });
	return { ok: true };
}

/** A name nobody has yet, for all files of a recording at once. */
function freeName(media: string, name: string): string {
	const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim() || 'Recording';
	const taken = existsSync(media) ? readdirSync(media).map((f) => f.toLowerCase()) : [];
	for (let n = 1; ; n++) { const s = n > 1 ? `${clean} ${n}` : clean; if (!taken.some((f) => f.startsWith(`${s.toLowerCase()}.`) || f.startsWith(`${s.toLowerCase()} (`))) return s; }
}
const LABEL: Record<FileName, string> = { screen: '', camera: ' (camera)', sound: ' (sound of the PC)' };

/** Puts the pieces in order: one after the other they are a film a player can only read from the start. */
async function tidy(from: string, to: string, fullRange: boolean) {
	const colours = `h264_metadata=video_full_range_flag=${fullRange ? 1 : 0}:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1`, picture = !/\(sound/.test(to), part = `${to}.part.${picture ? 'mp4' : 'm4a'}`;
	const codec = (await run(ffmpegPath(), ['-hide_banner', '-i', from])).stderr, sound = /Audio: (\w+)/.exec(codec)?.[1];
	const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', from, ...(picture ? ['-map', '0:v:0', '-c:v', 'copy', '-bsf:v', colours, '-color_range', fullRange ? 'pc' : 'tv', '-colorspace', 'bt709'] : ['-vn']), ...(sound ? ['-map', '0:a:0', ...(sound === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])] : []), '-movflags', '+faststart', part]);
	if (r.status !== 0 || !existsSync(part)) { rmSync(part, { force: true }); throw new Error(`The recording could not be put in order: ${(r.error?.message ?? r.stderr).slice(-300)}`); }
	renameSync(part, to);
}

export async function finishRecording(input: z.input<typeof FinishRecording>): Promise<Recorded> {
	const b = FinishRecording.parse(input), g = find(b.id);
	await stopHelper(g); await g.writing;
	const media = path.join(g.dir, 'media'), name = freeName(media, b.name), files: Recorded['files'] = [];
	mkdirSync(media, { recursive: true });
	for (const kind of b.files) {
		const from = path.join(g.folder, `${kind}.mp4`), to = `${name}${LABEL[kind]}.${kind === 'sound' ? 'm4a' : 'mp4'}`;
		if (!existsSync(from) || statSync(from).size < 1000) { if (kind === 'screen') throw new Error('Nothing was recorded.'); continue; }
		await tidy(from, path.join(media, to), b.fullRange);
		files.push({ kind, path: `media/${to}`, name: to });
	}
	let pointer: string | null = null, clicks = 0;
	const way = path.join(g.folder, 'pointer.jsonl');
	if (g.pointer && existsSync(way)) {
		const track = pointerTrack(readFileSync(way, 'utf8'), { began: b.began, pauses: b.pauses, width: b.width, height: b.height });
		if (track.path.length) { pointer = `media/${name}.pointer.json`; clicks = track.clicks.length; writeFileSync(path.join(g.dir, pointer), JSON.stringify(track)); }
	}
	going.delete(b.id);
	rmSync(g.folder, { recursive: true, force: true });
	return { files, pointer, clicks };
}

/** Recordings that were cut off: the program or the PC went down while they ran. */
export function leftRecordings(dir: string): { id: string; started: number; bytes: number }[] {
	const cache = path.join(dir, 'cache');
	if (!existsSync(cache)) return [];
	return readdirSync(cache).filter((f) => f.startsWith('recording-') && !going.has(f.slice(10))).flatMap((f) => {
		const folder = path.join(cache, f), screen = path.join(folder, 'screen.mp4');
		if (!existsSync(screen) || statSync(screen).size < 100_000) { rmSync(folder, { recursive: true, force: true }); return []; }
		let started = statSync(folder).birthtimeMs / 1000; try { started = (JSON.parse(readFileSync(path.join(folder, 'about.json'), 'utf8')) as { started: number }).started; } catch { /* the folder's own date */ }
		return [{ id: f.slice(10), started, bytes: statSync(screen).size }];
	});
}
/** Takes a recording up again that was cut off, so that it can be finished (or thrown away) like any other. */
export function resumeLeft(dir: string, id: string): void {
	const folder = path.join(dir, 'cache', `recording-${id}`);
	if (!/^[a-z0-9]+$/.test(id) || !existsSync(folder)) throw new Error('This recording is gone.');
	going.set(id, { id, dir, folder, helper: null, pointer: existsSync(path.join(folder, 'pointer.jsonl')), writing: Promise.resolve() });
	appendFileSync(path.join(folder, 'pointer.jsonl'), '');
}
/** When the server ends, helpers end with it. */
export function stopAllRecordings() { for (const g of going.values()) g.helper?.kill(); }
