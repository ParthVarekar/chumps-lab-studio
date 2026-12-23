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
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { brandsIn } from '../shared/brands';
import { anchorWords } from '../shared/transcript';
import path from 'node:path';
import { z } from 'zod';
import { activeSequence, Project, sequenceDuration } from '@cls/engine/src/seq/schema';
import { probeHardware } from '@cls/engine/scripts/lib/hw';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { audioGraph } from '@cls/engine/scripts/lib/pipeline2';
import { IntentPlan, intentDescriptions } from '../shared/intents';
import { resolveAppPaths } from '../shared/app-paths';
import { applySeqOps, SeqOp, type SeqNote } from '../shared/seqops';
import { StyleBrief, StyleInputs } from '../shared/style';
import { invalidateContext, loadContext } from './context';
import { findWhisper, speechArgs } from './whisper';
import { cancelExportJob, exportJobStatus, startExportJob } from './export-jobs';
import { activateLicence, checkLicence, exportPermit, licenceStatus, removeLicence } from './licence';
import { Jobs } from './jobs';
import { kindOf, listMedia } from './media';
import type { RedactScanResult } from './redact';
import { run } from './run';
import { loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, studioHistoryEntries, studioRevision, updateStudioHistory, type StudioHistory } from './studio';
import {
	buildSidecarEnv,
	cancelPackInstall,
	formatSidecarError,
	getPacksSnapshot,
	getPacksSummary,
	PackMissingError,
	preflightPack,
	resolveSidecarRunner,
	startPackInstall,
} from './packs';

interface Doc2 { dir: string; project: Project; rev: number; diskVersion: string; history: StudioHistory }
export const docs2 = new Map<string, Doc2>();

type Handler = (body: any, url: URL) => unknown | Promise<unknown>;
interface Deps { safeDir: (d: string) => string; serve: (dir: string) => Promise<string>; emit: (e: unknown) => void; replan: (dir: string) => Promise<{ code: number }> }

const APP_PATHS = resolveAppPaths();
const ENGINE = path.join(APP_PATHS.repoRoot, 'engine');
const SIDECAR = path.join(APP_PATHS.repoRoot, 'sidecar');

function resolveExportWorker(): { cwd: string; baseArgs: string[] } {
	const p = resolveAppPaths();
	const useBundled = p.packaged || process.env.CLS_USE_DIST_SERVER === '1' || process.env.CLS_BUNDLED_SERVER === '1';
	if (useBundled) {
		const candidates = [
			path.join(p.resourcesDir, 'dist-server', 'export-seq.cjs'),
			path.join(p.repoRoot, 'app', 'dist-server', 'export-seq.cjs'),
		];
		for (const candidate of candidates) {
			if (existsSync(candidate)) {
				return { cwd: p.resourcesDir, baseArgs: [candidate] };
			}
		}
	}
	return { cwd: ENGINE, baseArgs: ['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts'] };
}

export function openDoc2(dir: string): Doc2 {
	let d = docs2.get(dir);
	if (!d || d.diskVersion !== studioRevision(dir)) {
		const loaded = loadStudio(dir);
		d = { dir, project: loaded.project, diskVersion: loaded.version, rev: (d?.rev ?? 0) + 1, history: restoreStudioHistory(dir) };
		docs2.set(dir, d);
	}
	return d;
}

const SKIP_MEDIA_DIRS = new Set(['_thumbs', '_proxies']);
const LIB_MEDIA_DIRS = new Set(['sfx', 'memes', 'icons']);

function probeMediaRel(dir: string, rel: string, kind: 'video' | 'image' | 'audio') {
	const file = path.join(dir, rel);
	let duration: number | null = null;
	let width: number | null = null;
	let height: number | null = null;
	let fps: number | null = null;
	let hasAudio = kind === 'audio';
	try {
		const r = spawnSync(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,avg_frame_rate,r_frame_rate', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 8e6, windowsHide: true });
		if (r.status === 0 && r.stdout) {
			const data = JSON.parse(r.stdout) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string }> };
			const durNum = Number(data.format?.duration);
			duration = kind !== 'image' && Number.isFinite(durNum) && durNum > 0 ? durNum : null;
			const streams = data.streams ?? [];
			hasAudio = kind === 'audio' || streams.some((s) => s.codec_type === 'audio');
			const v = streams.find((s) => s.codec_type === 'video');
			if (v) {
				width = v.width ?? null;
				height = v.height ?? null;
				const frac = (s?: string) => { const m = /^(\d+)\/(\d+)$/.exec(s ?? ''); return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null; };
				const rate = frac(v.avg_frame_rate) ?? frac(v.r_frame_rate);
				fps = rate && Number.isFinite(rate) ? Math.round(rate * 100) / 100 : null;
			}
		}
	} catch { /* leave optional fields null */ }
	return { duration, width, height, fps, hasAudio, hasVideo: kind !== 'audio' };
}

function listSubfolderMedia(dir: string, includeLibDirs: boolean): { name: string; path: string; kind: 'video' | 'image' | 'audio' }[] {
	const mediaRoot = path.join(dir, 'media');
	if (!existsSync(mediaRoot)) return [];
	const out: { name: string; path: string; kind: 'video' | 'image' | 'audio' }[] = [];
	const walk = (absDir: string, relDir: string, depth: number) => {
		for (const ent of readdirSync(absDir, { withFileTypes: true })) {
			if (ent.name.startsWith('.')) continue;
			const subRel = `${relDir}/${ent.name}`;
			const subAbs = path.join(absDir, ent.name);
			if (ent.isDirectory()) {
				if (depth === 1 && SKIP_MEDIA_DIRS.has(ent.name)) continue;
				if (depth === 1 && !includeLibDirs && LIB_MEDIA_DIRS.has(ent.name)) continue;
				walk(subAbs, subRel, depth + 1);
			} else if (ent.isFile() && depth > 1) {
				const kind = kindOf(ent.name);
				if (kind) out.push({ name: ent.name, path: subRel, kind });
			}
		}
	};
	walk(mediaRoot, 'media', 1);
	return out;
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

/** Saves a whole project as one undo step, for jobs that build an edit on a copy. Set when the routes are made. */
export const whole: { commit: (dir: string, next: Project, note: string) => void } = { commit: () => { throw new Error('The editor is still starting.'); } };

export function routes2(deps: Deps): Record<string, Handler> {
	const { safeDir, emit } = deps;
	const scans = new Jobs<RedactScanResult>('redact', emit, 'This project is being scanned already. Wait for it, or stop it first.');
	// Warm the hardware probe once at server startup so GET /api/v2/system and AI/export routes answer immediately.
	void probeHardware().then((hw) => console.log(`[hw] ${hw.summary}`)).catch(() => undefined);
	const commit = (d: Doc2, next: Project, author: 'user' | 'ai', note: string, action: 'edit' | 'undo' | 'redo' = 'edit') => {
		const { version, entry } = saveStudio(d.dir, next, d.project, d.diskVersion, author, note, action);
		if (!entry) return;
		updateStudioHistory(d.history, entry);
		d.project = next;
		d.diskVersion = version;
		d.rev++;
		emit({ type: 'doc2', dir: d.dir, rev: d.rev, project: next, by: author, note });
		void import('./assistant2').then((m) => m.warmAssistant(d.dir, next)).catch(() => undefined); // re-cache the project for the local AI
	};
	whole.commit = (dir, next, note) => { commit(openDoc2(dir), next, 'ai', note); };
	const step = (d: Doc2, which: 'undo' | 'redo') => {
		const target = stepStudioHistory(d.project, d.history, which);
		if (!target) return false;
		commit(d, target, 'user', which, which);
		return true;
	};
	const counts = (d: Doc2) => ({ canUndo: d.history.undo.length, canRedo: d.history.redo.length });
	const applyAndCommit = (d: Doc2, ops: SeqOp[], author: 'user' | 'ai', note?: string, dryRun = false, atomic = false) => {
		const res = applySeqOps(d.project, ops, author);
		const ok = res.notes.filter((n: SeqNote) => n.ok);
		if (atomic && ok.length !== res.notes.length) throw new Error(res.notes.find((entry) => !entry.ok)!.message);
		if (!dryRun && ok.length) commit(d, res.project, author, note ?? ok.map((n) => n.message).join('; '));
		return { project: res.project, notes: res.notes, rev: d.rev, version: d.diskVersion, applied: ok.length, dryRun, ...counts(d), offlineItems: findOfflineItems(d.dir, res.project) };
	};
	const historyStep = (b: { dir: string; expectedRev?: number }, which: 'undo' | 'redo') => {
		const d = openDoc2(safeDir(b.dir));
		if (b.expectedRev !== undefined && b.expectedRev !== d.rev) throw new Error('The project changed before it could be edited. Inspect it again.');
		return { ok: step(d, which), rev: d.rev, version: d.diskVersion, project: d.project, ...counts(d), offlineItems: findOfflineItems(d.dir, d.project) };
	};

	return {
		'POST /api/v2/open': async (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			if (b.reload) {
				const loaded = loadStudio(dir);
				d.project = loaded.project; d.diskVersion = loaded.version; d.history = restoreStudioHistory(dir); d.rev++;
			}
			const ctx = loadContext(dir);
			return { dir, project: d.project, rev: d.rev, version: d.diskVersion, assetBase: await deps.serve(dir), words: ctx.words, ...counts(d), offlineItems: findOfflineItems(dir, d.project) };
		},
		'POST /api/v2/ops': (b) => {
			const d = openDoc2(safeDir(b.dir));
			if (b.expectedRev !== undefined && b.expectedRev !== d.rev) throw new Error('The project changed after this preview. Create a new preview.');
			// Parsed as one batch so a validation error names the op: "ops[2].at: expected number" (http-guard.ts formats it).
			const { ops } = z.object({ ops: z.array(SeqOp) }).parse({ ops: b.ops });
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
			return { ...preview, rev: d.rev, version: d.diskVersion, dryRun: input.dryRun, applied: input.dryRun ? 0 : preview.ops.length, ...counts(d) };
		},
		// The recording that comes with the app (36 s, with a sentence said twice), as a project of its own. A new one each time.
		'POST /api/v2/example': async () => {
			const from = [path.join(APP_PATHS.resourcesDir, 'example'), path.join(APP_PATHS.repoRoot, 'app', 'assets', 'example')].map((d) => path.join(d, 'rocket-countdown.mp4')).find(existsSync);
			if (!from) throw new Error('The example is missing from this copy of the program.');
			const { createProject } = await import('./media'), root = resolveAppPaths().projectsDir;
			let dir = '';
			for (let n = 1; !dir; n++) try { dir = createProject(root, { name: n === 1 ? 'Example' : `Example ${n}`, width: 1920, height: 1080, fps: 30 }); } catch (e) { if (n > 50 || !/already exists/.test((e as Error).message)) throw e; }
			copyFileSync(from, path.join(dir, 'media', 'rocket-countdown.mp4'));
			const media = await listMedia(dir), d = openDoc2(dir), m = media.find((x) => x.name === 'rocket-countdown.mp4');
			if (!m) throw new Error('The example could not be read.');
			const r = applySeqOps(d.project, [{ op: 'add_item', item: { id: 'i1', name: 'rocket-countdown.mp4', kind: 'video', path: m.path, duration: m.duration, width: m.width, height: m.height, fps: m.fps, hasAudio: true, hasVideo: true } }, { op: 'place', itemId: 'i1', at: 0 }] as SeqOp[]), bad = r.notes.find((n) => !n.ok);
			if (bad) throw new Error(bad.message);
			commit(d, r.project, 'user', 'Example');
			return { dir };
		},
		'POST /api/v2/undo': (b) => historyStep(b, 'undo'),
		// What an edit changed, piece by piece: the last one saved, or a proposal. `list` is what a person reads; the editor works it out from the two states itself.
		'POST /api/v2/review': async (b) => {
			const [{ ReviewInput, statesOf }, { review }] = await Promise.all([import('./review'), import('../shared/review')]), input = ReviewInput.parse(b), d = openDoc2(safeDir(input.dir)), s = statesOf(d.project, d.history, input.ops);
			const list = review(s.before, s.after, loadContext(d.dir).words);
			return { ...s, rev: d.rev, version: d.diskVersion, whole: list.whole, list: list.items.map(({ id, kind, at, end, title, detail }) => ({ id, kind, at, end, title, detail })) };
		},
		// One undo step in the end: a saved edit is taken back first and comes again without what was turned down.
		'POST /api/v2/review/apply': async (b) => {
			const { decide, ReviewDecision, statesOf } = await import('./review'), input = ReviewDecision.parse(b), d = openDoc2(safeDir(input.dir));
			if (d.rev !== input.expectedRev) throw new Error('The timeline changed since this review was opened. Open it again.');
			const s = statesOf(d.project, d.history, input.ops), done = await decide(d.dir, s, input), total = done.list.items.length;
			if (d.rev !== input.expectedRev) throw new Error('The timeline changed while the review was being saved. Open it again.');
			const same = s.saved && done.kept === total && !input.lock.length, note = input.note ?? `${s.note || 'AI edit'}${done.kept < total ? `, ${done.kept} of ${total} edits` : ''}`;
			if (!same) { if (s.saved) step(d, 'undo'); if (done.kept) commit(d, done.project, 'ai', note); }
			return { kept: done.kept, total, project: d.project, rev: d.rev, version: d.diskVersion, note: done.kept ? note : 'Everything taken back', ...counts(d), offlineItems: findOfflineItems(d.dir, d.project) };
		},
		'POST /api/v2/style/describe': async (b) => {
			const { describeStyle, factsOf } = await import('./style-director');
			const input = z.object({ dir: z.string(), messages: z.array(z.string().trim().min(1).max(1200)).max(16), asked: z.number().int().min(0).default(0), route: z.enum(['local', 'cloud']).optional(), model: z.enum(['auto', 'off']).default('auto') }).parse(b);
			const d = openDoc2(safeDir(input.dir));
			return describeStyle({ messages: input.messages, project: factsOf(d.project, loadContext(d.dir).words), current: d.project.style?.inputs.preset }, { asked: input.asked, route: input.route, model: input.model });
		},
		'POST /api/v2/style/refine': async (b) => {
			const { factsOf, inputsNow, refineStyle } = await import('./style-director');
			const input = z.object({ dir: z.string(), message: z.string().trim().min(1).max(1200), inputs: StyleInputs.optional(), route: z.enum(['local', 'cloud']).optional(), model: z.enum(['auto', 'off']).default('auto') }).parse(b);
			const d = openDoc2(safeDir(input.dir));
			return { refined: await refineStyle(input.inputs ?? inputsNow(d.project), input.message, { project: factsOf(d.project, loadContext(d.dir).words) }, { route: input.route, model: input.model }) };
		},
		// The style becomes the project's own: its look, and every clip the AI placed that nobody has touched since. One undo step.
		'POST /api/v2/style/apply': async (b) => {
			const [{ restyleProject }, { styleOps }] = await Promise.all([import('./style-restyle'), import('./style-director')]);
			const input = z.object({ dir: z.string(), inputs: StyleInputs, brief: StyleBrief.optional(), reasons: z.array(z.string().min(1).max(240)).max(8).optional() }).parse(b);
			const d = openDoc2(safeDir(input.dir)), rev = d.rev, done = await restyleProject(d.dir, d.project, { style: { inputs: input.inputs, brief: input.brief, reasons: input.reasons }, replan: false });
			if (d.rev !== rev) throw new Error('The project changed while the style was being applied. Try again.');
			const look = applySeqOps(done.project, styleOps(done.project, input.inputs).filter((o) => o.op === 'set_sequence'), 'ai');
			commit(d, look.project, 'user', `Style · ${done.style}`);
			return { style: done.style, redrawn: done.redrawn.length, removed: done.removed.length, kept: done.skipped.length, rev: d.rev, version: d.diskVersion };
		},
		'POST /api/v2/style/restyle': async (b) => {
			const { RestyleOptions, restyleProject } = await import('./style-restyle');
			const input = RestyleOptions.extend({ dir: z.string(), dryRun: z.boolean().default(true), expectedRev: z.number().int().optional() }).parse(b);
			const d = openDoc2(safeDir(input.dir)), rev = d.rev;
			if (input.expectedRev !== undefined && input.expectedRev !== rev) throw new Error('The project changed after this preview. Create a new preview.');
			const result = await restyleProject(d.dir, d.project, input);
			if (d.rev !== rev) throw new Error('The project changed during restyling. Try again.');
			if (!input.dryRun) commit(d, result.project, 'ai', `Restyle · ${result.style}`);
			return { ...result, rev: d.rev, version: d.diskVersion, dryRun: input.dryRun, ...counts(d) };
		},
		'POST /api/v2/redo': (b) => historyStep(b, 'redo'),
		'POST /api/v2/history': (b) => {
			const d = openDoc2(safeDir(b.dir));
			const limit = z.number().int().min(1).max(300).default(20).parse(b.limit);
			const entries = studioHistoryEntries(d.dir, limit).map(({ n, ts, author, note, action }) => ({ n, ts, author, note, action: action ?? 'edit' }));
			return { entries, ...counts(d) };
		},
		'POST /api/v2/frame': async (b) => {
			const d = openDoc2(safeDir(b.dir));
			const time = z.number().nonnegative().parse(b.time);
			const width = z.number().int().min(160).max(1920).default(640).parse(b.width);
			const { intentFrame } = await import('./intent-frame');
			return { dataUri: await intentFrame(d.dir, d.project, time, width), rev: d.rev };
		},
		'GET /api/v2/offline': (_b, url) => { const dir = safeDir(url.searchParams.get('dir') ?? ''); const d = openDoc2(dir); return { offlineItems: findOfflineItems(dir, d.project) }; },
		'GET /api/v2/schema': () => z.toJSONSchema(SeqOp, { target: 'draft-7', unrepresentable: 'any' }),
		'GET /api/v2/system': async (_b, url) => ({
			version: process.env.CLS_VERSION,
			...(await probeHardware({ refresh: url.searchParams.get('refresh') === '1' })),
			packs: getPacksSummary(),
		}),
		'GET /api/v2/packs': () => getPacksSnapshot(),
		'POST /api/v2/packs/install': async (b) => {
			const input = z.object({
				packId: z.enum(['speech', 'ocr', 'cuda', 'kokoro-creator']),
				acceptedLicense: z.boolean(),
				downloadUrl: z.string().optional(),
				sha256: z.string().optional(),
				manifestUrl: z.string().optional(),
				version: z.string().optional(),
			}).parse(b);
			return startPackInstall(input, { emit });
		},
		'POST /api/v2/packs/cancel': (b) => {
			const input = z.object({
				packId: z.enum(['speech', 'ocr', 'cuda', 'kokoro-creator']),
			}).parse(b);
			return cancelPackInstall(input.packId);
		},

		// Files already in media/ (uploads, subfolders, or the pipeline's footage) that are not project items yet → items.
		'POST /api/v2/import': async (b) => {
			const dir = safeDir(b.dir);
			// Converting a file can take a while; the project is read after that, so that two imports don't give out the same ids.
			const media = await listMedia(dir), d = openDoc2(dir);
			const want = Array.isArray(b.paths) ? new Set<string>(b.paths.map((p: unknown) => String(p).replace(/\\/g, '/').replace(/^\.\//, ''))) : null;
			const includeLibDirs = Boolean(want || b.recursive);
			const have = new Set(d.project.items.map((i) => i.path?.replace(/\\/g, '/')).filter(Boolean));
			const ops: SeqOp[] = [];
			let n = d.project.items.length + 1;
			const nextItemId = () => {
				while (d.project.items.some((i) => i.id === `i${n}`)) n++;
				return `i${n++}`;
			};
			for (const m of media) {
				const rel = m.path.replace(/\\/g, '/');
				if (have.has(rel) || (want && !want.has(rel))) continue;
				have.add(rel);
				ops.push({ op: 'add_item', item: { id: nextItemId(), name: m.name, kind: m.kind, binId: b.binId ?? null, path: rel, duration: m.duration, width: m.width, height: m.height, fps: m.fps, hasAudio: m.hasAudio, hasVideo: m.kind !== 'audio' } });
			}
			for (const sub of listSubfolderMedia(dir, includeLibDirs)) {
				if (have.has(sub.path) || (want && !want.has(sub.path))) continue;
				have.add(sub.path);
				const probed = probeMediaRel(dir, sub.path, sub.kind);
				ops.push({ op: 'add_item', item: { id: nextItemId(), name: sub.name, kind: sub.kind, binId: b.binId ?? null, path: sub.path, ...probed } });
			}
			if (!ops.length) return { added: 0, project: d.project, rev: d.rev, ids: [] };
			const r = applyAndCommit(d, ops, 'user', `imported ${ops.length} file${ops.length > 1 ? 's' : ''}`);
			return { added: ops.length, project: r.project, rev: r.rev, ids: r.notes.filter((x) => x.ok).map((x) => x.id) };
		},

		'POST /api/v2/export': async (b) => {
			const dir = safeDir(b.dir);
			const worker = resolveExportWorker();
			const args = [...worker.baseArgs, dir];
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
			const permit = await exportPermit(dir, b.seq ? String(b.seq) : undefined);
			if (permit.mark) args.push('--mark', permit.mark);
			const job = startExportJob(worker.cwd, args, emit);
			const done = job.completion.then(async () => {
				if (job.status.state === 'done') { if (await permit.finished()) emit({ type: 'licence' }); if (permit.note) job.status.notice = [job.status.notice, permit.note].filter(Boolean).join(' '); }
				return { ...job.status };
			});
			return b.async === true ? { ...job.status } : done;
		},
		'GET /api/v2/export/:id': (_b, url) => exportJobStatus(url.pathname.split('/').at(-1)!),
		'POST /api/v2/export/cancel': (b) => cancelExportJob(typeof b.jobId === 'string' ? b.jobId : undefined),

		'GET /api/v2/peaks': async (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file) || !kindOf(rel) || kindOf(rel) === 'image') return { rate: 50, peaks: [] };
			const cache = path.join(dir, 'analysis', 'peaks', `${rel.replace(/[\\/:]/g, '_')}-${statSync(file).size}.json`);
			if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
			const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '4000', '-f', 'f32le', '-'], { maxBuffer: 1e9 });
			const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.byteLength / 4));
			const per = 80; // 50 peaks per second
			const peaks: number[] = [];
			for (let i = 0; i < f.length; i += per) { let m = 0; for (let j = i; j < Math.min(f.length, i + per); j++) m = Math.max(m, Math.abs(f[j])); peaks.push(Math.round(m * 1000) / 1000); }
			const res = { rate: 50, peaks };
			mkdirSync(path.dirname(cache), { recursive: true });
			writeFileSync(cache, JSON.stringify(res));
			return res;
		},

		// How much moves in a recording over time, for the pacing check.
		'GET /api/v2/activity': async (_b, url) => (await import('./activity')).footageActivity(safeDir(url.searchParams.get('dir') ?? ''), String(url.searchParams.get('path') ?? '')),
		// Names with a logo in what is said.
		'POST /api/v2/brands': async (b) => {
			const { words } = z.object({ words: z.array(z.string()).max(60000) }).parse(b), all = (await import('./library')).icons().icons;
			return { brands: brandsIn(words.map((text) => ({ text })), (id) => Object.hasOwn(all, id)) };
		},

		// Integrated loudness (LUFS) of a media file or a range of it, for Essential Sound's Auto-Match.
		'GET /api/v2/loudness': async (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file)) return { lufs: null };
			const from = Number(url.searchParams.get('from') ?? 0), to = Number(url.searchParams.get('to') ?? 0);
			const r = await run(ffmpegPath(), ['-hide_banner', '-nostats', ...(from > 0 ? ['-ss', String(from)] : []), '-i', file, ...(to > from ? ['-t', String(to - from)] : []), '-vn', '-af', 'ebur128', '-f', 'null', '-']);
			const m = /Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(r.stderr);
			return { lufs: m ? Number(m[1]) : null };
		},

		'GET /api/v2/strip': async (_b, url) => {
			const dir = safeDir(url.searchParams.get('dir') ?? '');
			const rel = String(url.searchParams.get('path') ?? '');
			const n = Math.min(60, Math.max(1, Number(url.searchParams.get('n') ?? 12)));
			const file = path.resolve(dir, rel);
			if (!file.startsWith(dir + path.sep) || !existsSync(file) || kindOf(rel) !== 'video') return { url: null };
			const out = `media/_thumbs/strip-${rel.replace(/[\\/:]/g, '_')}-${n}-${statSync(file).size}.jpg`;
			if (!existsSync(path.join(dir, out))) {
				const dur = Number((await run(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).stdout.toString()) || 10;
				mkdirSync(path.join(dir, 'media', '_thumbs'), { recursive: true });
				await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', `fps=${(n / dur).toFixed(5)},scale=160:-2,tile=${n}x1`, '-frames:v', '1', '-q:v', '5', path.join(dir, out)]);
			}
			return { url: existsSync(path.join(dir, out)) ? out : null, n };
		},

		// Quick effects' library (logos, stickers, sounds): put the asset in the project and optionally register a Project Item.
		'POST /api/v2/library': async (b) => {
			const dir = safeDir(b.dir);
			const lib = await import('./library');
			const id = String(b.id ?? '');
			const ensureItem = (rel: string, kind: 'audio' | 'image', name: string, durationHint?: number) => {
				if (!b.addItem) return {};
				const norm = rel.replace(/\\/g, '/');
				const d = openDoc2(dir);
				const existing = d.project.items.find((i) => i.path?.replace(/\\/g, '/') === norm);
				if (existing) return { itemId: existing.id, rev: d.rev, added: false };
				let n = d.project.items.length + 1;
				while (d.project.items.some((i) => i.id === `i${n}`)) n++;
				const itemId = `i${n}`;
				const probed = probeMediaRel(dir, norm, kind);
				if (probed.duration === null && durationHint !== undefined && kind === 'audio') probed.duration = durationHint;
				const r = applyAndCommit(d, [{ op: 'add_item', item: { id: itemId, name, kind, binId: b.binId ?? null, path: norm, ...probed } }], 'user', `added library ${kind} ${name}`);
				return { itemId, rev: r.rev, added: true };
			};
			if (b.kind === 'icon') {
				const op = lib.iconOp(dir, id, 0, undefined, b.ink === true) as { props: Record<string, unknown> };
				const rel = typeof op.props.src === 'string' ? op.props.src : `media/icons/${id}.svg`;
				return { component: 'PopImage', props: op.props, name: id, ...ensureItem(rel, 'image', `${id}.svg`) };
			}
			if (b.kind === 'sticker') {
				const m = lib.memeCatalog().memes.find((x) => x.id === id);
				if (!m) throw new Error('unknown sticker');
				const op = lib.stickerOp(dir, m, 0) as { props: Record<string, unknown> };
				const rel = typeof op.props.src === 'string' ? op.props.src : `media/memes/${path.basename(m.file)}`;
				return { component: 'MemeSticker', props: op.props, name: id, ...ensureItem(rel, 'image', path.basename(rel)) };
			}
			if (b.kind === 'sfx') {
				const c = lib.sfxCatalog().find((x) => x.id === id);
				if (!c) throw new Error('unknown sound');
				const rel = lib.copyInto(dir, path.join(lib.LIB, 'sfx', c.file), 'media/sfx');
				const name = path.basename(rel);
				return { path: rel, duration: c.duration, name, role: c.role, ...ensureItem(rel, 'audio', name, c.duration) };
			}
			throw new Error('unknown library kind');
		},

		'POST /api/v2/assistant': async (b) => {
			const dir = safeDir(b.dir);
			const d = openDoc2(dir);
			const rev = d.rev;
			try {
				const { assistant2 } = await import('./assistant2');
				const result = await assistant2({ dir, project: d.project, message: String(b.message ?? ''), time: z.number().nonnegative().parse(b.time ?? 0), selection: Array.isArray(b.selection) ? b.selection : [], history: Array.isArray(b.history) ? b.history : [], route: b.route === 'local' || b.route === 'cloud' ? b.route : undefined, vision: typeof b.vision === 'boolean' ? b.vision : undefined });
				return { ...result, rev };
			} catch (err) {
				const rawErr = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
				return { error: formatSidecarError(rawErr, 'Assistant').error, rev };
			}
		},

		'POST /api/v2/transcribe': async (b) => {
			const dir = safeDir(b.dir);
			const pre = preflightPack('speech');
			if (!pre.ready) {
				return {
					error: pre.message,
					code: 'PACK_MISSING',
					packId: 'speech',
					pack: pre.pack,
					freeDiskBytes: pre.freeDiskBytes,
					offlineMode: pre.offlineMode,
				};
			}
			const runner = resolveSidecarRunner();
			if (!runner.available) {
				return {
					error: pre.message,
					code: 'PACK_MISSING',
					packId: 'speech',
					pack: pre.pack,
					freeDiskBytes: pre.freeDiskBytes,
					offlineMode: pre.offlineMode,
				};
			}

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
				const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...ag.inputs, '-filter_complex_script', filterFile, '-map', '[mix]', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath]);
				if (r.status !== 0) return { error: `Failed to prepare audio for transcription: ${(r.error?.message ?? r.stderr).slice(-400)}` };
			} else if (existsSync(path.join(dir, 'media', 'narration_16k.wav'))) {
				wavPath = path.join(dir, 'media', 'narration_16k.wav');
			} else {
				return { error: 'This sequence has no audio clips to transcribe.' };
			}
			const hw = await probeHardware();
			const outJson = path.join(dir, 'words.json');
			const args = [
				...runner.baseArgs,
				'-m',
				'cls_sidecar.asr',
				wavPath,
				'--out',
				outJson,
				'--no-download',
				...speechArgs(findWhisper()),
				...(hw.asrMode === 'cpu-int8' ? ['--cpu', '--int8'] : []),
			];
			const env = buildSidecarEnv(runner, resolveAppPaths(), hw.forceCpu ? { CLS_FORCE_CPU: '1', CUDA_VISIBLE_DEVICES: '-1' } : undefined);
			const heardAll = await new Promise<{ code: number; out: string }>((resolve) => {
				const child = spawn(runner.command, args, { cwd: runner.cwd || SIDECAR, env, windowsHide: true });
				let out = '';
				const grab = (buf: Buffer) => { const str = buf.toString(); out += str; emit({ type: 'log', text: str }); };
				child.stdout?.on('data', grab);
				child.stderr?.on('data', grab);
				child.on('error', (err) => resolve({ code: 1, out: err.message }));
				child.on('close', (code) => resolve({ code: code ?? 1, out }));
			});
			if (heardAll.code !== 0) {
				const mapped = formatSidecarError(heardAll.out, 'Transcription');
				return {
					error: mapped.error,
					...(mapped.code ? { code: mapped.code } : {}),
					...(mapped.packId ? { packId: mapped.packId, pack: preflightPack(mapped.packId).pack } : {}),
				};
			}
			if (ag.count > 0) {
				// Tie every word to its recording, so the transcript follows later cuts and moves.
				const heard = JSON.parse(readFileSync(outJson, 'utf8'));
				writeFileSync(outJson, JSON.stringify({ ...heard, words: anchorWords(heard.words ?? [], seq, d.project.items) }));
			}
			invalidateContext(dir);
			const words = loadContext(dir).words;
			return { words, device: hw.asrMode, count: words.length, engine: findWhisper().chosen ? 'whisper' : 'parakeet' };
		},

		'POST /api/v2/redact/scan': async (b) => {
			const input = z.object({
				dir: z.string(),
				seq: z.string().optional(),
				blocklist: z.array(z.string()).optional(),
				rescan: z.boolean().optional(),
				step: z.number().positive().max(10).optional(),
				thumbnails: z.boolean().optional(),
				/** answer at once with a job id, for people who watch the progress */
				async: z.boolean().default(false),
			}).parse(b);
			const dir = safeDir(input.dir);
			const d = openDoc2(dir);
			try {
				const { scanJob, scanProjectSecrets } = await import('./redact');
				if (input.async) return scans.start(dir, scanJob(dir, d.project, input), (r) => `${r.summary.total} found`);
				return await scanProjectSecrets(dir, d.project, {
					seq: input.seq,
					blocklist: input.blocklist,
					rescan: input.rescan,
					step: input.step,
					thumbnails: input.thumbnails,
				});
			} catch (err) {
				if (err instanceof PackMissingError) {
					return {
						error: err.message,
						code: 'PACK_MISSING',
						packId: err.packId,
						pack: err.preflight.pack,
						freeDiskBytes: err.preflight.freeDiskBytes,
						offlineMode: err.preflight.offlineMode,
					};
				}
				const rawErr = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
				return { error: formatSidecarError(rawErr, 'Secret scan').error };
			}
		},

		'POST /api/v2/redact/scan/status': (b) => scans.status(b),
		'POST /api/v2/redact/scan/cancel': (b) => scans.cancel(b),

		'POST /api/v2/smartzoom/propose': async (b) => {
			const input = z.object({
				dir: z.string(),
				seq: z.string().optional(),
				maxProposals: z.number().int().positive().max(30).optional(),
				minScore: z.number().positive().max(1).optional(),
				minGap: z.number().positive().max(20).optional(),
				includeHighlights: z.boolean().optional(),
			}).parse(b);
			const dir = safeDir(input.dir);
			const d = openDoc2(dir);
			try {
				const { ensureScreenText, proposeSmartZoom } = await import('./smartzoom');
				if (existsSync(path.join(dir, 'words.json'))) await ensureScreenText(dir, d.project);
				return await proposeSmartZoom(dir, openDoc2(dir).project, {
					seq: input.seq,
					maxProposals: input.maxProposals,
					minScore: input.minScore,
					minGap: input.minGap,
					includeHighlights: input.includeHighlights,
				});
			} catch (err) {
				if (err instanceof PackMissingError) {
					return {
						error: err.message,
						code: 'PACK_MISSING',
						packId: err.packId,
						pack: err.preflight.pack,
						freeDiskBytes: err.preflight.freeDiskBytes,
						offlineMode: err.preflight.offlineMode,
					};
				}
				const rawErr = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
				return { error: formatSidecarError(rawErr, 'Smart zoom').error };
			}
		},

		'POST /api/v2/replan': async (b) => {
			const dir = safeDir(b.dir);
			if (!existsSync(path.join(dir, 'words.json'))) {
				const speechPre = preflightPack('speech');
				if (!speechPre.ready) {
					return {
						code: 1,
						error: speechPre.message,
						errorCode: 'PACK_MISSING',
						packId: 'speech',
						pack: speechPre.pack,
						freeDiskBytes: speechPre.freeDiskBytes,
						offlineMode: speechPre.offlineMode,
					};
				}
			}
			if (!existsSync(path.join(dir, 'ocr.json'))) {
				const ocrPre = preflightPack('ocr');
				if (!ocrPre.ready) {
					return {
						code: 1,
						error: ocrPre.message,
						errorCode: 'PACK_MISSING',
						packId: 'ocr',
						pack: ocrPre.pack,
						freeDiskBytes: ocrPre.freeDiskBytes,
						offlineMode: ocrPre.offlineMode,
					};
				}
			}
			const version = openDoc2(dir).diskVersion;
			const r = await deps.replan(dir);
			if (r.code === 0) {
				invalidateContext(dir);
				const fresh = openDoc2(dir);
				if (fresh.diskVersion !== version) emit({ type: 'doc2', dir, rev: fresh.rev, project: fresh.project, by: 'ai', note: 're-plan' });
			}
			return r;
		},

		// Licence keys (server/licence.ts); without something to sell the answer is always "off".
		'GET /api/v2/licence': (_b, url) => { const dir = url.searchParams.get('dir'), seq = url.searchParams.get('seq'); return licenceStatus(dir && seq ? { dir: safeDir(dir), seq } : undefined); },
		'POST /api/v2/licence/activate': (b) => { const { key, device } = z.object({ key: z.string().max(8000), device: z.string().max(200).optional() }).parse(b); return activateLicence(key, device); },
		'POST /api/v2/licence/check': () => checkLicence(),
		'POST /api/v2/licence/remove': () => removeLicence(),

		'GET /api/v2/settings': async () => {
			const { buildSettingsSnapshot } = await import('./settings');
			const { isOfflineMode } = await import('./offline').then((m) => ({
				isOfflineMode: () => m.offlineGuardInstalled() || m.OFFLINE,
			}));
			return { ...buildSettingsSnapshot(), runtimeOffline: isOfflineMode() };
		},

		'POST /api/v2/settings': async (b) => {
			const input = z.object({
				setupCompleted: z.boolean().optional(),
				studioRoot: z.string().optional(),
				localModelUrl: z.string().optional(),
				localModelName: z.string().optional(),
				cloudProvider: z.enum(['openrouter', 'openai', 'anthropic', 'custom']).optional(),
				cloudBaseUrl: z.string().optional(),
				cloudModel: z.string().optional(),
				aiMode: z.enum(['auto', 'local', 'cloud', 'off']).optional(),
				offlineMode: z.boolean().optional(),
				speechEngine: z.enum(['auto', 'parakeet', 'whisper']).optional(),
				whisperProgram: z.string().max(1000).optional(),
				whisperModel: z.string().max(1000).optional(),
			}).parse(b);
			const { buildSettingsSnapshot, loadSettings, saveSettings } = await import('./settings');
			const prev = loadSettings(), before = resolveAppPaths().studioRoot;
			saveSettings(input);
			const { enableOfflineGuard, offlineGuardInstalled } = await import('./offline');
			if (input.offlineMode === true && !offlineGuardInstalled()) {
				enableOfflineGuard();
			}
			if (input.localModelUrl !== undefined && input.localModelUrl !== prev.localModelUrl) {
				const { resetQwenHealth } = await import('./llm');
				resetQwenHealth();
			}
			const restartRequired =
				(typeof input.studioRoot === 'string' && path.resolve(before).toLowerCase() !== path.resolve(resolveAppPaths().studioRoot).toLowerCase()) ||
				(input.offlineMode === false && offlineGuardInstalled());
			return { ...buildSettingsSnapshot(), runtimeOffline: offlineGuardInstalled(), restartRequired };
		},

		'POST /api/v2/settings/whisper': async (b) => (await import('./whisper')).findWhisper(z.object({ cli: z.string().max(1000).optional(), model: z.string().max(1000).optional() }).parse(b)),

		'POST /api/v2/settings/secret': async (b) => {
			const input = z.object({
				provider: z.enum(['openrouter', 'openai', 'anthropic', 'custom']),
				apiKey: z.string().nullable(),
			}).parse(b);
			const { clearNodeDpapiSecret, getSecretStatus, saveNodeDpapiSecret } = await import('./settings');
			if (input.apiKey === null || !input.apiKey.trim()) {
				clearNodeDpapiSecret(input.provider);
			} else {
				saveNodeDpapiSecret(input.provider, input.apiKey);
			}
			return { ok: true, secrets: getSecretStatus() };
		},

		'POST /api/v2/settings/test-local': async (b) => {
			const input = z.object({ url: z.string().min(1) }).parse(b);
			let parsed: URL;
			try {
				parsed = new URL(input.url.trim());
			} catch {
				return { ok: false, models: [], error: 'Invalid URL format.' };
			}
			const host = parsed.hostname.toLowerCase();
			if (!(host === '127.0.0.1' || host === 'localhost' || host === '::1')) {
				return { ok: false, models: [], error: 'Only loopback local model URLs (127.0.0.1 / localhost) are allowed here.' };
			}
			const base = parsed.origin.replace(/\/+$/, '');
			try {
				const r = await fetch(`${base}/v1/models`, { redirect: 'error', signal: AbortSignal.timeout(1500) });
				if (!r.ok) return { ok: false, models: [], error: `HTTP ${r.status} from ${base}/v1/models` };
				const j = (await r.json()) as { data?: Array<{ id?: string }> };
				const models = (j.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean);
				return { ok: models.length > 0, models, error: models.length ? null : 'Server responded but reported no loaded models.' };
			} catch (err) {
				return { ok: false, models: [], error: err instanceof TypeError ? 'no program is running at this address.' : err instanceof Error ? err.message : String(err) };
			}
		},

		'GET /api/v2/notices': async () => {
			const { loadNotices } = await import('./settings');
			return loadNotices();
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
