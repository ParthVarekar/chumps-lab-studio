/**
 * The Timeline. Video tracks stack upward from the middle (V1 lowest), audio tracks downward.
 *
 * Two things keep it light. What moves all the time (scrolling, the playhead, the ruler, the timecode) is moved directly
 * and draws no clip again; clips stand at their own place in one long strip that is shifted as a whole. And while
 * something is dragged, the change is worked out by the same ops that are saved on release, always from the saved
 * sequence and never from the one on screen, so snapping and the final place are what you see.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import { EFFECT_BY_TYPE, TRANSITION_BY_TYPE } from '@cls/engine/src/seq/defs';
import { transitionHandleStatus } from '@cls/engine/src/seq/render';
import { allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { seqDuration, type SeqOp } from '../../../shared/seqops';
import * as A from '../actions';
import { Icon } from '../icons';
import { clipColor, clipName, LABELS, LABEL_NAMES, MARKER_COLORS } from '../kinds';
import { findClip, itemById, parseTc, savePref, seqNow, tc, useEd, useProject, useSeq, type Tool } from '../store';
import { ask, openMenu, type MenuItem } from '../ui';
import { spriteOf, usePeaks, useStrip } from './media';
import { dropQuick } from './Library';

const HEADER_W = 148, RULER_H = 28, DEF_H = 46, EDGE = 7, SNAP_PX = 8, TOP = 16;
const hOf = (t: Track) => t.height || DEF_H;

interface Row { track: Track; y: number; h: number; kind: 'video' | 'audio' }
interface Layout { rows: Row[]; divider: number; total: number }
function layoutRows(seq: Sequence): Layout {
	const rows: Row[] = [];
	let y = 0;
	for (const t of [...seq.videoTracks].reverse()) { rows.push({ track: t, y, h: hOf(t), kind: 'video' }); y += hOf(t); }
	const divider = y;
	y += 6;
	for (const t of seq.audioTracks) { rows.push({ track: t, y, h: hOf(t), kind: 'audio' }); y += hOf(t); }
	return { rows, divider, total: y + 40 };
}

type DisplayPrefs = { thumbs: boolean; waves: boolean; keyframes: boolean; names: boolean; fx: boolean };
const SHOWN: DisplayPrefs = { thumbs: true, waves: true, keyframes: true, names: true, fx: true };
const loadPrefs = (): DisplayPrefs => { try { return { ...SHOWN, ...(JSON.parse(localStorage.getItem('cls.tlprefs') ?? '{}') as object) }; } catch { return SHOWN; } };

// ------------------------------------------------------------------ what is being dragged; times are where the pointer went down
type Drag =
	| { kind: 'move'; ids: string[]; t0: number; y0: number; x: number; y: number; row0: number; copy: boolean; moved: boolean; clickId: string; additive: boolean; alone: boolean }
	| { kind: 'trim'; id: string; edge: 'in' | 'out'; t0: number; mode: 'trim' | 'ripple' | 'roll' | 'rate'; alone: boolean }
	| { kind: 'slip' | 'slide'; id: string; t0: number }
	| { kind: 'marquee'; t0: number; y0: number; t1: number; y1: number; additive: boolean }
	| { kind: 'hand'; x0: number; y0: number; s0: number; v0: number }
	| { kind: 'scrub' }
	| { kind: 'marker'; id: string; t0: number; at0: number }
	| { kind: 'kf'; id: string; effect: string; param: string; t: number; y0: number; v0: number; min: number; max: number; h: number; animated: boolean }
	| { kind: 'trans'; clipId: string; side: 'in' | 'out'; type: string; mode: 'l' | 'r' | 'move'; t0: number; dur0: number; align0: 'center' | 'start' | 'end'; hasPrev: boolean; maxDur: number }
	| { kind: 'theight'; id: string; y0: number; h0: number };
type Pointer = { clientX: number; clientY: number; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };
interface At { /** in the view */ x: number; /** 0 is the top of the first track */ y: number; /** seconds; below 0 left of the start */ t: number }

/** How far the timeline may be scrolled: the end of the edit can come to the left third of the view. */
const scrollTo = (x: number, width: number) => { const s = useEd.getState(), seq = seqNow(), most = Math.max(0, (seq ? seqDuration(seq) : 0) * s.zoom - width * 0.34), next = Math.min(Math.max(0, x), Math.max(most, 0)); if (next !== s.scrollX) useEd.setState({ scrollX: next }); };
const zoomAt = (factor: number, x: number, width: number) => { const s = useEd.getState(), t = (x + s.scrollX) / s.zoom, zoom = A.clampZoom(s.zoom * factor); useEd.setState({ zoom }); scrollTo(t * zoom - x, width); };

export const TimelinePanel: React.FC = () => {
	const project = useProject(), seq = useSeq(), zoom = useEd((s) => s.zoom), selection = useEd((s) => s.selection), edits = useEd((s) => s.edits), marks = useEd((s) => s.review?.marks), dir = useEd((s) => s.dir);
	const [prefs, setPrefs] = useState<DisplayPrefs>(loadPrefs), [marquee, setMarquee] = useState<{ t0: number; y0: number; t1: number; y1: number } | null>(null), [width, setWidth] = useState(800);
	const lanes = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null), rulerStrip = useRef<HTMLDivElement>(null), snapLine = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag | null>(null), last = useRef<Pointer | null>(null), scrolling = useRef(0), measured = useRef<{ e: unknown; scrollX: number; zoom: number; top: number; at: At } | null>(null);
	const layout = useMemo(() => (seq ? layoutRows(seq) : null), [seq]), chosen = useMemo(() => new Set(selection), [selection]), items = useMemo(() => new Map((project?.items ?? []).map((i) => [i.id, i])), [project?.items]);
	// What is drawn reaches half a view beyond both sides; only when the view leaves that, clips are drawn again.
	const chunk = Math.max(400, Math.round(width / 2)), at = useEd((s) => Math.floor(s.scrollX / chunk)), from = (at - 1) * chunk, to = (at + 2) * chunk + width;
	const there = !!seq;
	useEffect(() => { const el = lanes.current; if (!el) return; const ro = new ResizeObserver(() => setWidth(el.clientWidth || 800)); ro.observe(el); return () => ro.disconnect(); }, [there]);
	useEffect(() => { savePref('tlprefs', prefs); }, [prefs]);
	// V1 and A1 are in the middle when a sequence opens; later the view stays where it was left.
	const centred = useRef<string | null>(null);
	useEffect(() => { const el = scroller.current; if (!el || !layout || !seq || centred.current === seq.id) return; centred.current = seq.id; el.scrollTop = Math.max(0, layout.divider + RULER_H - el.clientHeight / 2); }, [layout, seq?.id]);

	// Scrolling shifts the strip and keeps the names of clips that begin before the view inside it.
	useLayoutEffect(() => {
		const place = () => {
			const el = strip.current, x = useEd.getState().scrollX;
			if (!el) return;
			const shift = `translate3d(${-x}px,0,0)`;
			el.style.transform = shift;
			if (rulerStrip.current) rulerStrip.current.style.transform = shift;
			for (const label of el.getElementsByClassName('clip-label') as HTMLCollectionOf<HTMLElement>) {
				const own = label.firstElementChild as HTMLElement | null, x0 = Number(label.dataset.x), over = x - x0, w = Number(label.dataset.w);
				if (own) own.style.transform = over > 0 && over < w - 30 ? `translateX(${over}px)` : '';
			}
		};
		place();
		return useEd.subscribe((s, p) => { if (s.scrollX !== p.scrollX) place(); });
	});
	// The wheel: up and down over the tracks, sideways with Shift (or when all tracks fit), Ctrl or Alt zooms at the pointer.
	useEffect(() => {
		const el = scroller.current;
		if (!el) return;
		const wheel = (e: WheelEvent) => {
			const w = lanes.current?.clientWidth ?? 800, unit = e.deltaMode === 1 ? 32 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
			if (e.ctrlKey || e.altKey || e.metaKey) { e.preventDefault(); const x = e.clientX - lanes.current!.getBoundingClientRect().left; zoomAt(Math.exp(-dy * (Math.abs(dy) < 40 ? 0.012 : 0.0021)), Math.max(0, x), w); return; }
			const side = e.shiftKey ? dy || dx : Math.abs(dx) > Math.abs(dy) ? dx : el.scrollHeight <= el.clientHeight + 2 ? dy : 0;
			if (!side) return;
			e.preventDefault();
			scrollTo(useEd.getState().scrollX + side, w);
		};
		el.addEventListener('wheel', wheel, { passive: false });
		return () => el.removeEventListener('wheel', wheel);
	}, [there]);

	const latest = useRef<{ onKf: (c: Clip, h: number, b: Band, t: number, v: number, e: React.PointerEvent) => void }>(null!);
	const onKf = useCallback((c: Clip, h: number, b: Band, t: number, v: number, e: React.PointerEvent) => latest.current.onKf(c, h, b, t, v, e), []);
	const cancel = useRef(() => {});
	useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag.current) { e.preventDefault(); e.stopPropagation(); cancel.current(); } }; window.addEventListener('keydown', esc, true); return () => { window.removeEventListener('keydown', esc, true); cancelAnimationFrame(scrolling.current); }; }, []);

	if (!project || !seq || !layout) return <div className="panel-empty">Open a project to see its sequence.</div>;
	const fps = seq.fps, dur = seqDuration(seq), S = useEd.getState, set = useEd.setState;
	const frame = (t: number) => Math.round(t * fps) / fps;
	/** Where the pointer is. Asked several times for the same move, measured once: measuring makes the browser lay out the page. */
	const here = (e: { clientX: number; clientY: number }): At => { const s = S(), m = measured.current, top = scroller.current?.scrollTop ?? 0; if (m && m.e === e && m.scrollX === s.scrollX && m.zoom === s.zoom && m.top === top) return m.at; const r = lanes.current!.getBoundingClientRect(), x = e.clientX - r.left, at = { x, y: e.clientY - r.top - RULER_H, t: (x + s.scrollX) / s.zoom }; measured.current = { e, scrollX: s.scrollX, zoom: s.zoom, top, at }; return at; };
	const onRuler = (e: { clientY: number }) => !!scroller.current && e.clientY - scroller.current.getBoundingClientRect().top < RULER_H;
	const rowAt = (y: number) => layout.rows.findIndex((r) => y >= r.y && y < r.y + r.h);

	// ---------------------------------------------------------------- snapping, and what the pointer says
	const showSnap = (t: number | null) => { const el = snapLine.current; if (el) { el.style.display = t === null ? 'none' : ''; if (t !== null) el.style.left = `${t * S().zoom}px`; } };
	/** What is close enough to hold on to, or null. */
	const holdAt = (t: number, without: ReadonlySet<string>): number | null => {
		const s = S(), base = seqNow();
		if (!s.snap || !base) return null;
		let best: number | null = null, gap = SNAP_PX / s.zoom;
		const look = (p: number) => { const d = Math.abs(p - t); if (d < gap) { gap = d; best = p; } };
		look(0); look(s.time);
		if (base.inPoint !== null) look(base.inPoint);
		if (base.outPoint !== null) look(base.outPoint);
		for (const m of base.markers) look(m.at);
		for (const tr of allTracks(base)) for (const c of tr.clips) if (!without.has(c.id)) { look(c.start); look(c.start + c.duration); }
		return best;
	};
	const snapTo = (t: number, without: ReadonlySet<string>, show = true): number => { const best = holdAt(t, without); if (show) showSnap(best); return best ?? frame(t); };
	const sayAt = (text: string | null, p?: At) => { const el = tip.current; if (!el) return; el.style.display = text === null ? 'none' : ''; if (text !== null && p) { el.textContent = text; el.style.left = `${(Math.max(0, Math.min(width - 90, p.x + 14)) + S().scrollX)}px`; el.style.top = `${p.y - 26}px`; } };
	const signed = (d: number) => `${d < 0 ? '−' : '+'}${tc(Math.abs(d), fps).replace(/^00:/, '')}`;

	/** The clip under the pointer. On a cut, the side of it the pointer is on decides whose edge it is. */
	const clipAt = (p: At): { row: Row; clip: Clip; zone: 'in' | 'out' | 'body' } | null => {
		const row = layout.rows[rowAt(p.y)], z = S().zoom;
		if (!row) return null;
		let clip = row.track.clips.find((k) => p.t >= k.start && p.t < k.start + k.duration), near = EDGE / z;
		if (!clip) for (const k of row.track.clips) { const d = p.t < k.start ? k.start - p.t : p.t - k.start - k.duration; if (d < near) { near = d; clip = k; } }
		if (!clip) return null;
		const edge = Math.min(EDGE, (clip.duration * z) / 4) / z;
		return { row, clip, zone: p.t - clip.start <= edge ? 'in' : clip.start + clip.duration - p.t <= edge ? 'out' : 'body' };
	};

	// ---------------------------------------------------------------- pointer
	const onDown = (e: React.PointerEvent) => {
		if (e.button === 1) { e.preventDefault(); lanes.current!.setPointerCapture(e.pointerId); drag.current = { kind: 'hand', x0: e.clientX, y0: e.clientY, s0: S().scrollX, v0: scroller.current!.scrollTop }; return; }
		if (e.button !== 0) return;
		const p = here(e), s = S(), T: Tool = s.tool;
		lanes.current!.setPointerCapture(e.pointerId);
		last.current = e;
		if (onRuler(e)) { drag.current = { kind: 'scrub' }; s.seek(frame(Math.max(0, p.t))); return; }
		if (T === 'hand') { drag.current = { kind: 'hand', x0: e.clientX, y0: e.clientY, s0: s.scrollX, v0: scroller.current!.scrollTop }; lanes.current!.style.cursor = 'grabbing'; return; }
		if (T === 'zoom') { zoomAt(e.altKey ? 1 / 1.6 : 1.6, p.x, width); return; }
		const hit = clipAt(p);
		if (!hit) {
			if (T === 'track-fwd' || T === 'track-back') { const ri = rowAt(p.y); A.trackSelectFrom(e.shiftKey || ri < 0 ? null : layout.rows[ri].track.id, p.t, T === 'track-back'); return; }
			drag.current = { kind: 'marquee', t0: p.t, y0: p.y, t1: p.t, y1: p.y, additive: e.shiftKey };
			if (!e.shiftKey) set({ selection: [], edits: [], selectedTransition: null, selectedMarker: null });
			return;
		}
		const { clip: c, zone, row } = hit;
		if (row.track.locked) { set({ status: `${row.track.name} is locked` }); return; }
		if (T === 'razor') { const t = snapTo(p.t, new Set(), false); showSnap(null); void s.run([e.shiftKey ? { op: 'razor', at: t } : { op: 'razor', at: t, ids: [c.id], alone: e.altKey || !s.linkedSelection }], 'Razor'); return; }
		if (T === 'track-fwd' || T === 'track-back') {
			A.trackSelectFrom(e.shiftKey ? null : row.track.id, T === 'track-fwd' ? c.start : c.start + c.duration, T === 'track-back');
			drag.current = { kind: 'move', ids: S().selection, t0: p.t, y0: p.y, x: e.clientX, y: e.clientY, row0: rowAt(p.y), copy: false, moved: false, clickId: c.id, additive: false, alone: true };
			return;
		}
		if (T === 'pen') { penAt(c, row, p); return; }
		if (T === 'slip' || T === 'slide') { if (!s.selection.includes(c.id)) s.select([c.id], false, e.altKey); drag.current = { kind: T, id: c.id, t0: p.t }; return; }
		if (zone !== 'body') {
			let mode: 'trim' | 'ripple' | 'roll' | 'rate' = T === 'ripple' ? 'ripple' : T === 'roll' ? 'roll' : T === 'rate' ? 'rate' : e.ctrlKey ? 'ripple' : 'trim', id = c.id, edge = zone;
			if (mode === 'roll' && zone === 'in') { const prev = row.track.clips.find((k) => Math.abs(k.start + k.duration - c.start) < 1e-3); if (prev) { id = prev.id; edge = 'out'; } else mode = 'trim'; }
			if (mode === 'roll' && edge === 'out' && !row.track.clips.some((k) => Math.abs(k.start - (c.start + c.duration)) < 1e-3)) mode = 'trim';
			set({ edits: [{ clipId: id, edge }], selection: [], selectedTransition: null });
			drag.current = { kind: 'trim', id, edge, t0: p.t, mode, alone: e.altKey || !s.linkedSelection };
			return;
		}
		const already = s.selection.includes(c.id);
		if (!already || e.shiftKey) s.select([c.id], e.shiftKey, e.altKey);
		const now = S().selection;
		drag.current = { kind: 'move', ids: now.includes(c.id) ? now : [c.id], t0: p.t, y0: p.y, x: e.clientX, y: e.clientY, row0: rowAt(p.y), copy: e.altKey && already, moved: false, clickId: c.id, additive: e.shiftKey, alone: e.altKey };
	};

	/** What a drag means at this place: the ops, always from the saved sequence, and null when nothing would change. */
	const opsFor = (d: Drag, e: Pointer): { ops: SeqOp[]; note: string; say?: string } | null => {
		const p = here(e), base = seqNow();
		if (!base) return null;
		if (d.kind === 'move') {
			const moving = d.ids.map((id) => findClip(base, id)).filter((m) => !!m);
			if (!moving.length) return null;
			const a = Math.min(...moving.map((m) => m.clip.start)), b = Math.max(...moving.map((m) => m.clip.start + m.clip.duration)), raw = Math.max(-a, p.t - d.t0), without = new Set(d.ids);
			// Either end may snap; the one that is closer to something wins.
			const head = holdAt(a + raw, without), tail = holdAt(b + raw, without), byTail = tail !== null && Math.abs(Math.round(tail * fps) - tail * fps) < 0.02 && (head === null || Math.abs(tail - b - raw) < Math.abs(head - a - raw)), delta = Math.max(-a, byTail ? tail - b : head !== null ? head - a : frame(a + raw) - a);
			showSnap(byTail ? tail : head);
			const ri = rowAt(p.y), trackDelta = ri >= 0 && d.row0 >= 0 && layout.rows[ri].kind === layout.rows[d.row0].kind ? d.row0 - ri : 0;
			if (d.copy) {
				const clips = moving.map(({ track, clip }) => { const list = track.kind === 'video' ? base.videoTracks : base.audioTracks, i = Math.min(list.length - 1, Math.max(0, list.indexOf(track) + (track.kind === 'video' ? trackDelta : -trackDelta))); return { track: list[i].id, clip: { ...clip, start: clip.start + delta } as unknown as Record<string, unknown> }; });
				return { ops: [{ op: 'add_clips', clips, mode: e.ctrlKey ? 'insert' : 'overwrite' }], note: 'Duplicate', say: signed(delta) };
			}
			if (Math.abs(delta) < 0.4 / fps && !trackDelta) return null;
			return { ops: [{ op: 'move', ids: d.ids, delta, trackDelta, mode: e.ctrlKey ? 'insert' : 'overwrite', alone: true }], note: e.ctrlKey ? 'Insert move' : 'Move', say: signed(delta) };
		}
		if (d.kind === 'trim') {
			const f = findClip(base, d.id);
			if (!f) return null;
			const edgeT = d.edge === 'in' ? f.clip.start : f.clip.start + f.clip.duration, delta = snapTo(edgeT + p.t - d.t0, new Set([d.id])) - edgeT;
			if (Math.abs(delta) < 0.4 / fps) return null;
			const long = Math.max(1 / fps, f.clip.duration + (d.edge === 'in' ? -delta : delta)), say = `${signed(delta)}   ${tc(long, fps).replace(/^00:/, '')}`;
			if (d.mode === 'roll') return { ops: [{ op: 'roll', id: d.id, delta, alone: d.alone }], note: 'Rolling Edit', say: signed(delta) };
			if (d.mode === 'rate') return { ops: [{ op: 'rate_stretch', id: d.id, edge: d.edge, delta, alone: d.alone }], note: 'Rate Stretch', say: `${Math.round((f.clip.speed * f.clip.duration * 100) / long)} %` };
			return { ops: [{ op: 'trim', id: d.id, edge: d.edge, delta, ripple: d.mode === 'ripple', alone: d.alone }], note: d.mode === 'ripple' ? 'Ripple Edit' : 'Trim', say };
		}
		const dt = p.t - ('t0' in d ? d.t0 : 0);
		if (d.kind === 'slip' || d.kind === 'slide') { const delta = frame(d.kind === 'slip' ? -dt : dt); return Math.abs(delta) < 0.4 / fps ? null : { ops: [{ op: d.kind, id: d.id, delta, alone: !S().linkedSelection }], note: d.kind === 'slip' ? 'Slip' : 'Slide', say: signed(frame(dt)) }; }
		if (d.kind === 'marker') { const t = Math.max(0, snapTo(d.at0 + dt, new Set())); return Math.abs(t - d.at0) < 0.4 / fps ? null : { ops: [{ op: 'set_marker', id: d.id, at: t }], note: 'Move marker', say: tc(t, fps).replace(/^00:/, '') }; }
		if (d.kind === 'kf') {
			const v = Math.round(Math.min(d.max, Math.max(d.min, d.v0 - ((p.y - d.y0) / d.h) * (d.max - d.min))) * 10) / 10;
			return Math.abs(v - d.v0) < 0.05 ? null : { ops: [d.animated ? { op: 'keyframe', id: d.id, effect: d.effect, param: d.param, action: 'add', t: d.t, value: v } : { op: 'set_param', id: d.id, effect: d.effect, param: d.param, value: v }], note: 'Keyframe', say: d.param === 'opacity' ? `${v} %` : `${v > 0 ? '+' : ''}${v} dB` };
		}
		if (d.kind === 'trans') {
			if (d.mode === 'move') {
				if (!d.hasPrev || d.side !== 'in') return null;
				const enough = Math.max(0.12, d.dur0 * 0.25), align: 'center' | 'start' | 'end' = dt < -enough ? 'end' : dt > enough ? 'start' : 'center';
				return align === d.align0 ? null : { ops: [{ op: 'set_transition', id: d.clipId, side: 'in', type: d.type, align }], note: 'Transition alignment' };
			}
			const both = d.side === 'in' && d.hasPrev && d.align0 === 'center', long = Math.max(1 / fps, Math.min(d.maxDur, frame(d.dur0 + (d.mode === 'r' ? dt : -dt) * (both ? 2 : 1))));
			return Math.abs(long - d.dur0) < 0.4 / fps ? null : { ops: [{ op: 'set_transition', id: d.clipId, side: d.side, type: d.type, duration: long }], note: 'Transition duration', say: `${long.toFixed(2)} s` };
		}
		if (d.kind === 'theight') { const h = Math.round(Math.min(220, Math.max(24, d.h0 + (e.clientY - d.y0)))); return h === d.h0 ? null : { ops: [{ op: 'set_track', id: d.id, height: h }], note: 'Track height' }; }
		return null;
	};

	const dragTo = (e: Pointer) => {
		const d = drag.current, s = S();
		if (!d) return;
		if (d.kind === 'scrub') { s.seek(frame(Math.max(0, here(e).t))); return; }
		if (d.kind === 'hand') { scrollTo(d.s0 - (e.clientX - d.x0), width); scroller.current!.scrollTop = d.v0 - (e.clientY - d.y0); return; }
		if (d.kind === 'marquee') { const p = here(e); d.t1 = p.t; d.y1 = p.y; setMarquee({ t0: d.t0, y0: d.y0, t1: d.t1, y1: d.y1 }); return; }
		if (d.kind === 'move' && !d.moved) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; d.moved = true; }
		showSnap(null);
		const r = opsFor(d, e);
		s.preview(r?.ops ?? null);
		sayAt(r?.say ?? null, here(e));
	};
	/** Held near an edge, the timeline goes on moving, faster the closer the pointer is to it. */
	const keepScrolling = () => {
		cancelAnimationFrame(scrolling.current);
		const step = () => {
			const d = drag.current, e = last.current, el = scroller.current;
			if (!d || !e || !el || d.kind === 'hand' || d.kind === 'kf' || d.kind === 'theight') return;
			const r = lanes.current!.getBoundingClientRect(), v = el.getBoundingClientRect(), zone = 36, x = e.clientX - r.left, y = e.clientY - v.top, by = x > r.width - zone ? Math.min(30, (x - r.width + zone) / 2.2) : x < zone ? -Math.min(30, (zone - x) / 2.2) : 0, vy = d.kind === 'scrub' ? 0 : y > v.height - 18 ? 6 : y < RULER_H + 12 ? -6 : 0;
			if (!by && !vy) return;
			if (by) { const s = S(), next = Math.max(0, s.scrollX + by); if (next !== s.scrollX) set({ scrollX: next }); }
			if (vy) el.scrollTop += vy;
			dragTo(e);
			scrolling.current = requestAnimationFrame(step);
		};
		scrolling.current = requestAnimationFrame(step);
	};
	const onMove = (e: React.PointerEvent) => {
		if (!drag.current) { hover(e); return; }
		// The button was let go somewhere we did not hear of (another window, a system menu): that is no drop.
		if (e.buttons === 0) { cancel.current(); return; }
		last.current = { clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey };
		dragTo(last.current);
		keepScrolling();
	};
	const over = () => { drag.current = null; cancelAnimationFrame(scrolling.current); setMarquee(null); showSnap(null); sayAt(null); };
	cancel.current = () => { const d = drag.current; over(); if (d) { S().preview(null); if (d.kind !== 'scrub' && d.kind !== 'hand') set({ status: 'Cancelled' }); } };
	const onUp = (e: React.PointerEvent) => {
		const d = drag.current, s = S();
		if (!d) return;
		if (d.kind === 'marquee') {
			over();
			const p = here(e), t0 = Math.min(d.t0, p.t), t1 = Math.max(d.t0, p.t), y0 = Math.min(d.y0, p.y), y1 = Math.max(d.y0, p.y);
			if ((t1 - t0) * s.zoom < 3 && y1 - y0 < 3) return;
			s.select(layout.rows.filter((r) => !r.track.locked && r.y + r.h > y0 && r.y < y1).flatMap((r) => r.track.clips.filter((c) => c.start < t1 && c.start + c.duration > t0).map((c) => c.id)), d.additive, true);
			return;
		}
		const r = d.kind === 'scrub' || d.kind === 'hand' || (d.kind === 'move' && !d.moved) ? null : opsFor(d, e);
		over();
		if (d.kind === 'move' && !d.moved && !d.additive) s.select([d.clickId], false, d.alone);
		if (!r) { s.preview(null); return; }
		void s.run(r.ops, r.note).then((notes) => { const ids = notes.find((n) => n.ok && n.ids && (n.op as { op: string }).op === 'add_clips')?.ids; if (ids) set({ selection: ids }); });
	};
	const hover = (e: React.PointerEvent) => {
		const T = S().tool, hit = onRuler(e) ? null : clipAt(here(e)), locked = hit?.row.track.locked;
		const c = onRuler(e) ? 'default' : T === 'razor' ? 'crosshair' : T === 'hand' ? 'grab' : T === 'zoom' ? (e.altKey ? 'zoom-out' : 'zoom-in') : T === 'pen' ? 'copy' : !hit || locked ? 'default' : T === 'slip' || T === 'slide' ? 'ew-resize' : hit.zone === 'body' ? 'default' : T === 'roll' ? 'col-resize' : T === 'rate' ? 'ew-resize' : e.ctrlKey || T === 'ripple' ? 'w-resize' : 'e-resize';
		if (lanes.current!.style.cursor !== c) lanes.current!.style.cursor = c;
	};
	latest.current = { onKf: (c, h, b, t, v, e) => { e.stopPropagation(); lanes.current!.setPointerCapture(e.pointerId); drag.current = { kind: 'kf', id: c.id, effect: b.effect, param: b.param, t, y0: here(e).y, v0: v, min: b.min, max: b.max, h: Math.max(10, h - TOP - 4), animated: b.animated }; } };

	/** The pen sets a point on the line in a clip: opacity on video, level on audio. */
	const penAt = (c: Clip, row: Row, p: At) => {
		const b = bandOf(c, row.kind);
		if (!b) return;
		const share = 1 - (p.y - row.y - TOP) / Math.max(10, row.h - TOP - 4), v = Math.round((b.min + Math.min(1, Math.max(0, share)) * (b.max - b.min)) * 10) / 10;
		void S().run([{ op: 'keyframe', id: c.id, effect: b.effect, param: b.param, action: 'add', t: frame(Math.max(0, Math.min(c.duration, p.t - c.start))), value: v }], 'Add keyframe');
	};

	// ---------------------------------------------------------------- drops: media, effects, transitions, elements, files
	const TAKES = ['application/x-cls-quick', 'application/x-cls-item', 'application/x-cls-effect', 'application/x-cls-transition', 'application/x-cls-element', 'Files'];
	const onDragOver = (e: React.DragEvent) => { if (!TAKES.some((t) => e.dataTransfer.types.includes(t))) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!e.dataTransfer.types.includes('application/x-cls-effect')) snapTo(here(e).t, new Set()); };
	const placeOp = (itemId: string, t: number, row: Row | null, insert: boolean, only?: 'video' | 'audio'): SeqOp => {
		const it = itemById(S().project, itemId), v = row?.kind === 'video' ? seq.videoTracks.indexOf(row.track) : row ? Math.min(seq.videoTracks.length - 1, seq.audioTracks.indexOf(row.track)) : 0, a = row?.kind === 'audio' ? seq.audioTracks.indexOf(row.track) : row ? Math.min(seq.audioTracks.length - 1, seq.videoTracks.indexOf(row.track)) : 0;
		return { op: 'place', itemId, at: t, mode: insert ? 'insert' : 'overwrite', video: only === 'audio' ? null : seq.videoTracks[Math.max(0, v)].id, audio: only === 'video' ? null : seq.audioTracks[Math.max(0, a)].id, ...(it && (it.kind === 'video' || it.kind === 'audio') ? {} : { duration: 5 }) };
	};
	const placeAll = async (ids: string[], t: number, row: Row | null, insert: boolean, only?: 'video' | 'audio') => {
		let next = t;
		for (const id of ids) { const notes = await S().run([placeOp(id, next, row, insert, only)], insert ? 'Insert' : 'Overwrite'), made = notes[0]?.id, q = seqNow(), c = made && q ? findClip(q, made) : null; if (c) next = c.clip.start + c.clip.duration; }
	};
	const onDrop = async (e: React.DragEvent) => {
		e.preventDefault();
		const p = here(e), row = layout.rows[rowAt(p.y)] ?? null, t = Math.max(0, snapTo(p.t, new Set(), false)), s = S(), get = (k: string) => e.dataTransfer.getData(`application/x-cls-${k}`), insert = e.ctrlKey;
		showSnap(null);
		if (e.dataTransfer.files?.length) { await placeAll(await s.importFiles(Array.from(e.dataTransfer.files)), t, row, insert); return; }
		if (get('quick')) { await dropQuick(get('quick'), t, undefined, clipAt(p)?.clip.id); return; }
		if (get('item')) { const { itemId, only, ids } = JSON.parse(get('item')) as { itemId: string; only?: 'video' | 'audio'; ids?: string[] }; await placeAll(ids ?? [itemId], t, row, insert, only); return; }
		const hit = clipAt(p), fx = get('effect'), tr = get('transition');
		if (fx && hit) { void s.run([{ op: 'add_effect', ids: s.selection.includes(hit.clip.id) ? s.selection : [hit.clip.id], type: fx }], `Apply ${EFFECT_BY_TYPE[fx]?.name ?? fx}`); return; }
		if (tr && hit) {
			const c = hit.clip, next = hit.row.track.clips.find((k) => Math.abs(k.start - (c.start + c.duration)) < 1e-3);
			void s.run([p.t - c.start < c.duration / 2 ? { op: 'set_transition', id: c.id, side: 'in', type: tr, duration: 1 } : next ? { op: 'set_transition', id: next.id, side: 'in', type: tr, duration: 1 } : { op: 'set_transition', id: c.id, side: 'out', type: tr, duration: 1 }], `Apply ${TRANSITION_BY_TYPE[tr]?.name ?? tr}`);
			return;
		}
		if (get('element') && row?.kind === 'video') {
			const { spec, params, name } = JSON.parse(get('element')) as { spec: unknown; params: Record<string, unknown>; name: string };
			void s.run([{ op: 'add_clip', track: row.track.id, at: t, duration: 3, name: `Element · ${name}`, component: { component: 'Generated', props: { spec, params }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } }], `Add ${name}`);
		} else if ((fx || tr) && !hit) set({ status: `Drop it on a clip${tr ? ', near the cut' : ''}` });
	};

	const onMenu = (e: React.MouseEvent) => {
		const p = here(e), hit = clipAt(p), row = layout.rows[rowAt(p.y)], s = S();
		if (hit) { if (!s.selection.includes(hit.clip.id)) s.select([hit.clip.id]); openMenu(e, clipMenu(hit.clip, hit.row.track, project)); return; }
		if (!row || onRuler(e)) return;
		const gap = row.track.clips.some((c) => c.start > p.t);
		openMenu(e, [
			{ label: 'Close This Gap', disabled: !gap || row.track.locked, run: () => void s.run([{ op: 'close_gap', track: row.track.id, at: Math.max(0, p.t) }], 'Close gap') },
			{ label: 'Paste Here', keys: 'Ctrl+V', disabled: !s.clipboard, run: () => { s.seek(frame(Math.max(0, p.t))); void A.paste(); } },
			{ sep: true }, ...trackMenu(row.track, row.kind),
		]);
	};
	const onDouble = (e: React.MouseEvent) => {
		const hit = onRuler(e) ? null : clipAt(here(e)), it = itemById(project, hit?.clip.itemId), s = S();
		if (!hit) return;
		if (it?.kind === 'sequence' && it.sequenceId) void s.run([{ op: 'activate_sequence', id: it.sequenceId }], 'Open nested sequence');
		else if (it?.path) s.openSource(it.id);
		else s.show(hit.clip.component || hit.clip.graphic ? 'properties' : 'effectControls');
	};

	// ---------------------------------------------------------------- draw
	const view = (x: number, w: number) => (x >= from && x + w <= to ? [0, w] : [Math.max(0, from - x), Math.min(w, to - x)]) as [number, number];
	return (
		<div className="timeline">
			<TimelineTop seq={seq} prefs={prefs} setPrefs={setPrefs} width={width} />
			<div className="tl-body" ref={scroller}>
				<div className="tl-grid" style={{ height: layout.total + RULER_H }}>
					<div className="tl-headers" style={{ width: HEADER_W }}>
						<div className="tl-corner" style={{ height: RULER_H }} />
						{layout.rows.map((r) => <TrackHeader key={r.track.id} track={r.track} kind={r.kind} y={r.y} h={r.h} onResize={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { kind: 'theight', id: r.track.id, y0: e.clientY, h0: r.h }; }} onMove={onMove} onUp={onUp} />)}
						<div className="tl-divider" style={{ top: RULER_H + layout.divider }} />
					</div>
					<div className="tl-lanes" ref={lanes} data-testid="timeline-lanes" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => cancel.current()} onLostPointerCapture={() => { if (drag.current) cancel.current(); }} onDragOver={onDragOver} onDragLeave={() => showSnap(null)} onDrop={(e) => void onDrop(e)} onContextMenu={onMenu} onDoubleClick={onDouble}>
						<div className="tl-ruler" style={{ height: RULER_H }}>
							<Ruler fps={fps} zoom={zoom} width={width} />
							<div className="tl-ruler-in" ref={rulerStrip}>
								{seq.inPoint !== null || seq.outPoint !== null ? <div className="ruler-io" style={{ left: (seq.inPoint ?? 0) * zoom, width: Math.max(2, ((seq.outPoint ?? dur) - (seq.inPoint ?? 0)) * zoom) }} /> : null}
								<Markers seq={seq} zoom={zoom} onDown={(id, e) => { e.stopPropagation(); if (e.button !== 0) return; lanes.current!.setPointerCapture(e.pointerId); const m = seq.markers.find((k) => k.id === id)!; set({ selectedMarker: id, selection: [], edits: [] }); drag.current = { kind: 'marker', id, t0: here(e).t, at0: m.at }; }} />
							</div>
						</div>
						<div className="tl-rows" ref={strip} style={{ top: RULER_H, height: layout.total, width: Math.max(1, to) }}>
							{seq.inPoint !== null || seq.outPoint !== null ? <div className="tl-io" style={{ left: (seq.inPoint ?? 0) * zoom, width: Math.max(1, ((seq.outPoint ?? dur) - (seq.inPoint ?? 0)) * zoom) }} /> : null}
							{layout.rows.map((r) => (
								<div key={r.track.id} className={`tl-row ${r.kind}${r.track.locked ? ' locked' : ''}${r.track.hidden || r.track.muted ? ' dark' : ''}`} style={{ top: r.y, height: r.h }}>
									{r.track.clips.map((c) => {
										const x = c.start * zoom, w = Math.max(2, c.duration * zoom);
										if (x + w < from || x > to) return null;
										const item = c.itemId ? items.get(c.itemId) : undefined, [a, b] = view(x, w);
										return <ClipView key={c.id} clip={c} kind={r.kind} h={r.h} color={clipColor(c, project, r.kind)} item={item} zoom={zoom} a={a} b={b} fps={fps} selected={chosen.has(c.id)} edge={edits.find((x2) => x2.clipId === c.id)?.edge} mark={marks?.[c.id]} prefs={prefs} dir={dir} onKf={onKf} />;
									})}
									<TransitionBars track={r.track} items={items} zoom={zoom} from={from} to={to} onDown={(info, e) => { e.stopPropagation(); lanes.current!.setPointerCapture(e.pointerId); set({ selectedTransition: { clipId: info.clipId, side: info.side }, selection: [], edits: [], focus: 'timeline' }); drag.current = { kind: 'trans', ...info, t0: here(e).t }; }} />
								</div>
							))}
							<div className="tl-divider-lane" style={{ top: layout.divider }} />
							{marquee ? <div className="tl-marquee" style={{ left: Math.min(marquee.t0, marquee.t1) * zoom, top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.t1 - marquee.t0) * zoom, height: Math.abs(marquee.y1 - marquee.y0) }} /> : null}
							{seq.markers.map((m) => <div key={m.id} className="tl-marker-line" style={{ left: m.at * zoom, ['--mk' as string]: MARKER_COLORS[m.color] }} />)}
							<div className="tl-snapline" ref={snapLine} style={{ display: 'none' }} />
							<div className="tl-dragtip" ref={tip} style={{ display: 'none' }} />
						</div>
						{dur <= 0 ? <div className="tl-hint" style={{ top: RULER_H, height: layout.divider * 2 }}>Drop a recording here, or drag one from the Project panel.</div> : null}
						<Playhead width={width} height={layout.total + RULER_H} fps={fps} />
					</div>
				</div>
			</div>
			<ScrollBar dur={dur} width={width} />
		</div>
	);
};

// ------------------------------------------------------------------ the strip above the tracks
/** A timecode that follows the playhead without drawing anything else again; a click makes it a field. */
export const Timecode: React.FC<{ fps: number; className?: string; of?: 'time' | 'sourceTime'; onSet: (t: number) => void; title?: string }> = ({ fps, className = '', of = 'time', onSet, title }) => {
	const [edit, setEdit] = useState<string | null>(null), el = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => { if (edit !== null) return; const show = (t: number) => { const text = tc(t, fps); if (el.current && el.current.textContent !== text) el.current.textContent = text; }; show(useEd.getState()[of]); return useEd.subscribe((s, p) => { if (s[of] !== p[of]) show(s[of]); }); }, [edit, fps, of]);
	if (edit !== null) return <input className={`tc-input ${className}`} type="text" autoFocus value={edit} aria-label="Timecode" onFocus={(e) => e.target.select()} onChange={(e) => setEdit(e.target.value)} onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === 'Enter') { const now = useEd.getState()[of], t = /^[+-]\d+$/.test(edit.trim()) ? now + Number(edit) / fps : parseTc(edit, fps); if (t !== null) onSet(Math.max(0, t)); setEdit(null); } if (e.key === 'Escape') setEdit(null); e.stopPropagation(); }} />;
	return <span ref={el} className={`tc ${className}`} title={title ?? 'Click to type a time, or +10 for ten frames on'} onClick={() => setEdit(tc(useEd.getState()[of], fps))} />;
};
const TimelineTop: React.FC<{ seq: Sequence; prefs: DisplayPrefs; setPrefs: (p: DisplayPrefs) => void; width: number }> = ({ seq, prefs, setPrefs, width }) => {
	const sequences = useProject()?.sequences ?? [], snap = useEd((s) => s.snap), linked = useEd((s) => s.linkedSelection), zoom = useEd((s) => s.zoom), set = useEd.setState, S = useEd.getState;
	const toggle = (k: keyof DisplayPrefs) => setPrefs({ ...prefs, [k]: !prefs[k] }), all = (height: number, note: string) => void S().run(allTracks(seq).map((t) => ({ op: 'set_track', id: t.id, height }) as SeqOp), note);
	const LO = Math.log(0.5), HI = Math.log(600), mid = (z: number) => { const s = S(), x = s.time * s.zoom - s.scrollX, on = x > 0 && x < width; zoomAt(z / s.zoom, on ? x : width / 2, width); };
	return (
		<div className="tl-top">
			<Timecode fps={seq.fps} className="big" onSet={(t) => S().seek(t)} />
			<button type="button" className={`tbtn${snap ? ' on' : ''}`} title={`Snap to edges ${snap ? 'is on' : 'is off'} (S)`} aria-pressed={snap} onClick={() => { set({ snap: !snap }); savePref('snap', !snap); }}><Icon name="magnet" /></button>
			<button type="button" className={`tbtn${linked ? ' on' : ''}`} title={`Picture and sound ${linked ? 'are selected together' : 'are selected apart'}`} aria-pressed={linked} onClick={() => { set({ linkedSelection: !linked }); savePref('linked', !linked); }}><Icon name="link" /></button>
			<button type="button" className="tbtn act" title="Add a marker (M)" onClick={() => void A.addMarker()}><Icon name="marker" /></button>
			<button type="button" className="tbtn act" title="What the timeline shows" onClick={(e) => openMenu(e, [
				{ label: 'Pictures on Video Clips', checked: prefs.thumbs, run: () => toggle('thumbs') }, { label: 'Names on Video Clips', checked: prefs.names, run: () => toggle('names') }, { label: 'Waveforms', checked: prefs.waves, run: () => toggle('waves') }, { label: 'Volume and Opacity Lines', checked: prefs.keyframes, run: () => toggle('keyframes') }, { label: 'A Dot on Clips With Effects', checked: prefs.fx, run: () => toggle('fx') },
				{ sep: true }, { label: 'Tall Tracks', run: () => all(88, 'Tall tracks') }, { label: 'Normal Tracks', run: () => all(0, 'Normal tracks') }, { label: 'Low Tracks', run: () => all(26, 'Low tracks') },
			])}><Icon name="wrench" /></button>
			<div className="tl-tabs" role="tablist" aria-label="Sequences">{sequences.length > 1 ? sequences.map((s) => <span key={s.id} role="tab" aria-selected={s.id === seq.id} className={`tl-tab${s.id === seq.id ? ' on' : ''}`} onClick={() => s.id !== seq.id && void S().run([{ op: 'activate_sequence', id: s.id }], `Open ${s.name}`)}>{s.name}</span>) : null}</div>
			<span className="grow" />
			<div className="tl-zoom">
				<button type="button" className="tbtn act" title="Show the whole sequence (\)" onClick={() => A.zoomTimeline('fit', width)}><Icon name="fit" /></button>
				<button type="button" className="tbtn act" title="Zoom out (-)" onClick={() => A.zoomTimeline(1 / 1.5)}><Icon name="minus" size={13} /></button>
				<input type="range" min={0} max={1} step={0.002} aria-label="Zoom of the timeline" value={Math.min(1, Math.max(0, (Math.log(zoom) - LO) / (HI - LO)))} onChange={(e) => mid(Math.exp(LO + Number(e.target.value) * (HI - LO)))} />
				<button type="button" className="tbtn act" title="Zoom in (=)" onClick={() => A.zoomTimeline(1.5)}><Icon name="plus" size={13} /></button>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ track headers: quiet, until something is set or the pointer is there
function trackMenu(t: Track, kind: 'video' | 'audio'): MenuItem[] {
	const run = useEd.getState().run, seq = seqNow(), list = (kind === 'video' ? seq?.videoTracks : seq?.audioTracks) ?? [];
	return [
		{ label: `Add ${kind === 'video' ? 'a Video' : 'an Audio'} Track`, run: () => void run([{ op: 'add_track', kind }], 'Add track') },
		{ label: 'Rename the Track…', run: () => void ask('Rename the track', t.name, { ok: 'Rename' }).then((n) => { if (n && n !== t.name) void run([{ op: 'set_track', id: t.id, name: n }], 'Rename track'); }) },
		{ label: 'Delete the Track', disabled: t.clips.length > 0 || list.length < 2, run: () => void run([{ op: 'remove_track', id: t.id }], 'Delete track') },
		{ sep: true },
		{ label: 'Locked', checked: t.locked, run: () => void run([{ op: 'set_track', id: t.id, locked: !t.locked }], 'Lock track') },
		kind === 'video' ? { label: 'Hidden', checked: t.hidden, run: () => void run([{ op: 'set_track', id: t.id, hidden: !t.hidden }], 'Show or hide track') } : { label: 'Silent', checked: t.muted, run: () => void run([{ op: 'set_track', id: t.id, muted: !t.muted }], 'Mute track') },
		{ label: 'Moves Along With Inserts', checked: t.syncLock, run: () => void run([{ op: 'set_track', id: t.id, syncLock: !t.syncLock }], 'Sync lock') },
	];
}
const TrackHeader: React.FC<{ track: Track; kind: 'video' | 'audio'; y: number; h: number; onResize: (e: React.PointerEvent) => void; onMove: (e: React.PointerEvent) => void; onUp: (e: React.PointerEvent) => void }> = ({ track: t, kind, y, h, onResize, onMove, onUp }) => {
	const isV = kind === 'video', targeted = useEd((s) => s.targets.includes(t.id)), patched = useEd((s) => (isV ? s.patchV : s.patchA) === t.id), off = useEd((s) => (isV ? s.patchOffV : s.patchOffA)), source = useEd((s) => !!s.sourceItem), run = useEd((s) => s.run), set = useEd.setState, S = useEd.getState;
	const btn = (what: string, on: boolean, title: string, icon: React.ReactNode, by: object, cls = '') => <button type="button" className={`th-btn${on ? ` keep ${cls}` : ''}`} title={title} aria-pressed={on} onClick={() => void run([{ op: 'set_track', id: t.id, ...by } as SeqOp], what)}>{icon}</button>;
	return (
		<div className={`tl-head ${kind}${targeted ? ' targeted' : ''}${h >= 60 ? ' tall' : ''}`} style={{ top: RULER_H + y, height: h }} onContextMenu={(e) => openMenu(e, trackMenu(t, kind))}>
			<button type="button" className={`th-target${targeted ? ' on' : ''}`} style={{ border: 0, background: targeted ? undefined : 'none' }} aria-pressed={targeted} title={`Work on ${t.name}: pasting, cutting and the arrow keys act on the tracks that are on`} onClick={() => set({ targets: targeted ? S().targets.filter((x) => x !== t.id) : [...S().targets, t.id] })}>{t.name}</button>
			{source ? <button type="button" className={`th-patch${patched && !off ? ' on' : ''}`} style={{ border: 0, background: 'none' }} title="Clips from the Source Monitor go onto this track" onClick={() => { if (patched) set(isV ? { patchOffV: !off } : { patchOffA: !off }); else set(isV ? { patchV: t.id, patchOffV: false } : { patchA: t.id, patchOffA: false }); }}>{patched && !off ? (isV ? 'V1' : 'A1') : ''}</button> : null}
			<span className="grow" />
			{t.syncLock ? null : btn('Sync lock', true, 'Stays where it is when something is inserted elsewhere', <Icon name="syncOff" size={14} />, { syncLock: true }, 'warn')}
			{isV ? null : <>{btn('Mute', t.muted, 'Mute', 'M', { muted: !t.muted }, 'mute')}{btn('Solo', t.solo, 'Only this one can be heard', 'S', { solo: !t.solo }, 'solo')}</>}
			{btn('Lock track', t.locked, t.locked ? 'Locked: click to change it again' : 'Lock', <Icon name={t.locked ? 'lock' : 'unlock'} size={14} />, { locked: !t.locked }, 'warn')}
			{isV ? btn('Show or hide track', t.hidden, t.hidden ? 'Hidden: click to show it' : 'Hide', <Icon name={t.hidden ? 'eyeOff' : 'eye'} size={14} />, { hidden: !t.hidden }, 'warn') : null}
			{h >= 60 && !isV && t.volume ? <span className="th-name num">{t.volume > 0 ? '+' : ''}{t.volume} dB</span> : null}
			<div className="th-resize" onPointerDown={onResize} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
		</div>
	);
};

// ------------------------------------------------------------------ a clip
interface Band { effect: string; param: string; min: number; max: number; animated: boolean }
function bandOf(c: Clip, kind: 'video' | 'audio'): Band | null {
	const e = c.effects.find((x) => x.type === (kind === 'video' ? 'opacity' : 'volume')), param = kind === 'video' ? 'opacity' : 'level';
	return e ? { effect: e.id, param, min: kind === 'video' ? 0 : -40, max: kind === 'video' ? 100 : 15, animated: isAnimated(e.params[param]) } : null;
}
const changed = (c: Clip) => c.effects.some((e) => !EFFECT_BY_TYPE[e.type]?.fixed || Object.keys(e.params).some((k) => k !== 'gain'));

/** `a` to `b`: the part of the clip that is near the view, in its own pixels. Only that is painted. */
const ClipView = React.memo<{ clip: Clip; kind: 'video' | 'audio'; h: number; color: string; item?: Item; zoom: number; a: number; b: number; fps: number; selected: boolean; edge?: 'in' | 'out'; mark?: string; prefs: DisplayPrefs; dir: string | null; onKf: (c: Clip, h: number, b: Band, t: number, v: number, e: React.PointerEvent) => void }>(({ clip: c, kind, h, color, item, zoom, a, b, fps, selected, edge, mark, prefs, dir, onKf }) => {
	const x = c.start * zoom, w = Math.max(2, c.duration * zoom), speed = Math.abs(c.speed - 1) > 1e-3 || c.reverse ? ` ${c.reverse ? '−' : ''}${Math.round(c.speed * 100)} %` : '', name = clipName(c, item), body = h - 2 - TOP;
	const band = prefs.keyframes && h >= 58 ? bandOf(c, kind) : null, label = w > 16 && (prefs.names || kind === 'audio');
	return (
		<div className={`tl-clip ${kind}${selected ? ' sel' : ''}${c.enabled ? '' : ' off'}${mark ? ` rv-${mark}` : ''}`} data-clip={c.id} style={{ left: x, width: w, ['--clip' as string]: color }} title={`${name}${speed}\n${tc(c.start, fps)} to ${tc(c.start + c.duration, fps)}${c.meta.reason && !/^[\w-]+$/.test(c.meta.reason) ? `\n${c.meta.reason}` : ''}`}>
			{kind === 'video' && prefs.thumbs && item?.kind === 'video' && item.path && body >= 12 ? <Pictures dir={dir} item={item} clip={c} zoom={zoom} a={a} b={b} h={body} /> : null}
			{kind === 'video' && item?.kind === 'color' ? <div className="clip-thumbs" style={{ position: 'absolute', left: 0, right: 0, background: item.color }} /> : null}
			{kind === 'audio' && prefs.waves && item?.path && h >= 24 ? <Wave dir={dir} path={item.path} clip={c} zoom={zoom} a={a} b={b} h={h - 2 - (h >= 34 ? TOP - 2 : 0)} /> : null}
			<div className="clip-label" data-x={x} data-w={w}>{label ? <span>{prefs.fx && changed(c) ? <i className="fx-badge" /> : null}{name}{speed}</span> : null}</div>
			{band ? <RubberBand clip={c} band={band} zoom={zoom} h={h} onKf={onKf} /> : null}
			{edge ? <i className={`clip-edge ${edge}`} /> : null}
		</div>
	);
});
ClipView.displayName = 'ClipView';

/** A canvas that covers a part of a clip, as sharp as the screen. */
function useCanvas(a: number, b: number, h: number, draw: (g: CanvasRenderingContext2D, w: number) => void, deps: unknown[]) {
	const ref = useRef<HTMLCanvasElement>(null), w = Math.max(0, Math.round(b - a));
	useLayoutEffect(() => {
		const cv = ref.current;
		if (!cv || w < 1) return;
		const k = Math.min(2, window.devicePixelRatio || 1, 16000 / w);
		cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
		const g = cv.getContext('2d')!;
		g.scale(cv.width / w, cv.height / h);
		draw(g, w);
	}, [a, w, h, ...deps]);
	return { ref, style: { left: a, width: w, height: h } as React.CSSProperties };
}
const Wave: React.FC<{ dir: string | null; path: string; clip: Clip; zoom: number; a: number; b: number; h: number }> = ({ dir, path, clip: c, zoom, a, b, h }) => {
	const peaks = usePeaks(dir, path), vol = c.effects.find((e) => e.type === 'volume');
	const { ref, style } = useCanvas(a, b, h, (g, w) => {
		if (!peaks) return;
		const span = Math.max(1, Math.ceil((c.speed * peaks.rate) / zoom)), moving = isAnimated(vol?.params.level), gain = Number(vol?.params.gain ?? 0), level = (t: number) => Math.pow(10, ((vol ? (valueAt(vol.params.level, t, 0 as number)) : 0) + gain) / 20), still = moving ? 0 : level(0), loop = peaks.peaks.length;
		g.fillStyle = '#121316'; g.globalAlpha = 0.62;
		for (let px = 0; px < w; px++) {
			const t = (a + px) / zoom, s = c.reverse ? c.srcIn + (c.duration - t) * c.speed : c.srcIn + t * c.speed, i = Math.floor(s * peaks.rate);
			let p = 0;
			for (let k = Math.max(0, i); k < i + span && k < loop; k++) if (peaks.peaks[k] > p) p = peaks.peaks[k];
			// Quiet speech has to be seen too: the height follows loudness, not the bare number.
			const y = Math.min(1, Math.pow(p * (moving ? level(t) : still), 0.6)) * (h - 1);
			if (y > 0.3) g.fillRect(px, h - y, 1, y);
		}
	}, [peaks, zoom, c.srcIn, c.speed, c.duration, c.reverse, vol]);
	return <canvas ref={ref} className="clip-wave" style={{ ...style, bottom: 0 }} />;
};
/** Pictures of the recording in their own proportions, as many as fit, each from the moment it stands at. */
const Pictures: React.FC<{ dir: string | null; item: Item; clip: Clip; zoom: number; a: number; b: number; h: number }> = ({ dir, item, clip: c, zoom, a, b, h }) => {
	const strip = useStrip(dir, item.path), sprite = spriteOf(useEd((s) => s.assetBase), strip), dur = item.duration ?? 0;
	const { ref, style } = useCanvas(a, b, h, (g, w) => {
		if (!sprite || !strip || !dur) return;
		const cols = strip.cols ?? strip.n, tw = sprite.naturalWidth / cols, th = sprite.naturalHeight / Math.ceil(strip.n / cols), wide = Math.max(8, (h * tw) / th), first = Math.floor(a / wide);
		for (let i = first; i * wide < a + w; i++) {
			const t = ((i + 0.5) * wide) / zoom, s = c.reverse ? c.srcIn + (c.duration - t) * c.speed : c.srcIn + t * c.speed, n = Math.min(strip.n - 1, Math.max(0, Math.floor((s / dur) * strip.n)));
			g.drawImage(sprite, (n % cols) * tw, Math.floor(n / cols) * th, tw, th, i * wide - a, 0, wide - 1, h);
		}
	}, [sprite, strip, zoom, c.srcIn, c.speed, c.duration, c.reverse, dur]);
	return <canvas ref={ref} className="clip-thumbs" style={style} />;
};

const RubberBand: React.FC<{ clip: Clip; band: Band; zoom: number; h: number; onKf: (c: Clip, h: number, b: Band, t: number, v: number, e: React.PointerEvent) => void }> = ({ clip: c, band, zoom, h, onKf }) => {
	const v = c.effects.find((x) => x.id === band.effect)!.params[band.param], none = (band.param === 'opacity' ? 100 : 0) as number, H = Math.max(10, h - TOP - 6), yOf = (val: number) => TOP + 1 + (1 - (Math.min(band.max, Math.max(band.min, val)) - band.min) / (band.max - band.min)) * H, W = c.duration * zoom, N = isAnimated(v) ? Math.min(400, Math.max(2, Math.round(W / 5))) : 1, points = isAnimated(v) ? v.kf : [];
	return (
		<svg className="rubber" width={W} height={h}>
			<polyline points={Array.from({ length: N + 1 }, (_, i) => { const t = (i / N) * c.duration; return `${(t * zoom).toFixed(1)},${yOf(valueAt(v, t, none)).toFixed(1)}`; }).join(' ')} onPointerDown={(e) => { if (!points.length && e.button === 0) onKf(c, h, band, 0, valueAt(v, 0, none), e); }} />
			{points.map((k) => <rect key={k.t} x={k.t * zoom - 3.5} y={yOf(Number(k.v)) - 3.5} width={7} height={7} transform={`rotate(45 ${k.t * zoom} ${yOf(Number(k.v))})`} onPointerDown={(e) => { if (e.button === 0) onKf(c, h, band, k.t, Number(k.v), e); }} />)}
		</svg>
	);
};

/** Transitions, over cuts and at the ends of clips: click to select, drag an edge for its length, drag the middle to put it before, on or after the cut. */
type TransInfo = { clipId: string; side: 'in' | 'out'; type: string; mode: 'l' | 'r' | 'move'; dur0: number; align0: 'center' | 'start' | 'end'; hasPrev: boolean; maxDur: number };
const TransitionBars: React.FC<{ track: Track; items: Map<string, Item>; zoom: number; from: number; to: number; onDown: (info: TransInfo, e: React.PointerEvent) => void }> = ({ track, items, zoom, from, to, onDown }) => {
	const sel = useEd((s) => s.selectedTransition), run = useEd.getState().run;
	return <>{track.clips.flatMap((c) => (['in', 'out'] as const).map((side) => {
		const t = side === 'in' ? c.tIn : c.tOut;
		if (!t) return null;
		const prev = side === 'in' ? track.clips.find((k) => Math.abs(k.start + k.duration - c.start) < 1e-3) : undefined, hasPrev = !!prev, s0 = side === 'in' ? (prev ? c.start - (t.align === 'center' ? t.duration / 2 : t.align === 'end' ? t.duration : 0) : c.start) : c.start + c.duration - t.duration, x = s0 * zoom, w = Math.max(10, t.duration * zoom);
		if (x + w < from || x > to) return null;
		const short = transitionHandleStatus(track, c, items, side).insufficient, name = TRANSITION_BY_TYPE[t.type]?.name ?? t.type, info: Omit<TransInfo, 'mode'> = { clipId: c.id, side, type: t.type, dur0: t.duration, align0: t.align, hasPrev, maxDur: Math.min(30, prev ? Math.min(c.duration, prev.duration) * 2 : c.duration) }, down = (mode: TransInfo['mode']) => (e: React.PointerEvent) => { if (e.button === 0) onDown({ ...info, mode }, e); };
		return (
			<div key={`${c.id}${side}`} className={`tl-trans${sel?.clipId === c.id && sel.side === side ? ' sel' : ''}${short ? ' repeat' : ''}`} style={{ left: x, width: w }} title={`${name}, ${t.duration.toFixed(2)} s${short ? '\nThe recording is too short for it here, so a picture stands still for a moment.' : ''}`} onPointerDown={down('move')}
				onContextMenu={(e) => openMenu(e, [
					{ label: 'Remove', run: () => void run([{ op: 'set_transition', id: c.id, side, type: null }], 'Remove transition') }, { sep: true },
					...[0.25, 0.5, 1, 1.5, 2].map((d) => ({ label: `${d} s Long`, checked: Math.abs(t.duration - d) < 0.01, run: () => void run([{ op: 'set_transition', id: c.id, side, type: t.type, duration: d }], 'Transition duration') })),
					...(hasPrev ? [{ sep: true }, ...(['center', 'start', 'end'] as const).map((al) => ({ label: al === 'center' ? 'On the Cut' : al === 'start' ? 'After the Cut' : 'Before the Cut', checked: t.align === al, run: () => void run([{ op: 'set_transition', id: c.id, side: 'in', type: t.type, align: al }], 'Transition alignment') }))] : []),
				])}>
				{side === 'out' || (hasPrev && t.align !== 'start') ? <span className="tr-edge l" onPointerDown={down('l')} /> : null}
				{w > 44 ? <span>{name}</span> : null}
				{side === 'in' && (!hasPrev || t.align !== 'end') ? <span className="tr-edge r" onPointerDown={down('r')} /> : null}
			</div>
		);
	}))}</>;
};

// ------------------------------------------------------------------ ruler, markers, playhead, scrollbar
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const Ruler: React.FC<{ fps: number; zoom: number; width: number }> = ({ fps, zoom, width }) => {
	const ref = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const cv = ref.current;
		if (!cv) return;
		const draw = () => {
			const k = window.devicePixelRatio || 1, W = Math.round(width * k), H = Math.round(RULER_H * k), g = cv.getContext('2d')!, x0 = useEd.getState().scrollX;
			if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
			g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, width, RULER_H);
			const major = [1, 2, 5, 10].map((f) => f / fps).concat(STEPS).find((s) => s * zoom >= 78) ?? 7200, parts = major >= 1 ? 5 : major >= 0.5 ? 5 : Math.max(1, Math.round(major * fps)), minor = major / parts;
			g.font = "11px Bahnschrift, 'Segoe UI', sans-serif"; g.textBaseline = 'top';
			for (let n = Math.floor(x0 / zoom / minor); ; n++) {
				const x = n * minor * zoom - x0, big = n % parts === 0;
				if (x > width + 2) break;
				g.fillStyle = big ? '#62656b' : '#42454c';
				g.fillRect(Math.round(x), RULER_H - (big ? 9 : 5), 1, big ? 9 : 5);
				if (big) { g.fillStyle = '#909297'; const t = n * minor, text = tc(t, fps); g.fillText(major >= 1 ? (t >= 3600 ? text.slice(0, 8) : text.slice(3, 8)) : text.slice(3), Math.round(x) + 5, 6); }
			}
		};
		draw();
		return useEd.subscribe((s, p) => { if (s.scrollX !== p.scrollX) draw(); });
	}, [fps, zoom, width]);
	return <canvas ref={ref} style={{ width, height: RULER_H }} />;
};
const Markers: React.FC<{ seq: Sequence; zoom: number; onDown: (id: string, e: React.PointerEvent) => void }> = ({ seq, zoom, onDown }) => {
	const sel = useEd((s) => s.selectedMarker);
	return <>{seq.markers.map((m) => <div key={m.id} className={`ruler-marker${sel === m.id ? ' sel' : ''}${m.duration ? ' long' : ''}`} style={{ left: m.at * zoom, ['--mk' as string]: MARKER_COLORS[m.color], width: m.duration ? m.duration * zoom : undefined }} title={`${m.name || 'Marker'}${m.comment ? `\n${m.comment}` : ''}`} onPointerDown={(e) => onDown(m.id, e)} onDoubleClick={(e) => { e.stopPropagation(); useEd.setState({ selectedMarker: m.id, dialog: 'marker' }); }} />)}</>;
};
const Playhead: React.FC<{ width: number; height: number; fps: number }> = ({ width, height, fps }) => {
	const el = useRef<HTMLDivElement>(null), flag = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const place = () => {
			const { time, zoom, scrollX, playing } = useEd.getState(), x = time * zoom - scrollX;
			// Playing on past the edge turns the page.
			if (playing && (x > width - 8 || x < 0)) { useEd.setState({ scrollX: Math.max(0, time * zoom - 60) }); return; }
			const e = el.current, f = flag.current;
			if (!e || !f) return;
			e.style.visibility = x < -1 || x > width + 1 ? 'hidden' : '';
			e.style.transform = `translate3d(${Math.round(x * 2) / 2}px,0,0)`;
			const text = tc(time, fps).slice(3);
			if (f.textContent !== text) f.textContent = text;
			// At both ends the flag stays whole and only the line goes on.
			f.style.translate = `${Math.round(Math.max(0, 28 - x) - Math.max(0, x - width + 28))}px 0`;
		};
		place();
		return useEd.subscribe((s, p) => { if (s.time !== p.time || s.zoom !== p.zoom || s.scrollX !== p.scrollX || s.playing !== p.playing) place(); });
	}, [width, fps]);
	return <div className="tl-playhead" ref={el} style={{ height }}><div className="ph-head" ref={flag} /></div>;
};
const ScrollBar: React.FC<{ dur: number; width: number }> = ({ dur, width }) => {
	const zoom = useEd((s) => s.zoom), scrollX = useEd((s) => s.scrollX), total = Math.max(width, dur * zoom + width * 0.66, scrollX + width), thumb = Math.max(36, (width / total) * width), room = width - thumb, left = total > width ? Math.min(room, (scrollX / (total - width)) * room) : 0;
	const d = useRef<{ x: number; s: number; mode: 'move' | 'l' | 'r'; z: number; room: number; total: number; thumb: number } | null>(null), [held, setHeld] = useState(false);
	return (
		<div className="tl-scroll" style={{ marginLeft: HEADER_W }} onPointerDown={(e) => { if (e.target === e.currentTarget) scrollTo(scrollX + (e.nativeEvent.offsetX < left ? -1 : 1) * width * 0.8, width); }}>
			<div className={`ts-thumb${held ? ' held' : ''}`} style={{ left, width: thumb }} title="Drag to scroll, drag an end to zoom"
				onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); setHeld(true); d.current = { x: e.clientX, s: scrollX, mode: e.clientX - r.left < 8 ? 'l' : r.right - e.clientX < 8 ? 'r' : 'move', z: zoom, room, total, thumb }; }}
				onPointerMove={(e) => { const s = d.current; if (!s) return; const dx = e.clientX - s.x; if (s.mode === 'move') { if (s.room > 0) scrollTo(s.s + (dx / s.room) * (s.total - width), width); } else { const z = A.clampZoom((s.z * s.thumb) / Math.max(16, s.thumb + (s.mode === 'r' ? dx : -dx))), keep = s.mode === 'r' ? s.s / s.z : (s.s + width) / s.z; useEd.setState({ zoom: z }); scrollTo(s.mode === 'r' ? keep * z : keep * z - width, width); } }}
				onPointerUp={() => { d.current = null; setHeld(false); }} onPointerCancel={() => { d.current = null; setHeld(false); }} />
		</div>
	);
};

// ------------------------------------------------------------------ right click on a clip
function clipMenu(c: Clip, track: Track, project: Project): MenuItem[] {
	const S = useEd.getState, it = itemById(project, c.itemId), one = (op: object, note: string) => () => void S().run([{ id: c.id, alone: true, op: 'set_clip', ...op } as SeqOp], note);
	return [
		{ label: 'Cut', keys: 'Ctrl+X', run: () => A.copySelection(true) }, { label: 'Copy', keys: 'Ctrl+C', run: () => A.copySelection() }, { label: 'Paste Attributes', keys: 'Ctrl+Alt+V', disabled: !S().clipboard, run: () => void A.pasteAttributes() },
		{ label: 'Delete', keys: 'Delete', run: () => void A.deleteSelection(false) }, { label: 'Ripple Delete', keys: 'Shift+Delete', run: () => void A.deleteSelection(true) },
		{ sep: true },
		{ label: 'On', checked: c.enabled, keys: 'Shift+E', run: () => void A.toggleEnable() }, { label: c.linkId ? 'Unlink Picture and Sound' : 'Link', keys: 'Ctrl+L', run: () => void A.linkToggle() }, { label: c.groupId ? 'Ungroup' : 'Group', keys: c.groupId ? 'Ctrl+Shift+G' : 'Ctrl+G', run: () => void A.group(!c.groupId) },
		{ sep: true },
		{ label: 'Speed and Length…', keys: 'Ctrl+R', run: () => useEd.setState({ dialog: 'speed' }) },
		...(track.kind === 'audio' ? [{ label: 'Gain…', keys: 'G', run: () => useEd.setState({ dialog: 'gain' }) }] : []),
		...(track.kind === 'video' && it?.path ? [{ label: 'Fit Into the Frame', checked: c.fit === 'fit', run: one({ fit: 'fit' }, 'Fit into the frame') }, { label: 'Fill the Frame', checked: c.fit === 'fill', run: one({ fit: 'fill' }, 'Fill the frame') }, { label: 'Freeze From Here', run: () => void S().run([{ op: 'frame_hold', id: c.id, at: S().time, mode: 'add' }], 'Freeze') }] : []),
		{ label: 'Nest', run: () => void A.nest() },
		{ sep: true },
		{ label: 'Color', sub: [{ label: 'By What It Is', checked: !c.label, run: () => void S().run(S().selection.map((id) => ({ op: 'set_clip', id, label: null, alone: true }) as SeqOp), 'Clip color') }, { sep: true }, ...Object.keys(LABELS).map((l) => ({ label: LABEL_NAMES[l], color: LABELS[l], checked: c.label === l, run: () => void S().run(S().selection.map((id) => ({ op: 'set_clip', id, label: l, alone: true }) as SeqOp), 'Clip color') }))] },
		{ label: 'Rename…', run: () => void A.renameClip(c.id) },
		...(it?.path ? [{ label: 'Show in the Project Panel', run: () => { useEd.setState({ itemSelection: [it.id] }); S().show('project'); } }, { label: 'Open in the Source Monitor', run: () => S().openSource(it.id) }] : []),
	];
}
