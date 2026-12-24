/**
 * Editor state for the Premiere-style editor. The server owns the project; every change is an op sent to /api/v2/ops
 * (the same command layer the AI uses). While dragging, the editor runs the same pure ops locally for instant feedback
 * (`ghost`), and commits on release.
 */
import { kindOf, NOT_USABLE } from '../../shared/media-kinds';
import { create } from 'zustand';
import { activeSequence, allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import type { SystemInfo } from '@cls/engine/scripts/lib/hw';
import type { LicenceStatus } from '../../shared/licence';
import { applySeqOps, type SeqNote, type SeqOp } from '../../shared/seqops';
import { api, CLIENT, subscribe, type MediaItem, type ProjectInfo, type Word } from '../api';
import type { QuickPick } from './quick';
import type { ReviewState } from './review';
import { live } from './ui';

export type Tool = 'select' | 'track-fwd' | 'track-back' | 'ripple' | 'roll' | 'rate' | 'razor' | 'slip' | 'slide' | 'pen' | 'hand' | 'zoom' | 'type' | 'rect' | 'ellipse';
export type PanelId = 'project' | 'source' | 'program' | 'timeline' | 'tools' | 'effects' | 'effectControls' | 'properties' | 'history' | 'info' | 'markers' | 'meters' | 'mixer' | 'essentialSound' | 'text' | 'graphics' | 'assistant' | 'scopes' | 'colorGrid' | 'media' | 'pacing' | 'style' | 'review' | 'cameras';
export type Dialog = null | 'record' | 'music' | 'reframe' | 'auto-edit' | 'new-project' | 'open-project' | 'new-sequence' | 'sequence-settings' | 'speed' | 'shortcuts' | 'about' | 'marker' | 'gain' | 'fit-clip' | 'new-item' | 'add-tracks' | 'new-bin' | 'settings' | 'notices' | 'first-run' | 'film' | 'licence';
export interface HistoryEntry { rev: number; note: string; by: 'user' | 'ai'; at: number }
export interface Clipboard { clips: { trackIndex: number; kind: 'video' | 'audio'; clip: Clip }[]; t0: number }
/** A file on its way into the project. `making` (0 to 1): it is there, and is being made playable; `alone`: it was found in the folder, nobody dropped it here. */
export interface Arriving { id: number; name: string; pct: number; making?: number; alone?: boolean; error?: string }
/** What is happening to it, and how far that is. */
export const arrival = (u: Arriving): { say: string; share?: number } => u.making !== undefined ? { say: `Making ${u.name} playable`, share: u.making } : u.pct < 100 ? { say: `Copying ${u.name}`, share: u.pct / 100 } : { say: `Looking into ${u.name}` };
function madePlayable(list: Arriving[], name: string, share: number | null): Arriving[] {
	const own = list.find((u) => !u.error && !u.alone && u.pct >= 100 && (u.name === name || u.name === `Relinking ${name}`)), before = list.find((u) => u.alone && u.name === name);
	if (own) return list.map((u) => (u === own ? { ...u, making: share ?? undefined } : u));
	const rest = list.filter((u) => u !== before);
	return share === null ? rest : [...rest, { id: before?.id ?? Date.now() + Math.random(), name, pct: 100, making: share, alone: true }];
}
export interface FitClip { srcIn: number; srcOut: number; seqIn: number; seqOut: number; itemId: string; mode: 'insert' | 'overwrite' }

const API = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'X-Client': CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const data = await r.json().catch(() => null);
	if (!r.ok) throw new Error((data as { error?: string } | null)?.error ?? `${path}: ${r.status}`);
	return data as T;
};
export { API as post2 };
export const get2 = async <T,>(path: string): Promise<T> => {
	const r = await fetch(path, { headers: { 'X-Studio': '1' } });
	if (!r.ok) throw new Error(`${path}: ${r.status}`);
	return (await r.json()) as T;
};

export type SystemHardware = SystemInfo;

interface State {
	/** null: not known yet */
	projects: ProjectInfo[] | null;
	/** a project is being opened because it stands in the address */
	opening: boolean;
	system: SystemHardware | null;
	/** Trial or licence; "off" while there is nothing to sell. */
	licence: LicenceStatus | null;
	dir: string | null;
	assetBase: string;
	project: Project | null;
	ghost: Project | null; // live preview while dragging
	/** An edit that is being gone through (review.ts). While it is open the timeline shows it, and nothing else can change. */
	review: ReviewState | null;
	rev: number;
	canUndo: boolean;
	canRedo: boolean;
	words: Word[];
	history: HistoryEntry[];
	/** Every state of this session in order (undone ones stay until a new edit replaces them); historyIndex = the current one (-1 = as opened). */
	historyAll: HistoryEntry[];
	historyIndex: number;
	status: string;
	log: string;
	// playback
	time: number;
	playing: boolean;
	rate: number;
	// selection
	selection: string[]; // clip ids
	selectedTransition: { clipId: string; side: 'in' | 'out' } | null;
	itemSelection: string[];
	selectedMarker: string | null;
	edits: { clipId: string; edge: 'in' | 'out' }[]; // selected edit points (trim)
	// source monitor
	sourceItem: string | null;
	sourceTime: number;
	sourcePlaying: boolean;
	sourceRate: number;
	sourceRecent: string[];
	// timeline UI
	tool: Tool;
	snap: boolean;
	linkedSelection: boolean;
	zoom: number; // px per second
	scrollX: number;
	targets: string[]; // targeted track ids
	patchV: string | null; // source patching
	patchA: string | null;
	patchOffV: boolean;
	patchOffA: boolean;
	focus: PanelId;
	clipboard: Clipboard | null;
	dialog: Dialog;
	fitClip: FitClip | null;
	exportOpen: boolean;
	exporting: { done: number; total: number; startedAt?: number; output?: string | null; failed?: string; notice?: string; cancelled?: boolean } | null;
	mode: 'edit' | 'color';
	workspace: string;
	safeMargins: boolean;
	playbackRes: 1 | 0.5 | 0.25;
	offlineItems: string[];
	uploads: Arriving[];
	/** how far listening to this project is (0 to 1); null while nobody listens */
	heard: number | null;
	/** false while the server does not answer; everything is saved there, so nothing can be changed until it does. */
	online: boolean;
	trimMode: boolean;
	/** A quick effect waiting for a box / point / arrow on the Program Monitor. */
	quickPick: QuickPick | null;
	// actions
	set: (p: Partial<State>) => void;
	init: () => Promise<void>;
	open: (dir: string) => Promise<void>;
	run: (ops: SeqOp[], note?: string, author?: 'user' | 'ai', expectedRev?: number) => Promise<SeqNote[]>;
	/** Shows what these ops would do, without saving. `now`: not with the next picture but at once. */
	preview: (ops: SeqOp[] | null, now?: boolean) => void;
	undo: () => Promise<void>;
	redo: () => Promise<void>;
	importFiles: (files: File[], binId?: string | null) => Promise<string[]>;
	relinkItem: (itemId: string, file: File) => Promise<boolean>;
	/** Brings a panel to the front, and opens it where it is missing. */
	show: (panel: PanelId) => void;
	seek: (t: number) => void;
	playPause: (want?: boolean) => void;
	seekSource: (t: number) => void;
	playPauseSource: (want?: boolean) => void;
	openSource: (itemId: string, at?: number) => void;
	select: (ids: string[], additive?: boolean, alone?: boolean) => void;
}

/**
 * `next`, except that every part which did not change is the object of `prev`. The server sends whole projects; this way
 * a view that shows one clip only draws again when that clip changed.
 */
export function share<T>(prev: unknown, next: T): T {
	if (Object.is(prev, next) || typeof prev !== 'object' || typeof next !== 'object' || !prev || !next) return next;
	if (Array.isArray(next)) {
		if (!Array.isArray(prev)) return next;
		const old = prev as unknown[], idOf = (x: unknown) => (x as { id?: unknown } | null)?.id;
		let same = old.length === next.length, byId: Map<unknown, unknown> | null = null;
		for (let i = 0; i < next.length; i++) {
			let was = old[i];
			const id = idOf(next[i]);
			if (id !== undefined && idOf(was) !== id) { byId ??= new Map(old.map((x) => [idOf(x), x])); was = byId.get(id); }
			const s = share(was, next[i]);
			if (s !== next[i]) next[i] = s;
			if (s !== old[i]) same = false;
		}
		return same ? (prev as T) : next;
	}
	const a = prev as Record<string, unknown>, b = next as Record<string, unknown>, keys = Object.keys(b);
	let same = keys.length === Object.keys(a).length;
	for (const k of keys) { const s = share(a[k], b[k]); if (s !== b[k]) b[k] = s; if (s !== a[k]) same = false; }
	return same ? (prev as T) : next;
}
/** A project from the server, and what else has to follow it: nothing may stay selected that is no longer there. */
const adopt = (s: State, next: Project, more: { rev: number; canUndo?: number; canRedo?: number; offlineItems?: string[] }) => {
	// (Compared with what is on screen: an edit was shown the moment it was made, and nothing is drawn a second time for it.)
	const project = share(s.ghost ?? s.project, next), have = new Set(allTracks(activeSequence(project)).flatMap((t) => t.clips.map((c) => c.id))), seq = activeSequence(project), items = new Set(project.items.map((i) => i.id));
	const all = <T,>(list: T[], ok: (x: T) => boolean) => (list.every(ok) ? list : list.filter(ok));
	return {
		project, rev: more.rev, ...(more.canUndo !== undefined ? { canUndo: more.canUndo > 0 } : {}), ...(more.canRedo !== undefined ? { canRedo: more.canRedo > 0 } : {}), ...(more.offlineItems ? { offlineItems: more.offlineItems } : {}),
		selection: all(s.selection, (id) => have.has(id)), edits: all(s.edits, (e) => have.has(e.clipId)), itemSelection: all(s.itemSelection, (id) => items.has(id)),
		selectedTransition: s.selectedTransition && have.has(s.selectedTransition.clipId) ? s.selectedTransition : null, selectedMarker: s.selectedMarker && seq.markers.some((m) => m.id === s.selectedMarker) ? s.selectedMarker : null,
		sourceItem: s.sourceItem && items.has(s.sourceItem) ? s.sourceItem : null,
	};
};
/** Takes the open project from the server again, with its transcript: after a restart, and after work that wrote one. */
export async function resync(): Promise<void> {
	const { dir } = useEd.getState();
	if (!dir) return;
	await inLine(async () => {
		const o = await API<{ project: Project; rev: number; canUndo: number; canRedo: number; assetBase: string; words: Word[]; offlineItems?: string[] }>('/api/v2/open', { dir });
		useEd.setState((s) => { if (s.dir !== dir) return {}; const next = adopt(s, o.project, o); return { ...next, words: share(s.words, o.words), assetBase: o.assetBase, ghost: onTop(next.project) }; });
	}).catch(() => undefined);
}
/** What to tell somebody when a request did not work. "Failed to fetch" is what the browser says when nobody answers. */
export const reason = (e: unknown) => { const m = e instanceof Error ? e.message : String(e); return /failed to fetch|networkerror|load failed/i.test(m) ? 'The editor’s engine did not answer. It is being started again.' : m; };

/** Requests of ours to the server still waiting for their reply (their live-update echoes are not "external" changes). */
let inflight = 0;
export const track = async <T,>(p: Promise<T>): Promise<T> => { inflight++; try { return await p; } finally { inflight--; } };

const pref = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(`cls.${k}`); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
/** Trial or licence, and how the next export of the open sequence will turn out. */
export async function refreshLicence(): Promise<void> {
	const { dir, project } = useEd.getState();
	await get2<LicenceStatus>(`/api/v2/licence${dir && project ? `?${new URLSearchParams({ dir, seq: activeSequence(project).id })}` : ''}`).then((licence) => useEd.setState({ licence })).catch(() => undefined);
}
export const savePref = (k: string, v: unknown) => { try { localStorage.setItem(`cls.${k}`, JSON.stringify(v)); } catch { /* private mode */ } };

export const useEd = create<State>((set, get) => ({
	projects: null, opening: typeof location !== 'undefined' && new URLSearchParams(location.search).has('project'), // (the server reads this file, too)
	 system: null, licence: null, dir: null, assetBase: '', project: null, ghost: null, review: null, rev: 0, canUndo: false, canRedo: false, words: [], history: [], historyAll: [], historyIndex: -1, status: '', log: '',
	time: 0, playing: false, rate: 1,
	selection: [], selectedTransition: null, itemSelection: [], selectedMarker: null, edits: [],
	sourceItem: null, sourceTime: 0, sourcePlaying: false, sourceRate: 1, sourceRecent: [],
	tool: 'select', snap: pref('snap', true), linkedSelection: pref('linked', true), zoom: 40, scrollX: 0,
	targets: [], patchV: 'V1', patchA: 'A1', patchOffV: false, patchOffA: false,
	focus: 'timeline', clipboard: null, dialog: null, fitClip: null, exportOpen: false, exporting: null,
	mode: 'edit', workspace: pref('workspace', 'Editing'), safeMargins: false, playbackRes: pref<1 | 0.5 | 0.25>('playRes', 1), offlineItems: [], uploads: [], heard: null, online: true, trimMode: false, quickPick: null,

	set: (p) => set(p),
	show: () => {}, seek: () => {}, playPause: () => {}, seekSource: () => {}, playPauseSource: () => {},

	init: async () => {
		subscribe((e) => {
			if (e.type === 'licence') void refreshLicence();
			if (e.type === 'import' && e.dir === get().dir) set((s) => ({ uploads: madePlayable(s.uploads, e.name, e.share) }));
			if (e.type === 'listen' && e.dir === get().dir) set({ heard: e.share });
			if (e.type === 'log') set((s) => ({ log: (s.log + e.text).slice(-6000) }));
			if (e.type === 'export') {
				if (e.state === 'start') set({ exporting: { done: 0, total: 1, startedAt: Date.now() } });
				if (e.state === 'progress') set((s) => ({ exporting: { ...(s.exporting ?? { startedAt: Date.now() }), done: e.done, total: e.total } }));
				if (e.state === 'notice') set((s) => ({ exporting: s.exporting ? { ...s.exporting, notice: (e as unknown as { notice?: string }).notice } : s.exporting }));
				if (e.state === 'cancelled') set((s) => ({ exporting: { ...(s.exporting ?? { done: 0, total: 1 }), cancelled: true, failed: undefined }, status: 'The export was stopped' }));
				if (e.state === 'done') set((s) => ({ exporting: { ...(s.exporting ?? { done: 1, total: 1 }), done: 1, total: 1, output: e.output }, status: `Exported ${String(e.output).split(/[\\/]/).pop()}` }));
				if (e.state === 'failed') set((s) => ({ exporting: { ...(s.exporting ?? { done: 0, total: 1 }), failed: 'The export did not finish. The reason is in the log.' } }));
			}
			if (e.type === 'doc2' && e.dir === get().dir && e.rev > get().rev) {
				// Our own edits arrive here too, sometimes before their HTTP reply: those (and undo/redo) only refresh the
				// project; a change from someone else (the AI, a script) also goes into the history list.
				const external = inflight === 0 && e.note !== 'undo' && e.note !== 'redo', entry = { rev: e.rev, note: e.note, by: e.by, at: Date.now() };
				set((s) => ({ ...adopt(s, e.project as Project, { rev: e.rev }), canUndo: true, ...(external ? { history: [...s.history, entry].slice(-200), ...pushAll(s, entry) } : {}), status: external && e.by === 'ai' ? `AI: ${e.note}` : s.status }));
				if (external && get().review) set({ review: null, status: 'The timeline was changed from outside, so the review was closed.' });
			}
		}, (online) => {
			if (online === get().online) return;
			set({ online, ...(online ? { status: 'The engine answers again. Nothing was lost.' } : {}) });
			// What happened while nobody was listening: the saved project counts.
			if (online) void resync();
		});
		// With a project in the address (every reload has one) that comes first, and the start screen is not even drawn.
		const wanted = new URLSearchParams(location.search).get('project');
		if (wanted) { await get().open(wanted); set({ opening: false }); }
		void get2<SystemHardware>('/api/v2/system').then((system) => set((s) => ({ system, ...(!s.status && system.diskWarnings?.length ? { status: `Warning: ${system.diskWarnings[0]}` } : {}) }))).catch(() => undefined);
		void get2<{ needsFirstRun?: boolean }>('/api/v2/settings').then((res) => { if (res.needsFirstRun && !get().dialog) set({ dialog: 'first-run' }); }).catch(() => undefined);
		void refreshLicence();
	},

	open: async (dir) => {
		let o: { dir: string; project: Project; rev: number; assetBase: string; words: Word[]; canUndo: number; canRedo: number; offlineItems?: string[]; rescued?: boolean };
		try { o = await API('/api/v2/open', { dir }); } catch (e) { set({ status: `Could not open ${dir.split(/[\\/]/).pop()}: ${reason(e)}` }); return; }
		get().playPause(false);
		forget(); unsaved = [];
		const s = activeSequence(o.project);
		const off = o.offlineItems ?? [];
		set({ dir: o.dir, project: o.project, rev: o.rev, assetBase: o.assetBase, words: o.words, offlineItems: off, canUndo: o.canUndo > 0, canRedo: o.canRedo > 0, review: null, selection: [], edits: [], selectedTransition: null, selectedMarker: null, itemSelection: [], quickPick: null, trimMode: false, exportOpen: false, scrollX: 0, time: 0, history: [], historyAll: [], historyIndex: -1, ghost: null, status: o.rescued ? 'The project file was damaged, for example by a power cut. It was put together again from its saved steps.' : off.length ? `${o.project.name}: ${off.length} file${off.length > 1 ? 's are' : ' is'} missing` : `Opened ${o.project.name}`, targets: [...s.videoTracks.slice(0, 1), ...s.audioTracks.slice(0, 1)].map((t) => t.id), sourceItem: null, sourceRecent: [] });
		const url = new URL(location.href);
		url.searchParams.set('project', dir);
		history.replaceState(null, '', url);
		// files sitting in media/ that the project doesn't know yet (pipeline footage, earlier uploads) become items
		void API<{ added: number; project: Project; rev: number }>('/api/v2/import', { dir: o.dir }).then((r) => { if (r.added && get().dir === o.dir) set((s) => adopt(s, r.project, { rev: r.rev })); }).catch(() => undefined);
	},

	run: (ops, note, author = 'user', expectedRev) => {
		const { dir, project } = get();
		if (!dir || !project || !ops.length || reviewing()) { get().preview(null); return Promise.resolve([]); }
		// On screen at once. The server works out the same (it runs the same function) and saves it.
		forget();
		if (expectedRev === undefined) unsaved.push(ops);
		set({ ghost: onTop(project) });
		return inLine(async () => {
			const settled = () => { unsaved = unsaved.filter((x) => x !== ops); };
			try {
				const r = await track(API<{ project: Project; notes: SeqNote[]; rev: number; canUndo: number; canRedo: number; applied: number; offlineItems?: string[] }>('/api/v2/ops', { dir, ops, note, author, expectedRev }));
				settled();
				if (get().dir !== dir) return r.notes;
				const bad = r.notes.filter((n) => !n.ok), good = r.notes.filter((n) => n.ok), said = note ?? good.map((n) => n.message).join('; '), entry = { rev: r.rev, note: said, by: author, at: Date.now() };
				set((s) => {
					const next = adopt(s, r.project, r);
					return { ...next, ghost: waiting ? s.ghost : onTop(next.project), status: bad.length ? `Not done: ${bad[0].message}` : good.map((n) => n.message).join(' · ') || s.status, ...(r.applied ? { history: [...s.history, entry].slice(-200), ...pushAll(s, entry) } : {}) };
				});
				return r.notes;
			} catch (e) {
				settled();
				const now = get().project;
				set({ ghost: now ? onTop(now) : null, status: `Not changed: ${reason(e)}` });
				return [];
			}
		});
	},

	preview: (ops, now) => {
		// A mouse sends more moves than there are pictures on the screen: only the last one before each picture is worked out.
		if (!ops) { forget(); const { project, ghost } = get(), next = project ? onTop(project) : null; if (ghost !== next && (ghost || next)) set({ ghost: next }); return; }
		waiting = ops;
		if (frameId && !now) return;
		const show = () => {
			frameId = 0;
			const { project, review } = get();
			if (!project || !waiting || review) return;
			const base = onTop(project) ?? project, r = applySeqOps(base, waiting), next = r.notes.some((n) => n.ok) && r.project !== base ? r.project : base;
			set({ ghost: next === project ? null : next });
		};
		if (now) { cancelAnimationFrame(frameId); show(); } else frameId = requestAnimationFrame(show);
	},

	undo: () => step('undo'),
	redo: () => step('redo'),

	importFiles: async (files, binId = null) => {
		const { dir } = get();
		if (!dir || !files.length || reviewing()) return [];
		const done: MediaItem[] = [];
		const list = files.map((f) => ({ f, id: Date.now() + Math.random() }));
		set((s) => ({ uploads: [...s.uploads, ...list.map(({ f, id }) => ({ id, name: f.name, pct: 0 }))] }));
		for (const { f, id } of list) {
			try {
				if (!kindOf(f.name)) throw new Error(NOT_USABLE); // (a folder, too: it has no such ending)
				done.push(await api.uploadMedia(dir, f, (pct) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, pct } : u)) }))));
				set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
			} catch (e) {
				set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, error: e instanceof Error ? e.message : String(e) } : u)) }));
			}
		}
		if (!done.length) return [];
		try {
			const r = await track(API<{ added: number; project: Project; rev: number; ids: string[] }>('/api/v2/import', { dir, paths: done.map((d) => d.path), binId })), entry = { rev: r.rev, note: `Import ${r.added} file${r.added === 1 ? '' : 's'}`, by: 'user' as const, at: Date.now() };
			if (get().dir !== dir) return [];
			set((s) => ({ ...adopt(s, r.project, { rev: r.rev }), canUndo: true, status: `Imported ${r.added} file${r.added === 1 ? '' : 's'}`, history: [...s.history, entry].slice(-200), ...pushAll(s, entry) }));
			return r.ids;
		} catch (e) { set({ status: `Not imported: ${reason(e)}` }); return []; }
	},

	relinkItem: async (itemId, file) => {
		const { dir } = get();
		if (!dir || reviewing()) return false;
		const uid = Date.now() + Math.random();
		set((s) => ({ uploads: [...s.uploads, { id: uid, name: `Relinking ${file.name}`, pct: 0 }] }));
		try {
			const up = await api.uploadMedia(dir, file, (pct) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === uid ? { ...u, pct } : u)) })));
			set((s) => ({ uploads: s.uploads.filter((u) => u.id !== uid) }));
			const op: SeqOp = {
				op: 'set_item', id: itemId, path: up.path,
				...(up.duration ? { duration: up.duration } : {}),
				...(up.width ? { width: up.width } : {}),
				...(up.height ? { height: up.height } : {}),
				...(up.fps ? { fps: up.fps } : {}),
				...(up.hasAudio !== undefined ? { hasAudio: up.hasAudio } : {}),
				hasVideo: up.kind !== 'audio',
			};
			const notes = await get().run([op], `Link Media: ${file.name}`);
			return !!notes[0]?.ok;
		} catch (e) {
			set((s) => ({ uploads: s.uploads.map((u) => (u.id === uid ? { ...u, error: e instanceof Error ? e.message : String(e) } : u)) }));
			return false;
		}
	},

	openSource: (itemId, at) => {
		const again = get().sourceItem === itemId, t = at ?? get().project?.items.find((i) => i.id === itemId)?.inPoint ?? 0;
		set((s) => ({ sourceItem: itemId, sourceTime: t, sourceRecent: [itemId, ...s.sourceRecent.filter((x) => x !== itemId)].slice(0, 12), focus: 'source' }));
		if (again) get().seekSource(t);
	},

	select: (ids, additive, alone) =>
		set((s) => {
			const p = s.review?.shown.project ?? s.project, seq = p ? activeSequence(p) : null;
			let all = ids;
			if (seq && !alone && s.linkedSelection) all = expandLinked(seq, ids);
			const next = additive ? (all.every((i) => s.selection.includes(i)) ? s.selection.filter((i) => !all.includes(i)) : [...new Set([...s.selection, ...all])]) : all;
			return { selection: next, selectedTransition: null, edits: [], selectedMarker: null };
		}),
}));

/** The preview that waits for the next picture. */
let frameId = 0, waiting: SeqOp[] | null = null;
const forget = () => { waiting = null; cancelAnimationFrame(frameId); frameId = 0; };
live.cancel = () => useEd.getState().preview(null);
/**
 * Edits, undo and redo go to the server one after the other: two quick ones cannot overtake each other, and Ctrl+Z right
 * after an edit takes back that edit. What has no answer yet lies on top of the saved project meanwhile.
 */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T,>(work: () => Promise<T>): Promise<T> => { const next = line.then(work); line = next.catch(() => undefined); return next; };
let unsaved: SeqOp[][] = [];
const onTop = (p: Project): Project | null => { if (!unsaved.length) return null; const r = applySeqOps(p, unsaved.flat()).project; return r === p ? null : r; };
function step(what: 'undo' | 'redo'): Promise<void> {
	return inLine(async () => {
		const { dir, history, project } = useEd.getState();
		if (!dir || !project || reviewing()) return;
		try {
			const r = await track(API<{ ok: boolean; rev: number; project: Project; canUndo: number; canRedo: number; offlineItems?: string[] }>(`/api/v2/${what}`, { dir })), undo = what === 'undo';
			if (useEd.getState().dir !== dir) return;
			forget();
			useEd.setState((s) => {
				const next = adopt(s, r.project, r), again = s.historyAll[s.historyIndex + 1];
				return {
					...next, ghost: onTop(next.project), status: !r.ok ? `Nothing to ${what}` : undo ? `Undo: ${history.at(-1)?.note ?? 'the last edit'}` : `Redo: ${again?.note ?? 'the next edit'}`,
					...(r.ok ? { history: undo ? s.history.slice(0, -1) : again ? [...s.history, again] : s.history, historyIndex: undo ? Math.max(-1, s.historyIndex - 1) : Math.min(s.historyAll.length - 1, s.historyIndex + 1) } : {}),
				};
			});
		} catch (e) { useEd.setState({ status: `Could not ${what}: ${reason(e)}` }); }
	});
}

/** A new edit: drop any undone states after the cursor, append, move the cursor to it. */
const pushAll = (s: { historyAll: HistoryEntry[]; historyIndex: number }, e: HistoryEntry) => { const all = [...s.historyAll.slice(0, s.historyIndex + 1), e].slice(-300); return { historyAll: all, historyIndex: all.length - 1 }; };

/** The history after a review: the edit it was about is replaced by what was kept of it. */
export const replaceLast = (s: { history: HistoryEntry[]; historyAll: HistoryEntry[]; historyIndex: number }, saved: boolean, e: HistoryEntry | null) => {
	const history = saved ? s.history.slice(0, -1) : s.history, at = saved ? Math.max(-1, s.historyIndex - 1) : s.historyIndex, before = { historyAll: s.historyAll.slice(0, at + 1), historyIndex: at };
	return e ? { history: [...history, e].slice(-200), ...pushAll(before, e) } : { history, ...before };
};
const reviewing = () => { if (!useEd.getState().review) return false; useEd.setState({ ghost: null, status: 'An edit is being reviewed. Apply it or close the review, then go on editing.' }); return true; };

/** Ids plus their linked partners and group members. */
export function expandLinked(seq: Sequence, ids: string[]): string[] {
	const out = new Set(ids);
	const clips = allTracks(seq).flatMap((t) => t.clips);
	for (const id of ids) {
		const c = clips.find((k) => k.id === id);
		if (!c) continue;
		for (const k of clips) if ((c.linkId && k.linkId === c.linkId) || (c.groupId && k.groupId === c.groupId)) out.add(k.id);
	}
	return [...out];
}

// ------------------------------------------------------------------ small shared helpers
/** The project as it is on screen: with what is being dragged, or as the review shows it. */
export const useProject = () => useEd((s) => s.ghost ?? s.review?.shown.project ?? s.project);
/** The project as it is saved (or as a review shows it): for panels that need not follow every step of a drag. */
export const useSaved = () => useEd((s) => s.review?.shown.project ?? s.project);
export const useSavedSeq = (): Sequence | null => { const p = useSaved(); return p ? activeSequence(p) : null; };
export const useSeq = (): Sequence | null => useEd((s) => { const p = s.ghost ?? s.review?.shown.project ?? s.project; return p ? activeSequence(p) : null; });
export const seqNow = (): Sequence | null => { const s = useEd.getState(); const p = s.review?.shown.project ?? s.project; return p ? activeSequence(p) : null; };
export const itemById = (p: Project | null, id?: string | null): Item | undefined => (p && id ? p.items.find((i) => i.id === id) : undefined);
export const findClip = (seq: Sequence, id: string): { track: Track; clip: Clip } | null => {
	for (const t of allTracks(seq)) for (const c of t.clips) if (c.id === id) return { track: t, clip: c };
	return null;
};
export const tc = (t: number, fps: number) => {
	const f = Math.max(0, Math.round(t * fps));
	const ff = f % fps, s = Math.floor(f / fps);
	return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
};
export const parseTc = (txt: string, fps: number): number | null => {
	const s = txt.trim();
	if (/^[+-]\d+$/.test(s)) return null;
	const parts = s.split(/[:;.]/).map(Number);
	if (parts.some((n) => !Number.isFinite(n))) return null;
	while (parts.length < 4) parts.unshift(0);
	const [h, m, sec, f] = parts.slice(-4);
	return h * 3600 + m * 60 + sec + f / fps;
};
export { clipColor, LABELS } from './kinds';
