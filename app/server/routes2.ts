/**
 * v2 API (the Premiere-style editor): projects as studio.json, every change through shared/seqops.ts.
 *   POST /api/v2/open      {dir}                       → project, rev, assetBase, transcript words
 *   POST /api/v2/ops       {dir, ops, author?, dryRun?} → applied project + one note per op (pushed to every editor over SSE)
 *   POST /api/v2/undo|redo {dir}
 *   POST /api/v2/import    {dir, paths?}               → adds files in media/ to the project as items
 *   POST /api/v2/export    {dir, ...options}           → renders an MP4 (logs stream over SSE)
 *   GET  /api/v2/peaks     ?dir&path                    → audio peaks of a media file (for waveforms)
 *   GET  /api/v2/strip     ?dir&path&n                  → a filmstrip of n thumbnails (for timeline clips)
 *   GET  /api/v2/schema                                 → JSON Schema of the ops (for AI clients)
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compare } from 'fast-json-patch';
import { z } from 'zod';
import { activeSequence, Project, sequenceDuration } from '@cls/engine/src/seq/schema';
import { probeHardware } from '@cls/engine/scripts/lib/hw';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { audioGraph } from '@cls/engine/scripts/lib/pipeline2';
import { IntentPlan, intentDescriptions } from '../shared/intents';
import { applySeqOps, SeqOp, type SeqNote } from '../shared/seqops';
import { invalidateContext, loadContext } from './context';
import { kindOf, listMedia } from './media';
import { loadStudio, remigrate, saveStudio } from './studio';

interface Doc2 { dir: string; project: Project; rev: number; undo: Project[]; redo: Project[] }
export const docs2 = new Map<string, Doc2>();

type Handler = (body: any, url: URL) => unknown | Promise<unknown>;
interface Deps { safeDir: (d: string) => string; serve: (dir: string) => Promise<string>; emit: (e: unknown) => void; replan: (dir: string) => Promise<{ code: number }> }

const ENGINE = path.resolve(import.meta.dirname, '..', '..', 'engine');
const SIDECAR = path.resolve(import.meta.dirname, '..', '..', 'sidecar');
let exportJob: ReturnType<typeof spawn> | null = null;
let exportCancelled = false;

export function openDoc2(dir: string): Doc2 {
	let d = docs2.get(dir);
	if (!d) { d = { dir, project: loadStudio(dir).project, rev: 1, undo: [], redo: [] }; docs2.set(dir, d); }
	return d;
}

/** Return IDs of file-backed project items whose source file is missing on disk (Offline Media). */
export function findOfflineItems(dir: string, project: Project): string[] {
	const missing: string[] = [];
	for (const it of project.items) {
		if (!it.path || (it.kind !== 'video' && it.kind !== 'audio' && it.kind !== 'image')) continue;
		const full = path.resolve(dir, it.path);
		if (!full.startsWith(dir + path.sep) || !existsSync(full)) missing.push(it.id);
	}
	return missing;
}

export function routes2(deps: Deps): Record<string, Handler> {
	const { safeDir, emit } = deps;
	// Warm the hardware probe once at server startup so GET /api/v2/system and AI/export routes answer immediately.
	void probeHardware().then((hw) => console.log(`[hw] ${hw.summary}`)).catch(() => undefined);
	const commit = (d: Doc2, next: Project, author: 'user' | 'ai', note: string) => {
		const patch = compare(d.project, next);
		if (!patch.length) return;
		d.undo.push(d.project);
		if (d.undo.length > 300) d.undo.shift();
		d.redo = [];
		saveStudio(d.dir, next, patch, author, note);
		d.project = next;
		d.rev++;
		emit({ type: 'doc2', dir: d.dir, rev: d.rev, project: next, by: author, note });
		void import('./assistant2').then((m) => m.warmAssistant(d.dir, next)).catch(() => undefined); // re-cache the project for the local AI
	};
	const step = (d: Doc2, which: 'undo' | 'redo') => {
		const from = which === 'undo' ? d.undo : d.redo, to = which === 'undo' ? d.redo : d.undo;
		const target = from.pop();
		if (!target) return false;
		to.push(d.project);
		saveStudio(d.dir, target, compare(d.project, target), 'user', which);
		d.project = target;
		d.rev++;
		emit({ type: 'doc2', dir: d.dir, rev: d.rev, project: target, by: 'user', note: which });
		void import('./assistant2').then((m) => m.warmAssistant(d.dir, target)).catch(() => undefined);
		return true;
	};
	const applyAndCommit = (d: Doc2, ops: SeqOp[], author: 'user' | 'ai', note?: string, dryRun = false, atomic = false) => {
		const res = applySeqOps(d.project, ops, author);
		const ok = res.notes.filter((n: SeqNote) => n.ok);
		if (atomic && ok.length !== res.notes.length) throw new Error(res.notes.find((entry) => !entry.ok)!.message);
		if (!dryRun && ok.length) commit(d, res.project, author, note ?? ok.map((n) => n.message).join('; '));
		return { project: res.project, notes: res.notes, rev: d.rev, applied: ok.length, dryRun, canUndo: d.undo.length, canRedo: d.redo.length, offlineItems: findOfflineItems(d.dir, res.project) };
	};

	return {
		'POST /api/v2/open': async (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			if (b.reload) { d.project = loadStudio(dir).project; d.rev++; }
			const ctx = loadContext(dir);
			return { dir, project: d.project, rev: d.rev, assetBase: await deps.serve(dir), words: ctx.words, canUndo: d.undo.length, canRedo: d.redo.length, offlineItems: findOfflineItems(dir, d.project) };
		},
		'POST /api/v2/ops': (b) => {
			const d = openDoc2(safeDir(b.dir));
			if (b.expectedRev !== undefined && b.expectedRev !== d.rev) throw new Error('The project changed after this preview. Create a new preview.');
			const ops = (b.ops as unknown[]).map((o) => SeqOp.parse(o));
			return applyAndCommit(d, ops, b.author === 'ai' ? 'ai' : 'user', b.note, !!b.dryRun, b.expectedRev !== undefined);
		},
		'GET /api/v2/intents/schema': () => ({ intents: intentDescriptions, schema: z.toJSONSchema(IntentPlan, { target: 'draft-7' }) }),
		'POST /api/v2/intents': async (b) => {
			const input = z.object({ dir: z.string(), steps: IntentPlan.shape.steps, time: z.number().nonnegative().optional(), dryRun: z.boolean().default(true), expectedRev: z.number().int().optional(), note: z.string().max(280).optional() }).parse(b);
			const d = openDoc2(safeDir(input.dir)), rev = d.rev;
			if (input.expectedRev !== undefined && input.expectedRev !== rev) throw new Error('The project changed after this preview. Create a new preview.');
			const { previewIntentPlan } = await import('./intent-compiler');
			const preview = await previewIntentPlan(d.project, { steps: input.steps }, { dir: d.dir, time: input.time });
			if (d.rev !== rev) throw new Error('The project changed while the intents were being checked. Try again.');
			if (!input.dryRun) commit(d, preview.project, 'ai', input.note ?? preview.summaries.join(' · '));
			return { ...preview, rev: d.rev, dryRun: input.dryRun, applied: input.dryRun ? 0 : preview.ops.length, canUndo: d.undo.length, canRedo: d.redo.length };
		},
		'POST /api/v2/undo': (b) => { const d = openDoc2(safeDir(b.dir)); return { ok: step(d, 'undo'), rev: d.rev, project: d.project, canUndo: d.undo.length, canRedo: d.redo.length, offlineItems: findOfflineItems(d.dir, d.project) }; },
		'POST /api/v2/redo': (b) => { const d = openDoc2(safeDir(b.dir)); return { ok: step(d, 'redo'), rev: d.rev, project: d.project, canUndo: d.undo.length, canRedo: d.redo.length, offlineItems: findOfflineItems(d.dir, d.project) }; },
		'GET /api/v2/offline': (_b, url) => { const dir = safeDir(url.searchParams.get('dir') ?? ''); const d = openDoc2(dir); return { offlineItems: findOfflineItems(dir, d.project) }; },
		'GET /api/v2/schema': () => z.toJSONSchema(SeqOp, { target: 'draft-7', unrepresentable: 'any' }),
		'GET /api/v2/system': (_b, url) => probeHardware({ refresh: url.searchParams.get('refresh') === '1' }),

		// Files already in media/ (uploads, the pipeline's footage) that are not project items yet → items.
		'POST /api/v2/import': (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			const want = Array.isArray(b.paths) ? new Set<string>(b.paths) : null;
			const have = new Set(d.project.items.map((i) => i.path).filter(Boolean));
			const ops: SeqOp[] = [];
			let n = d.project.items.length + 1;
			for (const m of listMedia(dir)) {
				if (have.has(m.path) || (want && !want.has(m.path))) continue;
				while (d.project.items.some((i) => i.id === `i${n}`)) n++;
				ops.push({ op: 'add_item', item: { id: `i${n++}`, name: m.name, kind: m.kind, binId: b.binId ?? null, path: m.path, duration: m.duration, width: m.width, height: m.height, fps: m.fps, hasAudio: m.hasAudio, hasVideo: m.kind !== 'audio' } });
			}
			if (!ops.length) return { added: 0, project: d.project, rev: d.rev, ids: [] };
			const r = applyAndCommit(d, ops, 'user', `imported ${ops.length} file${ops.length > 1 ? 's' : ''}`);
			return { added: ops.length, project: r.project, rev: r.rev, ids: r.notes.filter((x) => x.ok).map((x) => x.id) };
		},

		'POST /api/v2/export': async (b) => {
			const dir = safeDir(b.dir);
			if (exportJob) return { error: 'an export is already running' };
			exportCancelled = false;
			const args = ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', dir];
			if (b.seq) args.push('--seq', String(b.seq));
			if (b.range) args.push('--range', typeof b.range === 'string' ? b.range : `${Number(b.range.from)}-${Number(b.range.to)}`);
			if (b.scale) args.push('--scale', String(Number(b.scale)));
			if (b.crf) args.push('--crf', String(Number(b.crf)));
			if (b.preset) args.push('--preset', String(b.preset).replace(/[^a-z]/g, ''));
			if (b.encoder && ['auto', 'gpu', 'cpu'].includes(String(b.encoder))) args.push('--encoder', String(b.encoder));
			if (b.captions) args.push('--captions', String(b.captions).replace(/[^a-z]/g, ''));
			if (b.loudness !== undefined) args.push('--loudness', b.loudness === null ? 'off' : String(Number(b.loudness)));
			if (b.useCache === false) args.push('--no-cache');
			if (b.name) {
				const safe = String(b.name).replace(/[^\p{L}\p{N} _.()-]+/gu, '_').replace(/\.mp4$/i, '').slice(0, 100) || 'export';
				args.push('--out', path.join(dir, 'renders', `${safe}.mp4`));
			}
			emit({ type: 'export', state: 'start', startedAt: Date.now() });
			const r = await new Promise<{ code: number; out: string }>((resolve) => {
				exportJob = spawn(process.execPath, args, { cwd: ENGINE });
				let out = '';
				const fwd = (buf: Buffer) => {
					const s = buf.toString();
					out += s;
					emit({ type: 'log', text: s });
					const p = /progress:\s*(\d+)\/(\d+)/.exec(s);
					if (p) emit({ type: 'export', state: 'progress', done: Number(p[1]), total: Number(p[2]) });
					else {
						const m = /chunk (\d+)\/(\d+)/.exec(s);
						if (m) emit({ type: 'export', state: 'progress', done: Number(m[1]), total: Number(m[2]) });
					}
					const n = /notice:\s*(.+)/.exec(s);
					if (n) emit({ type: 'export', state: 'notice', notice: n[1].trim() });
				};
				exportJob.stdout!.on('data', fwd);
				exportJob.stderr!.on('data', fwd);
				exportJob.on('close', (code) => { exportJob = null; resolve({ code: code ?? 1, out }); });
			});
			const lines = r.out.trim().split(/\r?\n/);
			const notices = lines.map((l) => /^notice:\s*(.+)/.exec(l)?.[1]).filter(Boolean);
			if (exportCancelled) {
				emit({ type: 'export', state: 'cancelled' });
				return { code: 130, cancelled: true, output: null, message: 'Export cancelled' };
			}
			const output = r.code === 0 ? lines[lines.length - 1].trim() : null;
			emit({ type: 'export', state: r.code === 0 ? 'done' : 'failed', output });
			return {
				code: r.code,
				output,
				notice: notices[notices.length - 1] ?? null,
				message: r.code === 0 ? lines[lines.length - 2] : lines.filter((l) => /fail|error|not enough|missing/i.test(l)).slice(-1)[0] ?? 'export failed',
			};
		},
		'POST /api/v2/export/cancel': () => {
			if (!exportJob) return { ok: false };
			exportCancelled = true;
			const pid = exportJob.pid;
			if (process.platform === 'win32' && pid) {
				// Kill the full child tree (tsx -> node -> chrome / ffmpeg) so cancelled exports leave no orphans.
				spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
			} else {
				exportJob.kill();
			}
			return { ok: true };
		},

		'GET /api/v2/peaks': (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file) || !kindOf(rel) || kindOf(rel) === 'image') return { rate: 50, peaks: [] };
			const cache = path.join(dir, 'analysis', 'peaks', `${rel.replace(/[\\/:]/g, '_')}-${statSync(file).size}.json`);
			if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
			const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '4000', '-f', 'f32le', '-'], { maxBuffer: 1e9 });
			const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.byteLength / 4));
			const per = 80; // 50 peaks per second
			const peaks: number[] = [];
			for (let i = 0; i < f.length; i += per) { let m = 0; for (let j = i; j < Math.min(f.length, i + per); j++) m = Math.max(m, Math.abs(f[j])); peaks.push(Math.round(m * 1000) / 1000); }
			const res = { rate: 50, peaks };
			mkdirSync(path.dirname(cache), { recursive: true });
			writeFileSync(cache, JSON.stringify(res));
			return res;
		},

		// Integrated loudness (LUFS) of a media file or a range of it, for Essential Sound's Auto-Match.
		'GET /api/v2/loudness': (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file)) return { lufs: null };
			const from = Number(url.searchParams.get('from') ?? 0), to = Number(url.searchParams.get('to') ?? 0);
			const r = spawnSync(ffmpegPath(), ['-hide_banner', '-nostats', ...(from > 0 ? ['-ss', String(from)] : []), '-i', file, ...(to > from ? ['-t', String(to - from)] : []), '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64e6, timeout: 120000 });
			const m = /Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(r.stderr ?? '');
			return { lufs: m ? Number(m[1]) : null };
		},

		'GET /api/v2/strip': (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const n = Math.min(60, Math.max(1, Number(url.searchParams.get('n') ?? 12)));
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file) || kindOf(rel) !== 'video') return { url: null };
			const out = `media/_thumbs/strip-${rel.replace(/[\\/:]/g, '_')}-${n}-${statSync(file).size}.jpg`;
			if (!existsSync(path.join(dir, out))) {
				const dur = Number(spawnSync(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout) || 10;
				mkdirSync(path.join(dir, 'media', '_thumbs'), { recursive: true });
				spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', `fps=${(n / dur).toFixed(5)},scale=160:-2,tile=${n}x1`, '-frames:v', '1', '-q:v', '5', path.join(dir, out)], { timeout: 120000 });
			}
			return { url: existsSync(path.join(dir, out)) ? out : null, n };
		},

		// Quick effects' library (logos, stickers, sounds): put the asset in the project and say what to add.
		'POST /api/v2/library': async (b) => {
			const dir = safeDir(b.dir);
			const lib = await import('./library');
			const id = String(b.id ?? '');
			if (b.kind === 'icon') { const op = lib.iconOp(dir, id, 0) as { props: Record<string, unknown> }; return { component: 'PopImage', props: op.props, name: id }; }
			if (b.kind === 'sticker') { const m = lib.memeCatalog().memes.find((x) => x.id === id); if (!m) throw new Error('unknown sticker'); const op = lib.stickerOp(dir, m, 0) as { props: Record<string, unknown> }; return { component: 'MemeSticker', props: op.props, name: id }; }
			if (b.kind === 'sfx') {
				const c = lib.sfxCatalog().find((x) => x.id === id);
				if (!c) throw new Error('unknown sound');
				const rel = lib.copyInto(dir, path.join(lib.LIB, 'sfx', c.file), 'media/sfx');
				return { path: rel, duration: c.duration, name: path.basename(rel), role: c.role };
			}
			throw new Error('unknown library kind');
		},

		'POST /api/v2/assistant': async (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			const rev = d.rev;
			const { assistant2 } = await import('./assistant2');
			const result = await assistant2({ dir, project: d.project, message: String(b.message ?? ''), time: z.number().nonnegative().parse(b.time ?? 0), selection: Array.isArray(b.selection) ? b.selection : [], history: Array.isArray(b.history) ? b.history : [], route: b.route === 'local' || b.route === 'cloud' ? b.route : undefined, vision: typeof b.vision === 'boolean' ? b.vision : undefined });
			return { ...result, rev };
		},

		'POST /api/v2/transcribe': async (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			const seq = activeSequence(d.project);
			const total = sequenceDuration(seq);
			const analysisDir = path.join(dir, 'analysis');
			mkdirSync(analysisDir, { recursive: true });
			let wavPath = path.join(analysisDir, 'transcribe_16k.wav');
			const ag = total > 0 ? audioGraph(d.project, seq, dir, total) : { inputs: [], graph: [], count: 0 };
			if (ag.count > 0) {
				const filterFile = path.join(analysisDir, 'transcribe.filter.txt');
				writeFileSync(filterFile, ag.graph.join(';\n'));
				const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...ag.inputs, '-filter_complex_script', filterFile, '-map', '[mix]', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8', maxBuffer: 16e6 });
				if (r.status !== 0) return { error: `Failed to prepare audio for transcription: ${(r.error?.message ?? r.stderr ?? '').slice(-400)}` };
			} else if (existsSync(path.join(dir, 'media', 'narration_16k.wav'))) {
				wavPath = path.join(dir, 'media', 'narration_16k.wav');
			} else {
				return { error: 'This sequence has no audio clips to transcribe.' };
			}
			const hw = await probeHardware();
			const outJson = path.join(dir, 'words.json');
			const args = ['run', 'python', '-m', 'cls_sidecar.asr', wavPath, '--out', outJson, ...(hw.asrMode === 'cpu-int8' ? ['--cpu', '--int8'] : [])];
			const env = { ...process.env, ...(hw.forceCpu ? { CLS_FORCE_CPU: '1', CUDA_VISIBLE_DEVICES: '-1' } : {}) };
			const run = await new Promise<{ code: number; out: string }>((resolve) => {
				const child = spawn('uv', args, { cwd: SIDECAR, env, windowsHide: true });
				let out = '';
				const grab = (buf: Buffer) => { const s = buf.toString(); out += s; emit({ type: 'log', text: s }); };
				child.stdout?.on('data', grab);
				child.stderr?.on('data', grab);
				child.on('error', (err) => resolve({ code: 1, out: err.message }));
				child.on('close', (code) => resolve({ code: code ?? 1, out }));
			});
			if (run.code !== 0) return { error: `Transcription failed: ${run.out.trim().split(/\r?\n/).slice(-3).join(' ')}` };
			invalidateContext(dir);
			const words = loadContext(dir).words;
			return { words, device: hw.asrMode, count: words.length };
		},

		'POST /api/v2/replan': async (b) => {
			const dir = safeDir(b.dir);
			const r = await deps.replan(dir);
			if (r.code === 0) { const d = openDoc2(dir); d.undo.push(d.project); d.project = remigrate(dir); d.rev++; emit({ type: 'doc2', dir, rev: d.rev, project: d.project, by: 'ai', note: 're-plan' }); }
			return r;
		},
	};
}

/** Topmost visible media frame at sequence time t, as a JPEG data URL (for the multimodal assistant). */
export function frameAt(dir: string, project: Project, t: number, width = 960): string | null {
	const s = project.sequences.find((q) => q.id === project.activeSequence) ?? project.sequences[0];
	for (const tr of [...s.videoTracks].reverse()) {
		if (tr.hidden) continue;
		const c = tr.clips.find((k) => k.enabled && t >= k.start && t < k.start + k.duration);
		const it = c?.itemId ? project.items.find((i) => i.id === c.itemId) : undefined;
		if (!c || !it?.path || !(it.kind === 'video' || it.kind === 'image')) continue;
		const file = path.join(dir, it.path);
		if (!existsSync(file)) continue;
		const seek = it.kind === 'video' ? c.srcIn + (t - c.start) * c.speed : 0;
		const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', ...(seek ? ['-ss', seek.toFixed(2)] : []), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'], { maxBuffer: 4e6, timeout: 15000 });
		if (r.status === 0 && r.stdout.length > 200) return `data:image/jpeg;base64,${r.stdout.toString('base64')}`;
	}
	return null;
}
