/**
 * The two monitors. The Program plays the active sequence through the same renderer the export uses; the Source plays one
 * file of the project. While something plays, nothing in here is drawn again: the timecode, the ruler and the sound follow
 * the playhead by themselves, so all the time there is belongs to the picture.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { cameraViewAt, fixedEffect, isAdjustment, SequenceVideo, SourceVideo } from '@cls/engine/src/seq/render';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { activeSequence, allTracks, type Clip, type GraphicLayer, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { seqDuration, type SeqOp } from '../../../shared/seqops';
import * as A from '../actions';
import { useLiveAudioPreview } from '../audioPreview';
import { Icon, type IconName } from '../icons';
import { itemColor, MARKER_COLORS } from '../kinds';
import { finishPick, nextTrackId, styleZoomTarget, toStage } from '../quick';
import { findClip, itemById, savePref, seqNow, tc, useEd, useProject, useSeq } from '../store';
import { live, Strip } from '../ui';
import { savePicture } from '../exporting';
import { dropQuick } from './Library';
import { usePeaks } from './media';
import { Timecode } from './Timeline';

// ------------------------------------------------------------------ what both have
/** The size of the picture: as large as fits, or `zoom` screen pixels for every pixel of the video (`wide` of them). */
function useFit(ref: React.RefObject<HTMLDivElement | null>, ratio: number, zoom: number | 'fit' = 'fit', wide = 1920) {
	const [room, setRoom] = useState({ w: 328, h: 188 });
	useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setRoom({ w: Math.floor(r.width), h: Math.floor(r.height) }); }); ro.observe(el); return () => ro.disconnect(); }, [ref]);
	let w = Math.max(80, Math.min(room.w - 8, (room.h - 8) * ratio));
	if (zoom !== 'fit') w = (wide * zoom) / (window.devicePixelRatio || 1);
	return { w: Math.floor(w), h: Math.max(45, Math.floor(w / ratio)) };
}

/** The line under a monitor: how far it is, the In and Out range, markers. Click or drag to go there. */
const MiniRuler: React.FC<{ of: 'time' | 'sourceTime'; dur: number; inP: number | null; outP: number | null; markers?: Sequence['markers']; onSeek: (t: number) => void }> = ({ of, dur, inP, outP, markers = [], onSeek }) => {
	const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), past = useRef<HTMLDivElement>(null), pct = (s: number) => `${(s / Math.max(dur, 1e-6)) * 100}%`;
	useLayoutEffect(() => {
		const place = () => { const share = Math.min(1, Math.max(0, useEd.getState()[of] / Math.max(dur, 1e-6))); if (head.current) head.current.style.transform = `translateX(${share * 100}%)`; if (past.current) past.current.style.transform = `scaleX(${share})`; };
		place();
		return useEd.subscribe((s, p) => { if (s[of] !== p[of]) place(); });
	}, [of, dur]);
	const go = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); onSeek(Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur))); };
	return (
		<div className="mini-ruler" ref={box} onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={(e) => { if (e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId)) go(e); }}>
			<div className="mr-past" ref={past} />
			{inP !== null || outP !== null ? <div className="mr-range" style={{ left: pct(inP ?? 0), width: pct((outP ?? dur) - (inP ?? 0)) }} /> : null}
			{markers.map((m) => <div key={m.id} className="mr-marker" style={{ left: pct(m.at), background: MARKER_COLORS[m.color] }} />)}
			<div className="mr-head" ref={head} />
		</div>
	);
};
const Btn: React.FC<{ icon: IconName; title: string; onClick: () => void; on?: boolean; disabled?: boolean; className?: string }> = ({ icon, title, onClick, on, disabled, className = '' }) => (
	<button type="button" className={`mbtn${on ? ' on' : ''} ${className}`} title={title} aria-pressed={on} onClick={onClick} disabled={disabled}><Icon name={icon} /></button>
);

/** True while a picture is being fetched for longer than a blink. Videos that were taken away meanwhile no longer count. */
function useBuffering(stage: React.RefObject<HTMLDivElement | null>): boolean {
	const [waits, setWaits] = useState(false);
	useEffect(() => {
		const root = stage.current;
		if (!root) return;
		const open = new Set<HTMLVideoElement>();
		let timer = 0;
		const look = () => { timer = 0; for (const v of open) if (!v.isConnected || (v.readyState >= 3 && !v.seeking)) open.delete(v); setWaits(open.size > 0); if (open.size) timer = window.setTimeout(look, 250); };
		const began = (e: Event) => { if (e.target instanceof HTMLVideoElement) { open.add(e.target); timer ||= window.setTimeout(look, 180); } };
		const ended = (e: Event) => { if (open.delete(e.target as HTMLVideoElement) && !open.size) { clearTimeout(timer); timer = 0; setWaits(false); } };
		const on = ['waiting', 'stalled', 'seeking', 'loadstart'], off = ['canplay', 'canplaythrough', 'playing', 'seeked', 'loadeddata', 'emptied', 'error'];
		for (const n of on) root.addEventListener(n, began, true);
		for (const n of off) root.addEventListener(n, ended, true);
		return () => { clearTimeout(timer); for (const n of on) root.removeEventListener(n, began, true); for (const n of off) root.removeEventListener(n, ended, true); };
	}, [stage]);
	return waits;
}
const Waiting: React.FC = () => <div className="mon-buffering"><Strip /> Loading the picture</div>;

const ResSelect: React.FC = () => {
	const res = useEd((s) => s.playbackRes);
	return (
		<select className="mon-res" aria-label="Sharpness of the preview" value={String(res)} title="Sharpness of the preview. Less makes heavy effects play smoother; the export is always sharp."
			onChange={(e) => { const v = Number(e.target.value) as 1 | 0.5 | 0.25; useEd.setState({ playbackRes: v, status: v === 1 ? 'The preview is sharp' : `The preview has ${v === 0.5 ? 'half' : 'a quarter of'} the detail; the export is not affected` }); savePref('playRes', v); }}>
			<option value="1">Full</option><option value="0.5">1/2</option><option value="0.25">1/4</option>
		</select>
	);
};
/** The size a Player draws at and how it is shown: with less detail it draws smaller and is scaled up. */
const drawn = (size: { w: number; h: number }, res: number): React.CSSProperties => ({ width: Math.max(80, Math.round(size.w * res)), height: Math.max(45, Math.round(size.h * res)), background: '#000', ...(res < 1 ? { transform: `scale(${1 / res})`, transformOrigin: '0 0', willChange: 'transform' } : {}), ...(res <= 0.25 ? { imageRendering: 'pixelated' as const } : {}) });
const nearest = (rate: number) => Math.max(-4, Math.min(4, rate || 1));

/** Hands the store the reins of a Player: seeking, playing, and the time it is at. Again whenever a new Player appears. */
function useReins(player: React.RefObject<PlayerRef | null>, fps: number, last: number, source: boolean, key: unknown) {
	const end = useRef(last);
	end.current = last;
	useEffect(() => {
		const p = player.current;
		if (!p) return;
		const now = () => { const s = useEd.getState(); return source ? s.sourceTime : s.time; }, at = (t: number) => useEd.setState(source ? { sourceTime: t } : { time: t });
		p.seekTo(Math.max(0, Math.round(now() * fps)));
		if (!source) (window as unknown as { __program?: PlayerRef }).__program = p; // for tests (like window.__ed)
		// (The playhead may stand after the end, to put something there. The Player stops at the last picture; that is no news.)
		const onFrame = (e: { detail: { frame: number } }) => { const f = e.detail.frame, t = f / fps; if (f >= end.current && now() * fps > f + 0.5 && !p.isPlaying()) return; if (Math.abs(t - now()) > 0.4 / fps) at(t); };
		const onPlay = () => useEd.setState(source ? { sourcePlaying: true } : { playing: true }), onPause = () => useEd.setState(source ? { sourcePlaying: false } : { playing: false });
		p.addEventListener('frameupdate', onFrame); p.addEventListener('play', onPlay); p.addEventListener('pause', onPause);
		const seek = (t: number) => { const to = Math.max(0, t); player.current?.seekTo(Math.round(to * fps)); at(to); }, play = (want?: boolean) => { const pl = player.current; if (!pl) return; const on = pl.isPlaying(); if (want === undefined) pl.toggle(); else if (want && !on) pl.play(); else if (!want && on) pl.pause(); };
		useEd.setState(source ? { seekSource: seek, playPauseSource: play } : { seek, playPause: play });
		return () => { p.removeEventListener('frameupdate', onFrame); p.removeEventListener('play', onPlay); p.removeEventListener('pause', onPause); if (source ? useEd.getState().sourcePlaying : useEd.getState().playing) onPause(); };
	}, [fps, source, key]);
}

// ------------------------------------------------------------------ Program
/** Whether a missing file would be on screen (or heard) at the playhead. */
const missing = (s: ReturnType<typeof useEd.getState>) => {
	const p = s.offlineItems.length ? s.ghost ?? s.review?.shown.project ?? s.project : null;
	return !!p && allTracks(activeSequence(p)).some((t) => !t.hidden && !t.muted && t.clips.some((c) => c.enabled && c.itemId && s.time >= c.start && s.time < c.start + c.duration && s.offlineItems.includes(c.itemId)));
};

export const ProgramMonitor: React.FC = () => {
	const project = useProject(), seq = useSeq(), assetBase = useEd((s) => s.assetBase), rate = useEd((s) => s.rate), playing = useEd((s) => s.playing), trimMode = useEd((s) => s.trimMode), safe = useEd((s) => s.safeMargins), res = useEd((s) => s.playbackRes), gone = useEd(missing), set = useEd.setState;
	const [zoom, setZoom] = useState<number | 'fit'>('fit'), box = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), player = useRef<PlayerRef>(null);
	const waits = useBuffering(stage), ratio = seq ? seq.width / seq.height : 16 / 9, size = useFit(box, ratio, zoom, seq?.width), fps = seq?.fps ?? 30, dur = seq ? seqDuration(seq) : 0, frames = Math.max(1, Math.round(dur * fps) + 1);
	useReins(player, fps, frames - 1, false, !!seq && !trimMode);
	useLiveAudioPreview(trimMode);
	const inputProps = useMemo(() => (project ? { project, assetBase, noAudio: true } : null), [project, assetBase]);
	if (!project || !seq || !inputProps) return <div className="panel-empty">Open a project to see it here.</div>;
	const seek = (t: number) => useEd.getState().seek(t), now = () => useEd.getState().time, long = seq.inPoint !== null || seq.outPoint !== null ? (seq.outPoint ?? dur) - (seq.inPoint ?? 0) : dur;
	return (
		<div className="monitor" onPointerDown={() => set({ focus: 'program' })}>
			{trimMode ? <TrimView seq={seq} /> : (
				<div className="mon-stage-wrap" ref={box} onPointerDown={(e) => { if (e.target === e.currentTarget && !useEd.getState().quickPick) set({ selection: [], selectedTransition: null }); }}>
					<div className="mon-stage" ref={stage} style={{ width: size.w, height: size.h }}>
						<div style={{ width: size.w, height: size.h, overflow: 'hidden' }}>
							<Player ref={player} component={SequenceVideo} inputProps={inputProps} durationInFrames={frames} initialFrame={Math.min(frames - 1, Math.max(0, Math.round(now() * fps)))} fps={fps} compositionWidth={seq.width} compositionHeight={seq.height} playbackRate={nearest(rate)} style={drawn(size, res)}
								acknowledgeRemotionLicense clickToPlay={false} doubleClickToFullscreen={false} spaceKeyToPlayOrPause={false}
								// Sound comes from the live audio engine (audioPreview.ts), not the Player (its props say noAudio). Muted, the
								// Player doesn't wake its own AudioContext on every play: that wait (~200 ms on Windows) was the play lag.
								initiallyMuted numberOfSharedAudioTags={0} />
						</div>
						<ProgramOverlay seq={seq} w={size.w} h={size.h} stage={stage} />
						{gone ? <div className="mon-offline">A file is missing here. The Project panel can find it again.</div> : null}
						{waits ? <Waiting /> : null}
						{safe ? <div className="safe-margins"><div className="safe-action" /><div className="safe-title" /></div> : null}
					</div>
				</div>
			)}
			<MiniRuler of="time" dur={Math.max(dur, 0.1)} inP={seq.inPoint} outP={seq.outPoint} markers={seq.markers} onSeek={seek} />
			<div className="mon-bar">
				<div className="mon-side">
					<Timecode fps={fps} className="now" onSet={seek} />
					<select className="mon-zoom" aria-label="Size of the picture" title="Size of the picture" value={String(zoom)} onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>{['fit', '0.25', '0.5', '0.75', '1', '1.5', '2', '4'].map((z) => <option key={z} value={z}>{z === 'fit' ? 'Fit' : `${Number(z) * 100} %`}</option>)}</select>
					<ResSelect />
				</div>
				<div className="mon-buttons">
					<Btn icon="marker" title="Add a marker (M)" className="mon-extra" onClick={() => void A.addMarker()} />
					<Btn icon="in" title="Mark In (I)" onClick={() => { set({ focus: 'program' }); void A.markIn('in'); }} />
					<Btn icon="goIn" title="Go to In (Shift+I)" className="mon-extra" disabled={seq.inPoint === null} onClick={() => seek(seq.inPoint ?? 0)} />
					<Btn icon="stepBack" title="One frame back (Left)" onClick={() => seek(Math.max(0, now() - 1 / fps))} />
					<Btn icon={playing ? 'pause' : 'play'} title="Play or stop (Space)" className="play" onClick={() => { set({ rate: 1 }); useEd.getState().playPause(); }} />
					<Btn icon="stepFwd" title="One frame on (Right)" onClick={() => seek(now() + 1 / fps)} />
					<Btn icon="goOut" title="Go to Out (Shift+O)" className="mon-extra" disabled={seq.outPoint === null} onClick={() => seek(seq.outPoint ?? dur)} />
					<Btn icon="out" title="Mark Out (O)" onClick={() => { set({ focus: 'program' }); void A.markIn('out'); }} />
					<Btn icon="lift" title="Lift In to Out, leaving a gap (;)" className="mon-extra" onClick={() => void A.liftExtract('lift')} />
					<Btn icon="extract" title="Take In to Out away and close the gap (')" className="mon-extra" onClick={() => void A.liftExtract('extract')} />
				</div>
				<div className="mon-side end">
					<Btn icon="camera" title="Save this picture as a file (Ctrl+Shift+E)" className="mon-extra" onClick={savePicture} />
					<Btn icon="trim" title="Trim at the cut (Shift+T)" on={trimMode} className="mon-extra" onClick={() => set({ trimMode: !trimMode })} />
					<Btn icon="safe" title="Show what phones and players may cover" on={safe} onClick={() => set({ safeMargins: !safe })} />
					<span className="tc dim" style={{ cursor: 'default' }} title={long === dur ? 'How long the sequence is' : 'How long it is from In to Out'}>{tc(long, fps)}</span>
				</div>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ things in the picture: click to choose, drag to place
interface Box { x: number; y: number; w: number; h: number; /** degrees, around `pivot` */ turn?: number; /** in the same pixels as x and y */ pivot?: [number, number] }
/** Where the picture of a file stands in the frame, in pixels of the sequence. */
function footageBox(c: Clip, project: Project, seq: Sequence, lt: number): (Box & { sw: number; s: number; uniform: boolean; px: number; py: number }) | null {
	const it = itemById(project, c.itemId), W = seq.width, H = seq.height;
	if (!it || !['video', 'image', 'color', 'sequence'].includes(it.kind)) return null;
	const mo = fixedEffect(c, 'motion'), num = (k: string, d: number) => Number(valueAt(mo?.params[k], lt, d)), [px, py] = valueAt(mo?.params.position, lt, [W / 2, H / 2]) as number[], [ax, ay] = valueAt(mo?.params.anchor, lt, [W / 2, H / 2]) as number[], s = num('scale', 100) / 100, uniform = Boolean(valueAt(mo?.params.uniform, lt, true as boolean)), sw = uniform ? s : num('scaleWidth', 100) / 100;
	let cw = W, ch = H;
	if (it.width && it.height && (c.fit === 'fit' || c.fit === 'none')) { const r = it.width / it.height; if (c.fit === 'none') { cw = it.width; ch = it.height; } else if (r > W / H) ch = W / r; else cw = H * r; }
	return { x: px - (ax - (W - cw) / 2) * sw, y: py - (ay - (H - ch) / 2) * s, w: cw * sw, h: ch * s, turn: num('rotation', 0), pivot: [px, py], sw, s, uniform, px, py };
}
/** Scenes and graphics that stand on the footage move with the camera: how large and where the camera shows that place now (in %). */
function cameraOf(c: Clip, project: Project, seq: Sequence, time: number) {
	if (c.component?.space !== 'stage') return { z: 1, ox: 0, oy: 0 };
	const v = cameraViewAt(seq, new Map(project.items.map((i) => [i.id, i])), time), z = Math.max(1, Math.min(100 / v.w, 100 / v.h)), cx = Math.min(100 - 50 / z, Math.max(50 / z, v.x + v.w / 2)), cy = Math.min(100 - 50 / z, Math.max(50 / z, v.y + v.h / 2));
	return { z, ox: 50 - z * cx, oy: 50 - z * cy };
}
const visibleAt = (seq: Sequence, time: number, project: Project): { track: Track; clip: Clip }[] => { const items = new Map(project.items.map((i) => [i.id, i])); return [...seq.videoTracks].reverse().filter((t) => !t.hidden).flatMap((track) => track.clips.filter((c) => c.enabled && time >= c.start && time < c.start + c.duration && !isAdjustment(c, items)).map((clip) => ({ track, clip }))); };
const layerOp = (c: Clip, change: (l: GraphicLayer) => GraphicLayer): SeqOp => ({ op: 'set_clip', id: c.id, graphic: { layers: c.graphic!.layers.map(change) }, alone: true });
type P2 = { x: number; y: number };
type Rect = { x0: number; y0: number; x1: number; y1: number };

const ProgramOverlay: React.FC<{ seq: Sequence; w: number; h: number; stage: React.RefObject<HTMLDivElement | null> }> = ({ seq, w, h, stage }) => {
	const tool = useEd((s) => s.tool), selection = useEd((s) => s.selection), pick = useEd((s) => s.quickPick), project = useProject()!, k = w / seq.width;
	// Boxes are for placing things, so they are only there while the picture stands still.
	const time = useEd((s) => (s.playing && !s.quickPick ? -1 : s.time)), run = useEd.getState().run, preview = useEd.getState().preview;
	const ref = useRef<HTMLDivElement>(null), drag = useRef<Rect | null>(null), [rect, setRectState] = useState<Rect | null>(null), [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null), [edit, setEdit] = useState<{ clip: string; layer: string; fresh?: boolean } | null>(null);
	const setRect = (r: Rect | null) => { drag.current = r; setRectState(r); };
	const pct = (e: { clientX: number; clientY: number }): P2 => { const r = ref.current!.getBoundingClientRect(), c = (v: number) => Math.min(100, Math.max(0, v)); return { x: c(((e.clientX - r.left) / r.width) * 100), y: c(((e.clientY - r.top) / r.height) * 100) }; };
	const send = (op: SeqOp | SeqOp[], note: string, done: boolean) => { const ops = Array.isArray(op) ? op : [op]; if (done) void run(ops, note); else preview(ops); };

	const drawing = tool === 'type' || tool === 'rect' || tool === 'ellipse', found = selection.map((id) => findClip(seq, id)).find((f) => f && f.track.kind === 'video' && time >= f.clip.start && time < f.clip.start + f.clip.duration), c = found && !found.track.locked ? found.clip : null;
	// Text is as wide as its letters: the drawn text itself is measured.
	const [texts, setTexts] = useState<Record<string, Box>>({}), measured = c?.graphic && tool === 'select' ? c : null;
	useLayoutEffect(() => {
		if (!measured) return;
		const look = () => { const root = stage.current, o = root?.getBoundingClientRect(), next: Record<string, Box> = {}; if (!root || !o) return; for (const l of measured.graphic!.layers) { const r = root.querySelector(`[data-layer="${CSS.escape(l.id)}"]`)?.getBoundingClientRect(); if (r && r.width) next[l.id] = { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; } setTexts(next); };
		look();
		const later = requestAnimationFrame(look);
		return () => cancelAnimationFrame(later);
	}, [measured, w, time, stage]);

	// ---------------------------------------------------------------- a quick effect waits for its place
	if (pick) {
		const vector = pick.kind === 'tile' && pick.tile.placement === 'vector', point = (pick.kind === 'tile' && pick.tile.placement === 'point') || (pick.kind === 'combo' && pick.combo.placement === 'point'), zoomBox = pick.kind === 'zoom' || pick.kind === 'focus' || (pick.kind === 'combo' && pick.combo.steps.some((s) => s.kind === 'zoom' && (!s.to || s.to === 'anchor')));
		const what = pick.kind === 'box' ? pick.label : pick.kind === 'tile' ? pick.tile.label : pick.kind === 'combo' ? pick.combo.label : pick.kind === 'zoom' ? 'the zoom' : pick.kind === 'label' ? 'the label' : 'the focus';
		const goal = rect && zoomBox && Math.abs(rect.x1 - rect.x0) > 1.5 && Math.abs(rect.y1 - rect.y0) > 1.5 ? (() => {
			// What the screen will show: the box in the shape of the frame, kept inside the picture.
			const r = { x: Math.min(rect.x0, rect.x1), y: Math.min(rect.y0, rect.y1), w: Math.abs(rect.x1 - rect.x0), h: Math.abs(rect.y1 - rect.y0) }, to = project.style ? styleZoomTarget(project, toStage(project, seq, r, time)) : r, f = Math.min(100, Math.max(to.w, to.h));
			return { f, x: Math.min(100 - f / 2, Math.max(f / 2, to.x + to.w / 2)) - f / 2, y: Math.min(100 - f / 2, Math.max(f / 2, to.y + to.h / 2)) - f / 2 };
		})() : null;
		return (
			<div ref={ref} className="mon-overlay picking" onPointerDown={(e) => { if (e.button) return; grab(e); const p = pct(e); setRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }} onPointerMove={(e) => { if (drag.current) { const p = pct(e); setRect({ ...drag.current, x1: p.x, y1: p.y }); } }} onPointerCancel={() => setRect(null)}
				onPointerUp={(e) => { const d = drag.current; if (!d) return; const p = pct(e); setRect(null); void finishPick(pick, { ...d, x1: p.x, y1: p.y }); }}>
				{rect && !vector ? <div className="draw-box" style={{ left: `${Math.min(rect.x0, rect.x1)}%`, top: `${Math.min(rect.y0, rect.y1)}%`, width: `${Math.abs(rect.x1 - rect.x0)}%`, height: `${Math.abs(rect.y1 - rect.y0)}%` }} /> : null}
				{rect && vector ? <svg className="pick-vector" width="100%" height="100%"><line x1={`${rect.x0}%`} y1={`${rect.y0}%`} x2={`${rect.x1}%`} y2={`${rect.y1}%`} /></svg> : null}
				{goal ? <div className="zoom-frame" style={{ left: `${goal.x}%`, top: `${goal.y}%`, width: `${goal.f}%`, height: `${goal.f}%` }}><span>{(100 / goal.f).toFixed(1)}×</span></div> : null}
				{rect ? null : <div className="pick-hint">{vector ? `${what}: drag from its tail to its tip` : point ? `${what}: click where it goes, or drag a box` : `Drag a box for ${what}`}. Esc cancels.</div>}
			</div>
		);
	}

	// ---------------------------------------------------------------- the boxes of what is chosen
	const boxes: React.ReactNode[] = [];
	let writing: { clip: Clip; layer: Extract<GraphicLayer, { type: 'text' }> } | null = null;
	if (c && tool === 'select') {
		const common = { frame: { w, h }, guides: setGuides };
		if (c.graphic) for (const l of c.graphic.layers) {
			if (edit?.clip === c.id && edit.layer === l.id && l.type === 'text') { writing = { clip: c, layer: l }; continue; }
			const b = texts[l.id] ?? (l.type === 'text' ? null : { x: l.x * k, y: l.y * k, w: l.w * k, h: l.h * k });
			if (!b || l.hidden) continue;
			boxes.push(<DragBox key={l.id} {...common} {...b} label={l.type === 'text' ? 'Drag to move, double-click to write' : l.name}
				onMove={(dx, dy, done) => send(layerOp(c, (q) => (q.id === l.id ? { ...q, x: q.x + dx / k, y: q.y + dy / k } : q)), 'Move', done)}
				onSize={l.type === 'text' ? (sx, _sy, _at, done) => send(layerOp(c, (q) => (q.id === l.id && q.type === 'text' ? { ...q, style: { ...q.style, size: Math.max(6, Math.round(q.style.size * sx)) } } : q)), 'Text size', done) : (sx, sy, at, done) => send(layerOp(c, (q) => (q.id === l.id && q.type !== 'text' ? { ...q, x: at[0] / k + (q.x - at[0] / k) * sx, y: at[1] / k + (q.y - at[1] / k) * sy, w: Math.max(4, q.w * sx), h: Math.max(4, q.h * sy) } : q)), 'Size', done)}
				even={l.type === 'text'} pivot={l.type === 'text' ? [l.x * k, l.y * k] : undefined} onDouble={l.type === 'text' ? () => setEdit({ clip: c.id, layer: l.id }) : undefined} />);
		} else if (c.component) {
			const b = c.component.box, { z, ox, oy } = cameraOf(c, project, seq, time), X = (v: number) => ((ox + z * v) / 100) * w, Y = (v: number) => ((oy + z * v) / 100) * h, toX = (px: number) => ((px / w) * 100 - ox) / z, toY = (py: number) => ((py / h) * 100 - oy) / z, turn = b.rotation ?? 0, bw = ((z * b.w) / 100) * w, bh = ((z * b.h) / 100) * h;
			const put = (box: Partial<typeof b>, note: string, done: boolean) => send({ op: 'set_clip', id: c.id, box, alone: true }, note, done);
			boxes.push(<DragBox key="scene" {...common} x={X(b.x)} y={Y(b.y)} w={bw} h={bh} turn={turn} pivot={turn ? [X(b.x) + bw / 2, Y(b.y) + bh / 2] : undefined} label={`${c.name}. Double-click for its settings.`} onDouble={() => useEd.getState().show('properties')}
				onMove={(dx, dy, done) => put({ x: b.x + ((dx / w) * 100) / z, y: b.y + ((dy / h) * 100) / z }, 'Move', done)}
				onSize={(sx, sy, at, done) => { const px = toX(at[0]), py = toY(at[1]); put({ x: px + (b.x - px) * sx, y: py + (b.y - py) * sy, w: Math.max(1, b.w * sx), h: Math.max(1, b.h * sy) }, 'Size', done); }} />);
		} else {
			const b = footageBox(c, project, seq, time - c.start), param = (name: string, value: number | number[]) => ({ op: 'set_param', id: c.id, effect: 'motion', param: name, value, at: time }) as SeqOp, tenth = (v: number) => Math.round(v * 10) / 10;
			if (b) boxes.push(<DragBox key="footage" {...common} x={b.x * k} y={b.y * k} w={b.w * k} h={b.h * k} turn={b.turn} pivot={[b.px * k, b.py * k]} even={b.uniform} label={c.name}
				onMove={(dx, dy, done) => send(param('position', [Math.round(b.px + dx / k), Math.round(b.py + dy / k)]), 'Position', done)}
				onSize={(sx, sy, _at, done) => send(b.uniform ? param('scale', tenth(b.s * 100 * sx)) : [param('scale', tenth(b.s * 100 * sy)), param('scaleWidth', tenth(b.sw * 100 * sx))], 'Scale', done)} />);
		}
	}

	/** A click on something in the picture chooses it: the uppermost clip whose box is under the pointer. */
	const choose = (e: React.PointerEvent) => {
		const s = useEd.getState(), r = ref.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
		if (s.playing) { s.playPause(false); return; }
		const inside = (b: Box | null) => !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h, all = visibleAt(seq, s.time, project).filter((v) => !v.track.locked);
		const hit = all.find(({ clip }) => {
			if (clip.graphic) return clip.graphic.layers.some((l) => { const q = stage.current?.querySelector(`[data-layer="${CSS.escape(l.id)}"]`)?.getBoundingClientRect(); return !!q && e.clientX >= q.left && e.clientX <= q.right && e.clientY >= q.top && e.clientY <= q.bottom; });
			if (clip.component) { const b = clip.component.box, { z, ox, oy } = cameraOf(clip, project, seq, s.time); return inside({ x: ((ox + z * b.x) / 100) * w, y: ((oy + z * b.y) / 100) * h, w: ((z * b.w) / 100) * w, h: ((z * b.h) / 100) * h }); }
			const b = footageBox(clip, project, seq, s.time - clip.start);
			return inside(b && { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
		});
		if (hit) s.select([hit.clip.id], e.shiftKey, true); else if (!e.shiftKey) useEd.setState({ selection: [] });
	};
	const draw = async (kind: 'text' | 'rect' | 'ellipse', b: Box) => { const made = await addGraphic(seq, kind, b); if (made && kind === 'text') setEdit({ ...made, fresh: true }); };
	return (
		<div ref={ref} className={`mon-overlay${drawing ? ' drawing' : ''}`}
			onDragOver={(e) => { if (['quick', 'item'].some((t) => e.dataTransfer.types.includes(`application/x-cls-${t}`))) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
			onDrop={(e) => { const quick = e.dataTransfer.getData('application/x-cls-quick'), item = e.dataTransfer.getData('application/x-cls-item'); if (quick || item) e.preventDefault(); if (quick) void dropQuick(quick, useEd.getState().time, pct(e)); else if (item) void A.editFromSource('overwrite', { itemId: (JSON.parse(item) as { itemId: string }).itemId }); }}
			onPointerDown={(e) => {
				if (e.button) return;
				if (tool === 'select') { choose(e); return; }
				if (!drawing) return;
				const p = pct(e), x = (p.x / 100) * seq.width, y = (p.y / 100) * seq.height;
				if (tool === 'type') { e.preventDefault(); void draw('text', { x, y, w: 0, h: 0 }); return; }
				grab(e); setRect({ x0: x, y0: y, x1: x, y1: y });
			}}
			onPointerMove={(e) => { const d = drag.current; if (!d) return; const p = pct(e); let x1 = (p.x / 100) * seq.width, y1 = (p.y / 100) * seq.height; if (e.shiftKey) { const s = Math.max(Math.abs(x1 - d.x0), Math.abs(y1 - d.y0)); x1 = d.x0 + Math.sign(x1 - d.x0 || 1) * s; y1 = d.y0 + Math.sign(y1 - d.y0 || 1) * s; } setRect({ ...d, x1, y1 }); }} onPointerCancel={() => setRect(null)}
			onPointerUp={() => { const d = drag.current; if (!d) return; setRect(null); const b = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) }; if (b.w > 6 && b.h > 6 && (tool === 'rect' || tool === 'ellipse')) void draw(tool, b); }}>
			{boxes}
			{writing ? <TextOnPicture key={writing.layer.id} clip={writing.clip} layer={writing.layer} k={k} all={!!edit?.fresh} onDone={() => setEdit(null)} /> : null}
			{guides?.x !== undefined ? <div className="guide" style={{ left: guides.x, top: 0, bottom: 0, width: 1 }} /> : null}
			{guides?.y !== undefined ? <div className="guide" style={{ top: guides.y, left: 0, right: 0, height: 1 }} /> : null}
			{rect ? <div className="draw-box" style={{ left: Math.min(rect.x0, rect.x1) * k, top: Math.min(rect.y0, rect.y1) * k, width: Math.abs(rect.x1 - rect.x0) * k, height: Math.abs(rect.y1 - rect.y0) * k, borderRadius: tool === 'ellipse' ? '50%' : 0 }} /> : null}
		</div>
	);
};
const grab = (e: React.PointerEvent) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer made by a test */ } };

/** Writing in the picture, where the text stands. The drawn text is hidden meanwhile. Escape takes the words back. */
const TextOnPicture: React.FC<{ clip: Clip; layer: Extract<GraphicLayer, { type: 'text' }>; k: number; all: boolean; onDone: () => void }> = ({ clip: now, layer: shown, k, all, onDone }) => {
	// (What it was when the writing began: the one on screen is hidden while somebody writes.)
	const [{ clip, layer: l }] = useState({ clip: now, layer: shown }), el = useRef<HTMLTextAreaElement>(null), over = useRef(false), s = l.style, side = s.align === 'left' ? '0' : s.align === 'right' ? '-100%' : '-50%';
	useEffect(() => { useEd.getState().preview([layerOp(clip, (q) => (q.id === l.id ? { ...q, hidden: true } : q))], true); const t = el.current!; t.focus(); if (all) t.select(); else t.setSelectionRange(t.value.length, t.value.length); }, []);
	const end = (keep: boolean) => {
		if (over.current) return;
		over.current = true;
		const text = el.current!.value, st = useEd.getState();
		if (keep && text.trim() && text !== l.text) { const op = layerOp(clip, (q) => (q.id === l.id ? { ...q, text, hidden: l.hidden } as GraphicLayer : q)); void st.run([op], 'Text'); } else if (all && !text.trim()) { st.preview(null); void st.undo(); } else st.preview(null);
		onDone();
	};
	return <textarea ref={el} className="db-text" spellCheck={false} aria-label="Text" defaultValue={l.text} onPointerDown={(e) => e.stopPropagation()} onBlur={() => end(true)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(false); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); end(true); } }}
		style={{ left: l.x * k, top: l.y * k, transform: `translate(${side}, -50%)`, width: l.width ? l.width * k : undefined, fontFamily: `'${s.font ?? 'Inter'}', Inter, sans-serif`, fontSize: s.size * k, fontWeight: s.weight, fontStyle: s.italic ? 'italic' : undefined, color: s.color, textAlign: s.align, letterSpacing: `${(s.tracking ?? 0) / 1000}em`, lineHeight: s.leading ?? 1.15, textTransform: s.caps ? 'uppercase' : undefined }} />;
};

/** Puts a new text or shape into the picture: into the chosen graphic, or as a clip of its own on a free track. */
async function addGraphic(seq: Sequence, kind: 'text' | 'rect' | 'ellipse', b: Box): Promise<{ clip: string; layer: string } | null> {
	const st = useEd.getState(), at = st.time, own = st.selection.map((id) => findClip(seq, id)).find((f) => f?.clip.graphic && at >= f.clip.start && at < f.clip.start + f.clip.duration), id = `l${Date.now().toString(36)}`, name = kind === 'text' ? 'Text' : kind === 'rect' ? 'Rectangle' : 'Ellipse';
	const layer = (kind === 'text' ? { id, type: 'text', name, text: 'Text', x: b.x, y: b.y, style: { font: 'Inter', size: Math.round(seq.height / 11), weight: 700, italic: false, color: '#ffffff', align: 'center', tracking: -30, leading: 1.1, caps: false, underline: false } } : { id, type: kind, name, x: b.x, y: b.y, w: b.w, h: b.h, fill: '#FFB224', radius: 0, opacity: 1 }) as GraphicLayer;
	useEd.setState({ tool: 'select' });
	if (own?.clip.graphic) { const notes = await st.run([{ op: 'set_clip', id: own.clip.id, graphic: { layers: [...own.clip.graphic.layers, layer] }, alone: true }], `Add ${name.toLowerCase()}`); return notes[0]?.ok ? { clip: own.clip.id, layer: id } : null; }
	const long = 5, free = seq.videoTracks.slice(1).find((t) => !t.locked && !t.clips.some((c) => c.start < at + long && c.start + c.duration > at)), track = free?.id ?? nextTrackId(seq);
	const notes = await st.run([...(free ? [] : [{ op: 'add_track', kind: 'video' } as SeqOp]), { op: 'add_clip', track, at, duration: long, name, graphic: { layers: [layer] } }], `Add ${name.toLowerCase()}`), made = notes.findLast((n) => n.ok && n.id)?.id;
	if (!made) return null;
	useEd.setState({ selection: [made] });
	return { clip: made, layer: id };
}

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/**
 * A box to drag. What a drag means is taken down when it starts and stays the same until it ends: the box itself moves
 * along with the preview, and measuring from it would add up every step.
 */
const DragBox: React.FC<Box & { label: string; even?: boolean; frame: { w: number; h: number }; guides: (g: { x?: number; y?: number } | null) => void; onMove: (dx: number, dy: number, done: boolean) => void; onSize?: (sx: number, sy: number, at: [number, number], done: boolean) => void; onDouble?: () => void }> = (p) => {
	const held = useRef<{ px: number; py: number; was: typeof p; corner: readonly [number, number] | null; moved: boolean } | null>(null), { x, y, w, h, turn = 0, pivot, label } = p;
	const stop = () => { held.current = null; p.guides(null); };
	useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && held.current) { e.stopPropagation(); e.preventDefault(); stop(); live.cancel(); } }; window.addEventListener('keydown', esc, true); return () => window.removeEventListener('keydown', esc, true); }, []);
	const down = (corner: readonly [number, number] | null) => (e: React.PointerEvent) => { if (e.button) return; e.stopPropagation(); grab(e); held.current = { px: e.clientX, py: e.clientY, was: p, corner, moved: false }; };
	const move = (e: React.PointerEvent, done: boolean) => {
		const d = held.current;
		if (!d) return;
		if (!done && e.buttons === 0) { stop(); live.cancel(); return; }
		let dx = e.clientX - d.px, dy = e.clientY - d.py;
		if (!d.moved && Math.hypot(dx, dy) < 3) { if (done) stop(); return; }
		d.moved = true;
		const b = d.was;
		if (!d.corner) {
			if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
			// Edges and the middle hold on to the edges and the middle of the frame, unless Ctrl is held.
			const g: { x?: number; y?: number } = {}, near = (from: number, size: number, d0: number, all: number) => { let best = { by: 7, at: undefined as number | undefined, d: d0 }; for (const own of [0, 0.5, 1]) for (const to of [0, 0.5, 1]) { const by = to * all - (from + own * size + d0); if (Math.abs(by) < Math.abs(best.by)) best = { by, at: to * all, d: d0 + by }; } return best; };
			if (!e.ctrlKey && !b.turn) { const a = near(b.x, b.w, dx, b.frame.w), c = near(b.y, b.h, dy, b.frame.h); if (a.at !== undefined) { dx = a.d; g.x = Math.min(a.at, b.frame.w - 1); } if (c.at !== undefined) { dy = c.d; g.y = Math.min(c.at, b.frame.h - 1); } }
			b.guides(done ? null : g);
			b.onMove(dx, dy, done);
		} else {
			const [cx, cy] = d.corner, fixed: [number, number] = b.pivot ?? [cx > 0 ? b.x : b.x + b.w, cy > 0 ? b.y : b.y + b.h], ox = b.x + ((cx + 1) / 2) * b.w - fixed[0], oy = b.y + ((cy + 1) / 2) * b.h - fixed[1], r = (-(b.turn ?? 0) * Math.PI) / 180, vx = ox + dx * Math.cos(r) - dy * Math.sin(r), vy = oy + dx * Math.sin(r) + dy * Math.cos(r), both = Math.max(0.02, (vx * ox + vy * oy) / Math.max(1, ox * ox + oy * oy)), one = (v: number, o: number) => (Math.abs(o) < 4 ? 1 : Math.max(0.02, v / o));
			if (b.even || e.shiftKey) b.onSize?.(both, both, fixed, done); else b.onSize?.(one(vx, ox), one(vy, oy), fixed, done);
		}
		if (done) stop();
	};
	return (
		<div className="drag-box" title={label} style={{ left: x, top: y, width: w, height: h, rotate: turn ? `${turn}deg` : undefined, transformOrigin: pivot ? `${pivot[0] - x}px ${pivot[1] - y}px` : undefined }} onPointerDown={down(null)} onPointerMove={(e) => move(e, false)} onPointerUp={(e) => move(e, true)} onPointerCancel={() => { stop(); live.cancel(); }} onDoubleClick={p.onDouble}>
			{p.onSize ? CORNERS.map((c) => <div key={c.join()} className={`db-handle ${c[0] * c[1] > 0 ? 'nwse' : 'nesw'}`} style={{ left: c[0] < 0 ? 0 : '100%', top: c[1] < 0 ? 0 : '100%' }} onPointerDown={down(c)} onPointerMove={(e) => { e.stopPropagation(); move(e, false); }} onPointerUp={(e) => { e.stopPropagation(); move(e, true); }} />) : null}
			{pivot ? <div className="db-anchor" style={{ left: pivot[0] - x, top: pivot[1] - y }} /> : null}
		</div>
	);
};

// ------------------------------------------------------------------ trimming: the last picture before the cut and the first after it
const TrimView: React.FC<{ seq: Sequence }> = ({ seq }) => {
	const project = useProject(), assetBase = useEd((s) => s.assetBase), time = useEd((s) => s.time), targets = useEd((s) => s.targets), box = useRef<HTMLDivElement>(null), size = useFit(box, (seq.width / seq.height) * 2), a = useRef<PlayerRef>(null), b = useRef<PlayerRef>(null);
	const track = seq.videoTracks.find((t) => targets.includes(t.id)) ?? seq.videoTracks[0];
	let edit: { left: Clip; right: Clip } | null = null, best = Infinity;
	for (let i = 0; i < track.clips.length - 1; i++) { const l = track.clips[i], r = track.clips[i + 1], d = Math.abs(r.start - time); if (Math.abs(l.start + l.duration - r.start) < 1e-3 && d < best) { best = d; edit = { left: l, right: r }; } }
	const cut = edit ? edit.right.start : time, props = useMemo(() => ({ project: project!, assetBase, muteAll: true }), [project, assetBase]);
	useEffect(() => { a.current?.seekTo(Math.max(0, Math.round(cut * seq.fps) - 1)); b.current?.seekTo(Math.round(cut * seq.fps)); }, [cut, seq.fps, project]);
	if (!project) return null;
	const frames = Math.max(2, Math.round(seqDuration(seq) * seq.fps) + 1), half = { width: size.w / 2 - 2, height: size.h };
	const trim = (n: number, side: 'out' | 'in' | 'roll') => { if (!edit) return; const delta = n / seq.fps; void useEd.getState().run([side === 'roll' ? { op: 'roll', id: edit.left.id, delta } : side === 'out' ? { op: 'trim', id: edit.left.id, edge: 'out', delta, ripple: true } : { op: 'trim', id: edit.right.id, edge: 'in', delta, ripple: true }], 'Trim'); };
	const key = (text: string, title: string, go: () => void) => <button type="button" className="btn mini num" title={title} disabled={!edit} onClick={go}>{text}</button>;
	return (
		<div className="trim-view">
			<div className="trim-frames" ref={box}>
				{[a, b].map((r, i) => (
					<div key={i} className="trim-frame" style={half}>
						<Player ref={r} component={SequenceVideo} inputProps={props} durationInFrames={frames} fps={seq.fps} compositionWidth={seq.width} compositionHeight={seq.height} style={half} acknowledgeRemotionLicense clickToPlay={false} spaceKeyToPlayOrPause={false} />
						<span className="trim-label">{i ? 'After' : 'Before'}{edit ? `: ${(i ? edit.right : edit.left).name}` : ''}</span>
					</div>
				))}
			</div>
			<div className="trim-buttons">
				{key('−5', 'End the clip before the cut 5 frames earlier', () => trim(-5, 'out'))}{key('−1', 'End the clip before the cut 1 frame earlier', () => trim(-1, 'out'))}
				<button type="button" className="btn mini" title="Move the cut 1 frame back" disabled={!edit} onClick={() => trim(-1, 'roll')}><Icon name="chevLeft" size={11} />Cut</button>
				<button type="button" className="btn mini" title="Blend over the cut" disabled={!edit} onClick={() => edit && void useEd.getState().run([{ op: 'set_transition', id: edit.right.id, side: 'in', type: 'cross_dissolve', duration: 1 }], 'Cross dissolve')}>Dissolve</button>
				<button type="button" className="btn mini" title="Move the cut 1 frame on" disabled={!edit} onClick={() => trim(1, 'roll')}>Cut<Icon name="chevRight" size={11} /></button>
				{key('+1', 'Start the clip after the cut 1 frame later', () => trim(1, 'in'))}{key('+5', 'Start the clip after the cut 5 frames later', () => trim(5, 'in'))}
				<span className="dim">{edit ? `The cut at ${tc(cut, seq.fps)} on ${track.name}` : `${track.name} has no cut between two clips`}</span>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Source
export const SourceMonitor: React.FC = () => {
	const project = useProject(), id = useEd((s) => s.sourceItem), recent = useEd((s) => s.sourceRecent), assetBase = useEd((s) => s.assetBase), playing = useEd((s) => s.sourcePlaying), rate = useEd((s) => s.sourceRate), res = useEd((s) => s.playbackRes), set = useEd.setState;
	const box = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), player = useRef<PlayerRef>(null), waits = useBuffering(stage), it = itemById(project, id), seq = project ? activeSequence(project) : null;
	const fps = Math.round(it?.fps ?? seq?.fps ?? 30) || 30, size = useFit(box, it?.width && it?.height ? it.width / it.height : seq ? seq.width / seq.height : 16 / 9), dur = it?.duration ?? 5, frames = Math.max(1, Math.round(dur * fps)), props = useMemo(() => (it ? { item: it, assetBase } : null), [it, assetBase]);
	useReins(player, fps, frames - 1, true, id);
	if (!project || !it || !props) return <div className="monitor empty" onPointerDown={() => set({ focus: 'source' })}><div className="panel-empty">Double-click a file in the Project panel to look at it here. Mark the part you want with I and O, then put it into the sequence.</div></div>;
	const seek = (t: number) => useEd.getState().seekSource(t), now = () => useEd.getState().sourceTime, close = () => { const rest = recent.filter((r) => r !== it.id); set({ sourceItem: null, sourceRecent: rest }); };
	const out = (only?: 'video' | 'audio') => (e: React.DragEvent) => { e.dataTransfer.setData('application/x-cls-item', JSON.stringify({ itemId: it.id, only })); e.dataTransfer.effectAllowed = 'copy'; };
	return (
		<div className="monitor" onPointerDown={() => set({ focus: 'source' })}>
			<div className="mon-head">
				<select className="mon-source-menu" aria-label="Files looked at lately" value={it.id} onChange={(e) => useEd.getState().openSource(e.target.value)}>{recent.map((r) => { const ri = itemById(project, r); return ri ? <option key={r} value={r}>{ri.name}</option> : null; })}</select>
				<span className="grow" />
				<Btn icon="close" title="Close this file" onClick={close} />
			</div>
			<div className="mon-stage-wrap" ref={box} draggable onDragStart={out()}>
				<div className="mon-stage" ref={stage} style={{ width: size.w, height: size.h }}>
					<div style={{ width: size.w, height: size.h, overflow: 'hidden' }}>
						<Player ref={player} component={SourceVideo} inputProps={props} durationInFrames={frames} fps={fps} compositionWidth={it.width ?? seq?.width ?? 1920} compositionHeight={it.height ?? seq?.height ?? 1080} playbackRate={nearest(rate)} style={drawn(size, res)} acknowledgeRemotionLicense clickToPlay={false} doubleClickToFullscreen={false} spaceKeyToPlayOrPause={false}
							// keep the Player's AudioContext awake between plays: otherwise every Play waits ~100–200 ms for it to resume
							_experimentalKeepAudioContextAlive />
					</div>
					{it.kind === 'audio' && it.path ? <SourceWave path={it.path} dur={dur} color={itemColor(it)} /> : null}
					{waits ? <Waiting /> : null}
				</div>
			</div>
			<MiniRuler of="sourceTime" dur={dur} inP={it.inPoint} outP={it.outPoint} onSeek={seek} />
			<div className="mon-bar">
				<div className="mon-side"><Timecode fps={fps} of="sourceTime" className="now" onSet={seek} /><ResSelect /></div>
				<div className="mon-buttons">
					<Btn icon="in" title="Mark In (I)" onClick={() => { set({ focus: 'source' }); void A.markIn('in'); }} />
					<Btn icon="goIn" title="Go to In (Shift+I)" className="mon-extra" disabled={it.inPoint === null} onClick={() => seek(it.inPoint ?? 0)} />
					<Btn icon="stepBack" title="One frame back (Left)" onClick={() => seek(Math.max(0, now() - 1 / fps))} />
					<Btn icon={playing ? 'pause' : 'play'} title="Play or stop (Space)" className="play" onClick={() => useEd.getState().playPauseSource()} />
					<Btn icon="stepFwd" title="One frame on (Right)" onClick={() => seek(now() + 1 / fps)} />
					<Btn icon="goOut" title="Go to Out (Shift+O)" className="mon-extra" disabled={it.outPoint === null} onClick={() => seek(it.outPoint ?? dur)} />
					<Btn icon="out" title="Mark Out (O)" onClick={() => { set({ focus: 'source' }); void A.markIn('out'); }} />
					<span className="sep" />
					<Btn icon="insert" title="Put it in at the playhead; what follows moves on (,)" onClick={() => void A.editFromSource('insert')} />
					<Btn icon="overwrite" title="Put it over what is at the playhead (.)" onClick={() => void A.editFromSource('overwrite')} />
				</div>
				<div className="mon-side end">
					{it.kind === 'video' ? <><span className="mbtn drag-only mon-extra" draggable onDragStart={out('video')} title="Drag only the picture"><Icon name="video" /></span>{it.hasAudio ? <span className="mbtn drag-only mon-extra" draggable onDragStart={out('audio')} title="Drag only the sound"><Icon name="audio" /></span> : null}</> : null}
					<span className="tc dim" style={{ cursor: 'default' }} title="How long the marked part is">{tc((it.outPoint ?? dur) - (it.inPoint ?? 0), fps)}</span>
				</div>
			</div>
		</div>
	);
};

const SourceWave: React.FC<{ path: string; dur: number; color: string }> = ({ path, dur, color }) => {
	const peaks = usePeaks(useEd((s) => s.dir), path), ref = useRef<HTMLCanvasElement>(null), head = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const cv = ref.current;
		if (!cv || !peaks) return;
		const draw = () => { const k = window.devicePixelRatio || 1, g = cv.getContext('2d')!; cv.width = Math.round(cv.clientWidth * k); cv.height = Math.round(cv.clientHeight * k); g.fillStyle = color; const n = peaks.peaks.length, step = n / cv.width; for (let x = 0; x < cv.width; x++) { let p = 0; for (let i = Math.floor(x * step); i < Math.max(Math.floor(x * step) + 1, (x + 1) * step) && i < n; i++) p = Math.max(p, peaks.peaks[i]); const tall = Math.max(1, Math.pow(p, 0.7) * cv.height * 0.86); g.fillRect(x, (cv.height - tall) / 2, 1, tall); } };
		const ro = new ResizeObserver(draw);
		ro.observe(cv);
		return () => ro.disconnect();
	}, [peaks, color]);
	useLayoutEffect(() => { const place = () => { if (head.current) head.current.style.left = `${(useEd.getState().sourceTime / dur) * 100}%`; }; place(); return useEd.subscribe((s, p) => { if (s.sourceTime !== p.sourceTime) place(); }); }, [dur]);
	return <div className="source-wave"><canvas ref={ref} /><div className="sw-head" ref={head} /></div>;
};

/** Used by tests: the sequence as it is saved. */
export const _seq = seqNow;
