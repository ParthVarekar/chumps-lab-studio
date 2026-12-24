// What else can come out of an edit: a GIF, only the sound, one picture, and the chapters of a video.
//   node ../node_modules/tsx/dist/cli.mjs test/export-kinds.test.mts     (from app/; makes projects/_qa-kinds, about a minute)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { chapterFile, chaptersOf, chapterText } from '@cls/engine/src/seq/chapters';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { componentContent } from '../src/pro/quick';

// ---- chapters
const run = (p: Project, ops: SeqOp[]) => { const r = applySeqOps(p, ops, 'user'), bad = r.notes.filter((n) => !n.ok); assert.deepEqual(bad.map((n) => n.message), []); return r.project; };
const marks = (list: [number, string][]) => run(emptyProject('c', 1280, 720, 30), list.map(([at, name]) => ({ op: 'add_marker', at, name }) as SeqOp)).sequences[0];
const text = (s: ReturnType<typeof marks>, from?: number, to?: number) => chapterText(chaptersOf(s, from, to)).split('\n');
assert.deepEqual(text(marks([[0.4, 'Hello'], [65, 'Setup'], [130.6, '  The   loop ']])), ['0:00 Hello', '1:05 Setup', '2:10 The loop'], 'the first one is at the very beginning');
assert.deepEqual(text(marks([[30, 'Setup'], [90, 'Loop']])), ['0:00 Start', '0:30 Setup', '1:30 Loop'], 'nothing there: it is called Start');
assert.deepEqual(text(marks([[0, 'A'], [4, 'too soon'], [20, 'B'], [50, 'C'], [55, 'too short']]), 0, 60), ['0:00 A', '0:20 B', '0:50 C'], 'none is shorter than ten seconds');
assert.deepEqual(text(marks([[0, 'A'], [20, 'B'], [50, 'C']]), 0, 55), ['0:00 A', '0:20 B'], 'not the last one either');
assert.deepEqual(text(marks([[10, 'A'], [100, 'B'], [3700, 'C']])), ['0:00:00 Start', '0:00:10 A', '0:01:40 B', '1:01:40 C'], 'hours when there are any');
assert.deepEqual(text(marks([[10, 'A'], [100, 'B'], [200, 'C']]), 90, 400), ['0:00 Start', '0:10 B', '1:50 C'], 'counted from where the export begins');
assert.deepEqual(chaptersOf(marks([])), []); assert.deepEqual(chaptersOf(run(emptyProject('n', 1280, 720, 30), [{ op: 'add_marker', at: 3 } as SeqOp]).sequences[0]), [], 'a marker without a name is none');
{
	const card = (at: number, title: string) => ({ op: 'add_clip', track: 'V2', at, duration: 2, name: title, component: componentContent('ChapterCard', { title }, { x: 0, y: 0, w: 100, h: 100 }, 'screen') }) as unknown as SeqOp;
	const p = run(emptyProject('s', 1280, 720, 30), [card(12, 'One'), card(40, '*Two*'), card(80, 'Three')]);
	assert.deepEqual(text(p.sequences[0]), ['0:00 Start', '0:12 One', '0:40 Two', '1:20 Three'], 'chapter scenes');
	assert.deepEqual(text(run(p, [{ op: 'add_marker', at: 0, name: 'Mine' }, { op: 'add_marker', at: 30, name: 'Yours' }] as SeqOp[]).sequences[0]), ['0:00 Mine', '0:30 Yours'], 'named markers come first');
}
assert.match(chapterFile([{ at: 0, name: 'A=B; #1' }, { at: 12.5, name: 'C' }], 30), /START=0\nEND=12500\ntitle=A\\=B\\; \\#1\n\[CHAPTER\]\nTIMEBASE=1\/1000\nSTART=12500\nEND=30000/);

// ---- files: 24 s of moving pattern with a quiet tone
const DIR = 'D:/ChumpsLabStudio/projects/_qa-kinds', OUT = `${DIR}/renders`; rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
spawnSync(ffmpegPath(), ['-v', 'error', '-y', '-f', 'lavfi', '-t', '24', '-i', 'testsrc2=s=1280x720:r=30', '-f', 'lavfi', '-t', '24', '-i', 'sine=440:sample_rate=48000,volume=-12dB', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${DIR}/media/a.mp4`]);
let p = emptyProject('_qa-kinds', 1280, 720, 30); p.items.push({ id: 'a', name: 'a.mp4', kind: 'video', binId: null, path: 'media/a.mp4', duration: 24, width: 1280, height: 720, fps: 30, hasAudio: true, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 } as never);
p = run(p, [{ op: 'place', itemId: 'a', at: 0 }, { op: 'add_marker', at: 0, name: 'First part' }, { op: 'add_marker', at: 12, name: 'Second part' }] as SeqOp[]);
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-kinds' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
const go = (...args: string[]) => { const t = Date.now(), r = spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', DIR, ...args], { cwd: '../engine', encoding: 'utf8', windowsHide: true }); return { code: r.status, out: r.stdout.trim().split(/\r?\n/).at(-1)!, all: r.stdout + r.stderr, s: (Date.now() - t) / 1000 }; };
const probe = (f: string) => JSON.parse(spawnSync(ffprobePath(), ['-v', 'error', '-show_streams', '-show_format', '-show_chapters', '-count_frames', '-of', 'json', f], { encoding: 'utf8' }).stdout) as { streams: Record<string, string>[]; format: Record<string, string>; chapters: { start_time: string; end_time: string; tags: { title: string } }[] };
const loud = (f: string) => Number(/I:\s*(-?[\d.]+) LUFS/.exec(spawnSync(ffmpegPath(), ['-hide_banner', '-i', f, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary:')[1] ?? '')?.[1]);
const say = (name: string, r: { s: number }, more: string) => console.log(`${name.padEnd(9)} ${r.s.toFixed(1).padStart(5)} s   ${more}`);

const film = go('--out', `${OUT}/film.mp4`); assert.equal(film.code, 0, film.all.slice(-800));
const f = probe(film.out); assert.deepEqual(f.chapters.map((c) => [Number(c.start_time), Number(c.end_time), c.tags.title]), [[0, 12, 'First part'], [12, 24, 'Second part']], 'the video knows its chapters');
assert.equal(f.streams.filter((s) => s.codec_type !== 'data').length, 2); say('video', film, `${f.chapters.length} chapters`);

for (const kind of ['mp3', 'wav']) {
	const r = go('--kind', kind, '--range', '2-10', '--loudness', '-16', '--out', `${OUT}/sound.${kind}`); assert.equal(r.code, 0, r.all.slice(-800));
	const q = probe(r.out), l = loud(r.out); assert.equal(q.streams.length, 1); assert.equal(q.streams[0].codec_name, kind === 'mp3' ? 'mp3' : 'pcm_s24le');
	assert.ok(Math.abs(Number(q.format.duration) - 8) < 0.08, `${kind}: ${q.format.duration} s`); assert.ok(Math.abs(l + 16) < 0.6, `${kind}: ${l} LUFS`); say(kind, r, `${q.format.duration} s, ${l} LUFS`);
}
const gif = go('--kind', 'gif', '--gif', '480x12', '--range', '1-4', '--out', `${OUT}/small.gif`); assert.equal(gif.code, 0, gif.all.slice(-800));
const g = probe(gif.out).streams; assert.equal(g.length, 1); assert.deepEqual([g[0].codec_name, g[0].width, g[0].height], ['gif', 480, 270]); assert.ok(Math.abs(Number(g[0].nb_read_frames) - 36) <= 1, `${g[0].nb_read_frames} pictures`); say('gif', gif, `${g[0].nb_read_frames} pictures, ${g[0].width} × ${g[0].height}`);

const png = go('--kind', 'png', '--at', '7.5', '--out', `${OUT}/one.png`); assert.equal(png.code, 0, png.all.slice(-800));
const q = probe(png.out).streams[0]; assert.deepEqual([q.codec_name, q.width, q.height], ['png', 1280, 720]);
/** How near the picture comes to a frame of the exported video, whose colours went the same way. */
const near = (n: number) => Number(/average:([\d.]+)/.exec(spawnSync(ffmpegPath(), ['-hide_banner', '-i', png.out, '-i', film.out, '-filter_complex', `[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[a];[1:v]select=eq(n\\,${n}),format=yuv420p[b];[a][b]psnr`, '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1]), db = near(225);
assert.ok(db > 30 && db > near(224) + 1 && db > near(226) + 1, `the picture at 7.5 s: ${db} dB, its neighbours ${near(224)} and ${near(226)}`); say('png', png, `${q.width} × ${q.height}, ${db.toFixed(1)} dB from that frame of the video, ${near(226).toFixed(1)} from the next`);

// Smaller files: HEVC where a graphics card makes it, otherwise H.264 and a word about it.
const small = go('--codec', 'hevc', '--range', '0-14', '--out', `${OUT}/small.mp4`); assert.equal(small.code, 0, small.all.slice(-800)); const sv = probe(small.out).streams.find((s) => s.codec_type === 'video')!;
if (sv.codec_name === 'hevc') assert.deepEqual([sv.codec_tag_string, sv.color_space, sv.color_range, sv.nb_read_frames], ['hvc1', 'bt709', 'tv', '420']); else { assert.equal(sv.codec_name, 'h264'); assert.match(small.all, /notice: .*cannot make the smaller kind of video/); } say('hevc', small, `${sv.codec_name}, ${sv.nb_read_frames} pictures`);
const plain = spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', DIR, '--codec', 'hevc', '--range', '0-1', '--out', `${OUT}/cpu.mp4`], { cwd: '../engine', encoding: 'utf8', env: { ...process.env, CLS_FORCE_CPU: '1' } }); assert.equal(plain.status, 0); assert.match(plain.stdout, /cannot make the smaller kind of video/); assert.equal(probe(`${OUT}/cpu.mp4`).streams[0].codec_name, 'h264');

// Nothing to hear is said, not written.
p = structuredClone(p); p.sequences[0].audioTracks.forEach((t) => { t.clips = []; }); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
const none = go('--kind', 'mp3', '--out', `${OUT}/none.mp3`); assert.equal(none.code, 1); assert.match(none.all, /no sound in this stretch/); assert.ok(!existsSync(`${OUT}/none.mp3`));
assert.deepEqual(readdirSync(OUT).filter((x) => /\.(txt|m4a|part|mix)/.test(x)), [], 'nothing left lying around');
rmSync(DIR, { recursive: true, force: true });
console.log('Kinds of export: all checks passed');
process.exit(0);
