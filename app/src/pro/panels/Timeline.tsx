/**
 * The Timeline panel. Video tracks stack upward from the middle (V1 lowest), audio tracks downward. Every tool works the
 * Premiere way; while you drag, the change is previewed by running the shared ops locally and committed on release.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import { EFFECT_BY_TYPE, TRANSITION_BY_TYPE } from '@cls/engine/src/seq/defs';
import { transitionHandleStatus } from '@cls/engine/src/seq/render';
import { allTracks, type Clip, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { seqDuration, type SeqOp } from '../../../shared/seqops';
import * as A from '../actions';
import { Icon } from '../icons';
import { clipColor, findClip, itemById, LABELS, savePref, tc, useEd, useProject, useSeq, type Tool } from '../store';
import { openMenu, type MenuItem } from '../ui';
import { usePeaks, useStrip } from './Monitors';
import { dropQuick } from './Library';

const HEADER_W = 168;
const RULER_H = 26;
const DEF_H = 46;
const EDGE = 7;
const SNAP_PX = 8;
const hOf = (t: Track) => t.height || DEF_H;

interface Row { track: Track; y: number; h: number; kind: 'video' | 'audio' }
function layoutRows(seq: Sequence): { rows: Row[]; divider: number; total: number } {
	const rows: Row[] = [];
	let y = 0;
	for (const t of [...seq.videoTracks].reverse()) { rows.push({ track: t, y, h: hOf(t), kind: 'video' }); y += hOf(t); }
	const divider = y;
	y += 6;
	for (const t of seq.audioTracks) { rows.push({ track: t, y, h: hOf(t), kind: 'audio' }); y += hOf(t); }
	return { rows, divider, total: y + 40 };
}

type DisplayPrefs = { thumbs: boolean; waves: boolean; keyframes: boolean; names: boolean; fx: boolean };
const loadPrefs = (): DisplayPrefs => { try { return { thumbs: true, waves: true, keyframes: true, names: true, fx: true, ...JSON.parse(localStorage.getItem('cls.tlprefs') ?? '{}') }; } catch { return { thumbs: true, waves: true, keyframes: true, names: true, fx: true }; } };

// ------------------------------------------------------------------ drag state
type Drag =
	| { kind: 'move'; ids: string[]; x0: number; y0: number; row0: number; copy: boolean; moved: boolean; clickId: string; additive: boolean; alone: boolean }
	| { kind: 'trim'; id: string; edge: 'in' | 'out'; x0: number; mode: 'trim' | 'ripple' | 'roll' | 'rate'; alone: boolean }
	| { kind: 'slip' | 'slide'; id: string; x0: number }
	| { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; additive: boolean }
	| { kind: 'hand'; x0: number; s0: number }
	| { kind: 'scrub' }
	| { kind: 'marker'; id: string; x0: number; at0: number }
	| { kind: 'kf'; id: string; effect: string; param: string; t: number; y0: number; v0: number; min: number; max: number; h: number; animated: boolean }
	| { kind: 'trans'; clipId: string; side: 'in' | 'out'; type: string; mode: 'l' | 'r' | 'move'; x0: number; dur0: number; align0: 'center' | 'start' | 'end'; hasPrev: boolean; maxDur: number }
	| { kind: 'theight'; id: string; y0: number; h0: number };

export const TimelinePanel: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const set = useEd((s) => s.set);
	const zoom = useEd((s) => s.zoom);
	const scrollX = useEd((s) => s.scrollX);
	const tool = useEd((s) => s.tool);
	const selection = useEd((s) => s.selection);
	const snap = useEd((s) => s.snap);
	const linked = useEd((s) => s.linkedSelection);
	const [prefs, setPrefs] = useState<DisplayPrefs>(loadPrefs);
	const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const [snapAt, setSnapAt] = useState<number | null>(null);
	const lanes = useRef<HTMLDivElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag | null>(null);
	const [width, setWidth] = useState(800);
	useEffect(() => { const el = lanes.current; if (!el) return; const ro = new ResizeObserver(() => setWidth(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, [!!seq]);
	useEffect(() => { savePref('tlprefs', prefs); }, [prefs]);
	const layout = useMemo(() => (seq ? layoutRows(seq) : null), [seq]);
	const centred = useRef<string | null>(null);
	useEffect(() => {
		const el = scroller.current;
		if (!el || !layout || !seq || centred.current === seq.id) return;
		centred.current = seq.id;
		el.scrollTop = Math.max(0, layout.divider + RULER_H - el.clientHeight / 2);
	}, [layout, seq?.id]);

	if (!project || !seq || !layout) return <div className="panel-empty">Open a project to see its sequence.</div>;
	const fps = seq.fps;
	const dur = seqDuration(seq);
	const xOf = (t: number) => t * zoom - scrollX;
	const tOf = (x: number) => Math.max(0, (x + scrollX) / zoom);
	// lanes' box already moves with the vertical scroll, so this is content y (0 = top of the first track)
	const local = (e: { clientX: number; clientY: number }) => { const r = lanes.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top - RULER_H }; };
	const onRuler = (e: { clientY: number }) => !!scroller.current && e.clientY - scroller.current.getBoundingClientRect().top < RULER_H;
	const rowAt = (y: number) => layout.rows.findIndex((r) => y >= r.y && y < r.y + r.h);
	const frame = (t: number) => Math.round(t * fps) / fps;

	// snap candidates (edit points, playhead, In/Out, markers), excluding the clips being changed
	const snapPoints = (exclude: Set<string>) => {
		const pts: number[] = [useEd.getState().time];
		if (seq.inPoint !== null) pts.push(seq.inPoint);
		if (seq.outPoint !== null) pts.push(seq.outPoint);
		for (const m of seq.markers) pts.push(m.at);
		for (const t of allTracks(seq)) for (const c of t.clips) if (!exclude.has(c.id)) pts.push(c.start, c.start + c.duration);
		return pts;
	};
	const snapTime = (t: number, exclude: Set<string>): number => {
		if (!snap) return frame(t);
		let best = t, bd = SNAP_PX / zoom;
		for (const p of snapPoints(exclude)) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
		setSnapAt(best !== t ? best : null);
		return frame(best);
	};

	const clipAt = (x: number, y: number): { row: Row; clip: Clip; zone: 'in' | 'out' | 'body' } | null => {
		const ri = rowAt(y);
		if (ri < 0) return null;
		const row = layout.rows[ri];
		const t = tOf(x);
		const c = row.track.clips.find((k) => t >= k.start - EDGE / zoom && t <= k.start + k.duration + EDGE / zoom);
		if (!c) return null;
		const px0 = xOf(c.start), px1 = xOf(c.start + c.duration);
		const w = px1 - px0;
		const edge = Math.min(EDGE, w / 4);
		const zone = x - px0 <= edge ? 'in' : px1 - x <= edge ? 'out' : 'body';
		return { row, clip: c, zone };
	};

	// ---------------------------------------------------------------- pointer handling
	const onDown = (e: React.PointerEvent) => {
		set({ focus: 'timeline' });
		if (e.button !== 0) return;
		const p = local(e);
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		if (onRuler(e)) { // the ruler
			drag.current = { kind: 'scrub' };
			useEd.getState().seek(frame(tOf(p.x)));
			return;
		}
		const hit = clipAt(p.x, p.y);
		const T: Tool = tool;
		if (T === 'hand') { drag.current = { kind: 'hand', x0: e.clientX, s0: scrollX }; return; }
		if (T === 'zoom') { const t = tOf(p.x); const z = Math.min(2000, Math.max(1, zoom * (e.altKey ? 1 / 1.6 : 1.6))); set({ zoom: z, scrollX: Math.max(0, t * z - p.x) }); return; }
		if (!hit) {
			if (T === 'track-fwd' || T === 'track-back') { const ri = rowAt(p.y); A.trackSelectFrom(e.shiftKey || ri < 0 ? null : layout.rows[ri].track.id, tOf(p.x), T === 'track-back'); return; }
			drag.current = { kind: 'marquee', x0: p.x, y0: p.y, x1: p.x, y1: p.y, additive: e.shiftKey };
			if (!e.shiftKey) set({ selection: [], edits: [], selectedTransition: null });
			return;
		}
		const { clip: c, zone, row } = hit;
		if (row.track.locked) { set({ status: `${row.track.name} is locked` }); return; }
		if (T === 'razor') {
			const t = snapTime(tOf(p.x), new Set());
			void useEd.getState().run([e.shiftKey ? { op: 'razor', at: t } : { op: 'razor', at: t, ids: [c.id], alone: e.altKey || !linked }], 'Razor');
			return;
		}
		if (T === 'track-fwd' || T === 'track-back') {
			A.trackSelectFrom(e.shiftKey ? null : row.track.id, T === 'track-fwd' ? c.start : c.start + c.duration, T === 'track-back');
			drag.current = { kind: 'move', ids: useEd.getState().selection, x0: p.x, y0: p.y, row0: rowAt(p.y), copy: false, moved: false, clickId: c.id, additive: false, alone: true };
			return;
		}
		if (T === 'pen') { penAt(c, row, p); return; }
		if (T === 'slip' || T === 'slide') { if (!selection.includes(c.id)) useEd.getState().select([c.id], false, e.altKey); drag.current = { kind: T, id: c.id, x0: p.x }; return; }
		if (zone !== 'body') {
			let mode: 'trim' | 'ripple' | 'roll' | 'rate' = T === 'ripple' ? 'ripple' : T === 'roll' ? 'roll' : T === 'rate' ? 'rate' : e.ctrlKey ? 'ripple' : 'trim';
			let id = c.id, edge = zone;
			if (mode === 'roll' && zone === 'in') { const prev = row.track.clips.find((k) => Math.abs(k.start + k.duration - c.start) < 1e-3); if (prev) { id = prev.id; edge = 'out'; } else mode = 'trim'; }
			if (mode === 'roll' && edge === 'out' && !row.track.clips.some((k) => Math.abs(k.start - (c.start + c.duration)) < 1e-3)) mode = 'trim';
			set({ edits: [{ clipId: id, edge }], selection: [] });
			drag.current = { kind: 'trim', id, edge, x0: p.x, mode, alone: e.altKey || !linked };
			return;
		}
		// body with the selection tool
		const already = selection.includes(c.id);
		if (!already || e.shiftKey) useEd.getState().select([c.id], e.shiftKey, e.altKey);
		const ids = useEd.getState().selection.includes(c.id) ? useEd.getState().selection : [c.id];
		drag.current = { kind: 'move', ids, x0: p.x, y0: p.y, row0: rowAt(p.y), copy: e.altKey && already, moved: false, clickId: c.id, additive: e.shiftKey, alone: e.altKey };
	};

	const opsFor = (d: Drag, e: { clientX: number; clientY: number; ctrlKey: boolean; altKey: boolean }): { ops: SeqOp[]; note: string } | null => {
		const p = local(e);
		if (d.kind === 'move') {
			const moving = d.ids.map((id) => findClip(seq, id)).filter(Boolean) as { track: Track; clip: Clip }[];
			if (!moving.length) return null;
			const t0 = Math.min(...moving.map((m) => m.clip.start));
			const t1 = Math.max(...moving.map((m) => m.clip.start + m.clip.duration));
			let delta = (p.x - d.x0) / zoom;
			const ex = new Set(d.ids);
			const sStart = snapTime(t0 + delta, ex) - t0, sEnd = snapTime(t1 + delta, ex) - t1;
			delta = Math.abs(sStart - delta) <= Math.abs(sEnd - delta) ? sStart : sEnd;
			const ri = rowAt(p.y);
			const trackDelta = ri >= 0 && d.row0 >= 0 && layout.rows[ri].kind === layout.rows[d.row0].kind ? d.row0 - ri : 0;
			if (d.copy) {
				const clips = moving.map(({ track, clip }) => {
					const list = track.kind === 'video' ? seq.videoTracks : seq.audioTracks;
					const idx = Math.min(list.length - 1, Math.max(0, list.indexOf(track) + (track.kind === 'video' ? trackDelta : -trackDelta)));
					return { track: list[idx].id, clip: { ...clip, start: clip.start + delta } as unknown as Record<string, unknown> };
				});
				return { ops: [{ op: 'add_clips', clips, mode: e.ctrlKey ? 'insert' : 'overwrite' }], note: 'Duplicate (Alt-drag)' };
			}
			return { ops: [{ op: 'move', ids: d.ids, delta, trackDelta, mode: e.ctrlKey ? 'insert' : 'overwrite', alone: true }], note: e.ctrlKey ? 'Insert move' : 'Move' };
		}
		if (d.kind === 'trim') {
			const f = findClip(seq, d.id);
			if (!f) return null;
			const edgeT = d.edge === 'in' ? f.clip.start : f.clip.start + f.clip.duration;
			const target = snapTime(edgeT + (p.x - d.x0) / zoom, new Set([d.id]));
			const delta = target - edgeT;
			if (d.mode === 'roll') return { ops: [{ op: 'roll', id: d.id, delta, alone: d.alone }], note: 'Rolling Edit' };
			if (d.mode === 'rate') return { ops: [{ op: 'rate_stretch', id: d.id, edge: d.edge, delta, alone: d.alone }], note: 'Rate Stretch' };
			return { ops: [{ op: 'trim', id: d.id, edge: d.edge, delta, ripple: d.mode === 'ripple', alone: d.alone }], note: d.mode === 'ripple' ? 'Ripple Edit' : 'Trim' };
		}
		if (d.kind === 'slip') return { ops: [{ op: 'slip', id: d.id, delta: -frame((p.x - d.x0) / zoom), alone: !linked }], note: 'Slip' };
		if (d.kind === 'slide') return { ops: [{ op: 'slide', id: d.id, delta: frame((p.x - d.x0) / zoom), alone: !linked }], note: 'Slide' };
		if (d.kind === 'marker') return { ops: [{ op: 'set_marker', id: d.id, at: snapTime(d.at0 + (p.x - d.x0) / zoom, new Set()) }], note: 'Move marker' };
		if (d.kind === 'kf') {
			const v = Math.min(d.max, Math.max(d.min, d.v0 - ((p.y - d.y0) / d.h) * (d.max - d.min)));
			const r = Math.round(v * 10) / 10;
			return { ops: [d.animated ? { op: 'keyframe', id: d.id, effect: d.effect, param: d.param, action: 'add', t: d.t, value: r } : { op: 'set_param', id: d.id, effect: d.effect, param: d.param, value: r }], note: 'Keyframe' };
		}
		if (d.kind === 'trans') {
			const dt = (p.x - d.x0) / zoom;
			if (d.mode === 'move') {
				if (!d.hasPrev || d.side !== 'in') return null;
				const thresh = Math.max(0.12, d.dur0 * 0.25);
				const nextAlign: 'center' | 'start' | 'end' = dt < -thresh ? 'end' : dt > thresh ? 'start' : 'center';
				return { ops: [{ op: 'set_transition', id: d.clipId, side: 'in', type: d.type, align: nextAlign }], note: `Transition alignment (${nextAlign})` };
			}
			const sym = d.side === 'in' && d.hasPrev && d.align0 === 'center';
			const delta = d.mode === 'r' ? (sym ? dt * 2 : dt) : (sym ? -dt * 2 : -dt);
			const nextDur = Math.max(1 / fps, Math.min(d.maxDur, frame(d.dur0 + delta)));
			return { ops: [{ op: 'set_transition', id: d.clipId, side: d.side, type: d.type, duration: nextDur }], note: `Transition duration (${nextDur.toFixed(2)} s)` };
		}
		if (d.kind === 'theight') return { ops: [{ op: 'set_track', id: d.id, height: Math.round(Math.min(220, Math.max(24, d.h0 + (e.clientY - d.y0)))) }], note: 'Track height' };
		return null;
	};

	const onMove = (e: React.PointerEvent) => {
		const d = drag.current;
		const p = local(e);
		if (!d) { hover(p, e); return; }
		if (d.kind === 'scrub') { useEd.getState().seek(frame(tOf(p.x))); return; }
		if (d.kind === 'hand') { set({ scrollX: Math.max(0, d.s0 - (e.clientX - d.x0)) }); return; }
		if (d.kind === 'marquee') { d.x1 = p.x; d.y1 = p.y; setMarquee({ x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 }); return; }
		if (d.kind === 'move' && !d.moved) { if (Math.hypot(p.x - d.x0, p.y - d.y0) < 4) return; d.moved = true; }
		const r = opsFor(d, e);
		if (r) useEd.getState().preview(r.ops);
		autoScroll(p.x);
	};

	const onUp = (e: React.PointerEvent) => {
		const d = drag.current;
		drag.current = null;
		setSnapAt(null);
		if (!d) return;
		if (d.kind === 'marquee') {
			setMarquee(null);
			const t0 = tOf(Math.min(d.x0, d.x1)), t1 = tOf(Math.max(d.x0, d.x1)), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
			if (Math.abs(d.x1 - d.x0) < 3 && Math.abs(d.y1 - d.y0) < 3) return;
			const ids = layout.rows.filter((r) => r.y + r.h > y0 && r.y < y1).flatMap((r) => r.track.clips.filter((c) => c.start < t1 && c.start + c.duration > t0).map((c) => c.id));
			useEd.getState().select(ids, d.additive, true);
			return;
		}
		if (d.kind === 'scrub' || d.kind === 'hand') return;
		if (d.kind === 'move' && !d.moved) {
			useEd.getState().preview(null);
			if (!d.additive) useEd.getState().select([d.clickId], false, d.alone);
			return;
		}
		const r = opsFor(d, e);
		useEd.getState().preview(null);
		if (r) void useEd.getState().run(r.ops, r.note).then((notes) => { const ids = notes.find((n) => n.ok && n.ids && (n.op as { op: string }).op === 'add_clips')?.ids; if (ids) useEd.setState({ selection: ids }); });
	};

	const autoScroll = (x: number) => {
		if (x > width - 30) set({ scrollX: scrollX + 20 });
		else if (x < 20 && scrollX > 0) set({ scrollX: Math.max(0, scrollX - 20) });
	};

	const [cursor, setCursor] = useState('default');
	const hover = (p: { x: number; y: number }, e: React.PointerEvent) => {
		if (onRuler(e)) { setCursor('text'); return; }
		const hit = clipAt(p.x, p.y);
		const T = tool;
		let c = 'default';
		if (T === 'razor') c = 'crosshair';
		else if (T === 'hand') c = 'grab';
		else if (T === 'zoom') c = e.altKey ? 'zoom-out' : 'zoom-in';
		else if (T === 'pen') c = 'copy';
		else if (hit && (T === 'slip' || T === 'slide')) c = 'ew-resize';
		else if (hit && hit.zone !== 'body') c = T === 'roll' ? 'col-resize' : T === 'rate' ? 'ew-resize' : e.ctrlKey || T === 'ripple' ? 'w-resize' : 'e-resize';
		else if (hit) c = 'default';
		setCursor(c);
	};

	// Pen tool: keyframe the rubber band (opacity on video, level on audio) at the click.
	const penAt = (c: Clip, row: Row, p: { x: number; y: number }) => {
		const info = bandOf(c, row.kind);
		if (!info) return;
		const t = Math.max(0, Math.min(c.duration, tOf(p.x) - c.start));
		const frac = 1 - (p.y - row.y - 14) / Math.max(10, row.h - 18);
		const v = Math.round((info.min + Math.min(1, Math.max(0, frac)) * (info.max - info.min)) * 10) / 10;
		void useEd.getState().run([{ op: 'keyframe', id: c.id, effect: info.effect, param: info.param, action: 'add', t: Math.round(t * fps) / fps, value: v }], 'Add keyframe');
	};

	// ---------------------------------------------------------------- drops (media, effects, transitions, elements)
	const onDragOver = (e: React.DragEvent) => {
		const types = e.dataTransfer.types;
		if (types.includes('application/x-cls-quick') || types.includes('application/x-cls-item') || types.includes('application/x-cls-effect') || types.includes('application/x-cls-transition') || types.includes('application/x-cls-element') || types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
	};
	const onDrop = async (e: React.DragEvent) => {
		e.preventDefault();
		const p = local(e);
		const ri = rowAt(p.y);
		const row = ri >= 0 ? layout.rows[ri] : null;
		const t = snapTime(tOf(p.x), new Set());
		setSnapAt(null);
		const st = useEd.getState();
		if (e.dataTransfer.files?.length) {
			const ids = await st.importFiles(Array.from(e.dataTransfer.files));
			let at = t;
			for (const id of ids) { const notes = await useEd.getState().run([placeOp(id, at, row, e.ctrlKey)], 'Drop'); const c = notes[0]?.id ? findClip(useEd.getState().project!.sequences.find((s) => s.id === seq.id)!, notes[0].id) : null; if (c) at = c.clip.start + c.clip.duration; }
			return;
		}
		const quick = e.dataTransfer.getData('application/x-cls-quick');
		if (quick) { await dropQuick(quick, t); return; }
		const raw = e.dataTransfer.getData('application/x-cls-item');
		if (raw) { const { itemId, only, ids } = JSON.parse(raw) as { itemId: string; only?: 'video' | 'audio'; ids?: string[] }; let at = t; for (const id of ids ?? [itemId]) { const notes = await useEd.getState().run([placeOp(id, at, row, e.ctrlKey, only)], e.ctrlKey ? 'Insert' : 'Overwrite'); const made = notes[0]?.id; const s2 = useEd.getState().project; const c = made && s2 ? findClip(s2.sequences.find((s) => s.id === seq.id)!, made) : null; if (c) at = c.clip.start + c.clip.duration; } return; }
		const hit = clipAt(p.x, p.y);
		const fx = e.dataTransfer.getData('application/x-cls-effect');
		if (fx && hit) { const ids = selection.includes(hit.clip.id) ? selection : [hit.clip.id]; void st.run([{ op: 'add_effect', ids, type: fx }], `Apply ${EFFECT_BY_TYPE[fx]?.name ?? fx}`); return; }
		const tr = e.dataTransfer.getData('application/x-cls-transition');
		if (tr && hit) {
			const c = hit.clip;
			const nearIn = tOf(p.x) - c.start < c.duration / 2;
			const next = hit.row.track.clips.find((k) => Math.abs(k.start - (c.start + c.duration)) < 1e-3);
			const op: SeqOp = nearIn ? { op: 'set_transition', id: c.id, side: 'in', type: tr, duration: 1 } : next ? { op: 'set_transition', id: next.id, side: 'in', type: tr, duration: 1 } : { op: 'set_transition', id: c.id, side: 'out', type: tr, duration: 1 };
			void st.run([op], `Apply ${TRANSITION_BY_TYPE[tr]?.name ?? tr}`);
			return;
		}
		const el = e.dataTransfer.getData('application/x-cls-element');
		if (el && row?.kind === 'video') {
			const { spec, params, name } = JSON.parse(el) as { spec: unknown; params: Record<string, unknown>; name: string };
			void st.run([{ op: 'add_clip', track: row.track.id, at: t, duration: 3, name: `Element · ${name}`, component: { component: 'Generated', props: { spec, params }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } }], `Add element ${name}`);
		}
	};
	const placeOp = (itemId: string, at: number, row: Row | null, insert: boolean, only?: 'video' | 'audio'): SeqOp => {
		const it = itemById(project, itemId);
		const vIdx = row?.kind === 'video' ? seq.videoTracks.indexOf(row.track) : row ? Math.min(seq.videoTracks.length - 1, seq.audioTracks.indexOf(row.track)) : 0;
		const aIdx = row?.kind === 'audio' ? seq.audioTracks.indexOf(row.track) : row ? Math.min(seq.audioTracks.length - 1, seq.videoTracks.indexOf(row.track)) : 0;
		const timed = it && (it.kind === 'video' || it.kind === 'audio');
		return { op: 'place', itemId, at, mode: insert ? 'insert' : 'overwrite', video: only === 'audio' ? null : seq.videoTracks[Math.max(0, vIdx)].id, audio: only === 'video' ? null : seq.audioTracks[Math.max(0, aIdx)].id, ...(timed ? {} : { duration: 5 }) };
	};

	// ---------------------------------------------------------------- render
	const viewT0 = tOf(0), viewT1 = tOf(width);
	const contentW = Math.max(width, (Math.max(dur, viewT1) + 10) * zoom);
	return (
		<div className="timeline" onPointerDown={() => set({ focus: 'timeline' })}>
			<TimelineTop seq={seq} prefs={prefs} setPrefs={setPrefs} snap={snap} linked={linked} />
			<div className="tl-body" ref={scroller}
				onWheel={(e) => {
					if (e.altKey) { e.preventDefault(); const r = lanes.current!.getBoundingClientRect(); const x = e.clientX - r.left; const t = tOf(x); const z = Math.min(2000, Math.max(1, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); set({ zoom: z, scrollX: Math.max(0, t * z - x) }); }
					else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) set({ scrollX: Math.max(0, scrollX + (e.shiftKey ? e.deltaY : e.deltaX)) });
				}}>
				<div className="tl-grid" style={{ height: layout.total + RULER_H }}>
					<div className="tl-headers" style={{ width: HEADER_W }}>
						<div className="tl-corner" style={{ height: RULER_H }} />
						{layout.rows.map((r) => <TrackHeader key={r.track.id} row={r} seq={seq} onResize={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { kind: 'theight', id: r.track.id, y0: e.clientY, h0: r.h }; }} onResizeMove={onMove} onResizeUp={onUp} />)}
						<div className="tl-divider" style={{ top: RULER_H + layout.divider }} />
					</div>
					<div className="tl-lanes" ref={lanes} style={{ cursor }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onDragOver={onDragOver} onDrop={onDrop}
						onContextMenu={(e) => { const p = local(e); const hit = clipAt(p.x, p.y); if (hit) { if (!selection.includes(hit.clip.id)) useEd.getState().select([hit.clip.id]); openMenu(e, clipMenu(hit.clip, hit.row.track, project)); } }}
						onDoubleClick={(e) => { const p = local(e); const hit = clipAt(p.x, p.y); if (!hit) return; const it = itemById(project, hit.clip.itemId); if (it?.kind === 'sequence' && it.sequenceId) void useEd.getState().run([{ op: 'activate_sequence', id: it.sequenceId }], 'Open nested sequence'); else if (it) { useEd.getState().openSource(it.id); } }}>
						<Ruler seq={seq} zoom={zoom} scrollX={scrollX} width={width} onMarkerDown={(id, e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); const m = seq.markers.find((k) => k.id === id)!; set({ selectedMarker: id, selection: [] }); drag.current = { kind: 'marker', id, x0: local(e).x, at0: m.at }; }} />
						<div className="tl-rows" style={{ top: RULER_H, height: layout.total, width: contentW }}>
							{seq.inPoint !== null || seq.outPoint !== null ? <div className="tl-io" style={{ left: xOf(seq.inPoint ?? 0), width: Math.max(1, ((seq.outPoint ?? dur) - (seq.inPoint ?? 0)) * zoom) }} /> : null}
							{layout.rows.map((r) => (
								<div key={r.track.id} className={`tl-row ${r.kind}${r.track.locked ? ' locked' : ''}`} style={{ top: r.y, height: r.h }}>
									{r.track.clips.filter((c) => c.start + c.duration >= viewT0 - 2 && c.start <= viewT1 + 2).map((c) => (
										<ClipView key={c.id} clip={c} row={r} project={project} seq={seq} zoom={zoom} scrollX={scrollX} width={width} selected={selection.includes(c.id)} prefs={prefs}
											onKfDown={(info, t, v, e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { kind: 'kf', id: c.id, effect: info.effect, param: info.param, t, y0: local(e).y, v0: v, min: info.min, max: info.max, h: Math.max(10, r.h - 18), animated: info.animated }; }} />
									))}
									<TransitionBars track={r.track} project={project} zoom={zoom} scrollX={scrollX} viewT0={viewT0} viewT1={viewT1}
										onTransDown={(info, e) => {
											e.stopPropagation();
											lanes.current?.setPointerCapture(e.pointerId);
											useEd.setState({ selectedTransition: { clipId: info.clipId, side: info.side }, selection: [], focus: 'timeline' });
											drag.current = { kind: 'trans', ...info, x0: local(e).x };
										}} />
								</div>
							))}
							<div className="tl-divider-lane" style={{ top: layout.divider }} />
							{marquee ? <div className="tl-marquee" style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} /> : null}
							{snapAt !== null ? <div className="tl-snapline" style={{ left: xOf(snapAt) }} /> : null}
							{seq.markers.map((m) => <div key={m.id} className="tl-marker-line" style={{ left: xOf(m.at) }} />)}
						</div>
						<Playhead zoom={zoom} scrollX={scrollX} width={width} height={layout.total + RULER_H} />
					</div>
				</div>
			</div>
			<ScrollBar dur={Math.max(dur, viewT1)} zoom={zoom} scrollX={scrollX} width={width} />
		</div>
	);
};

// ------------------------------------------------------------------ the strip above the tracks
const TimelineTop: React.FC<{ seq: Sequence; prefs: DisplayPrefs; setPrefs: (p: DisplayPrefs) => void; snap: boolean; linked: boolean }> = ({ seq, prefs, setPrefs, snap, linked }) => {
	const project = useProject();
	const time = useEd((s) => s.time);
	const set = useEd((s) => s.set);
	const [edit, setEdit] = useState<string | null>(null);
	const toggle = (k: keyof DisplayPrefs) => setPrefs({ ...prefs, [k]: !prefs[k] });
	return (
		<div className="tl-top">
			<div className="tl-tabs">
				{project?.sequences.map((s) => (
					<span key={s.id} className={`tl-tab${s.id === seq.id ? ' on' : ''}`} onClick={() => s.id !== seq.id && void useEd.getState().run([{ op: 'activate_sequence', id: s.id }], `Open ${s.name}`)}>{s.name}</span>
				))}
			</div>
			<div className="tl-tools">
				{edit !== null ? (
					<input className="tc-input big" autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === 'Enter') { const p = edit.split(/[:;.]/).map(Number); while (p.length < 4) p.unshift(0); const t = p[0] * 3600 + p[1] * 60 + p[2] + p[3] / seq.fps; if (Number.isFinite(t)) useEd.getState().seek(t); setEdit(null); } }} />
				) : <span className="tc big tc-blue" onClick={() => setEdit(tc(time, seq.fps))} title="Playhead position (click to type)">{tc(time, seq.fps)}</span>}
				<button className={`tbtn${snap ? ' on' : ''}`} title="Snap in Timeline (S)" onClick={() => { set({ snap: !snap }); savePref('snap', !snap); }}><Icon name="magnet" /></button>
				<button className={`tbtn${linked ? ' on' : ''}`} title="Linked Selection" onClick={() => { set({ linkedSelection: !linked }); savePref('linked', !linked); }}><Icon name="link" /></button>
				<button className="tbtn" title="Add Marker (M)" onClick={A.addMarker}><Icon name="marker" /></button>
				<button className="tbtn" title="Timeline Display Settings" onClick={(e) => openMenu(e, [
					{ label: 'Show Video Thumbnails', checked: prefs.thumbs, run: () => toggle('thumbs') },
					{ label: 'Show Video Names', checked: prefs.names, run: () => toggle('names') },
					{ label: 'Show Audio Waveform', checked: prefs.waves, run: () => toggle('waves') },
					{ label: 'Show Keyframes', checked: prefs.keyframes, run: () => toggle('keyframes') },
					{ label: 'Show FX Badges', checked: prefs.fx, run: () => toggle('fx') },
					{ sep: true },
					{ label: 'Expand All Tracks', run: () => void useEd.getState().run(allTracks(seq).map((t) => ({ op: 'set_track', id: t.id, height: 90 } as SeqOp)), 'Expand All Tracks') },
					{ label: 'Minimize All Tracks', run: () => void useEd.getState().run(allTracks(seq).map((t) => ({ op: 'set_track', id: t.id, height: 26 } as SeqOp)), 'Minimize All Tracks') },
				])}><Icon name="wrench" /></button>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ track header
const TrackHeader: React.FC<{ row: Row; seq: Sequence; onResize: (e: React.PointerEvent) => void; onResizeMove: (e: React.PointerEvent) => void; onResizeUp: (e: React.PointerEvent) => void }> = ({ row, seq, onResize, onResizeMove, onResizeUp }) => {
	const t = row.track;
	const targets = useEd((s) => s.targets);
	const patchV = useEd((s) => s.patchV), patchA = useEd((s) => s.patchA), offV = useEd((s) => s.patchOffV), offA = useEd((s) => s.patchOffA);
	const src = useEd((s) => s.sourceItem);
	const run = useEd((s) => s.run);
	const set = useEd((s) => s.set);
	const isV = row.kind === 'video';
	const patched = isV ? patchV === t.id : patchA === t.id;
	const off = isV ? offV : offA;
	const targeted = targets.includes(t.id);
	const srcLabel = isV ? 'V1' : 'A1';
	const menu: MenuItem[] = [
		{ label: `Add ${isV ? 'Video' : 'Audio'} Track`, run: () => void run([{ op: 'add_track', kind: row.kind }], 'Add Track') },
		{ label: 'Delete Track', disabled: t.clips.length > 0, run: () => void run([{ op: 'remove_track', id: t.id }], 'Delete Track') },
		{ label: 'Rename', run: () => { const n = prompt('Track name', t.name); if (n) void run([{ op: 'set_track', id: t.id, name: n }], 'Rename Track'); } },
	];
	return (
		<div className={`tl-head ${row.kind}${targeted ? ' targeted' : ''}`} style={{ top: RULER_H + row.y, height: row.h }} onContextMenu={(e) => openMenu(e, menu)}>
			<span className={`th-patch${src && patched && !off ? ' on' : ''}`} title="Source patching: where the Source Monitor's clip goes on Insert/Overwrite (click to patch here, click again to turn off)"
				onClick={() => { if (patched) set(isV ? { patchOffV: !offV } : { patchOffA: !offA }); else set(isV ? { patchV: t.id, patchOffV: false } : { patchA: t.id, patchOffA: false }); }}>
				{src && patched ? srcLabel : ''}
			</span>
			<span className={`th-target${targeted ? ' on' : ''}`} title="Track targeting (paste, Add Edit, Up/Down, Lift/Extract act on targeted tracks)" onClick={() => set({ targets: targeted ? targets.filter((x) => x !== t.id) : [...targets, t.id] })}>{t.name}</span>
			<button className={`th-btn${t.syncLock ? ' on' : ''}`} title="Toggle Sync Lock" onClick={() => void run([{ op: 'set_track', id: t.id, syncLock: !t.syncLock }], 'Sync Lock')}><Icon name={t.syncLock ? 'sync' : 'syncOff'} size={14} /></button>
			<button className={`th-btn${t.locked ? ' on warn' : ''}`} title="Toggle Track Lock" onClick={() => void run([{ op: 'set_track', id: t.id, locked: !t.locked }], 'Track Lock')}><Icon name={t.locked ? 'lock' : 'unlock'} size={14} /></button>
			{isV ? (
				<button className={`th-btn${t.hidden ? ' warn' : ''}`} title="Toggle Track Output" onClick={() => void run([{ op: 'set_track', id: t.id, hidden: !t.hidden }], 'Track Output')}><Icon name={t.hidden ? 'eyeOff' : 'eye'} size={14} /></button>
			) : (
				<>
					<button className={`th-btn txt${t.muted ? ' on mute' : ''}`} title="Mute Track" onClick={() => void run([{ op: 'set_track', id: t.id, muted: !t.muted }], 'Mute')}>M</button>
					<button className={`th-btn txt${t.solo ? ' on solo' : ''}`} title="Solo Track" onClick={() => void run([{ op: 'set_track', id: t.id, solo: !t.solo }], 'Solo')}>S</button>
				</>
			)}
			{row.h >= 60 ? <span className="th-name">{isV ? `Video ${seq.videoTracks.indexOf(t) + 1}` : `Audio ${seq.audioTracks.indexOf(t) + 1}`}{!isV && t.volume ? ` · ${t.volume > 0 ? '+' : ''}${t.volume} dB` : ''}</span> : null}
			<div className="th-resize" onPointerDown={onResize} onPointerMove={onResizeMove} onPointerUp={onResizeUp} title="Drag to change the track height" />
		</div>
	);
};

// ------------------------------------------------------------------ a clip
interface Band { effect: string; param: string; min: number; max: number; animated: boolean }
function bandOf(c: Clip, kind: 'video' | 'audio'): Band | null {
	const e = c.effects.find((x) => x.type === (kind === 'video' ? 'opacity' : 'volume'));
	if (!e) return null;
	const param = kind === 'video' ? 'opacity' : 'level';
	return { effect: e.id, param, min: kind === 'video' ? 0 : -40, max: kind === 'video' ? 100 : 15, animated: isAnimated(e.params[param]) };
}

const ClipView: React.FC<{ clip: Clip; row: Row; project: Project; seq: Sequence; zoom: number; scrollX: number; width: number; selected: boolean; prefs: DisplayPrefs; onKfDown: (b: Band, t: number, v: number, e: React.PointerEvent) => void }> = ({ clip: c, row, project, seq, zoom, scrollX, width, selected, prefs, onKfDown }) => {
	const dir = useEd((s) => s.dir), mark = useEd((s) => s.review?.marks[c.id]);
	const it = itemById(project, c.itemId);
	const x = c.start * zoom - scrollX, w = Math.max(2, c.duration * zoom);
	const color = clipColor(c, project, row.kind);
	const fxAdded = c.effects.some((e) => !EFFECT_BY_TYPE[e.type]?.fixed) || c.effects.some((e) => EFFECT_BY_TYPE[e.type]?.fixed && Object.keys(e.params).some((k) => k !== 'gain'));
	const linked = c.linkId ? (row.kind === 'video' ? ' [V]' : ' [A]') : '';
	const speed = Math.abs(c.speed - 1) > 1e-3 || c.reverse ? ` [${c.reverse ? '-' : ''}${Math.round(c.speed * 1000) / 10}%]` : '';
	const name = c.name || it?.name || c.id;
	const strip = useStrip(dir, row.kind === 'video' && prefs.thumbs && row.h >= 34 && it?.kind === 'video' ? it.path : undefined);
	const band = prefs.keyframes && row.h >= 58 ? bandOf(c, row.kind) : null;
	const thumbStyle: React.CSSProperties = {};
	if (strip?.url && it?.duration && dir) {
		const fullW = (w * it.duration) / Math.max(0.01, c.duration * c.speed);
		thumbStyle.backgroundImage = `url(${useEd.getState().assetBase}${strip.url.split('/').map(encodeURIComponent).join('/')})`;
		thumbStyle.backgroundSize = `${fullW}px 100%`;
		thumbStyle.backgroundPositionX = `${-(c.srcIn / it.duration) * fullW}px`;
	} else if (it?.kind === 'color') thumbStyle.background = it.color;
	return (
		<div className={`tl-clip ${row.kind}${selected ? ' sel' : ''}${c.enabled ? '' : ' off'}${mark ? ` rv-${mark}` : ''}`} style={{ left: x, width: w, ['--clip' as string]: color }} title={`${name}${linked}${speed}\n${tc(c.start, seq.fps)} – ${tc(c.start + c.duration, seq.fps)}${c.meta.reason ? `\n${c.meta.reason}` : ''}`}>
			{row.kind === 'video' && (strip?.url || it?.kind === 'color') ? <div className="clip-thumbs" style={thumbStyle} /> : null}
			{row.kind === 'audio' && prefs.waves && it?.path && row.h >= 30 ? <Wave dir={dir} path={it.path} clip={c} zoom={zoom} scrollX={scrollX} width={width} h={row.h} /> : null}
			<div className="clip-label">
				{prefs.fx ? <span className={`fx-badge${fxAdded ? ' on' : ''}`}>fx</span> : null}
				{prefs.names || row.kind === 'audio' ? <span className="clip-name">{name}{linked}{speed}</span> : null}
			</div>
			{band ? <RubberBand clip={c} band={band} zoom={zoom} h={row.h} kind={row.kind} onKfDown={onKfDown} /> : null}
		</div>
	);
};

const Wave: React.FC<{ dir: string | null; path: string; clip: Clip; zoom: number; scrollX: number; width: number; h: number }> = ({ dir, path, clip: c, zoom, scrollX, width, h }) => {
	const peaks = usePeaks(dir, path);
	const ref = useRef<HTMLCanvasElement>(null);
	const x0 = Math.max(0, scrollX - c.start * zoom); // visible part, in clip px
	const x1 = Math.min(c.duration * zoom, scrollX + width - c.start * zoom);
	const vw = Math.max(0, Math.floor(x1 - x0));
	useEffect(() => {
		const cv = ref.current;
		if (!cv || !peaks || vw <= 0) return;
		cv.width = vw;
		cv.height = Math.max(8, h - 16);
		const g = cv.getContext('2d')!;
		g.clearRect(0, 0, cv.width, cv.height);
		g.fillStyle = 'rgba(255,255,255,0.55)';
		const vol = c.effects.find((e) => e.type === 'volume');
		for (let px = 0; px < vw; px++) {
			const lt = (x0 + px) / zoom;
			const src = c.srcIn + lt * c.speed;
			const i = Math.floor(src * peaks.rate);
			let p = 0;
			const span = Math.max(1, Math.ceil((c.speed * peaks.rate) / zoom));
			for (let k = i; k < i + span; k++) p = Math.max(p, peaks.peaks[k] ?? 0);
			const db = vol ? valueAt(vol.params.level, lt, 0 as number) + Number(vol.params.gain ?? 0) : 0;
			const amp = Math.min(1, p * Math.pow(10, db / 20));
			const hh = amp * cv.height;
			g.fillRect(px, cv.height - hh, 1, hh);
		}
	}, [peaks, vw, x0, zoom, h, c]);
	return <canvas ref={ref} className="clip-wave" style={{ left: x0, width: vw }} />;
};

const RubberBand: React.FC<{ clip: Clip; band: Band; zoom: number; h: number; kind: 'video' | 'audio'; onKfDown: (b: Band, t: number, v: number, e: React.PointerEvent) => void }> = ({ clip: c, band, zoom, h, onKfDown }) => {
	const e = c.effects.find((x) => x.id === band.effect)!;
	const v = e.params[band.param];
	const top = 14, H = Math.max(10, h - 18);
	const yOf = (val: number) => top + (1 - (val - band.min) / (band.max - band.min)) * H;
	const W = c.duration * zoom;
	const pts: [number, number][] = [];
	const N = Math.min(200, Math.max(2, Math.round(W / 6)));
	for (let i = 0; i <= N; i++) { const t = (i / N) * c.duration; pts.push([t * zoom, yOf(Math.min(band.max, Math.max(band.min, valueAt(v, t, (band.param === 'opacity' ? 100 : 0) as number))))]); }
	const kfs = isAnimated(v) ? v.kf : [];
	return (
		<svg className="rubber" width={W} height={h}>
			<polyline points={pts.map((p) => p.join(',')).join(' ')} onPointerDown={(ev) => { if (!kfs.length) onKfDown(band, 0, valueAt(v, 0, (band.param === 'opacity' ? 100 : 0) as number), ev); }} />
			{kfs.map((k) => <rect key={k.t} x={k.t * zoom - 3.5} y={yOf(Number(k.v)) - 3.5} width={7} height={7} transform={`rotate(45 ${k.t * zoom} ${yOf(Number(k.v))})`} onPointerDown={(ev) => onKfDown(band, k.t, Number(k.v), ev)}><title>{`${k.t.toFixed(2)} s: ${Number(k.v).toFixed(1)}`}</title></rect>)}
		</svg>
	);
};

/** Transition bars over cuts and clip ends: click to select, drag edges to resize duration, drag body to shift alignment. */
const TransitionBars: React.FC<{
	track: Track; project: Project; zoom: number; scrollX: number; viewT0: number; viewT1: number;
	onTransDown: (info: { clipId: string; side: 'in' | 'out'; type: string; mode: 'l' | 'r' | 'move'; dur0: number; align0: 'center' | 'start' | 'end'; hasPrev: boolean; maxDur: number }, e: React.PointerEvent) => void;
}> = ({ track, project, zoom, scrollX, viewT0, viewT1, onTransDown }) => {
	const sel = useEd((s) => s.selectedTransition);
	const itemsMap = useMemo(() => new Map(project.items.map((i) => [i.id, i])), [project.items]);
	const bars: React.ReactNode[] = [];
	for (const c of track.clips) {
		if (c.start > viewT1 + 2 || c.start + c.duration < viewT0 - 2) continue;
		for (const side of ['in', 'out'] as const) {
			const t = side === 'in' ? c.tIn : c.tOut;
			if (!t) continue;
			const prev = side === 'in' ? track.clips.find((k) => Math.abs(k.start + k.duration - c.start) < 1e-3) : undefined;
			const hasPrev = !!prev;
			let s0: number;
			if (side === 'in') s0 = prev ? c.start - (t.align === 'center' ? t.duration / 2 : t.align === 'end' ? t.duration : 0) : c.start;
			else s0 = c.start + c.duration - t.duration;
			const on = sel?.clipId === c.id && sel.side === side;
			const hs = transitionHandleStatus(track, c, itemsMap, side);
			const maxDur = Math.min(30, prev ? Math.min(c.duration, prev.duration) * 2 : c.duration);
			const baseInfo = { clipId: c.id, side, type: t.type, dur0: t.duration, align0: t.align, hasPrev, maxDur };
			const label = TRANSITION_BY_TYPE[t.type]?.name ?? t.type;
			const tip = `${label} · ${t.duration.toFixed(2)} s${hasPrev ? ` · ${t.align} at cut` : ''}${hs.insufficient ? '\nWarning: insufficient media handles — boundary frames repeated' : ''}\nDrag edges to adjust duration${hasPrev ? '; drag body to change alignment' : ''}`;
			const showL = side === 'out' || (hasPrev && t.align !== 'start');
			const showR = side === 'in' && (!hasPrev || t.align !== 'end');
			bars.push(
				<div key={`${c.id}${side}`} className={`tl-trans${on ? ' sel' : ''}${hs.insufficient ? ' repeat' : ''}`} style={{ left: s0 * zoom - scrollX, width: Math.max(10, t.duration * zoom) }} title={tip}
					onPointerDown={(e) => { if (e.button === 0) onTransDown({ ...baseInfo, mode: 'move' }, e); }}
					onContextMenu={(e) => openMenu(e, [
						{ label: 'Clear', run: () => void useEd.getState().run([{ op: 'set_transition', id: c.id, side, type: null }], 'Remove transition') },
						{ sep: true },
						...[0.5, 1, 1.5, 2].map((d) => ({ label: `Duration ${d} s`, run: () => void useEd.getState().run([{ op: 'set_transition', id: c.id, side, type: t.type, duration: d }], 'Transition duration') })),
						...(hasPrev ? [
							{ sep: true as const },
							...(['center', 'start', 'end'] as const).map((al) => ({ label: al === 'center' ? 'Center at Cut' : al === 'start' ? 'Start at Cut' : 'End at Cut', checked: t.align === al, run: () => void useEd.getState().run([{ op: 'set_transition', id: c.id, side: 'in', type: t.type, align: al }], `Transition alignment (${al})`) })),
						] : []),
					])}>
					{showL ? <span className="tr-edge l" onPointerDown={(e) => { if (e.button === 0) onTransDown({ ...baseInfo, mode: 'l' }, e); }} /> : null}
					<span>{label}</span>
					{showR ? <span className="tr-edge r" onPointerDown={(e) => { if (e.button === 0) onTransDown({ ...baseInfo, mode: 'r' }, e); }} /> : null}
				</div>,
			);
		}
	}
	return <>{bars}</>;
};

// ------------------------------------------------------------------ ruler, playhead, scrollbar
const Ruler: React.FC<{ seq: Sequence; zoom: number; scrollX: number; width: number; onMarkerDown: (id: string, e: React.PointerEvent) => void }> = ({ seq, zoom, scrollX, width, onMarkerDown }) => {
	const selMarker = useEd((s) => s.selectedMarker);
	const steps = [1 / seq.fps, 2 / seq.fps, 5 / seq.fps, 10 / seq.fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
	const major = steps.find((s) => s * zoom >= 70) ?? 600;
	const minor = major / (major >= 1 ? 5 : 2);
	const t0 = Math.floor(scrollX / zoom / major) * major;
	const ticks: React.ReactNode[] = [];
	for (let t = t0; (t - t0) * zoom < width + major * zoom * 2; t += minor) {
		const x = t * zoom - scrollX;
		const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
		ticks.push(<div key={t.toFixed(4)} className={`rt ${isMajor ? 'major' : ''}`} style={{ left: x }}>{isMajor ? <span>{tc(t, seq.fps).replace(/^00:/, '')}</span> : null}</div>);
	}
	const COLORS: Record<string, string> = { green: '#4caf50', red: '#e53935', purple: '#8e24aa', orange: '#fb8c00', yellow: '#fdd835', white: '#eeeeee', blue: '#1e88e5', cyan: '#00acc1' };
	return (
		<div className="tl-ruler" style={{ height: RULER_H }}>
			{ticks}
			{seq.inPoint !== null || seq.outPoint !== null ? <div className="ruler-io" style={{ left: (seq.inPoint ?? 0) * zoom - scrollX, width: Math.max(2, ((seq.outPoint ?? seqDuration(seq)) - (seq.inPoint ?? 0)) * zoom) }} /> : null}
			{seq.markers.map((m) => (
				<div key={m.id} className={`ruler-marker${selMarker === m.id ? ' sel' : ''}`} style={{ left: m.at * zoom - scrollX, ['--mk' as string]: COLORS[m.color], width: m.duration ? m.duration * zoom : undefined }} title={`${m.name || 'Marker'}${m.comment ? `\n${m.comment}` : ''}`}
					onPointerDown={(e) => onMarkerDown(m.id, e)} onDoubleClick={(e) => { e.stopPropagation(); useEd.setState({ selectedMarker: m.id, dialog: 'marker' }); }} />
			))}
		</div>
	);
};

const Playhead: React.FC<{ zoom: number; scrollX: number; width: number; height: number }> = ({ zoom, scrollX, width, height }) => {
	const time = useEd((s) => s.time);
	const playing = useEd((s) => s.playing);
	const x = time * zoom - scrollX;
	useEffect(() => { if (playing && (x > width - 10 || x < 0)) useEd.setState({ scrollX: Math.max(0, time * zoom - 40) }); }, [playing, x, width, time, zoom]);
	if (x < -2 || x > width + 2) return null;
	return <div className="tl-playhead" style={{ left: x, height }}><div className="ph-head" /></div>;
};

const ScrollBar: React.FC<{ dur: number; zoom: number; scrollX: number; width: number }> = ({ dur, zoom, scrollX, width }) => {
	const total = Math.max(width, (dur + 10) * zoom);
	const thumbW = Math.max(30, (width / total) * width);
	const left = (scrollX / total) * width;
	const d = useRef<{ x: number; s: number; mode: 'move' | 'l' | 'r'; z: number } | null>(null);
	return (
		<div className="tl-scroll" style={{ marginLeft: HEADER_W }}>
			<div className="ts-thumb" style={{ left, width: thumbW }}
				onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); const r = (e.target as HTMLElement).getBoundingClientRect(); const mode = e.clientX - r.left < 8 ? 'l' : r.right - e.clientX < 8 ? 'r' : 'move'; d.current = { x: e.clientX, s: scrollX, mode, z: zoom }; }}
				onPointerMove={(e) => {
					const s = d.current;
					if (!s) return;
					const dx = e.clientX - s.x;
					if (s.mode === 'move') useEd.setState({ scrollX: Math.max(0, s.s + (dx / width) * total) });
					else { const nw = Math.max(20, thumbW + (s.mode === 'r' ? dx : -dx)); const z = Math.min(2000, Math.max(1, (s.z * thumbW) / nw)); useEd.setState({ zoom: z }); }
				}}
				onPointerUp={() => { d.current = null; }} />
		</div>
	);
};

// ------------------------------------------------------------------ right-click on a clip
function clipMenu(c: Clip, track: Track, project: Project): MenuItem[] {
	const st = useEd.getState;
	const it = itemById(project, c.itemId);
	return [
		{ label: 'Cut', keys: 'Ctrl+X', run: () => A.copySelection(true) },
		{ label: 'Copy', keys: 'Ctrl+C', run: () => A.copySelection() },
		{ label: 'Paste Attributes…', keys: 'Ctrl+Alt+V', disabled: !st().clipboard, run: A.pasteAttributes },
		{ label: 'Clear', keys: 'Backspace', run: () => A.deleteSelection(false) },
		{ label: 'Ripple Delete', keys: 'Shift+Delete', run: () => A.deleteSelection(true) },
		{ sep: true },
		{ label: 'Enable', checked: c.enabled, keys: 'Shift+E', run: A.toggleEnable },
		{ label: c.linkId ? 'Unlink' : 'Link', keys: 'Ctrl+L', run: A.linkToggle },
		{ label: c.groupId ? 'Ungroup' : 'Group', run: () => A.group(!c.groupId) },
		{ sep: true },
		{ label: 'Speed/Duration…', keys: 'Ctrl+R', run: () => useEd.setState({ dialog: 'speed' }) },
		...(track.kind === 'audio' ? [{ label: 'Audio Gain…', keys: 'G', run: () => useEd.setState({ dialog: 'gain' }) }] : []),
		...(track.kind === 'video' ? [{ label: 'Set to Frame Size', checked: c.fit === 'fit', run: () => void st().run([{ op: 'set_clip', id: c.id, fit: 'fit', alone: true }], 'Set to Frame Size') }, { label: 'Scale to Fill Frame', checked: c.fit === 'fill', run: () => void st().run([{ op: 'set_clip', id: c.id, fit: 'fill', alone: true }], 'Scale to Fill') }, { label: 'Add Frame Hold', run: () => void st().run([{ op: 'frame_hold', id: c.id, at: st().time, mode: 'add' }], 'Add Frame Hold') }] : []),
		{ label: 'Nest…', run: A.nest },
		{ sep: true },
		{ label: 'Label', sub: Object.keys(LABELS).map((l) => ({ label: l[0].toUpperCase() + l.slice(1), checked: c.label === l, run: () => void st().run(st().selection.map((id) => ({ op: 'set_clip', id, label: l, alone: true } as SeqOp)), 'Label') })) },
		{ label: 'Rename…', run: () => { const n = prompt('Clip name', c.name); if (n) void st().run([{ op: 'set_clip', id: c.id, name: n, alone: true }], 'Rename'); } },
		...(it ? [{ label: 'Reveal in Project', run: () => useEd.setState({ itemSelection: [it.id], focus: 'project' }) }, { label: 'Open in Source Monitor', run: () => st().openSource(it.id) }] : []),
	];
}
