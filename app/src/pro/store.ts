/**
 * Editor state for the Premiere-style editor. The server owns the project; every change is an op sent to /api/v2/ops
 * (the same command layer the AI uses). While dragging, the editor runs the same pure ops locally for instant feedback
 * (`ghost`), and commits on release.
 */
import { create } from 'zustand';
import { activeSequence, allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import type { SystemInfo } from '@cls/engine/scripts/lib/hw';
import type { LicenceStatus } from '../../shared/licence';
import { applySeqOps, type SeqNote, type SeqOp } from '../../shared/seqops';
import { api, subscribe, type MediaItem, type ProjectInfo, type Word } from '../api';
import type { QuickPick } from './quick';
import type { ReviewState } from './review';

export type Tool = 'select' | 'track-fwd' | 'track-back' | 'ripple' | 'roll' | 'rate' | 'razor' | 'slip' | 'slide' | 'pen' | 'hand' | 'zoom' | 'type' | 'rect' | 'ellipse';
export type PanelId = 'project' | 'source' | 'program' | 'timeline' | 'tools' | 'effects' | 'effectControls' | 'properties' | 'history' | 'info' | 'markers' | 'meters' | 'mixer' | 'essentialSound' | 'text' | 'graphics' | 'assistant' | 'scopes' | 'colorGrid' | 'media' | 'pacing' | 'style' | 'review';
export type Dialog = null | 'music' | 'reframe' | 'auto-edit' | 'new-project' | 'open-project' | 'new-sequence' | 'sequence-settings' | 'speed' | 'shortcuts' | 'about' | 'marker' | 'gain' | 'fit-clip' | 'new-item' | 'add-tracks' | 'new-bin' | 'settings' | 'notices' | 'first-run' | 'film' | 'licence';
export interface HistoryEntry { rev: number; note: string; by: 'user' | 'ai'; at: number }
export interface Clipboard { clips: { trackIndex: number; kind: 'video' | 'audio'; clip: Clip }[]; t0: number }
export interface FitClip { srcIn: number; srcOut: number; seqIn: number; seqOut: number; itemId: string; mode: 'insert' | 'overwrite' }

const API = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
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
	projects: ProjectInfo[];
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
	uploads: { id: number; name: string; pct: number; error?: string }[];
	trimMode: boolean;
	/** A quick effect waiting for a box / point / arrow on the Program Monitor. */
	quickPick: QuickPick | null;
	// actions
	set: (p: Partial<State>) => void;
	init: () => Promise<void>;
	open: (dir: string) => Promise<void>;
	run: (ops: SeqOp[], note?: string, author?: 'user' | 'ai', expectedRev?: number) => Promise<SeqNote[]>;
	preview: (ops: SeqOp[] | null) => void;
	undo: () => Promise<void>;
	redo: () => Promise<void>;
	importFiles: (files: File[], binId?: string | null) => Promise<string[]>;
	relinkItem: (itemId: string, file: File) => Promise<boolean>;
	seek: (t: number) => void;
	playPause: (want?: boolean) => void;
	seekSource: (t: number) => void;
	playPauseSource: (want?: boolean) => void;
	openSource: (itemId: string) => void;
	select: (ids: string[], additive?: boolean, alone?: boolean) => void;
}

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
	projects: [], system: null, licence: null, dir: null, assetBase: '', project: null, ghost: null, review: null, rev: 0, canUndo: false, canRedo: false, words: [], history: [], historyAll: [], historyIndex: -1, status: '', log: '',
	time: 0, playing: false, rate: 1,
	selection: [], selectedTransition: null, itemSelection: [], selectedMarker: null, edits: [],
	sourceItem: null, sourceTime: 0, sourcePlaying: false, sourceRate: 1, sourceRecent: [],
	tool: 'select', snap: pref('snap', true), linkedSelection: pref('linked', true), zoom: 40, scrollX: 0,
	targets: [], patchV: 'V1', patchA: 'A1', patchOffV: false, patchOffA: false,
	focus: 'timeline', clipboard: null, dialog: null, fitClip: null, exportOpen: false, exporting: null,
	mode: 'edit', workspace: pref('workspace', 'Editing'), safeMargins: false, playbackRes: pref<1 | 0.5 | 0.25>('playRes', 1), offlineItems: [], uploads: [], trimMode: false, quickPick: null,

	set: (p) => set(p),
	seek: () => {}, playPause: () => {}, seekSource: () => {}, playPauseSource: () => {},

	init: async () => {
		set({ projects: await api.projects() });
		void get2<SystemHardware>('/api/v2/system').then((system) => set((s) => ({
			system,
			...(!s.status && system.diskWarnings?.length ? { status: `Warning: ${system.diskWarnings[0]}` } : {}),
		}))).catch(() => undefined);
		void get2<{ needsFirstRun?: boolean }>('/api/v2/settings').then((res) => {
			if (res.needsFirstRun && !get().dialog) set({ dialog: 'first-run' });
		}).catch(() => undefined);
		void refreshLicence();
		subscribe((e) => {
			if (e.type === 'licence') void refreshLicence();
			if (e.type === 'log') set((s) => ({ log: (s.log + e.text).slice(-6000) }));
			if (e.type === 'export') {
				if (e.state === 'start') set({ exporting: { done: 0, total: 1, startedAt: Date.now() } });
				if (e.state === 'progress') set((s) => ({ exporting: { ...(s.exporting ?? { startedAt: Date.now() }), done: e.done, total: e.total } }));
				if (e.state === 'notice') set((s) => ({ exporting: s.exporting ? { ...s.exporting, notice: (e as unknown as { notice?: string }).notice } : s.exporting }));
				if (e.state === 'cancelled') set((s) => ({ exporting: { ...(s.exporting ?? { done: 0, total: 1 }), cancelled: true, failed: undefined }, status: 'Export cancelled' }));
				if (e.state === 'done') set((s) => ({ exporting: { ...(s.exporting ?? { done: 1, total: 1 }), done: 1, total: 1, output: e.output }, status: `Exported ${e.output}` }));
				if (e.state === 'failed') set((s) => ({ exporting: { ...(s.exporting ?? { done: 0, total: 1 }), failed: 'Export failed (see the log)' } }));
			}
			if (e.type === 'doc2' && e.dir === get().dir && e.rev > get().rev) {
				const p = e.project as Project;
				// Our own edits arrive here too, sometimes before their HTTP reply: those (and undo/redo) only refresh the
				// project; a change from someone else (the AI, a script) also goes into the history list.
				const external = inflight === 0 && e.note !== 'undo' && e.note !== 'redo';
				set((s) => ({ project: p, rev: e.rev, canUndo: true, history: external ? [...s.history, { rev: e.rev, note: e.note, by: e.by, at: Date.now() }].slice(-200) : s.history, ...(external ? pushAll(s, { rev: e.rev, note: e.note, by: e.by, at: Date.now() }) : {}), status: external && e.by === 'ai' ? `AI: ${e.note}` : s.status, selection: s.selection.filter((id) => allTracks(activeSequence(p)).some((t) => t.clips.some((c) => c.id === id))) }));
				if (external && get().review) set({ review: null, status: 'The timeline was changed from outside, so the review was closed.' });
			}
		});
		const q = new URLSearchParams(location.search).get('project');
		if (q) await get().open(q);
	},

	open: async (dir) => {
		const o = await API<{ dir: string; project: Project; rev: number; assetBase: string; words: Word[]; canUndo: number; canRedo: number; offlineItems?: string[] }>('/api/v2/open', { dir });
		const s = activeSequence(o.project);
		const off = o.offlineItems ?? [];
		set({ dir: o.dir, project: o.project, rev: o.rev, assetBase: o.assetBase, words: o.words, offlineItems: off, canUndo: o.canUndo > 0, canRedo: o.canRedo > 0, review: null, selection: [], itemSelection: [], time: 0, history: [], historyAll: [], historyIndex: -1, ghost: null, status: off.length ? `Opened ${o.project.name} (${off.length} offline media item${off.length > 1 ? 's' : ''})` : `Opened ${o.project.name}`, targets: [...s.videoTracks.slice(0, 1), ...s.audioTracks.slice(0, 1)].map((t) => t.id), sourceItem: null, sourceRecent: [] });
		const url = new URL(location.href);
		url.searchParams.set('project', dir);
		history.replaceState(null, '', url);
		// files sitting in media/ that the project doesn't know yet (pipeline footage, earlier uploads) become items
		void API<{ added: number; project: Project; rev: number }>('/api/v2/import', { dir: o.dir }).then((r) => { if (r.added) set({ project: r.project, rev: r.rev }); }).catch(() => undefined);
	},

	run: async (ops, note, author = 'user', expectedRev) => {
		const { dir } = get();
		if (!dir || !ops.length || reviewing()) return [];
		try {
			const r = await track(API<{ project: Project; notes: SeqNote[]; rev: number; canUndo: number; canRedo: number; applied: number; offlineItems?: string[] }>('/api/v2/ops', { dir, ops, note, author, expectedRev }));
			const bad = r.notes.filter((n) => !n.ok);
			const good = r.notes.filter((n) => n.ok);
			set((s) => ({
				project: r.project, ghost: null, rev: r.rev, canUndo: r.canUndo > 0, canRedo: r.canRedo > 0,
				...(r.offlineItems ? { offlineItems: r.offlineItems } : {}),
				status: bad.length ? `Couldn't: ${bad[0].message}` : good.map((n) => n.message).join(' · ') || s.status,
				history: r.applied ? [...s.history, { rev: r.rev, note: note ?? good.map((n) => n.message).join('; '), by: author, at: Date.now() }].slice(-200) : s.history,
				...(r.applied ? pushAll(s, { rev: r.rev, note: note ?? good.map((n) => n.message).join('; '), by: author, at: Date.now() }) : {}),
			}));
			return r.notes;
		} catch (e) {
			set({ ghost: null, status: `Error: ${e instanceof Error ? e.message : e}` });
			return [];
		}
	},

	preview: (ops) => {
		const { project } = get();
		if (!project || !ops || get().review) { set({ ghost: null }); return; }
		const r = applySeqOps(project, ops);
		set({ ghost: r.notes.every((n) => n.ok) ? r.project : r.notes.some((n) => n.ok) ? r.project : null });
	},

	undo: async () => {
		const { dir } = get();
		if (!dir || reviewing()) return;
		const r = await track(API<{ ok: boolean; rev: number; project: Project; canUndo: number; canRedo: number; offlineItems?: string[] }>('/api/v2/undo', { dir }));
		set((s) => ({ project: r.project, rev: r.rev, canUndo: r.canUndo > 0, canRedo: r.canRedo > 0, ...(r.offlineItems ? { offlineItems: r.offlineItems } : {}), status: r.ok ? `Undo ${s.history[s.history.length - 1]?.note ?? ''}`.trim() : 'Nothing to undo', history: r.ok ? s.history.slice(0, -1) : s.history, historyIndex: r.ok ? Math.max(-1, s.historyIndex - 1) : s.historyIndex }));
	},
	redo: async () => {
		const { dir } = get();
		if (!dir || reviewing()) return;
		const r = await track(API<{ ok: boolean; rev: number; project: Project; canUndo: number; canRedo: number; offlineItems?: string[] }>('/api/v2/redo', { dir }));
		set((s) => ({ project: r.project, rev: r.rev, canUndo: r.canUndo > 0, canRedo: r.canRedo > 0, ...(r.offlineItems ? { offlineItems: r.offlineItems } : {}), status: r.ok ? 'Redo' : 'Nothing to redo', historyIndex: r.ok ? Math.min(s.historyAll.length - 1, s.historyIndex + 1) : s.historyIndex }));
	},

	importFiles: async (files, binId = null) => {
		const { dir } = get();
		if (!dir || !files.length || reviewing()) return [];
		const done: MediaItem[] = [];
		for (const f of files) {
			const id = Date.now() + Math.random();
			set((s) => ({ uploads: [...s.uploads, { id, name: f.name, pct: 0 }] }));
			try {
				done.push(await api.uploadMedia(dir, f, (pct) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, pct } : u)) }))));
				set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
			} catch (e) {
				set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, error: e instanceof Error ? e.message : String(e) } : u)) }));
			}
		}
		if (!done.length) return [];
		const r = await track(API<{ added: number; project: Project; rev: number; ids: string[] }>('/api/v2/import', { dir, paths: done.map((d) => d.path), binId }));
		set((s) => ({ project: r.project, rev: r.rev, status: `Imported ${r.added} file${r.added === 1 ? '' : 's'}`, history: [...s.history, { rev: r.rev, note: `import ${r.added} files`, by: 'user', at: Date.now() }], ...pushAll(s, { rev: r.rev, note: `import ${r.added} files`, by: 'user', at: Date.now() }) }));
		return r.ids;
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

	openSource: (itemId) => set((s) => ({ sourceItem: itemId, sourceTime: s.project?.items.find((i) => i.id === itemId)?.inPoint ?? 0, sourceRecent: [itemId, ...s.sourceRecent.filter((x) => x !== itemId)].slice(0, 12), focus: 'source' })),

	select: (ids, additive, alone) =>
		set((s) => {
			const p = s.review?.shown.project ?? s.project, seq = p ? activeSequence(p) : null;
			let all = ids;
			if (seq && !alone && s.linkedSelection) all = expandLinked(seq, ids);
			const next = additive ? (all.every((i) => s.selection.includes(i)) ? s.selection.filter((i) => !all.includes(i)) : [...new Set([...s.selection, ...all])]) : all;
			return { selection: next, selectedTransition: null, edits: [], selectedMarker: null };
		}),
}));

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
export const LABELS: Record<string, string> = {
	violet: '#a48ad6', iris: '#7d8fe0', caribbean: '#2fc0a4', lavender: '#c79be2', cerulean: '#2fa2e6', forest: '#4f9e44', rose: '#e47d9c', mango: '#eaa43e',
	purple: '#a24fd8', blue: '#4766e6', teal: '#2b9e9e', magenta: '#e24db6', tan: '#c8a67c', green: '#5cc241', brown: '#9c6d3e', yellow: '#e4d33d',
};
export const clipColor = (c: Clip, p: Project | null, kind: 'video' | 'audio'): string => {
	if (c.label) return LABELS[c.label];
	if (kind === 'audio') return LABELS.forest;
	if (c.component || c.graphic) return LABELS.rose;
	const it = itemById(p, c.itemId);
	if (!it) return LABELS.iris;
	if (it.label) return LABELS[it.label];
	if (it.kind === 'adjustment') return LABELS.violet;
	if (it.kind === 'image') return LABELS.lavender;
	if (it.kind === 'sequence') return LABELS.forest;
	if (it.kind === 'color' || it.kind === 'black') return LABELS.tan;
	return LABELS.iris;
};
