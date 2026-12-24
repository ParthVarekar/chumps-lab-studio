// The whole way of a tutorial: a recording made here (screen, camera, pointer, clicks), written down, and edited by Auto Edit. Afterwards
// everything still has to belong together. Uses the sample recording of `showcase` with an invented hand.
//   node ../node_modules/tsx/dist/cli.mjs test/record-auto.mts [--port 4173] [--keep] [--frames folder]     (from app/, with the editor running; makes projects/_qa-recauto)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Clip, type Project, type Track } from '@cls/engine/src/seq/schema';
import { KEY_REASON, recordingOps } from '../shared/recording';
import { applySeqOps } from '../shared/seqops';

const args = process.argv.slice(2), value = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined), port = value('--port') ?? process.env.CLS_WEB_PORT ?? '4173', DIR = 'D:/ChumpsLabStudio/projects/_qa-recauto', FROM = 'D:/ChumpsLabStudio/projects/showcase/media';
let good = 0, bad = 0;
const check = (ok: boolean, name: string, detail: unknown = '') => { if (ok) good++; else bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `   ${JSON.stringify(detail)}`}`); };
const api = async <T,>(path: string, body: unknown): Promise<T> => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = (await r.json()) as T & { error?: string }; if (d.error) throw new Error(`${path}: ${d.error}`); return d; };
rmSync(DIR, { recursive: true, force: true }); mkdirSync(`${DIR}/media`, { recursive: true });
spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', `${FROM}/footage.mp4`, '-i', `${FROM}/narration.m4a`, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', `${DIR}/media/Recording.mp4`]);
const about = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', `${DIR}/media/Recording.mp4`], { encoding: 'utf8' }).stdout) as { streams: { width: number; height: number }[]; format: { duration: string } }, long = Number(about.format.duration), { width, height } = about.streams[0];
spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', String(long), '-i', 'testsrc2=s=640x480:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', `${DIR}/media/Camera.mp4`]);
// The hand wanders in slow curves and clicks every nine seconds.
const path: [number, number, number, number][] = []; for (let t = 0; t < long; t += 1 / 30) path.push([Math.round(t * 1000) / 1000, 0.5 + 0.34 * Math.sin(t * 0.7), 0.5 + 0.32 * Math.sin(t * 0.43 + 1), 0]);
const clicks = Array.from({ length: Math.floor(long / 9) }, (_, i) => { const t = 5 + i * 9, p = path[Math.round(t * 30)]; return p ? [t, p[1], p[2], 1, t + 0.09] : null; }).filter(Boolean), track = { v: 1, path, clicks, keys: [] };
writeFileSync(`${DIR}/media/Recording.pointer.json`, JSON.stringify(track));
let p: Project = emptyProject('_qa-recauto', 1920, 1080, 30);
const item = (id: string, file: string, w: number, h: number, sound: boolean, more = {}) => p.items.push({ id, name: file, kind: 'video', binId: null, path: `media/${file}`, duration: long, width: w, height: h, fps: 30, hasAudio: sound, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0, ...more } as never);
item('rec', 'Recording.mp4', width, height, true, { pointer: 'media/Recording.pointer.json' }); item('cam', 'Camera.mp4', 640, 480, false);
const bare = structuredClone(p);
p = applySeqOps(p, recordingOps(p, p.activeSequence, { screen: 'rec', camera: 'cam', track: track as never, skip: [0, 0], zoom: { by: 'clicks', seconds: 3, amount: 1.8 }, pointer: true, keys: false, fit: false, fps: 30 })).project;
writeFileSync(`${DIR}/project.json`, JSON.stringify({ name: '_qa-recauto' })); writeFileSync(`${DIR}/studio.json`, JSON.stringify(p));
const clipsOf = (q: Project, id: string): { track: Track; clip: Clip }[] => { const s = activeSequence(q); return s.videoTracks.flatMap((t) => t.clips.filter((c) => c.itemId === id).map((clip) => ({ track: t, clip }))); }, reasons = (q: Project) => activeSequence(q).videoTracks.flatMap((t) => t.clips).map((c) => c.meta.reason ?? ''), zoomsBefore = reasons(p).filter((r) => /where you clicked/.test(r)).length;
try {
	check(zoomsBefore > 5, 'the recording has its zooms to the clicks', zoomsBefore);
	let t = Date.now(); const heard = await api<{ count?: number }>('/api/v2/transcribe', { dir: DIR }); check((heard.count ?? 0) > 150, `the voice is written down (${heard.count} words, ${((Date.now() - t) / 1000).toFixed(0)} s)`, heard);
	t = Date.now(); const { jobId } = await api<{ jobId: string }>('/api/v2/auto-edit', { dir: DIR, style: 'launch-film', model: 'off' }); let j: { state: string; error?: string; message?: string };
	for (;;) { j = await api('/api/v2/auto-edit/status', { jobId }); if (j.state !== 'running') break; await new Promise((r) => setTimeout(r, 1000)); }
	check(j.state === 'done', `Auto Edit goes through (${((Date.now() - t) / 1000).toFixed(0)} s)`, j);
	const q = JSON.parse(readFileSync(`${DIR}/studio.json`, 'utf8')) as Project, seq = activeSequence(q), end = Math.max(...seq.videoTracks.flatMap((v) => v.clips).map((c) => c.start + c.duration)), rec = clipsOf(q, 'rec'), cam = clipsOf(q, 'cam');
	const at = (list: typeof rec, s: number) => list.find(({ clip: c }) => s >= c.start && s < c.start + c.duration)?.clip, apart: number[] = []; let both = 0;
	for (let s = 0.5; s < end; s += 0.25) { const a = at(rec, s), b = at(cam, s); if (a && b) { both++; apart.push(Math.abs(a.srcIn + (s - a.start) * a.speed - b.srcIn - (s - b.start) * b.speed)); } }
	check(both > 100 && Math.max(...apart) < 0.035, 'camera and screen show the same moment everywhere', { both, most: Math.max(...apart) });
	check(rec.length > 0 && rec.every(({ clip: c }) => c.effects.some((e) => e.type === 'pointer')), 'every piece of the recording has its pointer');
	const windows = seq.videoTracks.flatMap((v) => v.clips).filter((c) => c.component?.component === 'FilmWindow'), left = reasons(q).filter((r) => /where you clicked/.test(r)).length;
	check(windows.length > 0 && windows.every((c) => (c.component!.props as { slabs: { media: { src: string } }[] }).slabs.every((s) => s.media.src === 'media/Recording.mp4')), 'framed scenes show the screen, not the face in the corner', windows.map((c) => c.component!.props));
	// In front of the face: only scenes of type. Behind it: whatever shows or enlarges the recording.
	const row = (has: (c: Clip) => boolean) => seq.videoTracks.map((v, i) => (v.clips.some(has) ? i : -1)).filter((i) => i >= 0), face = row((c) => c.itemId === 'cam');
	check(face.length === 1 && row((c) => c.component?.component === 'FilmWindow' || c.effects.some((e) => e.type === 'zoom')).every((i) => i < face[0]) && row((c) => c.component?.component === 'FilmStatement' && !(c.component.props as { over?: boolean }).over).every((i) => i > face[0]), 'the face stays in front of zooms and frames, and makes way for type', seq.videoTracks.map((v) => `${v.id} ${v.name}: ${[...new Set(v.clips.map((c) => c.component?.component ?? c.itemId))].join(' ')}`));
	console.log(`${end.toFixed(1)} s of ${long.toFixed(1)} s, ${windows.length} framed scenes, ${reasons(q).filter((r) => /^Auto edit/.test(r)).length} things made, ${left} zooms to clicks left`);
	writeFileSync(`${DIR}/scenes.json`, JSON.stringify(windows.map((c) => ({ start: c.start, duration: c.duration, props: c.component!.props }))));
	// The same recording with zooms from the shortcut. A person laid them, so Auto Edit keeps every one, on the very moment it was pressed, and lays nothing over it.
	{
		const presses = [6.2, 33, 61, 90].filter((s) => s < long - 6), keyed = { ...track, by: 'keys', zooms: presses.map((s) => { const at = path[Math.round(s * 30)]; return [s, at[1], at[2]]; }) }; writeFileSync(`${DIR}/media/Recording.pointer.json`, JSON.stringify(keyed));
		const k = applySeqOps(bare, recordingOps(bare, bare.activeSequence, { screen: 'rec', camera: 'cam', track: keyed as never, skip: [0, 0], zoom: { by: 'keys', seconds: 3, amount: 2 }, pointer: true, keys: false, fit: false, fps: 30 })).project; writeFileSync(`${DIR}/studio.json`, JSON.stringify(k)); await api('/api/v2/open', { dir: DIR, reload: true });
		const mine = (x: Project) => activeSequence(x).videoTracks.flatMap((v) => v.clips).filter((c) => c.meta.reason === KEY_REASON); check(mine(k).length === presses.length, 'the shortcut made its zooms', mine(k).length);
		const { jobId: second } = await api<{ jobId: string }>('/api/v2/auto-edit', { dir: DIR, style: 'launch-film', model: 'off' }); let e: { state: string; message?: string }; for (;;) { e = await api('/api/v2/auto-edit/status', { jobId: second }); if (e.state !== 'running') break; await new Promise((r) => setTimeout(r, 300)); }
		const after = JSON.parse(readFileSync(`${DIR}/studio.json`, 'utf8')) as Project, kept = mine(after), screen = clipsOf(after, 'rec'), moment = kept.map((z) => { const a = at(screen, z.start + 0.05); return a ? a.srcIn + (z.start - a.start) * a.speed : -1; }), others = activeSequence(after).videoTracks.flatMap((v) => v.clips).filter((c) => /^Auto edit/.test(c.meta.reason ?? '') && (c.effects.some((x) => x.type === 'zoom') || c.component?.component === 'FilmWindow'));
		check(e.state === 'done' && kept.length === presses.length && moment.every((m, i) => Math.abs(m - presses[i]) < 0.1), 'after Auto Edit they still stand on the moment they were pressed', { state: e.state, moment, presses, kept: kept.map((z) => [z.start, z.duration]) });
		check(kept.every((z) => !others.some((o) => o.start < z.start + z.duration - 0.05 && o.start + o.duration > z.start + 0.05)), 'and nothing else zooms there', kept.map((z) => [z.start, z.duration]));
	}
	if (value('--frames')) {
		const out = value('--frames')!; mkdirSync(out, { recursive: true });
		const times = [...windows.slice(0, 5).map((c) => c.start + c.duration * 0.6), end * 0.2, end * 0.5, end * 0.8];
		for (const [i, s] of times.entries()) spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', DIR, '--kind', 'png', '--at', s.toFixed(3), '--scale', '0.5', '--out', `${out}/${i}.png`], { cwd: '../engine' });
		check(times.every((_, i) => existsSync(`${out}/${i}.png`)), 'its pictures are drawn');
	}
} catch (e) { check(false, `it broke: ${(e as Error).message.slice(0, 500)}`); }
if (!args.includes('--keep')) rmSync(DIR, { recursive: true, force: true });
console.log(`\n${good} of ${good + bad} checks pass`);
process.exit(bad ? 1 : 0);
