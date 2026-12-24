/**
 * Effect Controls (everything on one clip, with a small timeline for keyframes) and Properties (the same in short, and the
 * text and shapes of a graphic). Values are those at the playhead; changing one that is animated sets a keyframe there.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sourceOf } from '../../../shared/scenes';
import { measureShake } from '../steady';
import { ComponentEditor } from './ComponentEditor';
import { SceneEditor } from './SceneEditor';
import { BLEND_LABELS, EFFECT_BY_TYPE, TRANSITION_BY_TYPE, TRANSITIONS, type ParamDef } from '@cls/engine/src/seq/defs';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import { fitLut, packLut, readCube } from '@cls/engine/src/seq/lut';
import { transitionHandleStatus } from '@cls/engine/src/seq/render';
import type { Clip, Effect, GraphicLayer, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { Icon, Twisty } from '../icons';
import { clipName } from '../kinds';
import { trackMaskPath } from '../maskTrack';
import { findClip, itemById, tc, useEd, useProject, useSeq } from '../store';
import { openMenu, openMenuUnder, Scrub, Swatch, type MenuItem } from '../ui';

const run = (ops: SeqOp[], note: string) => void useEd.getState().run(ops, note);
const preview = (ops: SeqOp[]) => useEd.getState().preview(ops);
/** The playhead for things that are read and not watched: exact while it rests, four times a second while it plays. */
const useCalmTime = () => useEd((s) => (s.playing ? Math.floor(s.time * 4) / 4 : s.time));
const defaultOf = (p: ParamDef, seq: Sequence) => (p.type === 'point' && Array.isArray(p.default) ? [(p.default[0] as number) * seq.width, (p.default[1] as number) * seq.height] : p.default);

/** Single-effect clipboard for Effect Controls Copy / Paste (matches Premiere's effect-level copy/paste). */
let copiedEffect: { type: string; enabled: boolean; params: Effect['params'] } | null = null;

function pasteCopiedEffect(clip: Clip, track: Track) {
	if (!copiedEffect) return;
	const def = EFFECT_BY_TYPE[copiedEffect.type];
	if (!def || def.kind !== track.kind) {
		useEd.setState({ status: `${def?.name ?? copiedEffect.type} is not for ${track.kind === 'video' ? 'pictures' : 'sound'}` });
		return;
	}
	const sel = useEd.getState().selection;
	const targets = sel.includes(clip.id) ? sel : [clip.id];
	if (def.fixed) {
		const ops: SeqOp[] = [];
		for (const id of targets) {
			ops.push({ op: 'set_effect', id, effect: copiedEffect.type, enabled: copiedEffect.enabled });
			for (const [param, raw] of Object.entries(copiedEffect.params)) {
				if (isAnimated(raw)) ops.push({ op: 'set_keyframes', id, effect: copiedEffect.type, param, keyframes: structuredClone(raw.kf) });
				else ops.push({ op: 'set_param', id, effect: copiedEffect.type, param, value: structuredClone(raw) });
			}
		}
		run(ops, `Paste ${def.name}`);
	} else {
		run([{ op: 'add_effect', ids: targets, type: copiedEffect.type, params: structuredClone(copiedEffect.params) }], `Paste ${def.name}`);
	}
}

/** True when a video clip fills the entire sequence frame with no crop/key/mask, so Drop Shadow falls outside the canvas. */
function isFullFrameClip(clip: Clip, lt: number, hasMediaItem: boolean): boolean {
	if (!hasMediaItem || clip.graphic || clip.component) return false;
	const mo = clip.effects.find((e) => e.type === 'motion');
	const scale = mo && mo.enabled ? Number(valueAt(mo.params.scale, lt, 100)) : 100;
	const uniform = mo && mo.enabled ? Boolean(valueAt(mo.params.uniform, lt, true)) : true;
	const scaleW = uniform ? scale : (mo && mo.enabled ? Number(valueAt(mo.params.scaleWidth, lt, 100)) : 100);
	if (scale < 99.5 || scaleW < 99.5) return false;
	const hasCutout = clip.effects.some((e) => {
		if (!e.enabled) return false;
		if (e.type === 'mask' || e.type === 'color_key' || e.type === 'track_matte_key') return true;
		if (e.type === 'crop') {
			const sum = ['left', 'top', 'right', 'bottom'].reduce((acc, k) => acc + Number(valueAt(e.params[k], lt, 0)), 0);
			return sum > 0.1;
		}
		return false;
	});
	return !hasCutout;
}

function useTarget(): { seq: Sequence; track: Track; clip: Clip } | null {
	const seq = useSeq();
	const sel = useEd((s) => s.selection);
	if (!seq || !sel.length) return null;
	// prefer the first selected video clip, like Premiere shows the clip you clicked
	const found = sel.map((id) => findClip(seq, id)).filter(Boolean) as { track: Track; clip: Clip }[];
	const f = found[0];
	return f ? { seq, track: f.track, clip: f.clip } : null;
}

// ------------------------------------------------------------------ one parameter's value editor
export const ParamEditor: React.FC<{ seq: Sequence; clip: Clip; e: Effect; p: ParamDef; lt: number }> = ({ seq, clip, e, p, lt }) => {
	const raw = e.params[p.key];
	const v = valueAt(raw, lt, defaultOf(p, seq) as never) as unknown;
	const at = clip.start + lt;
	const send = (value: number | string | boolean | number[], done: boolean) => {
		const op: SeqOp = { op: 'set_param', id: clip.id, effect: e.id, param: p.key, value, at };
		if (done) run([op], `${EFFECT_BY_TYPE[e.type]?.name ?? e.type}: ${p.label}`); else preview([op]);
	};
	switch (p.type) {
		case 'number': case 'percent': case 'angle':
			return <Scrub value={Number(v)} step={p.step ?? 1} min={p.min} max={p.max} digits={(p.step ?? 1) < 1 ? 2 : 1} unit={p.unit} onChange={(n, d) => send(n, d)} />;
		case 'point': {
			const pt = (v as number[]) ?? [0, 0];
			return <span className="pe-point"><Scrub value={Math.round(pt[0] * 10) / 10} step={1} onChange={(n, d) => send([n, pt[1]], d)} /><Scrub value={Math.round(pt[1] * 10) / 10} step={1} onChange={(n, d) => send([pt[0], n], d)} /></span>;
		}
		case 'bool':
			return <input type="checkbox" checked={!!v} onChange={(ev) => send(ev.target.checked, true)} />;
		case 'select': {
			const opts = e.type === 'track_matte_key' && p.key === 'matte'
				? ['None', ...seq.videoTracks.map((t) => t.id)]
				: (p.options ?? []);
			return <select value={String(v)} onChange={(ev) => send(ev.target.value, true)}>{opts.map((o) => <option key={o} value={o}>{p.key === 'blend' ? BLEND_LABELS[o] ?? o : o}</option>)}</select>;
		}
		case 'color':
			return <Swatch value={String(v)} onChange={send} />;
		case 'rect': {
			const r = (v as number[]) ?? [0, 0, 1, 1];
			const lab = ['X', 'Y', 'W', 'H'];
			return <span className="pe-rect">{r.map((x, i) => <label key={i}>{lab[i]}<Scrub value={Math.round(x * 1000) / 10} step={0.5} min={-50} max={200} unit="%" onChange={(n, d) => { const nr = [...r]; nr[i] = n / 100; send(nr, d); }} /></label>)}</span>;
		}
		case 'shake':
			return <ShakeFile clip={clip} e={e} />;
		case 'table':
			return <TableFile clip={clip} e={e} />;
		case 'curve':
			return <CurveEditor pts={(v as number[]) ?? [0, 0, 1, 1]} color={p.key === 'curveR' ? '#ff6a6a' : p.key === 'curveG' ? '#5fe07a' : p.key === 'curveB' ? '#6aa5ff' : '#f6f6f2'} onChange={(pts, d) => send(pts, d)} />;
		case 'wheel':
			return <ColorWheel v={(v as number[]) ?? [0, 0]} onChange={(xy, d) => send(xy, d)} />;
	}
	return null;
};

/** Looks at the recording once, and again when somebody wants (the clip has become longer). */
const ShakeFile: React.FC<{ clip: Clip; e: Effect }> = ({ clip, e }) => {
	const [busy, setBusy] = useState(false), look = async () => { setBusy(true); try { const file = await measureShake(clip); await useEd.getState().run([{ op: 'set_param', id: clip.id, effect: e.id, param: 'file', value: file, at: clip.start }], 'Look at the shake'); } catch (err) { useEd.setState({ status: (err as Error).message }); } setBusy(false); };
	return <span className="pe-file"><button type="button" className="btn mini" disabled={busy} data-testid="shake-look" title="Looks at how the camera of this clip shakes" onClick={() => void look()}>{busy ? 'Looking…' : e.params.file ? 'Look again' : 'Look at the clip'}</button></span>;
};
/** Chooses a .cube file. The project keeps what it says as numbers, so the file itself is not needed any more. */
const TableFile: React.FC<{ clip: Clip; e: Effect }> = ({ clip, e }) => {
	const input = useRef<HTMLInputElement>(null), name = String(e.params.file ?? '');
	const take = async (f: File | undefined) => {
		if (!f) return;
		try {
			if (f.size > 60e6) throw new Error('This file is too large for a colour table.');
			const table = readCube(await f.text()), fit = fitLut(table), set = (param: string, value: string | number[]): SeqOp => ({ op: 'set_param', id: clip.id, effect: e.id, param, value, at: clip.start });
			await useEd.getState().run([set('table', packLut(fit)), set('file', f.name.replace(/\.cube$/i, ''))], `Color table ${f.name}`);
			if (fit.off.mean > 0.015) useEd.setState({ status: 'This table bends colours so much that they are shown nearly, not exactly, as it says' });
		} catch (err) { useEd.setState({ status: `${f.name}: ${(err as Error).message}` }); }
	};
	return <span className="pe-file"><button type="button" className="btn mini" title={name ? 'Choose another .cube file' : 'Choose a .cube file'} onClick={() => input.current?.click()}>{name || 'Choose a .cube file'}</button><input ref={input} type="file" accept=".cube" hidden data-testid="lut-file" onChange={(ev) => { void take(ev.target.files?.[0]); ev.target.value = ''; }} /></span>;
};

type Point = [number, number];
/** A curve: click to add a point, drag to move it, Alt+click takes it away (points 0 to 1). */
const CurveEditor: React.FC<{ pts: number[]; color: string; onChange: (pts: number[], done: boolean) => void }> = ({ pts, color, onChange }) => {
	const list: Point[] = [];
	for (let i = 0; i + 1 < pts.length; i += 2) list.push([pts[i], pts[i + 1]]);
	list.sort((a, b) => a[0] - b[0]);
	const ref = useRef<SVGSVGElement>(null), drag = useRef<{ i: number; from: Point[]; moved: boolean } | null>(null), clamp = (v: number) => Math.min(1, Math.max(0, v)), flat = (l: Point[]) => l.flat().map((n) => Math.round(n * 1000) / 1000);
	const at = (e: React.PointerEvent): Point => { const r = ref.current!.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp(1 - (e.clientY - r.top) / r.height)]; };
	// The ends stay at the sides, the others between their neighbours.
	const moved = (d: { i: number; from: Point[] }, [x, y]: Point) => d.from.map((q, i) => (i !== d.i ? q : [i === 0 ? 0 : i === d.from.length - 1 ? 1 : Math.min(d.from[i + 1][0] - 0.01, Math.max(d.from[i - 1][0] + 0.01, x)), y])) as Point[];
	return (
		<svg ref={ref} className="curve-ed" width={132} height={132} viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="Curve"
			onPointerDown={(e) => {
				if (e.button) return;
				const p = at(e), hit = list.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 0.06);
				if (e.altKey) { if (hit > 0 && hit < list.length - 1) onChange(flat(list.filter((_, i) => i !== hit)), true); return; }
				e.currentTarget.setPointerCapture(e.pointerId);
				if (hit >= 0) { drag.current = { i: hit, from: list, moved: false }; return; }
				const from = [...list, p].sort((a, b) => a[0] - b[0]);
				drag.current = { i: from.indexOf(p), from, moved: true };
				onChange(flat(from), false);
			}}
			onPointerMove={(e) => { const d = drag.current; if (!d) return; d.moved = true; onChange(flat(moved(d, at(e))), false); }}
			onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d?.moved) onChange(flat(moved(d, at(e))), true); }} onPointerCancel={() => { drag.current = null; useEd.getState().preview(null); }}>
			{[0.25, 0.5, 0.75].map((g) => <path key={g} d={`M${g} 0V1M0 ${g}H1`} stroke="#2f3136" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
			<polyline points={list.map(([x, y]) => `${x},${1 - y}`).join(' ')} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
			{list.map(([x, y], i) => <circle key={i} cx={x} cy={1 - y} r="0.032" fill={color} />)}
		</svg>
	);
};

/** A tint: from the middle towards a colour, the further the stronger. Double-click takes it away. */
const ColorWheel: React.FC<{ v: number[]; onChange: (xy: number[], done: boolean) => void }> = ({ v, onChange }) => {
	const ref = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
	const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } return [Math.round(x * 100) / 100, Math.round(y * 100) / 100]; };
	return (
		<div className="wheel-ed" ref={ref} title="Drag to tint, double-click to take it away" onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY, moved: false }; }}
			onPointerMove={(e) => { const f = from.current; if (!f) return; if (!f.moved && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 2) return; f.moved = true; onChange(at(e), false); }}
			onPointerUp={(e) => { const f = from.current; from.current = null; if (f?.moved) onChange(at(e), true); }} onPointerCancel={() => { from.current = null; useEd.getState().preview(null); }} onDoubleClick={() => onChange([0, 0], true)}>
			<div className="wheel-puck" style={{ left: `${(v[0] + 1) * 50}%`, top: `${(1 - v[1]) * 50}%` }} />
		</div>
	);
};

// ------------------------------------------------------------------ Effect Controls
const LANE = 160;
/** The line of the playhead over the keyframes. It moves by itself. */
const LaneHead: React.FC<{ clip: Clip }> = ({ clip }) => {
	const ref = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => { const place = () => { const x = ((useEd.getState().time - clip.start) / Math.max(0.01, clip.duration)) * LANE; if (ref.current) { ref.current.style.left = `${Math.min(LANE, Math.max(0, x))}px`; ref.current.style.opacity = x < -0.5 || x > LANE + 0.5 ? '0.3' : ''; } }; place(); return useEd.subscribe((s, p) => { if (s.time !== p.time) place(); }); }, [clip.start, clip.duration]);
	return <div className="ec-ph" ref={ref} />;
};
const EASES: Record<string, string> = { linear: 'Even', bezier: 'Soft', hold: 'Jump', 'ease-in': 'Starts Slowly', 'ease-out': 'Ends Slowly' };

export const EffectControls: React.FC = () => {
	const t = useTarget(), project = useProject(), time = useCalmTime(), selT = useEd((s) => s.selectedTransition), seq = useSeq(), [open, setOpen] = useState<Record<string, boolean>>({}), [lanes, setLanes] = useState<boolean | null>(null), [trackingId, setTrackingId] = useState<string | null>(null), trackAbort = useRef<AbortController | null>(null), [, again] = useState(0);
	const focus = () => useEd.setState({ focus: 'effectControls' });
	if (selT && seq) { const f = findClip(seq, selT.clipId); if (f && (selT.side === 'in' ? f.clip.tIn : f.clip.tOut)) return <TransitionControls clip={f.clip} track={f.track} side={selT.side} seq={seq} />; }
	if (!t || !project) return <div className="panel-empty" onPointerDown={focus}>Click a clip to see what is on it.</div>;
	const { seq: s, clip, track } = t, lt = Math.max(0, Math.min(clip.duration, time - clip.start)), fixed = clip.effects.filter((e) => EFFECT_BY_TYPE[e.type]?.fixed), added = clip.effects.filter((e) => !EFFECT_BY_TYPE[e.type]?.fixed), it = itemById(project, clip.itemId), assetBase = useEd.getState().assetBase;
	const W = LANE, xOf = (sec: number) => (sec / Math.max(0.01, clip.duration)) * W, isOpen = (e: Effect) => open[e.id] ?? (EFFECT_BY_TYPE[e.type]?.fixed ? e.type === 'motion' || e.type === 'volume' : true);
	// The lanes are there as soon as something is animated, or when they are asked for.
	const showTl = lanes ?? clip.effects.some((e) => Object.values(e.params).some((v) => isAnimated(v)));

	const startMaskTrack = async (e: Effect, direction: 1 | -1, maxFrames?: number) => {
		if (!it || it.kind !== 'video' || !it.path) {
			useEd.setState({ status: 'A mask can only follow something in a recording' });
			return;
		}
		if (trackingId) {
			trackAbort.current?.abort();
			return;
		}
		const ctl = new AbortController();
		trackAbort.current = ctl;
		setTrackingId(e.id);
		const rawRect = e.params.rect;
		const curRect = valueAt(rawRect, lt, [0.3, 0.3, 0.4, 0.4]) as [number, number, number, number];
		const existing = isAnimated(rawRect) ? rawRect.kf : [];
		const videoUrl = assetBase + it.path.split('/').map(encodeURIComponent).join('/');
		useEd.setState({ status: 'The mask is following…' });
		try {
			const keyframes = await trackMaskPath({
				videoUrl, clip, item: it, fps: s.fps, startLt: lt, startRect: curRect, direction, maxFrames, existingKeyframes: existing, signal: ctl.signal,
				onProgress: (pct, tNow) => { useEd.setState({ status: `The mask is following… ${pct} %` }); useEd.getState().seek(clip.start + tNow); },
			});
			await useEd.getState().run([{ op: 'set_keyframes', id: clip.id, effect: e.id, param: 'rect', keyframes }], 'The mask follows');
			useEd.setState({ status: `The mask follows now, with ${keyframes.length} keyframes` });
		} catch (err) {
			useEd.setState({ status: ctl.signal.aborted ? 'Stopped following' : `The mask could not follow: ${err instanceof Error ? err.message : String(err)}` });
		} finally {
			trackAbort.current = null;
			setTrackingId(null);
		}
	};

	const canPasteHere = !!copiedEffect && EFFECT_BY_TYPE[copiedEffect.type]?.kind === track.kind;
	const effectBlock = (e: Effect, i: number, list: Effect[]) => {
		const def = EFFECT_BY_TYPE[e.type];
		const params = (def?.params ?? []).filter((p) => !p.hidden);
		const groups = [...new Set(params.map((p) => p.group ?? ''))];
		const name = def?.name ?? e.type, effectMenu: MenuItem[] = [
			{ label: `Copy ${name}`, run: () => { copiedEffect = { type: e.type, enabled: e.enabled, params: structuredClone(e.params) }; again((n) => n + 1); useEd.setState({ status: `${name} is copied: paste it on another clip here` }); } },
			...(canPasteHere ? [{ label: `Paste ${EFFECT_BY_TYPE[copiedEffect!.type]?.name ?? copiedEffect!.type}`, run: () => pasteCopiedEffect(clip, track) }] : []),
			{ label: 'Reset', run: () => run([{ op: 'set_effect', id: clip.id, effect: e.id, reset: true }], `Reset ${name}`) },
			...(def?.fixed ? [] : [
				{ sep: true },
				{ label: 'Move Up', disabled: i === 0, run: () => run([{ op: 'move_effect', id: clip.id, effect: e.id, index: clip.effects.indexOf(e) - 1 }], `Move ${name} up`) },
				{ label: 'Move Down', disabled: i === list.length - 1, run: () => run([{ op: 'move_effect', id: clip.id, effect: e.id, index: clip.effects.indexOf(e) + 1 }], `Move ${name} down`) },
				{ label: 'Remove', run: () => run([{ op: 'remove_effect', id: clip.id, effect: e.id }], `Remove ${name}`) },
			]),
		];
		const fullFrameShadowHint = e.type === 'drop_shadow' && isFullFrameClip(clip, lt, !!it && it.kind !== 'adjustment' && it.kind !== 'transparent');
		return (
			<div key={e.id} className={`ec-effect${e.enabled ? '' : ' bypassed'}`} draggable={!def?.fixed}
				onDragStart={(ev) => { if (!(ev.target as HTMLElement).classList?.contains('ec-effect')) return; ev.dataTransfer.setData('application/x-cls-fx-move', JSON.stringify({ clip: clip.id, effect: e.id })); }}
				onDragOver={(ev) => { if (ev.dataTransfer.types.includes('application/x-cls-fx-move')) ev.preventDefault(); }}
				onDrop={(ev) => { const raw = ev.dataTransfer.getData('application/x-cls-fx-move'); if (!raw) return; const m = JSON.parse(raw); if (m.clip === clip.id && m.effect !== e.id) run([{ op: 'move_effect', id: clip.id, effect: m.effect, index: clip.effects.indexOf(e) }], 'Reorder effects'); }}>
				<div className="ec-row ec-head" onContextMenu={(ev) => openMenu(ev, effectMenu)} onDoubleClick={() => setOpen({ ...open, [e.id]: !isOpen(e) })}>
					<span onClick={() => setOpen({ ...open, [e.id]: !isOpen(e) })}><Twisty open={isOpen(e)} /></span>
					<input type="checkbox" checked={e.enabled} title={e.enabled ? 'On' : 'Off'} aria-label={`${name} on`} onChange={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, enabled: !e.enabled }], `${name} ${e.enabled ? 'off' : 'on'}`)} />
					<span className="ec-name" onClick={() => setOpen({ ...open, [e.id]: !isOpen(e) })}>{name}</span>
					{def?.exportOnly ? <span className="fx-tag">in the export</span> : null}
					<span className="grow" />
					<button type="button" className="mbtn" title="Reset" onClick={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, reset: true }], `Reset ${name}`)}><Icon name="reset" size={13} /></button>
					<button type="button" className="mbtn" title="Copy, move, remove" onClick={(ev) => openMenuUnder(ev.currentTarget, effectMenu)}><Icon name="more" size={13} /></button>
				</div>
				{isOpen(e) && fullFrameShadowHint ? <div className="ec-note-warn">This clip fills the frame, so its shadow falls outside. Make it smaller in Motion, or crop it.</div> : null}
				{isOpen(e) && e.type === 'mask' ? (
					<div className="ec-row ec-track-bar">
						<span className="dim">Follow what is in the mask</span><span className="grow" />
						{trackingId === e.id ? <button type="button" className="btn mini" onClick={() => trackAbort.current?.abort()}>Stop</button> : ([['trackBack', 'Back to the start', -1, undefined], ['stepBack', 'One frame back', -1, 1], ['stepFwd', 'One frame on', 1, 1], ['trackFwd', 'On to the end', 1, undefined]] as const).map(([icon, title, way, most]) => <button key={icon} type="button" className="mbtn" title={title} disabled={it?.kind !== 'video'} onClick={() => void startMaskTrack(e, way, most)}><Icon name={icon} size={14} /></button>)}
					</div>
				) : null}
				{isOpen(e) ? groups.map((g) => (
					<div key={g} className="ec-group">
						{g && groups.length > 1 ? <div className="ec-row ec-groupname">{g}</div> : null}
						{params.filter((p) => (p.group ?? '') === g && !(e.type === 'motion' && p.key === 'scaleWidth' && valueAt(e.params.uniform, lt, true as boolean))).map((p) => {
							const anim = isAnimated(e.params[p.key]);
							const kfs = anim ? (e.params[p.key] as { kf: { t: number; v: unknown; i: string }[] }).kf : [];
							const onKf = kfs.some((k) => Math.abs(k.t - lt) < 0.5 / s.fps);
							const prev = [...kfs].reverse().find((k) => k.t < lt - 0.5 / s.fps), next = kfs.find((k) => k.t > lt + 0.5 / s.fps);
							return (
								<div key={p.key} className="ec-row ec-param">
									<button className={`ec-watch${anim ? ' on' : ''}`} disabled={p.animatable === false} title={anim ? 'Stop animating (its keyframes go)' : 'Animate: set a keyframe here'} onClick={() => run([{ op: 'animate', id: clip.id, effect: e.id, param: p.key, on: !anim, at: time }], anim ? `Stop animating ${p.label}` : `Animate ${p.label}`)}><Icon name="stopwatch" size={13} /></button>
									<span className="ec-label" title={p.label}>{p.label}</span>
									<span className="ec-value"><ParamEditor seq={s} clip={clip} e={e} p={p} lt={lt} /></span>
									{anim ? (
										<span className="ec-kfnav">
											<button className="mbtn" disabled={!prev} title="The keyframe before" onClick={() => prev && useEd.getState().seek(clip.start + prev.t)}><Icon name="chevLeft" size={11} /></button>
											<button className="mbtn" title={onKf ? 'Remove this keyframe' : 'Set a keyframe here'} onClick={() => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: onKf ? 'remove' : 'add', t: Math.round(lt * s.fps) / s.fps }], onKf ? 'Remove keyframe' : 'Add keyframe')}><Icon name={onKf ? 'diamondOn' : 'diamond'} size={11} /></button>
											<button className="mbtn" disabled={!next} title="The next keyframe" onClick={() => next && useEd.getState().seek(clip.start + next.t)}><Icon name="chevRight" size={11} /></button>
										</span>
									) : showTl ? <span className="ec-kfnav" /> : null}
									{showTl ? (
										<span className="ec-lane" style={{ width: W }}>
											{kfs.map((k) => <KeyDiamond key={k.t} x={xOf(k.t)} k={k} clip={clip} e={e} p={p} W={W} fps={s.fps} />)}
										</span>
									) : null}
								</div>
							);
						})}
					</div>
				)) : null}
			</div>
		);
	};
	return (
		<div className="effect-controls" onPointerDown={focus}>
			<div className="ec-top">
				<b>{clipName(clip, it)}</b><span className="grow" />
				{canPasteHere ? <button type="button" className="btn mini" onClick={() => pasteCopiedEffect(clip, track)}>Paste {EFFECT_BY_TYPE[copiedEffect!.type]?.name ?? copiedEffect!.type}</button> : null}
				<button type="button" className={`mbtn${showTl ? ' on' : ''}`} title={showTl ? 'Hide the keyframes' : 'Show the keyframes'} aria-pressed={showTl} onClick={() => setLanes(!showTl)}><Icon name="diamond" size={13} /></button>
			</div>
			{showTl ? <div className="ec-ruler" style={{ marginLeft: 'auto', width: W }}><span>{tc(clip.start, s.fps).slice(3)}</span><span>{tc(clip.start + clip.duration, s.fps).slice(3)}</span><LaneHead clip={clip} /></div> : null}
			<div className="ec-scroll">
				{clip.component ? (sourceOf(clip) ? <SceneEditor clip={clip} /> : <ComponentEditor clip={clip} look={s.look} />) : null}
				{fixed.map((e, i) => effectBlock(e, i, fixed))}
				{added.map((e, i) => effectBlock(e, i, added))}
				{added.length === 0 ? <div className="ec-hint">Drop an effect here from the Effects panel.</div> : null}
			</div>
		</div>
	);
};

const KeyDiamond: React.FC<{ x: number; k: { t: number; i: string }; clip: Clip; e: Effect; p: ParamDef; W: number; fps: number }> = ({ x, k, clip, e, p, W, fps }) => {
	const d = useRef<{ x0: number } | null>(null);
	const tOf = (dx: number) => Math.max(0, Math.min(clip.duration, k.t + (dx / W) * clip.duration));
	return (
		<span className={`ec-key i-${k.i}`} style={{ left: x }} title={`${k.t.toFixed(2)} s, ${(EASES[k.i] ?? k.i).toLowerCase()}`}
			onPointerDown={(ev) => { if (ev.button) return; ev.stopPropagation(); (ev.target as Element).setPointerCapture(ev.pointerId); d.current = { x0: ev.clientX }; }} onPointerCancel={() => { d.current = null; useEd.getState().preview(null); }}
			onPointerMove={(ev) => { if (!d.current || Math.abs(ev.clientX - d.current.x0) < 2) return; preview([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'move', t: k.t, to: Math.round(tOf(ev.clientX - d.current.x0) * fps) / fps }]); }}
			onPointerUp={(ev) => { const s = d.current; d.current = null; if (!s) return; const dx = ev.clientX - s.x0; if (Math.abs(dx) < 2) { useEd.getState().preview(null); useEd.getState().seek(clip.start + k.t); return; } run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'move', t: k.t, to: Math.round(tOf(dx) * fps) / fps }], 'Move keyframe'); }}
			onContextMenu={(ev) => openMenu(ev, [
				...(['linear', 'bezier', 'hold', 'ease-in', 'ease-out'] as const).map((i) => ({ label: EASES[i], checked: k.i === i, run: () => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'interp', t: k.t, interp: i }], `Keyframe ${EASES[i].toLowerCase()}`) })),
				{ sep: true },
				{ label: 'Remove', run: () => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'remove', t: k.t }], 'Remove keyframe') },
			])} />
	);
};

const TransitionControls: React.FC<{ clip: Clip; track: Track; side: 'in' | 'out'; seq: Sequence }> = ({ clip, track, side, seq }) => {
	const project = useProject();
	const tr = side === 'in' ? clip.tIn : clip.tOut;
	if (!tr) return null;
	const def = TRANSITION_BY_TYPE[tr.type], short = transitionHandleStatus(track, clip, new Map((project?.items ?? []).map((i) => [i.id, i])), side), long = clip.duration * seq.fps;
	const set = (patch: Partial<{ type: string; duration: number; align: 'center' | 'start' | 'end'; params: Record<string, string | number | boolean> }>, done = true) => { const op: SeqOp = { op: 'set_transition', id: clip.id, side, type: patch.type ?? tr.type, duration: patch.duration, align: patch.align, params: patch.params }; if (done) run([op], def?.name ?? 'Transition'); else preview([op]); };
	const row = (label: string, value: React.ReactNode) => <div key={label} className="ec-row ec-param"><span className="ec-label">{label}</span><span className="ec-value">{value}</span></div>, kinds = TRANSITIONS.filter((t) => t.kind === track.kind);
	return (
		<div className="effect-controls" onPointerDown={() => useEd.setState({ focus: 'effectControls' })}>
			<div className="ec-top"><b>{def?.name ?? tr.type}</b><span className="grow" /><button type="button" className="btn mini" onClick={() => { useEd.setState({ selectedTransition: null }); run([{ op: 'set_transition', id: clip.id, side, type: null }], 'Remove transition'); }}>Remove</button></div>
			<div className="ec-scroll">
				{def?.description ? <div className="ec-hint">{def.description}</div> : null}
				{short.insufficient ? <div className="ec-note-warn">{short.headShort > 0.01 && short.tailShort > 0.01 ? 'Both recordings are' : short.headShort > 0.01 ? 'The second recording is' : 'The first recording is'} too short here, so a picture stands still for part of it. Make it shorter, or move it off the cut.</div> : null}
				{row('What', <select value={tr.type} onChange={(e) => set({ type: e.target.value })}>{[...new Set(kinds.map((t) => t.category))].map((c) => <optgroup key={c} label={c}>{kinds.filter((t) => t.category === c).map((t) => <option key={t.type} value={t.type}>{t.name}</option>)}</optgroup>)}</select>)}
				{row('How long', <><Scrub value={Math.round(tr.duration * seq.fps)} step={1} min={1} max={long} unit=" frames" onChange={(n, d) => set({ duration: n / seq.fps }, d)} /><span className="dim">{tr.duration.toFixed(2)} s</span></>)}
				{side === 'in' ? row('Where', <select value={tr.align} onChange={(e) => set({ align: e.target.value as 'center' })}><option value="center">On the cut</option><option value="start">After the cut</option><option value="end">Before the cut</option></select>) : null}
				{(def?.params ?? []).map((p) => row(p.label, p.type === 'select' ? <select value={String(tr.params[p.key] ?? p.default)} onChange={(e) => set({ params: { [p.key]: e.target.value } })}>{p.options?.map((o) => <option key={o}>{o}</option>)}</select> : p.type === 'bool' ? <input type="checkbox" checked={Boolean(tr.params[p.key] ?? p.default)} onChange={(e) => set({ params: { [p.key]: e.target.checked } })} /> : p.type === 'color' ? <Swatch value={String(tr.params[p.key] ?? p.default)} onChange={(c, d) => set({ params: { [p.key]: c } }, d)} /> : <Scrub value={Number(tr.params[p.key] ?? p.default)} min={p.min} max={p.max} step={p.step ?? 1} onChange={(n, d) => set({ params: { [p.key]: n } }, d)} />))}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Properties (cards)
export const PropertiesPanel: React.FC = () => {
	const t = useTarget(), project = useProject(), time = useCalmTime(), focus = () => useEd.setState({ focus: 'properties' });
	if (!t || !project) return <div className="panel-empty" onPointerDown={focus}>Click a clip to see its settings.</div>;
	const { seq, clip, track } = t, lt = Math.max(0, Math.min(clip.duration, time - clip.start)), it = itemById(project, clip.itemId), footage = track.kind === 'video' && (it?.kind === 'video' || it?.kind === 'image');
	return (
		<div className="properties" onPointerDown={focus}>
			<div className="pr-card">
				<div className="pr-title"><input type="checkbox" checked={clip.enabled} title={clip.enabled ? 'On' : 'Off'} aria-label="Clip on" onChange={(e) => run([{ op: 'set_clip', id: clip.id, enabled: e.target.checked }], e.target.checked ? 'Clip on' : 'Clip off')} />{clipName(clip, it)}</div>
				<div className="pr-grid">
					<span>Starts</span><span className="tc">{tc(clip.start, seq.fps)}</span>
					<span>Lasts</span><span className="tc">{tc(clip.duration, seq.fps)}</span>
					{it?.path ? <><span>Speed</span><span><Scrub value={Math.round(clip.speed * 1000) / 10} step={1} min={1} max={10000} unit=" %" onChange={(n, d) => { const op: SeqOp = { op: 'set_clip', id: clip.id, speed: n / 100, ripple: false }; if (d) run([op], `Speed ${n} %`); else preview([op]); }} /></span></> : null}
					{footage ? <><span>In the frame</span><span><select value={clip.fit} onChange={(e) => run([{ op: 'set_clip', id: clip.id, fit: e.target.value as 'fit', alone: true }], 'In the frame')}><option value="fit">All of it</option><option value="fill">Fills the frame</option><option value="stretch">Stretched</option><option value="none">Pixel for pixel</option></select></span></> : null}
				</div>
			</div>
			{clip.graphic ? <GraphicEditor key={clip.id} clip={clip} /> : null}
			{clip.component ? <div className="pr-card">{sourceOf(clip) ? <SceneEditor clip={clip} /> : <ComponentEditor clip={clip} look={seq.look} compact />}</div> : null}
			{clip.effects.map((e) => {
				const def = EFFECT_BY_TYPE[e.type], name = def?.name ?? e.type, params = (def?.params ?? []).filter((p) => !p.hidden && p.type !== 'curve' && !(e.type === 'motion' && (p.key === 'antiFlicker' || (p.key === 'scaleWidth' && valueAt(e.params.uniform, lt, true as boolean))))), most = e.type === 'lumetri' ? 9 : 40;
				return (
					<div key={e.id} className={`pr-card${e.enabled ? '' : ' bypassed'}`}>
						<div className="pr-title">
							<input type="checkbox" checked={e.enabled} title={e.enabled ? 'On' : 'Off'} aria-label={`${name} on`} onChange={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, enabled: !e.enabled }], `${name} ${e.enabled ? 'off' : 'on'}`)} />{name}<span className="grow" />
							<button type="button" className="mbtn" title="Reset" onClick={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, reset: true }], `Reset ${name}`)}><Icon name="reset" size={12} /></button>
							{def?.fixed ? null : <button type="button" className="mbtn" title="Remove" onClick={() => run([{ op: 'remove_effect', id: clip.id, effect: e.id }], `Remove ${name}`)}><Icon name="close" size={12} /></button>}
						</div>
						<div className="pr-grid">{params.slice(0, most).map((p) => <React.Fragment key={p.key}><span title={p.label}>{p.label}{isAnimated(e.params[p.key]) ? <Icon name="diamondOn" size={9} /> : null}</span><span><ParamEditor seq={seq} clip={clip} e={e} p={p} lt={lt} /></span></React.Fragment>)}</div>
						{params.length > most || e.type === 'lumetri' ? <button type="button" className="link pr-more" onClick={() => useEd.getState().show('effectControls')}>Looks, curves and color wheels</button> : null}
					</div>
				);
			})}
		</div>
	);
};

/** The texts and shapes of a graphic. */
const GraphicEditor: React.FC<{ clip: Clip }> = ({ clip }) => {
	const [cur, setCur] = useState(0), layers = clip.graphic!.layers, at = Math.min(cur, layers.length - 1), l = layers[at], [text, setText] = useState<string | null>(null);
	useEffect(() => setText(null), [l?.id]);
	if (!l) return null;
	const update = (patch: Partial<GraphicLayer> & Record<string, unknown>, done = true, note = 'Edit graphic') => { const op: SeqOp = { op: 'set_clip', id: clip.id, graphic: { layers: layers.map((q, i) => (i === at ? ({ ...q, ...patch } as GraphicLayer) : q)) }, alone: true }; if (done) run([op], note); else preview([op]); };
	const s = l.type === 'text' ? l.style : null, setStyle = (patch: Record<string, unknown>, done = true) => update({ style: { ...s, ...patch } } as never, done, 'Text style');
	const place = <><span>Place</span><span className="pe-point"><Scrub value={Math.round(l.x)} onChange={(n, d) => update({ x: n }, d, 'Move')} /><Scrub value={Math.round(l.y)} onChange={(n, d) => update({ y: n }, d, 'Move')} /></span></>;
	return (
		<div className="pr-card">
			<div className="pr-title">Graphic</div>
			{layers.length > 1 ? <div className="pr-layers">{layers.map((q, i) => <div key={q.id} className={`pr-layer${i === at ? ' on' : ''}`} style={{ opacity: q.hidden ? 0.5 : undefined }} onClick={() => setCur(i)}><Icon name={q.type === 'text' ? 'type' : q.type} size={13} />{q.type === 'text' ? q.text.slice(0, 40) || q.name : q.name}</div>)}</div> : null}
			{l.type === 'text' && s ? (
				<div className="pr-grid">
					<span>Text</span><span><textarea value={text ?? l.text} rows={2} aria-label="Text" onChange={(e) => { setText(e.target.value); update({ text: e.target.value }, false); }} onBlur={() => { const v = text; setText(null); if (v !== null && v !== savedText(clip.id, l.id)) update({ text: v }, true, 'Text'); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setText(null); useEd.getState().preview(null); requestAnimationFrame(() => (e.target as HTMLElement).blur()); } }} /></span>
					<span>Font</span><span><select value={s.font} onChange={(e) => setStyle({ font: e.target.value })}>{['Inter', 'Archivo Black', 'JetBrains Mono'].map((f) => <option key={f}>{f}</option>)}</select></span>
					<span>Size</span><span><Scrub value={s.size} min={4} max={1000} onChange={(n, d) => setStyle({ size: n }, d)} /></span>
					<span>Weight</span><span><select value={s.weight} onChange={(e) => setStyle({ weight: Number(e.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w}>{w}</option>)}</select></span>
					<span>Lines are</span><span><select value={s.align} onChange={(e) => setStyle({ align: e.target.value })}><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option></select></span>
					<span>Letter spacing</span><span><Scrub value={s.tracking} min={-200} max={1000} onChange={(n, d) => setStyle({ tracking: n }, d)} /></span>
					<span>Color</span><span><Swatch value={s.color} onChange={(c, d) => setStyle({ color: c }, d)} /></span>
					<span>Capitals</span><span><input type="checkbox" checked={s.caps} onChange={(e) => setStyle({ caps: e.target.checked })} /></span>
					<span>Italic</span><span><input type="checkbox" checked={s.italic} onChange={(e) => setStyle({ italic: e.target.checked })} /></span>
					<span>Outline</span><span><input type="checkbox" checked={!!s.stroke} onChange={(e) => setStyle({ stroke: e.target.checked ? { color: '#121316', width: 4 } : undefined })} />{s.stroke ? <><Swatch value={s.stroke.color} onChange={(c, d) => setStyle({ stroke: { ...s.stroke!, color: c } }, d)} /><Scrub value={s.stroke.width} min={0} max={60} onChange={(n, d) => setStyle({ stroke: { ...s.stroke!, width: n } }, d)} /></> : null}</span>
					<span>Block behind</span><span><input type="checkbox" checked={!!s.background} onChange={(e) => setStyle({ background: e.target.checked ? { color: '#121316', padding: 16, radius: 6 } : undefined })} />{s.background ? <Swatch value={s.background.color.slice(0, 7)} onChange={(c, d) => setStyle({ background: { ...s.background!, color: c } }, d)} /> : null}</span>
					<span>Shadow</span><span><input type="checkbox" checked={!!s.shadow} onChange={(e) => setStyle({ shadow: e.target.checked ? { color: '#000000', blur: 12, x: 4, y: 4 } : undefined })} /></span>
					{place}
				</div>
			) : l.type !== 'text' ? (
				<div className="pr-grid">
					<span>Color</span><span><Swatch value={l.fill} onChange={(c, d) => update({ fill: c }, d)} /></span>
					<span>Opacity</span><span><Scrub value={Math.round(l.opacity * 100)} min={0} max={100} unit=" %" onChange={(n, d) => update({ opacity: n / 100 }, d)} /></span>
					{l.type === 'rect' ? <><span>Round corners</span><span><Scrub value={l.radius} min={0} max={1000} onChange={(n, d) => update({ radius: n }, d)} /></span></> : null}
					<span>Outline</span><span><input type="checkbox" checked={!!l.stroke} onChange={(e) => update({ stroke: e.target.checked ? { color: '#f6f6f2', width: 4 } : undefined })} />{l.stroke ? <><Swatch value={l.stroke.color} onChange={(c, d) => update({ stroke: { ...l.stroke!, color: c } }, d)} /><Scrub value={l.stroke.width} min={0} max={200} onChange={(n, d) => update({ stroke: { ...l.stroke!, width: n } }, d)} /></> : null}</span>
					{place}
					<span>Size</span><span className="pe-point"><Scrub value={Math.round(l.w)} min={1} onChange={(n, d) => update({ w: n }, d, 'Size')} /><Scrub value={Math.round(l.h)} min={1} onChange={(n, d) => update({ h: n }, d, 'Size')} /></span>
				</div>
			) : null}
			<div className="pr-row">
				<button type="button" className="btn mini" onClick={() => update({ hidden: !l.hidden } as never, true, l.hidden ? 'Show' : 'Hide')}>{l.hidden ? 'Show' : 'Hide'}</button>
				{layers.length > 1 ? <button type="button" className="btn mini" onClick={() => { run([{ op: 'set_clip', id: clip.id, graphic: { layers: layers.filter((_, i) => i !== at) }, alone: true }], 'Remove from the graphic'); setCur(0); }}>Remove</button> : null}
			</div>
		</div>
	);
};
/** The text as it is saved (while somebody types, the one on screen is only a preview). */
const savedText = (clip: string, layer: string) => { const p = useEd.getState().project, l = p?.sequences.flatMap((q) => q.videoTracks).flatMap((t) => t.clips).find((c) => c.id === clip)?.graphic?.layers.find((x) => x.id === layer); return l?.type === 'text' ? l.text : null; };
