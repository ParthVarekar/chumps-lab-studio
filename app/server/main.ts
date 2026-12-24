/**
 * Chumps Lab Studio server: http://localhost:4173
 *
 * The server owns the live document. The browser editor, the AI assistant and any script (curl, Claude Code) all
 * change an edit the same way: POST /api/ops. Every change is applied by shared/ops.ts, validated, saved with a
 * history record, and pushed to every open editor over /api/events, so what the AI does appears in the editor
 * as it happens.
 *
 * Only listens on 127.0.0.1. /api requests need the X-Studio header and a localhost Origin/Host, so a web page you
 * happen to have open can't drive it.
 */
import './offline'; // first: Strict Offline Mode (CLS_OFFLINE=1) must be in place before llm.ts reads CLS_AI
import { timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fromHere, sendFile } from '@cls/engine/scripts/lib/files';
import { compare } from 'fast-json-patch';
import { Edd } from '@cls/engine/src/edd/schema';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { z } from 'zod';
import { getWebDistDir } from '../shared/app-paths';
import coreMod from '../electron/core.cjs';
import { Op, applyOps, camId, isContinuation, moodId, spanOf, type ApplyNote } from '../shared/ops';
import { assistant } from './assistant';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { designElement, listElements, saveElement } from './elements';
import { loadContext } from './context';
import { BRAND_ALIASES, LIB, icons, libraryOp, memeCatalog, sfxCatalog } from './library';
import { converting, createProject, deleteMedia, listMedia, receiveUpload, roomFor } from './media';
import { stopAllRecordings, writeRecording } from './record';
import { autoRoutes } from './auto-jobs';
import { filmRoutes } from './film-jobs';
import { help } from './help';
import { openInWindows, poster, projectCards } from './home';
import { watchLicence } from './licence';
import { reframeRoutes } from './reframe';
import { run } from './run';
import { scoreRoutes } from './score';
import { receiveReference, styleProbeRoutes } from './style-probe';
import { openDoc2, routes2, whole } from './routes2';
import { resolveChromiumLicensesPath, setRuntimeSecret, type CloudProvider } from './settings';
import { runStartupHousekeeping } from './housekeeping';
import { errorBody, guardRequests, installProcessGuards, originHost, readJson as readRequestJson, safeDecode, sendJson } from './http-guard';

installProcessGuards();
try {
	runStartupHousekeeping();
} catch {
	// Startup housekeeping failures must never block editor boot.
}

const { createCore } = coreMod;

const PORT = Number(process.env.CLS_WEB_PORT || 4173);
const DIST = getWebDistDir();

// ------------------------------------------------------------------ live documents
interface Doc {
	dir: string;
	edd: Edd;
	rev: number;
	undo: Edd[];
	redo: Edd[];
}
const docs = new Map<string, Doc>();
const clients = new Map<http.ServerResponse, string>();
/** The editor whose request is being answered right now with the whole project: it need not get it a second time as an event. */
let answering = '';
const REPLY_HAS_PROJECT = new Set(['POST /api/v2/ops', 'POST /api/v2/undo', 'POST /api/v2/redo']);
const emit = (event: unknown) => {
	const line = `data: ${JSON.stringify(event)}\n\n`;
	for (const [c, id] of clients) if (!(answering && id === answering && (event as { type?: string }).type === 'doc2')) c.write(line);
};

const core = createCore({ onLog: (text: string) => emit({ type: 'log', text }), sendFile, fromHere });

converting.tell = (dir, name, share) => emit({ type: 'import', dir, name, share });

async function openDoc(dirIn: string) {
	const dir = core.safeDir(dirIn);
	const opened = await core.openProject(dir);
	const edd = Edd.parse(opened.edd);
	let doc = docs.get(dir);
	if (!doc) docs.set(dir, (doc = { dir, edd, rev: 1, undo: [], redo: [] }));
	else doc.edd = edd; // disk is the truth when (re)opening (e.g. after an AI re-plan)
	return { opened, doc };
}

function commit(doc: Doc, next: Edd, author: 'user' | 'ai', note: string) {
	const patch = compare(doc.edd, next);
	if (!patch.length) return;
	doc.undo.push(doc.edd);
	if (doc.undo.length > 200) doc.undo.shift();
	doc.redo = [];
	core.saveEdd({ dir: doc.dir, edd: next, patch, author, note });
	doc.edd = next;
	doc.rev++;
	emit({ type: 'doc', dir: doc.dir, rev: doc.rev, edd: next, by: author, note });
}

function stepHistory(doc: Doc, dir: 'undo' | 'redo') {
	const from = dir === 'undo' ? doc.undo : doc.redo;
	const to = dir === 'undo' ? doc.redo : doc.undo;
	const target = from.pop();
	if (!target) return false;
	to.push(doc.edd);
	core.saveEdd({ dir: doc.dir, edd: target, patch: compare(doc.edd, target), author: 'user', note: dir });
	doc.edd = target;
	doc.rev++;
	emit({ type: 'doc', dir: doc.dir, rev: doc.rev, edd: target, by: 'user', note: dir });
	return true;
}

// ------------------------------------------------------------------ library (sound effects, memes, icons): see library.ts
/** The command that puts a designed element on screen (in the zoom-aware space, so it follows the camera). */
export function elementOp(spec: unknown, params: Record<string, unknown>, region: { x: number; y: number; w: number; h: number } | null, at: number, seconds: number, why: string): Op {
	return { op: 'add_layer', component: 'Generated', at, until: at + seconds, props: { spec, params }, box: region ?? { x: 38, y: 26, w: 24, h: 42.7 }, space: 'stage', why };
}

async function waveform(dir: string): Promise<number[]> {
	const cache = path.join(dir, 'analysis', 'waveform.json');
	if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
	const src = path.join(dir, 'media', 'narration_16k.wav');
	if (!existsSync(src)) return [];
	const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', src, '-ac', '1', '-ar', '2000', '-f', 'f32le', '-'], { maxBuffer: 200e6 });
	const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.byteLength / 4));
	const per = 100; // 20 peaks per second
	const peaks: number[] = [];
	for (let i = 0; i < f.length; i += per) {
		let m = 0;
		for (let j = i; j < Math.min(f.length, i + per); j++) m = Math.max(m, Math.abs(f[j]));
		peaks.push(Math.round(m * 100) / 100);
	}
	mkdirSync(path.dirname(cache), { recursive: true });
	writeFileSync(cache, JSON.stringify(peaks));
	return peaks;
}

// ------------------------------------------------------------------ routes
const localhost = (h?: string) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h ?? '');
const readBody = (req: http.IncomingMessage) => readRequestJson(req);
const UPLOAD_HELP = 'Send the file itself as the request body (Content-Type: application/octet-stream), not as a form: '
	+ 'POST /api/media/upload?dir=<project folder>&name=<file name, e.g. clip.mp4>.';

type Handler = (body: any, url: URL) => unknown | Promise<unknown>;
const routes: Record<string, Handler> = {
	'GET /api/projects': () => core.listProjects(),
	'GET /api/v2/cli': () => ({ api: 1, projects: path.resolve(core.PROJECTS) }),
	'GET /api/v2/projects': () => projectCards(core.PROJECTS),
	'POST /api/v2/reveal': (b) => { const { file, how } = z.object({ file: z.string().min(1).max(2000), how: z.enum(['folder', 'play']).default('folder') }).parse(b); openInWindows(core.PROJECTS, file, how); return { ok: true }; },

	// Premiere-style project setup: a named project with its own sequence settings and an empty timeline.
	'POST /api/projects/new': (b) => ({ dir: createProject(core.PROJECTS, b) }),
	'GET /api/media': async (_b, url) => ({ items: await listMedia(core.safeDir(url.searchParams.get('dir') ?? '')) }),
	'POST /api/media/room': (b) => { const { dir, name, bytes } = z.object({ dir: z.string(), name: z.string().max(400), bytes: z.number().nonnegative() }).parse(b); roomFor(core.safeDir(dir), name, bytes); return { ok: true }; },
	'POST /api/media/delete': async (b) => {
		const { doc } = await openDoc(b.dir);
		const name = String(b.name ?? '');
		if (JSON.stringify(doc.edd).includes(`media/${name}`)) throw new Error(`"${name}" is used in the edit: remove it from the timeline first`);
		deleteMedia(doc.dir, name);
		return { ok: true };
	},

	'POST /api/open': async (b) => {
		const { opened, doc } = await openDoc(b.dir);
		const ctx = loadContext(doc.dir);
		return { dir: doc.dir, edd: doc.edd, rev: doc.rev, report: opened.report, assetBase: opened.assetBase, history: opened.history, words: ctx.words, canUndo: doc.undo.length, canRedo: doc.redo.length };
	},

	// The one door every change goes through (UI, AI, scripts).
	'POST /api/ops': async (b) => {
		const { doc } = await openDoc(b.dir).then((r) => ({ doc: docs.get(core.safeDir(b.dir)) ?? r.doc }));
		const ops = (b.ops as unknown[]).map((o) => Op.parse(o));
		const author: 'user' | 'ai' = b.author === 'ai' ? 'ai' : 'user';
		const res = applyOps(doc.edd, ops, author);
		const applied = res.notes.filter((n: ApplyNote) => n.ok).length;
		if (!b.dryRun && applied) commit(doc, res.edd, author, b.note ?? res.notes.filter((n: ApplyNote) => n.ok).map((n: ApplyNote) => n.message).join('; '));
		return { edd: res.edd, notes: res.notes, rev: doc.rev, applied, dryRun: !!b.dryRun, canUndo: doc.undo.length, canRedo: doc.redo.length };
	},

	'POST /api/undo': (b) => {
		const doc = docs.get(core.safeDir(b.dir));
		return { ok: !!doc && stepHistory(doc, 'undo'), rev: doc?.rev };
	},
	'POST /api/redo': (b) => {
		const doc = docs.get(core.safeDir(b.dir));
		return { ok: !!doc && stepHistory(doc, 'redo'), rev: doc?.rev };
	},

	// For AI clients: what commands exist (JSON Schema) and what is in the edit right now (ids you can pass to those commands).
	'GET /api/ops-schema': () => z.toJSONSchema(Op, { target: 'draft-7' }),
	'GET /api/items': (_b, url) => {
		const dir = core.safeDir(url.searchParams.get('dir') ?? '');
		const doc = docs.get(dir);
		if (!doc) throw new Error('open the project first (POST /api/open)');
		const e = doc.edd;
		const out: unknown[] = [];
		const seen = new Set<string>();
		for (const b of e.beats) {
			for (const l of b.layers) {
				if (isContinuation(l) || seen.has(l.id)) continue;
				seen.add(l.id);
				const sp = spanOf(e, l.id)!;
				out.push({ id: l.id, type: l.component, text: l.props.text ?? l.props.label ?? undefined, start: sp.start, end: sp.end, space: l.space, box: l.box, origin: l.meta.origin, locked: l.meta.locked, group: l.meta.group, disabled: l.meta.disabled, why: l.meta.reason });
			}
			b.camera.forEach((c, i) => { const id = camId(b, i); const sp = spanOf(e, id)!; out.push({ id, type: 'zoom', start: sp.start, end: sp.end, to: c.to, origin: c.meta.origin, locked: c.meta.locked, group: c.meta.group, disabled: c.meta.disabled, why: c.meta.reason }); });
			b.moods.forEach((m, i) => { const id = moodId(b, i); const sp = spanOf(e, id)!; out.push({ id, type: `mood:${m.kind}`, start: sp.start, end: sp.end, origin: m.meta.origin, locked: m.meta.locked }); });
		}
		for (const s of e.audio.sfx) out.push({ id: s.id, type: 'sound', role: s.role, start: s.at, volume: s.volume, origin: s.meta.origin, locked: s.meta.locked });
		return { rev: doc.rev, duration: e.beats[e.beats.length - 1].end, items: (out as { start: number }[]).sort((a, z2) => a.start - z2.start) };
	},
	// Props schema of every component, so the inspector can build real controls (dropdowns, sliders) for any of them.
	'GET /api/components': () => Object.fromEntries(Object.entries(REGISTRY).map(([k, d]) => [k, { description: d.description, space: d.space ?? 'screen', schema: z.toJSONSchema(d.props, { target: 'draft-7', unrepresentable: 'any' }) }])),

	// Animated elements: gallery, AI designer, refine, save.
	'GET /api/elements': () => listElements(),
	'POST /api/elements/design': async (b) => {
		const dir = core.safeDir(b.dir);
		const res = await designElement({ dir, brief: String(b.brief ?? ''), region: b.region ?? null, time: Number(b.time ?? 0), duration: Number(b.duration ?? 3) });
		return { ...res, op: res.ok && res.spec ? elementOp(res.spec, res.params ?? {}, b.region ?? null, Number(b.time ?? 0), Number(b.duration ?? 3), `designed for: ${String(b.brief).slice(0, 80)}`) : null };
	},
	'POST /api/elements/refine': async (b) => {
		const dir = core.safeDir(b.dir);
		const spec = (await import('@cls/engine/src/element/spec')).ElementSpec.parse(b.spec);
		const res = await designElement({ dir, brief: String(b.brief ?? spec.name), region: b.region ?? null, time: Number(b.time ?? 0), duration: Number(b.duration ?? 3), current: { spec, params: b.params ?? {} }, instruction: String(b.instruction ?? '') });
		return res;
	},
	'POST /api/elements/save': (b) => saveElement(String(b.name ?? 'element'), b.spec, b.params ?? {}),

	'GET /api/library': () => ({ sfx: sfxCatalog(), memes: memeCatalog() }),
	'GET /api/icons': (_b, url) => {
		const q = (url.searchParams.get('q') ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
		const ids = Object.keys(icons().icons);
		const known = BRAND_ALIASES[q] && ids.includes(BRAND_ALIASES[q]) ? [BRAND_ALIASES[q]] : [];
		return (q ? [...known, ...ids.filter((i) => i.includes(q) && !known.includes(i))] : ids.slice(0, 60)).slice(0, 60).map((id) => ({ id, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${icons().icons[id].width ?? 24} ${icons().icons[id].height ?? 24}">${icons().icons[id].body.replace(/currentColor/g, '#ffffff')}</svg>` }));
	},
	'POST /api/library/add': async (b) => {
		const dir = core.safeDir(b.dir);
		const doc = docs.get(dir) ?? (await openDoc(dir)).doc;
		const op = libraryOp(dir, b);
		const res = applyOps(doc.edd, [op], 'user');
		if (res.notes[0].ok) commit(doc, res.edd, 'user', res.notes[0].message);
		return { notes: res.notes, rev: doc.rev, id: res.notes[0].id };
	},
	'GET /api/waveform': (_b, url) => waveform(core.safeDir(url.searchParams.get('dir') ?? '')),

	'POST /api/render': (b) => core.startRender(b.dir),
	'POST /api/replan': async (b) => {
		const r = await core.startReplan(b.dir, true);
		if (r.code === 0) {
			const { doc } = await openDoc(b.dir);
			emit({ type: 'doc', dir: doc.dir, rev: ++doc.rev, edd: doc.edd, by: 'ai', note: 're-plan' });
		}
		return r;
	},

	// Chat: a request in plain English → commands. The model only answers; applying (or previewing) goes through /api/ops.
	'POST /api/assistant': async (b) => {
		const dir = core.safeDir(b.dir);
		const doc = docs.get(dir) ?? (await openDoc(dir)).doc;
		return assistant({ dir, edd: doc.edd, message: String(b.message ?? ''), time: Number(b.time ?? 0), selection: (b.selection as string[]) ?? [], region: b.region });
	},
};

// The Premiere-style editor's API (studio.json projects): see routes2.ts.
Object.assign(routes, routes2({
	safeDir: core.safeDir,
	serve: core.serveProject,
	emit,
	replan: (dir) => core.startReplan(dir),
}));
Object.assign(routes, filmRoutes(routes as never, { safeDir: core.safeDir, emit }));
Object.assign(routes, autoRoutes(routes as never, { safeDir: core.safeDir, emit, open: openDoc2, commit: (dir, next, note) => whole.commit(dir, next, note) }));
Object.assign(routes, styleProbeRoutes({ safeDir: core.safeDir, emit, open: openDoc2 }));
Object.assign(routes, scoreRoutes({ safeDir: core.safeDir, emit, open: openDoc2, commit: (dir, next, note) => whole.commit(dir, next, note) }));
Object.assign(routes, reframeRoutes({ safeDir: core.safeDir, emit, open: openDoc2, commit: (dir, next, note) => whole.commit(dir, next, note) }));

// OpenTimelineIO handoff to Premiere Pro / DaVinci Resolve: writes renders/<name>.otio, its manifest and an .srt
// (server/otio.ts, docs/guide/otio.md). Reads the saved project, which every edit updates.
// `overlays: true` also pre-renders the graphics the other NLE can't rebuild into transparent ProRes 4444 files on a
// "CL Overlays" track (engine/scripts/lib/overlays.ts); that renders frames, so it takes a while.
routes['POST /api/v2/export/otio'] = async (b) => {
	const dir = core.safeDir(String(b?.dir ?? ''));
	const [{ loadStudio }, { exportOtio }] = await Promise.all([import('./studio'), import('./otio')]);
	const project = loadStudio(dir).project;
	const seqId = typeof b.seq === 'string' ? b.seq : undefined;
	const name = typeof b.name === 'string' ? b.name : undefined;
	let overlays: { path: string; start: number; duration: number; name?: string }[] | undefined;
	if (b.overlays === true) {
		const { renderOverlays } = await import('@cls/engine/scripts/lib/overlays');
		const safe = (name || 'timeline').replace(/[^\w.\- ]+/g, '_').trim() || 'timeline';
		overlays = await renderOverlays({ project, projectDir: dir, seqId, name: safe, onLog: (line) => console.log(`[otio] ${line}`) });
	}
	return exportOtio(project, dir, { seqId, name, overlays, overlayMarkers: b.overlayMarkers !== false });
};

// (Helpers that follow the pointer end with us.)
process.once('exit', stopAllRecordings);
http
	.createServer(guardRequests(async (req, res) => {
		let url: URL;
		try { url = new URL(req.url ?? '/', 'http://localhost'); }
		catch { sendJson(res, 400, { error: 'Malformed request URL.' }); return; }
		if (url.pathname.startsWith('/api/')) {
			const origin = req.headers.origin;
			if (!localhost(req.headers.host) || (origin && !localhost(originHost(origin) ?? '')) || req.headers['x-studio'] !== '1') {
				res.writeHead(403).end('forbidden');
				return;
			}
			if (url.pathname === '/api/events') {
				res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
				res.write(': connected\n\n');
				clients.set(res, url.searchParams.get('client') ?? '');
				req.on('close', () => clients.delete(res));
				return;
			}
			// A recording that is being made, second by second (record.ts).
			if (url.pathname === '/api/record/write' && req.method === 'POST') {
				try { await writeRecording(url.searchParams.get('id') ?? '', url.searchParams.get('file') ?? '', req); sendJson(res, 200, { ok: true }); } catch (e) { sendJson(res, 400, errorBody(e)); req.resume(); }
				return;
			}
			// Uploads stream straight to disk (a clip can be gigabytes), so they bypass the JSON body reader.
			if (url.pathname === '/api/media/upload' && req.method === 'POST') {
				if (/^multipart\/form-data/i.test(req.headers['content-type'] ?? '')) {
					sendJson(res, 415, { error: 'Form uploads are not supported. ' + UPLOAD_HELP });
					req.resume();
					return;
				}
				if (!url.searchParams.get('name')) {
					sendJson(res, 400, { error: 'The upload has no file name. ' + UPLOAD_HELP });
					req.resume();
					return;
				}
				try {
					const dir = core.safeDir(url.searchParams.get('dir') ?? '');
					const item = await receiveUpload(dir, url.searchParams.get('name') ?? '', req);
					sendJson(res, 200, item);
				} catch (e) {
					sendJson(res, 400, errorBody(e));
					req.resume();
				}
				return;
			}
			// A video whose style is measured: into the cache, and deleted once it was looked at.
			if (url.pathname === '/api/v2/style/reference' && req.method === 'POST') {
				try { sendJson(res, 200, await receiveReference(url.searchParams.get('name') ?? '', req)); } catch (e) { sendJson(res, 400, errorBody(e)); }
				return;
			}
			if (url.pathname === '/api/v2/settings/runtime-secret' && req.method === 'POST') {
				const expected = process.env.CLS_IPC_TOKEN;
				const got = req.headers['x-studio-ipc'];
				// Constant-time comparison, so response timing can't reveal how much of a guessed token was right.
				const tokenOk = !!expected && typeof got === 'string' && got.length === expected.length
					&& timingSafeEqual(Buffer.from(got), Buffer.from(expected));
				if (!tokenOk) {
					res.writeHead(403).end('forbidden');
					return;
				}
				try {
					const b = await readBody(req);
					const prov = z.enum(['openrouter', 'openai', 'anthropic', 'custom']).parse(b.provider) as CloudProvider;
					const apiKey = b.apiKey === null || b.apiKey === undefined ? null : z.string().parse(b.apiKey);
					setRuntimeSecret(prov, apiKey);
					sendJson(res, 200, { ok: true });
				} catch (e) {
					sendJson(res, 400, errorBody(e));
				}
				return;
			}
			const exportStatus = req.method === 'GET' && /^\/api\/v2\/export\/[\da-f-]{36}$/i.test(url.pathname);
			const route = routes[`${req.method} ${url.pathname}`] ?? (exportStatus ? routes['GET /api/v2/export/:id'] : undefined);
			if (!route) {
				res.writeHead(404).end('not found');
				return;
			}
			try {
				const body = req.method === 'POST' ? await readBody(req) : {}, name = `${req.method} ${url.pathname}`;
				// (These three are done before they return, so nothing else can be told in between.)
				answering = REPLY_HAS_PROJECT.has(name) ? String(req.headers['x-client'] ?? '') : '';
				let result: unknown;
				try { result = route(body, url); } finally { answering = ''; }
				result = await result;
				sendJson(res, 200, result);
			} catch (e) {
				const status = (e as { status?: unknown })?.status;
				sendJson(res, typeof status === 'number' && status >= 400 && status < 600 ? status : 400, errorBody(e));
			}
			return;
		}
		// Library files (for auditioning sounds): GET /library/<path> — only inside the library folder.
		if (url.pathname.startsWith('/library/')) {
			const rel = safeDecode(url.pathname.slice('/library/'.length));
			const file = rel === null ? '' : path.resolve(LIB, rel);
			if (!file || !file.startsWith(LIB + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, { 'Content-Type': file.endsWith('.wav') ? 'audio/wav' : file.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', 'Cache-Control': 'max-age=3600' });
			res.end(readFileSync(file));
			return;
		}
		// The picture of a project for the start screen. An <img> cannot send our header, so the browser has to say that it is ours.
		if (url.pathname === '/poster' && req.method === 'GET') {
			if (!localhost(req.headers.host) || !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site'] ?? ''))) { res.writeHead(403).end('forbidden'); return; }
			let file: string | null = null;
			try { file = await poster(core.safeDir(url.searchParams.get('dir') ?? '')); } catch { /* not a project */ }
			if (!file) { res.writeHead(204, { 'Cache-Control': 'no-store' }).end(); return; } // nothing to show: the start screen draws a cover
			res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' }).end(readFileSync(file));
			return;
		}
		if (url.pathname === '/notices/chromium' && req.method === 'GET') {
			if (!localhost(req.headers.host)) {
				res.writeHead(403).end('forbidden');
				return;
			}
			const chrFile = resolveChromiumLicensesPath();
			if (!chrFile || !existsSync(chrFile)) {
				res.writeHead(404).end('Chromium license notices not found on disk.');
				return;
			}
			res.writeHead(200, {
				'Content-Type': 'text/html; charset=utf-8',
				'X-Content-Type-Options': 'nosniff',
				// Vendor HTML on the editor's own origin: script there could call the API with X-Studio, so it may run none.
				'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
				'Cache-Control': 'max-age=3600',
			});
			res.end(readFileSync(chrFile));
			return;
		}
		if (url.pathname === '/help' || url.pathname.startsWith('/help/')) {
			const page = help(url.pathname);
			res.writeHead(page ? 200 : 404, { 'Content-Type': page?.type ?? 'text/plain', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }).end(page?.body ?? 'There is no such page.');
			return;
		}
		// The bare address (what startup.bat and a typed URL open) is the editor.
		if (url.pathname === '/') req.url = `/index.html${url.search}`;
		// The page asks each time whether it is still the newest: after an update a remembered one would show the old editor, or
		// none at all. Its parts carry a mark of their content in the name, so they never change.
		await sendFile(req, res, DIST, (rel) => rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
	}))
	.listen(PORT, '127.0.0.1', () => { watchLicence(() => emit({ type: 'licence' })); console.log(`Chumps Lab Studio: http://localhost:${PORT}  (projects: ${core.PROJECTS})`); });

