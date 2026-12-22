/**
 * Source Monitor and Program Monitor. Both are Remotion Players: the Program plays the active sequence through the same
 * renderer the export uses; the Source plays one project item. Under each: time display, a mini time ruler with the
 * In/Out range and markers, and Premiere's default button bar.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { SequenceVideo, SourceVideo, cameraViewAt, fixedEffect } from '@cls/engine/src/seq/render';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { activeSequence, allTracks, type Clip, type Sequence } from '@cls/engine/src/seq/schema';
import { seqDuration, type SeqOp } from '../../../shared/seqops';
import * as A from '../actions';
import { useLiveAudioPreview } from '../audioPreview';
import { Icon } from '../icons';
import { findClip, itemById, parseTc, savePref, seqNow, tc, useEd, useProject, useSeq } from '../store';
import { finishPick, styleZoomTarget, toStage } from '../quick';
import { dropQuick } from './Library';

// ------------------------------------------------------------------ shared bits
function useFit(ref: React.RefObject<HTMLDivElement | null>, ratio: number, zoom: number | 'fit') {
	const [size, setSize] = useState({ w: 320, h: 180 });
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const ro = new ResizeObserver(() => {
			const W = el.clientWidth - 8, H = el.clientHeight - 8;
			let w = W, h = W / ratio;
			if (h > H) { h = H; w = H * ratio; }
			if (zoom !== 'fit') { w = w * zoom; h = h * zoom; }
			const minW = Math.min(160, Math.max(80, Math.floor(W)));
			const minH = Math.max(45, Math.floor(minW / ratio));
			setSize({ w: Math.max(minW, Math.floor(w)), h: Math.max(minH, Math.floor(h)) });
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, [ref, ratio, zoom]);
	return size;
}

const TimeBox: React.FC<{ t: number; fps: number; onSet: (t: number) => void; cls?: string }> = ({ t, fps, onSet, cls }) => {
	const [edit, setEdit] = useState<string | null>(null);
	if (edit !== null)
		return <input className={`tc-input ${cls ?? ''}`} autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={() => setEdit(null)} onKeyDown={(e) => {
			if (e.key === 'Enter') { const rel = /^[+-]\d+$/.test(edit.trim()) ? t + Number(edit.trim()) / fps : parseTc(edit, fps); if (rel !== null) onSet(Math.max(0, rel)); setEdit(null); }
			if (e.key === 'Escape') setEdit(null);
		}} />;
	return <span className={`tc ${cls ?? ''}`} title="Click to type a timecode (or +/- frames)" onClick={() => setEdit(tc(t, fps))}>{tc(t, fps)}</span>;
};

/** The thin ruler under a monitor: playhead, In/Out range, markers; click or drag to scrub. */
const MiniRuler: React.FC<{ t: number; dur: number; inP: number | null; outP: number | null; markers?: { at: number; color: string }[]; onSeek: (t: number) => void }> = ({ t, dur, inP, outP, markers = [], onSeek }) => {
	const ref = useRef<HTMLDivElement>(null);
	const at = (x: number) => { const r = ref.current!.getBoundingClientRect(); return Math.min(dur, Math.max(0, ((x - r.left) / r.width) * dur)); };
	const pct = (s: number) => `${(s / Math.max(dur, 1e-6)) * 100}%`;
	return (
		<div className="mini-ruler" ref={ref} onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); onSeek(at(e.clientX)); }} onPointerMove={(e) => { if (e.buttons & 1) onSeek(at(e.clientX)); }}>
			{inP !== null || outP !== null ? <div className="mr-range" style={{ left: pct(inP ?? 0), width: pct((outP ?? dur) - (inP ?? 0)) }} /> : null}
			{markers.map((m, i) => <div key={i} className="mr-marker" style={{ left: pct(m.at), background: m.color }} />)}
			<div className="mr-head" style={{ left: pct(t) }} />
		</div>
	);
};

const Btn: React.FC<{ icon: string; title: string; onClick: () => void; on?: boolean; disabled?: boolean }> = ({ icon, title, onClick, on, disabled }) => (
	<button className={`mbtn${on ? ' on' : ''}`} title={title} onClick={onClick} disabled={disabled}><Icon name={icon} /></button>
);

const MARKER_COLORS: Record<string, string> = { green: '#4caf50', red: '#e53935', purple: '#8e24aa', orange: '#fb8c00', yellow: '#fdd835', white: '#eeeeee', blue: '#1e88e5', cyan: '#00acc1' };

/** Detect when any <video> inside a monitor stage is buffering/seeking for > 180 ms so we show a subtle indicator instead of a confusing black frame. */
function useBuffering(stageRef: React.RefObject<HTMLDivElement | null>): boolean {
	const [buffering, setBuffering] = useState(false);
	useEffect(() => {
		const root = stageRef.current;
		if (!root) return;
		const pending = new Set<EventTarget>();
		let timer: ReturnType<typeof setTimeout> | null = null;
		const schedule = () => {
			if (timer || pending.size === 0) return;
			timer = setTimeout(() => { timer = null; if (pending.size > 0) setBuffering(true); }, 180);
		};
		const clearIfDone = () => {
			if (pending.size === 0) {
				if (timer) { clearTimeout(timer); timer = null; }
				setBuffering(false);
			}
		};
		const onWait = (e: Event) => {
			if (!(e.target instanceof HTMLVideoElement)) return;
			pending.add(e.target);
			schedule();
		};
		const onReady = (e: Event) => {
			if (!(e.target instanceof HTMLVideoElement)) return;
			pending.delete(e.target);
			clearIfDone();
		};
		for (const ev of ['waiting', 'stalled', 'seeking', 'loadstart']) root.addEventListener(ev, onWait, true);
		for (const ev of ['canplay', 'canplaythrough', 'playing', 'seeked', 'loadeddata', 'emptied', 'error']) root.addEventListener(ev, onReady, true);
		return () => {
			if (timer) clearTimeout(timer);
			for (const ev of ['waiting', 'stalled', 'seeking', 'loadstart']) root.removeEventListener(ev, onWait, true);
			for (const ev of ['canplay', 'canplaythrough', 'playing', 'seeked', 'loadeddata', 'emptied', 'error']) root.removeEventListener(ev, onReady, true);
		};
	}, [stageRef]);
	return buffering;
}

const ResSelect: React.FC = () => {
	const res = useEd((s) => s.playbackRes);
	return (
		<select
			className="mon-res"
			value={String(res)}
			onChange={(e) => {
				const v = Number(e.target.value) as 1 | 0.5 | 0.25;
				useEd.setState({ playbackRes: v, status: `Playback resolution: ${v === 1 ? 'Full' : v === 0.5 ? '1/2' : '1/4'}` });
				savePref('playRes', v);
			}}
			title="Select Playback Resolution (lower for smoother playback on 4K or heavy effects)"
		>
			<option value="1">Full</option>
			<option value="0.5">1/2</option>
			<option value="0.25">1/4</option>
		</select>
	);
};

// ------------------------------------------------------------------ Program Monitor
export const ProgramMonitor: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const assetBase = useEd((s) => s.assetBase);
	const rate = useEd((s) => s.rate);
	const time = useEd((s) => s.time);
	const playing = useEd((s) => s.playing);
	const trimMode = useEd((s) => s.trimMode);
	const safe = useEd((s) => s.safeMargins);
	const playbackRes = useEd((s) => s.playbackRes);
	const offlineItems = useEd((s) => s.offlineItems);
	const set = useEd((s) => s.set);
	const [zoom, setZoom] = useState<number | 'fit'>('fit');
	const box = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const player = useRef<PlayerRef>(null);
	const buffering = useBuffering(stageRef);
	const ratio = seq ? seq.width / seq.height : 16 / 9;
	const size = useFit(box, ratio, zoom);
	const fps = seq?.fps ?? 30;
	const dur = seq ? seqDuration(seq) : 0;
	const frames = Math.max(1, Math.round(dur * fps) + 1);

	// Runs whenever a new Player mounts (first open, workspace switch, leaving Trim mode): bring it to the playhead and
	// hook its events, or it shows frame 0 under a timecode that says otherwise and playback stops moving the playhead.
	useEffect(() => {
		const p = player.current;
		if (!p) return;
		p.seekTo(Math.max(0, Math.round(useEd.getState().time * fps)));
		(window as unknown as { __program?: PlayerRef }).__program = p; // for tests (like window.__ed)
		const onFrame = (e: { detail: { frame: number } }) => useEd.setState({ time: e.detail.frame / fps });
		const onPlay = () => useEd.setState({ playing: true });
		const onPause = () => useEd.setState({ playing: false });
		p.addEventListener('frameupdate', onFrame);
		p.addEventListener('play', onPlay);
		p.addEventListener('pause', onPause);
		set({
			seek: (t) => { player.current?.seekTo(Math.max(0, Math.round(t * fps))); useEd.setState({ time: Math.max(0, t) }); },
			playPause: (want) => { const pl = player.current; if (!pl) return; const on = pl.isPlaying(); if (want === undefined) pl.toggle(); else if (want && !on) pl.play(); else if (!want && on) pl.pause(); },
		});
		return () => { p.removeEventListener('frameupdate', onFrame); p.removeEventListener('play', onPlay); p.removeEventListener('pause', onPause); };
	}, [fps, set, !!seq, trimMode]);

	// Live Web Audio playback engine renders all clip audio effects, panner, reverse, and pitch in real time.
	useLiveAudioPreview(project, seq, assetBase, playing && !trimMode, time, rate, trimMode);
	const offlineNow = useMemo(() => {
		if (!seq || !offlineItems.length) return false;
		const off = new Set(offlineItems);
		return allTracks(seq).some((tr) => !tr.hidden && !tr.muted && tr.clips.some((c) => c.enabled && c.itemId && off.has(c.itemId) && time >= c.start && time < c.start + c.duration));
	}, [seq, offlineItems, time]);
	const inputProps = useMemo(() => (project ? { project, assetBase, noAudio: true } : null), [project, assetBase]);
	if (!project || !seq || !inputProps) return <div className="panel-empty">No sequence</div>;
	const onSeek = (t: number) => useEd.getState().seek(t);
	return (
		<div className="monitor" onPointerDown={() => set({ focus: 'program' })}>
			<div className="mon-head"><span className="mon-title">{seq.name}</span>{trimMode ? <span className="mon-badge">Trim mode</span> : null}</div>
			{trimMode ? <TrimView seq={seq} /> : (
				<div className="mon-stage-wrap" ref={box}>
					<div className="mon-stage" ref={stageRef} style={{ width: size.w, height: size.h }}>
						<div className="mon-player-wrap" style={{ width: size.w, height: size.h, overflow: 'hidden' }}>
							<Player
								ref={player}
								component={SequenceVideo}
								inputProps={inputProps}
								durationInFrames={frames}
								initialFrame={Math.min(frames - 1, Math.max(0, Math.round(useEd.getState().time * fps)))}
								fps={fps}
								compositionWidth={seq.width}
								compositionHeight={seq.height}
								playbackRate={Math.max(-4, Math.min(4, rate || 1))}
								style={{
									width: Math.max(80, Math.round(size.w * playbackRes)),
									height: Math.max(45, Math.round(size.h * playbackRes)),
									background: '#000',
									...(playbackRes < 1 ? { transform: `scale(${1 / playbackRes})`, transformOrigin: '0 0', willChange: 'transform' } : {}),
									...(playbackRes <= 0.25 ? { imageRendering: 'pixelated' as const } : {}),
								}}
								acknowledgeRemotionLicense
								clickToPlay={false}
								doubleClickToFullscreen={false}
								spaceKeyToPlayOrPause={false}
								// Sound comes from the live audio engine (audioPreview.ts), not the Player (its props say noAudio). Muted, the
								// Player doesn't wake its own AudioContext on every play: that wait (~200 ms on Windows) was the play lag.
								initiallyMuted
								numberOfSharedAudioTags={0}
							/>
						</div>
						<ProgramOverlay seq={seq} w={size.w} h={size.h} />
						{offlineNow ? <div className="mon-offline">MEDIA OFFLINE — relink missing file in Project panel</div> : null}
						{buffering ? <div className="mon-buffering"><span className="mon-spin" /> Buffering…</div> : null}
						{safe ? <div className="safe-margins"><div className="safe-action" /><div className="safe-title" /></div> : null}
					</div>
				</div>
			)}
			<div className="mon-bar">
				<TimeBox t={time} fps={fps} onSet={onSeek} cls="tc-blue" />
				<select className="mon-zoom" value={String(zoom)} onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))} title="Select Zoom Level">
					{['fit', '0.25', '0.5', '0.75', '1', '1.5', '2'].map((z) => <option key={z} value={z}>{z === 'fit' ? 'Fit' : `${Number(z) * 100}%`}</option>)}
				</select>
				<ResSelect />
				<span className="grow" />
				<span className="tc dim" title="Duration (In to Out, or the whole sequence)">{tc(seq.inPoint !== null || seq.outPoint !== null ? (seq.outPoint ?? dur) - (seq.inPoint ?? 0) : dur, fps)}</span>
			</div>
			<MiniRuler t={time} dur={Math.max(dur, 0.1)} inP={seq.inPoint} outP={seq.outPoint} markers={seq.markers.map((m) => ({ at: m.at, color: MARKER_COLORS[m.color] }))} onSeek={onSeek} />
			<div className="mon-buttons">
				<Btn icon="marker" title="Add Marker (M)" onClick={A.addMarker} />
				<Btn icon="in" title="Mark In (I)" onClick={() => { set({ focus: 'program' }); void A.markIn('in'); }} />
				<Btn icon="out" title="Mark Out (O)" onClick={() => { set({ focus: 'program' }); void A.markIn('out'); }} />
				<Btn icon="goIn" title="Go to In (Shift+I)" onClick={() => seq.inPoint !== null && onSeek(seq.inPoint)} />
				<Btn icon="stepBack" title="Step Back 1 Frame (Left)" onClick={() => onSeek(Math.max(0, time - 1 / fps))} />
				<Btn icon={playing ? 'pause' : 'play'} title="Play-Stop Toggle (Space)" onClick={() => { useEd.setState({ rate: 1 }); useEd.getState().playPause(); }} />
				<Btn icon="stepFwd" title="Step Forward 1 Frame (Right)" onClick={() => onSeek(time + 1 / fps)} />
				<Btn icon="goOut" title="Go to Out (Shift+O)" onClick={() => seq.outPoint !== null && onSeek(seq.outPoint)} />
				<span className="sep" />
				<Btn icon="lift" title="Lift (;)" onClick={() => A.liftExtract('lift')} />
				<Btn icon="extract" title="Extract (')" onClick={() => A.liftExtract('extract')} />
				<span className="sep" />
				<Btn icon="safe" title="Safe Margins" on={safe} onClick={() => set({ safeMargins: !safe })} />
				<Btn icon="trim" title="Trim Edit (Shift+T)" on={trimMode} onClick={() => set({ trimMode: !trimMode })} />
			</div>
		</div>
	);
};

/** Bounding boxes on the Program Monitor: drag to move, corners to scale, Type and shape tools to draw. */
const ProgramOverlay: React.FC<{ seq: Sequence; w: number; h: number }> = ({ seq, w, h }) => {
	const selection = useEd((s) => s.selection);
	const tool = useEd((s) => s.tool);
	const time = useEd((s) => s.time);
	const project = useProject();
	const k = w / seq.width;
	const [draw, setDraw] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const ref = useRef<HTMLDivElement>(null);
	const toSeq = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; };

	// the selected visible clip under the playhead
	const sel = selection.map((id) => findClip(seq, id)).find((f) => f && f.track.kind === 'video' && time >= f.clip.start && time < f.clip.start + f.clip.duration);
	const boxes: React.ReactNode[] = [];
	if (sel && tool === 'select') {
		const c = sel.clip;
		const lt = time - c.start;
		if (c.graphic) {
			for (const l of c.graphic.layers) {
				const bw = l.type === 'text' ? Math.max(40, (l.text.length * l.style.size) * 0.55) : l.w, bh = l.type === 'text' ? l.style.size * 1.25 : l.h;
				const bx = l.type === 'text' ? (l.style.align === 'left' ? l.x : l.style.align === 'right' ? l.x - bw : l.x - bw / 2) : l.x, by = l.type === 'text' ? l.y - bh / 2 : l.y;
				boxes.push(<DragBox key={l.id} x={bx * k} y={by * k} w={bw * k} h={bh * k} label={l.name}
					onMove={(dx, dy, done) => {
						const layers = c.graphic!.layers.map((q) => (q.id === l.id ? { ...q, x: q.x + dx / k, y: q.y + dy / k } : q));
						const op: SeqOp = { op: 'set_clip', id: c.id, graphic: { layers }, alone: true };
						if (done) void useEd.getState().run([op], 'Move layer'); else useEd.getState().preview([op]);
					}}
					onScale={l.type === 'text' ? undefined : (sx, sy, done) => {
						const layers = c.graphic!.layers.map((q) => (q.id === l.id && q.type !== 'text' ? { ...q, w: Math.max(4, q.w * sx), h: Math.max(4, q.h * sy) } : q));
						const op: SeqOp = { op: 'set_clip', id: c.id, graphic: { layers }, alone: true };
						if (done) void useEd.getState().run([op], 'Resize layer'); else useEd.getState().preview([op]);
					}}
					onDouble={l.type === 'text' ? () => { const txt = prompt('Text', l.text); if (txt !== null) void useEd.getState().run([{ op: 'set_clip', id: c.id, graphic: { layers: c.graphic!.layers.map((q) => (q.id === l.id ? { ...q, text: txt } : q)) }, alone: true }], 'Edit text'); } : undefined} />);
			}
		} else if (c.component) {
			const b = c.component.box;
			// Stage-space effects (highlights, spotlight, arrows…) sit under the zoom: show the box where the camera puts it,
			// and turn pointer moves back into stage % (a 1 px drag at 2× zoom is half a pixel of stage).
			let zk = 1, ox = 0, oy = 0;
			if (c.component.space === 'stage') {
				const v = cameraViewAt(seq, new Map((project?.items ?? []).map((i) => [i.id, i])), time);
				zk = Math.max(1, Math.min(100 / v.w, 100 / v.h));
				const cx = Math.min(100 - 50 / zk, Math.max(50 / zk, v.x + v.w / 2)), cy = Math.min(100 - 50 / zk, Math.max(50 / zk, v.y + v.h / 2));
				ox = 50 - zk * cx; oy = 50 - zk * cy; // screen% = ox + zk * stage%
			}
			boxes.push(<DragBox key="comp" x={((ox + zk * b.x) / 100) * w} y={((oy + zk * b.y) / 100) * h} w={((zk * b.w) / 100) * w} h={((zk * b.h) / 100) * h} label={c.name}
				onMove={(dx, dy, done) => { const op: SeqOp = { op: 'set_clip', id: c.id, box: { x: b.x + (dx / w) * 100 / zk, y: b.y + (dy / h) * 100 / zk }, alone: true }; if (done) void useEd.getState().run([op], 'Move'); else useEd.getState().preview([op]); }}
				onScale={(sx, sy, done) => { const op: SeqOp = { op: 'set_clip', id: c.id, box: { w: Math.max(1, b.w * sx), h: Math.max(1, b.h * sy) }, alone: true }; if (done) void useEd.getState().run([op], 'Resize'); else useEd.getState().preview([op]); }} />);
		} else if (c.itemId) {
			const it = itemById(project, c.itemId);
			if (it && (it.kind === 'video' || it.kind === 'image' || it.kind === 'color' || it.kind === 'sequence')) {
				const mo = fixedEffect(c, 'motion');
				const [px, py] = valueAt(mo?.params.position, lt, [seq.width / 2, seq.height / 2]) as number[];
				const [ax, ay] = valueAt(mo?.params.anchor, lt, [seq.width / 2, seq.height / 2]) as number[];
				const s = (valueAt(mo?.params.scale, lt, 100) as number) / 100;
				// content rect inside the frame for the clip's fit mode
				let cw = seq.width, ch = seq.height;
				if (it.width && it.height && (c.fit === 'fit' || c.fit === 'none')) {
					const r = it.width / it.height;
					if (c.fit === 'none') { cw = it.width; ch = it.height; } else if (r > seq.width / seq.height) { cw = seq.width; ch = seq.width / r; } else { ch = seq.height; cw = seq.height * r; }
				}
				const cx = (seq.width - cw) / 2, cy = (seq.height - ch) / 2;
				const X = px - ax + ax - (ax - cx) * s, Y = py - ay + ay - (ay - cy) * s;
				boxes.push(<DragBox key="mo" x={X * k} y={Y * k} w={cw * s * k} h={ch * s * k} label={`${c.name} · Motion`}
					onMove={(dx, dy, done) => { const op: SeqOp = { op: 'set_param', id: c.id, effect: 'motion', param: 'position', value: [Math.round(px + dx / k), Math.round(py + dy / k)], at: time }; if (done) void useEd.getState().run([op], 'Motion: Position'); else useEd.getState().preview([op]); }}
					onScale={(sx, sy, done) => { const op: SeqOp = { op: 'set_param', id: c.id, effect: 'motion', param: 'scale', value: Math.round(s * 100 * Math.max(sx, sy) * 10) / 10, at: time }; if (done) void useEd.getState().run([op], 'Motion: Scale'); else useEd.getState().preview([op]); }} />);
			}
		}
	}
	const quickPick = useEd((s) => s.quickPick);
	const [qd, setQdState] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	// the live box is kept in a ref too: a fast drag can end before React has re-rendered with the new state
	const qdRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const setQd = (v: { x0: number; y0: number; x1: number; y1: number } | null) => { qdRef.current = v; setQdState(v); };
	const drawRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const pct = (e: { clientX: number; clientY: number }) => { const r = ref.current!.getBoundingClientRect(); return { x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) }; };
	const drawing = tool === 'type' || tool === 'rect' || tool === 'ellipse';
	if (quickPick) {
		const vector = quickPick.kind === 'tile' && quickPick.tile.placement === 'vector';
		const label = quickPick.kind === 'box' ? quickPick.label : quickPick.kind === 'tile' ? quickPick.tile.label : quickPick.kind === 'combo' ? quickPick.combo.label : quickPick.kind === 'zoom' ? 'the zoom' : quickPick.kind === 'label' ? 'the label target' : 'the focus';
		const pointMode = (quickPick.kind === 'tile' && quickPick.tile.placement === 'point') || (quickPick.kind === 'combo' && quickPick.combo.placement === 'point');
		const zoomBox = quickPick.kind === 'zoom' || quickPick.kind === 'focus' || (quickPick.kind === 'combo' && quickPick.combo.steps.some((s) => s.kind === 'zoom' && (!s.to || s.to === 'anchor')));
		return (
			<div ref={ref} className="mon-overlay drawing picking"
				onPointerDown={(e) => { try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } const p = pct(e); setQd({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
				onPointerMove={(e) => { const cur = qdRef.current; if (cur) { const p = pct(e); setQd({ ...cur, x1: p.x, y1: p.y }); } }}
				onPointerUp={(e) => { const cur = qdRef.current; if (!cur) return; const p = pct(e); const d = { ...cur, x1: p.x, y1: p.y }; setQd(null); void finishPick(quickPick, d); }}>
				<div className="pick-hint">{vector ? `Drag from the tail to the tip (${label})` : pointMode ? `Click where ${label} goes, or drag a box` : `Drag a box for ${label}`} · Esc to cancel</div>
				{qd && vector ? <svg className="pick-vector" width="100%" height="100%"><line x1={`${qd.x0}%`} y1={`${qd.y0}%`} x2={`${qd.x1}%`} y2={`${qd.y1}%`} /></svg> : null}
				{qd && !vector ? <div className="draw-box" style={{ left: `${Math.min(qd.x0, qd.x1)}%`, top: `${Math.min(qd.y0, qd.y1)}%`, width: `${Math.abs(qd.x1 - qd.x0)}%`, height: `${Math.abs(qd.y1 - qd.y0)}%` }} /> : null}
				{qd && zoomBox ? (() => {
					// what the screen will show: the box fitted into a frame-shaped view, kept inside the picture
					const w = Math.abs(qd.x1 - qd.x0), h = Math.abs(qd.y1 - qd.y0);
					if (w < 1.5 || h < 1.5) return null;
					const r = { x: Math.min(qd.x0, qd.x1), y: Math.min(qd.y0, qd.y1), w, h };
					const target = project?.style ? styleZoomTarget(project, toStage(project, seq, r, time)) : r;
					const f = Math.min(100, Math.max(target.w, target.h));
					const cx = Math.min(100 - f / 2, Math.max(f / 2, target.x + target.w / 2)), cy = Math.min(100 - f / 2, Math.max(f / 2, target.y + target.h / 2));
					return <div className="zoom-frame" style={{ left: `${cx - f / 2}%`, top: `${cy - f / 2}%`, width: `${f}%`, height: `${f}%` }}><span>{(100 / f).toFixed(1)}×</span></div>;
				})() : null}
			</div>
		);
	}
	return (
		<div ref={ref} className={`mon-overlay${drawing ? ' drawing' : ''}`}
			onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-cls-quick')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
			onDrop={(e) => { const raw = e.dataTransfer.getData('application/x-cls-quick'); if (!raw) return; e.preventDefault(); void dropQuick(raw, useEd.getState().time, pct(e)); }}
			onPointerDown={(e) => {
				if (!drawing) return;
				const p = toSeq(e);
				try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
				if (tool === 'type') { void addGraphicAt(seq, 'text', p.x, p.y); return; }
				drawRef.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
				setDraw(drawRef.current);
			}}
			onPointerMove={(e) => { const cur = drawRef.current; if (cur) { const p = toSeq(e); drawRef.current = { ...cur, x1: p.x, y1: p.y }; setDraw(drawRef.current); } }}
			onPointerUp={(e) => {
				const cur = drawRef.current;
				if (!cur) return;
				const end = toSeq(e);
				const d = { ...cur, x1: end.x, y1: end.y };
				drawRef.current = null;
				const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), ww = Math.abs(d.x1 - d.x0), hh = Math.abs(d.y1 - d.y0);
				setDraw(null);
				if (ww > 6 && hh > 6) void addGraphicAt(seq, tool as 'rect' | 'ellipse', x, y, ww, hh);
			}}>
			{boxes}
			{draw ? <div className="draw-box" style={{ left: Math.min(draw.x0, draw.x1) * k, top: Math.min(draw.y0, draw.y1) * k, width: Math.abs(draw.x1 - draw.x0) * k, height: Math.abs(draw.y1 - draw.y0) * k, borderRadius: tool === 'ellipse' ? '50%' : 0 }} /> : null}
		</div>
	);
};

async function addGraphicAt(seq: Sequence, kind: 'text' | 'rect' | 'ellipse', x: number, y: number, w = 0, h = 0) {
	const st = useEd.getState();
	const at = st.time;
	// a selected graphic clip under the playhead gets the new layer; otherwise a new graphic clip on a free track
	const sel = st.selection.map((id) => findClip(seq, id)).find((f) => f?.clip.graphic && at >= f.clip.start && at < f.clip.start + f.clip.duration);
	const id = `l${Date.now().toString(36)}`;
	const layer = kind === 'text'
		? { id, type: 'text' as const, name: 'Text', text: prompt('Text', 'New Text') ?? 'New Text', x, y, style: { font: 'Inter', size: Math.round(seq.height / 11), weight: 800, italic: false, color: '#ffffff', align: 'center' as const, tracking: 0, leading: 1.15, caps: false, underline: false } }
		: { id, type: kind, name: kind === 'rect' ? 'Rectangle' : 'Ellipse', x, y, w, h, fill: '#0A84FF', radius: 0, opacity: 1 };
	if (sel?.clip.graphic) { await st.run([{ op: 'set_clip', id: sel.clip.id, graphic: { layers: [...sel.clip.graphic.layers, layer as never] }, alone: true }], `Add ${layer.name} layer`); useEd.setState({ tool: 'select' }); return; }
	const free = seq.videoTracks.slice(1).find((t) => !t.locked && !t.clips.some((c) => c.start < at + 5 && c.start + c.duration > at));
	const ops: SeqOp[] = [];
	let track = free?.id;
	if (!track) { ops.push({ op: 'add_track', kind: 'video' }); track = `V${seq.videoTracks.length + 1}`; }
	ops.push({ op: 'add_clip', track, at, duration: 5, name: kind === 'text' ? 'Graphic' : layer.name, graphic: { layers: [layer as never] } });
	const notes = await st.run(ops, `New ${layer.name}`);
	const made = notes.find((n) => n.ok && n.id)?.id;
	useEd.setState({ tool: 'select', selection: made ? [made] : [] });
}

const DragBox: React.FC<{ x: number; y: number; w: number; h: number; label: string; onMove: (dx: number, dy: number, done: boolean) => void; onScale?: (sx: number, sy: number, done: boolean) => void; onDouble?: () => void }> = ({ x, y, w, h, label, onMove, onScale, onDouble }) => {
	const start = useRef<{ x: number; y: number; mode: 'move' | 'scale' } | null>(null);
	const down = (mode: 'move' | 'scale') => (e: React.PointerEvent) => { e.stopPropagation(); (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = { x: e.clientX, y: e.clientY, mode }; };
	const move = (e: React.PointerEvent, done = false) => {
		const s = start.current;
		if (!s) return;
		const dx = e.clientX - s.x, dy = e.clientY - s.y;
		if (s.mode === 'move') onMove(dx, dy, done); else onScale?.(Math.max(0.05, (w + dx) / w), Math.max(0.05, (h + dy) / h), done);
		if (done) start.current = null;
	};
	return (
		<div className="drag-box" style={{ left: x, top: y, width: w, height: h }} title={label} onPointerDown={down('move')} onPointerMove={(e) => move(e)} onPointerUp={(e) => move(e, true)} onDoubleClick={onDouble}>
			{onScale ? <div className="db-handle" onPointerDown={down('scale')} onPointerMove={(e) => move(e)} onPointerUp={(e) => move(e, true)} /> : null}
			<div className="db-anchor" />
		</div>
	);
};

/** Trim mode: outgoing frame | incoming frame of the edit nearest the playhead, with Premiere's trim buttons. */
const TrimView: React.FC<{ seq: Sequence }> = ({ seq }) => {
	const project = useProject();
	const assetBase = useEd((s) => s.assetBase);
	const time = useEd((s) => s.time);
	const targets = useEd((s) => s.targets);
	const box = useRef<HTMLDivElement>(null);
	const size = useFit(box, (seq.width / seq.height) * 2, 'fit');
	const a = useRef<PlayerRef>(null), b = useRef<PlayerRef>(null);
	// the cut nearest the playhead on the first targeted video track (or V1)
	const track = seq.videoTracks.find((t) => targets.includes(t.id)) ?? seq.videoTracks[0];
	let edit: { left: Clip; right: Clip } | null = null, best = Infinity;
	for (let i = 0; i < track.clips.length - 1; i++) { const l = track.clips[i], r = track.clips[i + 1]; if (Math.abs(l.start + l.duration - r.start) < 1e-3) { const d = Math.abs(r.start - time); if (d < best) { best = d; edit = { left: l, right: r }; } } }
	const cut = edit ? edit.right.start : time;
	useEffect(() => { a.current?.seekTo(Math.max(0, Math.round(cut * seq.fps) - 1)); b.current?.seekTo(Math.round(cut * seq.fps)); }, [cut, seq.fps, project]);
	if (!project) return null;
	const props = { project, assetBase, muteAll: true };
	const frames = Math.max(2, Math.round(seqDuration(seq) * seq.fps) + 1);
	const half = { w: size.w / 2 - 2, h: size.h };
	const trim = (frames: number, side: 'out' | 'in' | 'roll') => {
		if (!edit) return;
		const d = frames / seq.fps;
		void useEd.getState().run([side === 'roll' ? { op: 'roll', id: edit.left.id, delta: d } : side === 'out' ? { op: 'trim', id: edit.left.id, edge: 'out', delta: d, ripple: true } : { op: 'trim', id: edit.right.id, edge: 'in', delta: d, ripple: true }], 'Trim');
	};
	return (
		<div className="trim-view">
			<div className="trim-frames" ref={box}>
				{[a, b].map((r, i) => (
					<div key={i} className="trim-frame" style={{ width: half.w, height: half.h }}>
						<Player ref={r} component={SequenceVideo} inputProps={props} durationInFrames={frames} fps={seq.fps} compositionWidth={seq.width} compositionHeight={seq.height} style={{ width: half.w, height: half.h }} acknowledgeRemotionLicense clickToPlay={false} spaceKeyToPlayOrPause={false} />
						<span className="trim-label">{i === 0 ? `Out: ${edit?.left.name ?? '—'}` : `In: ${edit?.right.name ?? '—'}`}</span>
					</div>
				))}
			</div>
			<div className="trim-buttons">
				<button onClick={() => trim(-5, 'out')} title="Trim Backward Many (outgoing)">−5</button>
				<button onClick={() => trim(-1, 'out')} title="Trim Backward (outgoing)">−1</button>
				<button onClick={() => trim(-1, 'roll')} title="Roll left one frame">◀ roll</button>
				<button onClick={() => edit && void useEd.getState().run([{ op: 'set_transition', id: edit.right.id, side: 'in', type: 'cross_dissolve', duration: 1 }], 'Apply Default Transition')} title="Apply Default Transitions to Selection">⧉</button>
				<button onClick={() => trim(1, 'roll')} title="Roll right one frame">roll ▶</button>
				<button onClick={() => trim(1, 'in')} title="Trim Forward (incoming)">+1</button>
				<button onClick={() => trim(5, 'in')} title="Trim Forward Many (incoming)">+5</button>
				<span className="dim">{edit ? `Cut at ${tc(cut, seq.fps)} on ${track.name}` : 'No cut on the targeted video track'}</span>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Source Monitor
export const SourceMonitor: React.FC = () => {
	const project = useProject();
	const id = useEd((s) => s.sourceItem);
	const recent = useEd((s) => s.sourceRecent);
	const assetBase = useEd((s) => s.assetBase);
	const time = useEd((s) => s.sourceTime);
	const playing = useEd((s) => s.sourcePlaying);
	const sourceRate = useEd((s) => s.sourceRate);
	const playbackRes = useEd((s) => s.playbackRes);
	const set = useEd((s) => s.set);
	const box = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const player = useRef<PlayerRef>(null);
	const buffering = useBuffering(stageRef);
	const it = itemById(project, id);
	const seq = project ? activeSequence(project) : null;
	const fps = Math.round(it?.fps ?? seq?.fps ?? 30) || 30;
	const ratio = it?.width && it?.height ? it.width / it.height : seq ? seq.width / seq.height : 16 / 9;
	const size = useFit(box, ratio, 'fit');
	const dur = it?.duration ?? 5;
	const frames = Math.max(1, Math.round(dur * fps));

	useEffect(() => {
		const p = player.current;
		if (!p) return;
		const onFrame = (e: { detail: { frame: number } }) => useEd.setState({ sourceTime: e.detail.frame / fps });
		const onPlay = () => useEd.setState({ sourcePlaying: true });
		const onPause = () => useEd.setState({ sourcePlaying: false });
		p.addEventListener('frameupdate', onFrame);
		p.addEventListener('play', onPlay);
		p.addEventListener('pause', onPause);
		set({
			seekSource: (t) => { player.current?.seekTo(Math.max(0, Math.round(t * fps))); useEd.setState({ sourceTime: t }); },
			playPauseSource: (want) => { const pl = player.current; if (!pl) return; const on = pl.isPlaying(); if (want === undefined) pl.toggle(); else if (want && !on) pl.play(); else if (!want && on) pl.pause(); },
		});
		p.seekTo(Math.round((useEd.getState().sourceTime || 0) * fps));
		return () => { p.removeEventListener('frameupdate', onFrame); p.removeEventListener('play', onPlay); p.removeEventListener('pause', onPause); };
	}, [fps, set, id]);

	if (!project || !it) return <div className="monitor empty" onPointerDown={() => set({ focus: 'source' })}><div className="panel-empty">Double-click a clip in the Project panel to open it here.<br />Mark In (I) and Out (O), then Insert (,) or Overwrite (.) into the sequence.</div></div>;
	const onSeek = (t: number) => useEd.getState().seekSource(t);
	const startDrag = (only?: 'video' | 'audio') => (e: React.DragEvent) => { e.dataTransfer.setData('application/x-cls-item', JSON.stringify({ itemId: it.id, only })); e.dataTransfer.effectAllowed = 'copy'; };
	return (
		<div className="monitor" onPointerDown={() => set({ focus: 'source' })}>
			<div className="mon-head">
				<select className="mon-source-menu" value={it.id} onChange={(e) => useEd.getState().openSource(e.target.value)} title="Recent clips">
					{recent.map((r) => { const ri = itemById(project, r); return ri ? <option key={r} value={r}>{ri.name}</option> : null; })}
				</select>
				<span className="grow" />
				<button className="mbtn" title="Close" onClick={() => set({ sourceItem: null, sourceRecent: recent.filter((r) => r !== it.id) })}><Icon name="close" /></button>
			</div>
			<div className="mon-stage-wrap" ref={box} draggable onDragStart={startDrag()}>
				<div className="mon-stage" ref={stageRef} style={{ width: size.w, height: size.h }}>
					<div className="mon-player-wrap" style={{ width: size.w, height: size.h, overflow: 'hidden' }}>
						<Player
							ref={player}
							component={SourceVideo}
							inputProps={{ item: it, assetBase }}
							durationInFrames={frames}
							fps={fps}
							compositionWidth={it.width ?? seq?.width ?? 1920}
							compositionHeight={it.height ?? seq?.height ?? 1080}
							playbackRate={Math.max(-4, Math.min(4, sourceRate || 1))}
							style={{
								width: Math.max(80, Math.round(size.w * playbackRes)),
								height: Math.max(45, Math.round(size.h * playbackRes)),
								background: '#000',
								...(playbackRes < 1 ? { transform: `scale(${1 / playbackRes})`, transformOrigin: '0 0', willChange: 'transform' } : {}),
								...(playbackRes <= 0.25 ? { imageRendering: 'pixelated' as const } : {}),
							}}
							acknowledgeRemotionLicense
							clickToPlay={false}
							doubleClickToFullscreen={false}
							spaceKeyToPlayOrPause={false}
							// keep the Player's AudioContext awake between plays: otherwise every Play waits ~100–200 ms for it to resume
							_experimentalKeepAudioContextAlive
						/>
					</div>
					{it.kind === 'audio' ? <SourceWave path={it.path!} dur={dur} t={time} /> : null}
					{buffering ? <div className="mon-buffering"><span className="mon-spin" /> Buffering…</div> : null}
				</div>
			</div>
			<div className="mon-bar">
				<TimeBox t={time} fps={fps} onSet={onSeek} cls="tc-blue" />
				<ResSelect />
				<span className="grow" />
				<span className="drag-only" draggable onDragStart={startDrag('video')} title="Drag Video Only">▭</span>
				<span className="drag-only" draggable onDragStart={startDrag('audio')} title="Drag Audio Only">♫</span>
				<span className="tc dim" title="In/Out duration">{tc((it.outPoint ?? dur) - (it.inPoint ?? 0), fps)}</span>
			</div>
			<MiniRuler t={time} dur={dur} inP={it.inPoint} outP={it.outPoint} onSeek={onSeek} />
			<div className="mon-buttons">
				<Btn icon="in" title="Mark In (I)" onClick={() => { set({ focus: 'source' }); void A.markIn('in'); }} />
				<Btn icon="out" title="Mark Out (O)" onClick={() => { set({ focus: 'source' }); void A.markIn('out'); }} />
				<Btn icon="goIn" title="Go to In (Shift+I)" onClick={() => it.inPoint !== null && onSeek(it.inPoint)} />
				<Btn icon="stepBack" title="Step Back 1 Frame" onClick={() => onSeek(Math.max(0, time - 1 / fps))} />
				<Btn icon={playing ? 'pause' : 'play'} title="Play-Stop Toggle (Space)" onClick={() => useEd.getState().playPauseSource()} />
				<Btn icon="stepFwd" title="Step Forward 1 Frame" onClick={() => onSeek(time + 1 / fps)} />
				<Btn icon="goOut" title="Go to Out (Shift+O)" onClick={() => it.outPoint !== null && onSeek(it.outPoint)} />
				<span className="sep" />
				<Btn icon="insert" title="Insert (,)" onClick={() => A.editFromSource('insert')} />
				<Btn icon="overwrite" title="Overwrite (.)" onClick={() => A.editFromSource('overwrite')} />
			</div>
		</div>
	);
};

const SourceWave: React.FC<{ path: string; dur: number; t: number }> = ({ path, dur, t }) => {
	const dir = useEd((s) => s.dir);
	const peaks = usePeaks(dir, path);
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const cv = ref.current;
		if (!cv || !peaks) return;
		const g = cv.getContext('2d')!;
		cv.width = cv.clientWidth; cv.height = cv.clientHeight;
		g.fillStyle = '#4caf50';
		const n = peaks.peaks.length;
		for (let x = 0; x < cv.width; x++) { const p = peaks.peaks[Math.floor((x / cv.width) * n)] ?? 0; const hh = p * cv.height * 0.9; g.fillRect(x, (cv.height - hh) / 2, 1, hh); }
	}, [peaks]);
	return <div className="source-wave"><canvas ref={ref} /><div className="sw-head" style={{ left: `${(t / dur) * 100}%` }} /></div>;
};

// ------------------------------------------------------------------ media helpers shared with the timeline
const peakCache = new Map<string, Promise<{ rate: number; peaks: number[] }>>();
export function usePeaks(dir: string | null, path: string | undefined) {
	const [p, setP] = useState<{ rate: number; peaks: number[] } | null>(null);
	useEffect(() => {
		if (!dir || !path) return;
		const key = `${dir}|${path}`;
		if (!peakCache.has(key)) peakCache.set(key, fetch(`/api/v2/peaks?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}`, { headers: { 'X-Studio': '1' } }).then((r) => r.json()));
		let live = true;
		void peakCache.get(key)!.then((v) => { if (live) setP(v); }).catch(() => undefined);
		return () => { live = false; };
	}, [dir, path]);
	return p;
}
const stripCache = new Map<string, Promise<{ url: string | null; n: number }>>();
export function useStrip(dir: string | null, path: string | undefined) {
	const [s, setS] = useState<{ url: string | null; n: number } | null>(null);
	useEffect(() => {
		if (!dir || !path) return;
		const key = `${dir}|${path}`;
		if (!stripCache.has(key)) stripCache.set(key, fetch(`/api/v2/strip?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}&n=24`, { headers: { 'X-Studio': '1' } }).then((r) => r.json()));
		let live = true;
		void stripCache.get(key)!.then((v) => { if (live) setS(v); }).catch(() => undefined);
		return () => { live = false; };
	}, [dir, path]);
	return s;
}

export const _clips = (s: Sequence) => allTracks(s).length;
export const _seq = seqNow;
