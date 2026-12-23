// Bringing recordings in (server/media.ts): what the browser cannot play is repacked without loss when only its container is
// wrong, every picture stays where it was, and what happens is told.
//   node ../node_modules/tsx/dist/cli.mjs test/import.test.mts   (from app/)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { converting, ensureWebPlayable, listMedia, probe, probeFile, receiveUpload, roomFor } from '../server/media';

const base = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache'); mkdirSync(base, { recursive: true });
const root = mkdtempSync(path.join(base, 'import-test-')), dir = path.join(root, 'p'), media = path.join(dir, 'media'); mkdirSync(media, { recursive: true });
let checks = 0;
const same = (got: unknown, want: unknown, what: string) => { assert.deepEqual(got, want, what); checks++; }, ok = (x: unknown, what: string) => { assert.ok(x, what); checks++; };
const ff = (...args: string[]) => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 64e6 }); assert.equal(r.status, 0, r.stderr); };
/** A recording as OBS writes it, with the number of every picture painted along its top edge as white and black squares. */
const bits = Array.from({ length: 10 }, (_, i) => `drawbox=x=${i * 32}:y=0:w=32:h=32:c=white:t=fill:enable='gt(mod(floor(n/${2 ** i}),2),0)'`).join(',');
const record = (file: string, rate: string, seconds: number, ...how: string[]) => ff('-f', 'lavfi', '-i', `color=c=black:s=640x360:r=${rate}:d=${seconds}`, '-f', 'lavfi', '-i', `sine=440:r=48000:d=${seconds}`, '-vf', bits, ...how, file);
const numbers = (file: string) => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', 'crop=320:32:0:0,scale=10:1:flags=area,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { windowsHide: true, maxBuffer: 64e6 }); return Array.from({ length: r.stdout.length / 10 }, (_, k) => Array.from({ length: 10 }, (_, i) => (r.stdout[k * 10 + i] > 127 ? 2 ** i : 0)).reduce((a, b) => a + b, 0)); };
const times = (file: string) => spawnSync(ffprobePath(), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8', windowsHide: true }).stdout.split(/\s+/).filter(Boolean).map(Number).sort((a, b) => a - b);
/** The sound and picture packets, to see that nothing was encoded again. */
const content = (file: string) => spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0', '-c', 'copy', '-f', 'streamhash', '-'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/).sort();
const upload = async (file: string, name: string) => { const s = createReadStream(file); s.on('error', () => undefined); try { return await receiveUpload(dir, name, Object.assign(s, { headers: {} }) as unknown as IncomingMessage); } finally { s.destroy(); } };
const x264 = ['-c:v', spawnSync(ffmpegPath(), ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true }).stdout.includes('libx264') ? 'libx264' : 'h264_mf'], bf = x264[1] === 'libx264' ? ['-bf', '2', '-pix_fmt', 'yuv420p'] : ['-pix_fmt', 'yuv420p'];
const told: [string, number | null][] = []; converting.tell = (_d, name, share) => { told.push([name, share]); };

try {
	// ---- an OBS recording in MKV: repacked, not encoded, and kept once
	const obs = path.join(root, 'obs.mkv'); record(obs, '60', 6, ...x264, ...bf, '-g', '120', '-c:a', 'aac');
	const a = await upload(obs, 'My recording.mkv');
	same([a.name, a.path, a.fps, a.isVfr, a.hasAudio, readdirSync(media).filter((f) => !f.startsWith('_'))], ['My recording.mp4', 'media/My recording.mp4', 60, false, true, ['My recording.mp4']], 'one file, that plays');
	same(readdirSync(path.join(media, '_proxies')), [], 'nothing left over');
	const made = path.join(media, a.name); same(content(made), content(obs), 'the same pictures and the same sound, bit for bit'); same(numbers(made), Array.from({ length: 360 }, (_, i) => i), 'in the same order');
	ok(times(made).every((t, i) => Math.abs(t - i / 60) < 0.00002), 'every picture is exactly where it belongs'); ok(times(obs).some((t, i) => Math.abs(t - i / 60) > 0.0002), 'which MKV cannot do');
	ok(told[0][0] === 'My recording.mkv' && told.at(-1)![1] === null && told.slice(0, -1).every(([, s]) => s! >= 0 && s! <= 1), 'it was told, under the name the person knows'); told.length = 0;

	// ---- the American rate, sound that is not AAC, a second one with the same name
	const ntsc = path.join(root, 'ntsc.mkv'); record(ntsc, '60000/1001', 5, ...x264, ...bf, '-c:a', 'libopus');
	const b = await upload(ntsc, 'My recording.mkv'), bFile = path.join(media, b.name);
	same([b.name, b.fps, probe(bFile, 'video').aCodec], ['My recording (2).mp4', 59.94, 'aac'], 'its own name, the exact rate, sound the browser knows');
	ok(times(bFile).every((t, i) => Math.abs(t - i * 1001 / 60000) < 0.00002), 'exact at 59.94 as well');

	// ---- MOV needs one pass; MP4 stays as it is
	const mov = path.join(root, 'phone.mov'); record(mov, '30', 3, ...x264, ...bf, '-c:a', 'aac');
	const c = await upload(mov, 'phone.mov'); same([c.path, numbers(path.join(media, c.name)).length], ['media/phone.mp4', 90], 'a MOV');
	// A phone held upright: the picture is stored lying down, with a note to turn it. It counts as upright, and is still not encoded.
	const lying = path.join(root, 'lying.mp4'), upright = path.join(root, 'upright.mov'); record(lying, '30', 1, ...x264, ...bf, '-c:a', 'aac'); ff('-display_rotation', '90', '-i', lying, '-c', 'copy', upright);
	const u = await upload(upright, 'upright.mov'), uFile = path.join(media, u.name); same([u.width, u.height, u.path, content(uFile)], [360, 640, 'media/upright.mp4', content(upright)], 'an upright video from a phone');
	const seenAs = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', uFile, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true }).stdout.length; same(seenAs, 360 * 640, 'and is shown upright');
	// The same with a photo: 300 x 200 pixels and the note "turn to the right" in front of them.
	const photo = path.join(media, 'photo.jpg'), flat = path.join(root, 'flat.jpg'); ff('-f', 'lavfi', '-i', 'color=c=red:s=300x200', '-frames:v', '1', flat);
	const jpg = readFileSync(flat), note = Buffer.from('ffe100224578696600004d4d002a000000080001011200030000000100060000000000000000', 'hex'); writeFileSync(photo, Buffer.concat([jpg.subarray(0, 2), note, jpg.subarray(2)])); copyFileSync(flat, path.join(media, 'flat.jpg'));
	same([probe(photo, 'image'), probe(path.join(media, 'flat.jpg'), 'image')].map((x) => [x.width, x.height]), [[200, 300], [300, 200]], 'an upright photo from a phone'); rmSync(photo); rmSync(path.join(media, 'flat.jpg'));
	const mp4 = path.join(root, 'plain.mp4'); record(mp4, '30', 2, ...x264, ...bf, '-c:a', 'aac'); told.length = 0;
	const d = await upload(mp4, 'plain.mp4'); same([d.path, readFileSync(path.join(media, d.name)).equals(readFileSync(mp4)), told.length], ['media/plain.mp4', true, 0], 'an MP4 is only copied');

	// ---- pictures the browser cannot play are encoded; a file somebody put into the folder is not touched
	const deep = path.join(media, 'ten bit.mkv'); record(deep, '30', 2, '-c:v', 'ffv1', '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le'); const was = statSync(deep).size;
	const p = await probeFile(deep, 'video'), e = await ensureWebPlayable(dir, 'ten bit.mkv', p); same([e.relPath, e.probed.vCodec, e.probed.pixFmt, e.probed.fps, statSync(deep).size], ['media/_proxies/ten bit.mkv.mp4', 'h264', 'yuv420p', 30, was], 'encoded beside it');
	same(numbers(path.join(dir, e.relPath)), Array.from({ length: 60 }, (_, i) => i), 'without losing a picture');
	const found = path.join(media, 'found.mkv'); copyFileSync(obs, found); told.length = 0;
	const [x, y] = await Promise.all([listMedia(dir), listMedia(dir)]); same([x.map((m) => m.path).sort(), told.filter(([, s]) => s === null)], [y.map((m) => m.path).sort(), [['found.mkv', null]]], 'asked twice at once, made once');
	ok(existsSync(found) && x.find((m) => m.name === 'found.mkv')!.path === 'media/_proxies/found.mkv.mp4' && x.every((m) => m.kind !== 'video' || (m.thumb && existsSync(path.join(dir, m.thumb)))), 'found, playable, with a picture');
	told.length = 0; await listMedia(dir); same(told, [], 'the second time nothing is made again');

	// ---- looking into files both ways gives the same, and does not hold anything up
	same(await probeFile(ntsc, 'video'), probe(ntsc, 'video'), 'both ways');
	let beats = 0; const beat = setInterval(() => beats++, 5); await Promise.all(Array.from({ length: 6 }, (_, i) => { const f = path.join(root, `n${i}.mkv`); copyFileSync(obs, f); return probeFile(f, 'video'); })); clearInterval(beat); ok(beats > 5, `${beats} beats`);

	// ---- what goes wrong says why, and leaves nothing behind
	const before = readdirSync(media).sort(); writeFileSync(path.join(root, 'text.mkv'), 'this is not a video');
	await assert.rejects(upload(path.join(root, 'text.mkv'), 'text.mkv'), /"text.mkv" could not be read as media/); await assert.rejects(upload(mp4, 'program.exe'), /not a video, a sound or a picture/); same(readdirSync(media).sort(), before, 'nothing left');
	assert.throws(() => roomFor(dir, 'long.mkv', 9e9, { freeGb: 3.2, totalGb: 100, mount: 'D:\\' }), /not enough room on D: for "long.mkv": 8.4 GB are needed, and 3.2 GB are free/); roomFor(dir, 'long.mkv', 9e9, { freeGb: 30, totalGb: 100, mount: 'D:\\' }); checks += 3;
	console.log(`Bringing recordings in: ${checks} checks passed`);
} finally { rmSync(root, { recursive: true, force: true }); }
