/**
 * Effect Controls (the full effect stack of one clip, with a mini timeline for keyframes) and Properties (the simpler
 * card view, plus text/shape styling for graphics). Values shown are the values at the playhead; when a parameter is
 * animated, changing it adds or updates the keyframe at the playhead, exactly like Premiere.
 */
import React, { useRef, useState } from 'react';
import { sourceOf } from '../../../shared/scenes';
import { ComponentEditor } from './ComponentEditor';
import { SceneEditor } from './SceneEditor';
import { BLEND_LABELS, EFFECT_BY_TYPE, TRANSITION_BY_TYPE, TRANSITIONS, type ParamDef } from '@cls/engine/src/seq/defs';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import { transitionHandleStatus } from '@cls/engine/src/seq/render';
import type { Clip, Effect, GraphicLayer, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { Icon } from '../icons';
import { trackMaskPath } from '../maskTrack';
import { findClip, itemById, tc, useEd, useProject, useSeq } from '../store';
import { openMenu, Scrub, Swatch } from '../ui';

const run = (ops: SeqOp[], note: string) => void useEd.getState().run(ops, note);
const preview = (ops: SeqOp[]) => useEd.getState().preview(ops);
const defaultOf = (p: ParamDef, seq: Sequence) => (p.type === 'point' && Array.isArray(p.default) ? [(p.default[0] as number) * seq.width, (p.default[1] as number) * seq.height] : p.default);

/** Single-effect clipboard for Effect Controls Copy / Paste (matches Premiere's effect-level copy/paste). */
let copiedEffect: { type: string; enabled: boolean; params: Effect['params'] } | null = null;

function pasteCopiedEffect(clip: Clip, track: Track) {
	if (!copiedEffect) return;
	const def = EFFECT_BY_TYPE[copiedEffect.type];
	if (!def || def.kind !== track.kind) {
		useEd.setState({ status: `Cannot paste ${def?.name ?? copiedEffect.type} onto a ${track.kind} clip` });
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
			return <Swatch value={String(v)} onChange={(c) => send(c, true)} />;
		case 'rect': {
			const r = (v as number[]) ?? [0, 0, 1, 1];
			const lab = ['X', 'Y', 'W', 'H'];
			return <span className="pe-rect">{r.map((x, i) => <label key={i}>{lab[i]}<Scrub value={Math.round(x * 1000) / 10} step={0.5} min={-50} max={200} unit="%" onChange={(n, d) => { const nr = [...r]; nr[i] = n / 100; send(nr, d); }} /></label>)}</span>;
		}
		case 'curve':
			return <CurveEditor pts={(v as number[]) ?? [0, 0, 1, 1]} color={p.key === 'curveR' ? '#ff5a5a' : p.key === 'curveG' ? '#5aff7a' : p.key === 'curveB' ? '#5a9cff' : '#ddd'} onChange={(pts, d) => send(pts, d)} />;
		case 'wheel':
			return <ColorWheel v={(v as number[]) ?? [0, 0]} onChange={(xy, d) => send(xy, d)} />;
	}
	return null;
};

/** RGB curve: click to add a point, drag to move, Alt-click to delete (points 0..1). */
const CurveEditor: React.FC<{ pts: number[]; color: string; onChange: (pts: number[], done: boolean) => void }> = ({ pts, color, onChange }) => {
	const S = 120;
	const list: [number, number][] = [];
	for (let i = 0; i + 1 < pts.length; i += 2) list.push([pts[i], pts[i + 1]]);
	list.sort((a, b) => a[0] - b[0]);
	const ref = useRef<SVGSVGElement>(null);
	const drag = useRef<number | null>(null);
	const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))] as [number, number]; };
	const flat = (l: [number, number][]) => l.flat().map((n) => Math.round(n * 1000) / 1000);
	return (
		<svg ref={ref} className="curve-ed" width={S} height={S} viewBox="0 0 1 1" preserveAspectRatio="none"
			onPointerDown={(e) => {
				(e.target as Element).setPointerCapture(e.pointerId);
				const [x, y] = at(e);
				const hit = list.findIndex(([px, py]) => Math.abs(px - x) < 0.05 && Math.abs(py - y) < 0.05);
				if (hit >= 0 && e.altKey && hit !== 0 && hit !== list.length - 1) { const l = list.filter((_, i) => i !== hit); onChange(flat(l), true); return; }
				if (hit >= 0) drag.current = hit; else { const l = [...list, [x, y] as [number, number]].sort((a, b) => a[0] - b[0]); drag.current = l.findIndex((q) => q[0] === x); onChange(flat(l), false); list.splice(0, list.length, ...l); }
			}}
			onPointerMove={(e) => { if (drag.current === null) return; const [x, y] = at(e); const l = list.map((q) => [...q] as [number, number]); l[drag.current] = [drag.current === 0 ? 0 : drag.current === l.length - 1 ? 1 : x, y]; onChange(flat(l), false); }}
			onPointerUp={(e) => { if (drag.current === null) return; const [x, y] = at(e); const l = list.map((q) => [...q] as [number, number]); l[drag.current] = [drag.current === 0 ? 0 : drag.current === l.length - 1 ? 1 : x, y]; drag.current = null; onChange(flat(l), true); }}>
			<rect width="1" height="1" fill="#151515" />
			{[0.25, 0.5, 0.75].map((g) => <g key={g}><line x1={g} y1="0" x2={g} y2="1" stroke="#333" strokeWidth="0.005" /><line x1="0" y1={g} x2="1" y2={g} stroke="#333" strokeWidth="0.005" /></g>)}
			<polyline points={list.map(([x, y]) => `${x},${1 - y}`).join(' ')} fill="none" stroke={color} strokeWidth="0.012" />
			{list.map(([x, y], i) => <circle key={i} cx={x} cy={1 - y} r="0.03" fill={color} />)}
		</svg>
	);
};

/** Colour wheel: drag the puck from the centre towards a hue (distance = strength). */
const ColorWheel: React.FC<{ v: number[]; onChange: (xy: number[], done: boolean) => void }> = ({ v, onChange }) => {
	const ref = useRef<HTMLDivElement>(null);
	const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = -(((e.clientY - r.top) / r.height) * 2 - 1); const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } return [Math.round(x * 100) / 100, Math.round(y * 100) / 100]; };
	return (
		<div className="wheel-ed" ref={ref} onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); onChange(at(e), false); }} onPointerMove={(e) => { if (e.buttons & 1) onChange(at(e), false); }} onPointerUp={(e) => onChange(at(e), true)} onDoubleClick={() => onChange([0, 0], true)} title="Drag to tint; double-click to reset">
			<div className="wheel-puck" style={{ left: `${(v[0] + 1) * 50}%`, top: `${(1 - v[1]) * 50}%` }} />
		</div>
	);
};

// ------------------------------------------------------------------ Effect Controls
export const EffectControls: React.FC = () => {
	const t = useTarget();
	const project = useProject();
	const time = useEd((s) => s.time);
	const selT = useEd((s) => s.selectedTransition);
	const seq = useSeq();
	const [open, setOpen] = useState<Record<string, boolean>>({});
	const [showTl, setShowTl] = useState(true);
	const [trackingId, setTrackingId] = useState<string | null>(null);
	const trackAbort = useRef<AbortController | null>(null);
	if (selT && seq) {
		const f = findClip(seq, selT.clipId);
		if (f) return <TransitionControls clip={f.clip} track={f.track} side={selT.side} seq={seq} />;
	}
	if (!t || !project) return <div className="panel-empty" onPointerDown={() => useEd.setState({ focus: 'effectControls' })}>(no clip selected)</div>;
	const { seq: s, clip, track } = t;
	const lt = Math.max(0, Math.min(clip.duration, time - clip.start));
	const fixed = clip.effects.filter((e) => EFFECT_BY_TYPE[e.type]?.fixed);
	const added = clip.effects.filter((e) => !EFFECT_BY_TYPE[e.type]?.fixed);
	const it = itemById(project, clip.itemId);
	const assetBase = useEd.getState().assetBase;
	const W = 160; // mini timeline width
	const xOf = (sec: number) => (sec / Math.max(0.01, clip.duration)) * W;
	const isOpen = (e: Effect) => open[e.id] ?? (EFFECT_BY_TYPE[e.type]?.fixed ? e.type === 'motion' || e.type === 'volume' : true);

	const startMaskTrack = async (e: Effect, direction: 1 | -1, maxFrames?: number) => {
		if (!it || it.kind !== 'video' || !it.path) {
			useEd.setState({ status: 'Mask tracking requires a video clip' });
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
		useEd.setState({ status: `Tracking mask ${direction > 0 ? 'forward' : 'backward'}…` });
		try {
			const keyframes = await trackMaskPath({
				videoUrl, clip, item: it, fps: s.fps, startLt: lt, startRect: curRect, direction, maxFrames, existingKeyframes: existing, signal: ctl.signal,
				onProgress: (pct, tNow) => { useEd.setState({ status: `Tracking mask… ${pct}%` }); useEd.getState().seek(clip.start + tNow); },
			});
			await useEd.getState().run([{ op: 'set_keyframes', id: clip.id, effect: e.id, param: 'rect', keyframes }], `Track Mask ${direction > 0 ? 'Forward' : 'Backward'}`);
			useEd.setState({ status: `Mask tracked (${keyframes.length} keyframes)` });
		} catch (err) {
			useEd.setState({ status: `Mask tracking failed: ${err instanceof Error ? err.message : String(err)}` });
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
		const effectMenu = [
			{ label: `Copy ${def?.name ?? e.type}`, run: () => { copiedEffect = { type: e.type, enabled: e.enabled, params: structuredClone(e.params) }; useEd.setState({ status: `Copied ${def?.name ?? e.type}` }); } },
			...(canPasteHere ? [{ label: `Paste ${EFFECT_BY_TYPE[copiedEffect!.type]?.name ?? copiedEffect!.type}`, run: () => pasteCopiedEffect(clip, track) }] : []),
			...(!def?.fixed ? [
				{ sep: true as const },
				{ label: 'Move Up', disabled: i === 0, run: () => run([{ op: 'move_effect', id: clip.id, effect: e.id, index: clip.effects.indexOf(e) - 1 }], 'Move effect up') },
				{ label: 'Move Down', disabled: i === list.length - 1, run: () => run([{ op: 'move_effect', id: clip.id, effect: e.id, index: clip.effects.indexOf(e) + 1 }], 'Move effect down') },
				{ label: 'Clear', run: () => run([{ op: 'remove_effect', id: clip.id, effect: e.id }], `Remove ${def?.name}`) },
			] : []),
		];
		const fullFrameShadowHint = e.type === 'drop_shadow' && isFullFrameClip(clip, lt, !!it && it.kind !== 'adjustment' && it.kind !== 'transparent');
		return (
			<div key={e.id} className={`ec-effect${e.enabled ? '' : ' bypassed'}`} draggable={!def?.fixed}
				onDragStart={(ev) => ev.dataTransfer.setData('application/x-cls-fx-move', JSON.stringify({ clip: clip.id, effect: e.id }))}
				onDragOver={(ev) => { if (ev.dataTransfer.types.includes('application/x-cls-fx-move')) ev.preventDefault(); }}
				onDrop={(ev) => { const raw = ev.dataTransfer.getData('application/x-cls-fx-move'); if (!raw) return; const m = JSON.parse(raw); if (m.clip === clip.id && m.effect !== e.id) run([{ op: 'move_effect', id: clip.id, effect: m.effect, index: clip.effects.indexOf(e) }], 'Reorder effects'); }}>
				<div className="ec-row ec-head" onContextMenu={(ev) => openMenu(ev, effectMenu)}>
					<button className={`ec-fx${e.enabled ? ' on' : ''}`} title="Toggle the effect on or off" onClick={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, enabled: !e.enabled }], `${def?.name}: ${e.enabled ? 'off' : 'on'}`)}>fx</button>
					<span className="fx-twisty" onClick={() => setOpen({ ...open, [e.id]: !isOpen(e) })}>{isOpen(e) ? '▾' : '▸'}</span>
					<span className="ec-name" onClick={() => setOpen({ ...open, [e.id]: !isOpen(e) })}>{def?.name ?? e.type}</span>
					{def?.exportOnly ? <span className="fx-tag">export</span> : null}
					<span className="grow" />
					<button className="mbtn" title="Reset" onClick={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, reset: true }], `Reset ${def?.name}`)}><Icon name="reset" size={13} /></button>
					<button className="mbtn" title="Effect menu (Copy / Paste / Reorder)" onClick={(ev) => openMenu(ev, effectMenu)}><Icon name="chevDown" size={13} /></button>
				</div>
				{isOpen(e) && fullFrameShadowHint ? (
					<div className="ec-note-warn">Full-frame clip: shadow falls outside the frame. Lower Motion Scale or apply Crop/Mask to see the drop shadow.</div>
				) : null}
				{isOpen(e) && e.type === 'mask' ? (
					<div className="ec-row ec-track-bar">
						<span className="dim">Mask Path Track</span>
						<span className="grow" />
						{trackingId === e.id ? (
							<button className="btn" onClick={() => trackAbort.current?.abort()}>Stop Tracking</button>
						) : (
							<>
								<button className="mbtn" title="Track selected mask backward" disabled={it?.kind !== 'video'} onClick={() => void startMaskTrack(e, -1)}>◀◀</button>
								<button className="mbtn" title="Track selected mask backward 1 frame" disabled={it?.kind !== 'video'} onClick={() => void startMaskTrack(e, -1, 1)}>◀|</button>
								<button className="mbtn" title="Track selected mask forward 1 frame" disabled={it?.kind !== 'video'} onClick={() => void startMaskTrack(e, 1, 1)}>|▶</button>
								<button className="mbtn" title="Track selected mask forward" disabled={it?.kind !== 'video'} onClick={() => void startMaskTrack(e, 1)}>▶▶</button>
							</>
						)}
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
									<button className={`ec-watch${anim ? ' on' : ''}`} disabled={p.animatable === false} title={p.animatable === false ? 'Not animatable' : 'Toggle animation'} onClick={() => run([{ op: 'animate', id: clip.id, effect: e.id, param: p.key, on: !anim, at: time }], `${p.label}: animation ${anim ? 'off' : 'on'}`)}><Icon name="stopwatch" size={13} /></button>
									<span className="ec-label" title={p.label}>{p.label}</span>
									<span className="ec-value"><ParamEditor seq={s} clip={clip} e={e} p={p} lt={lt} /></span>
									{anim ? (
										<span className="ec-kfnav">
											<button className="mbtn" disabled={!prev} title="Go to Previous Keyframe" onClick={() => prev && useEd.getState().seek(clip.start + prev.t)}><Icon name="chevLeft" size={11} /></button>
											<button className="mbtn" title="Add/Remove Keyframe" onClick={() => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: onKf ? 'remove' : 'add', t: Math.round(lt * s.fps) / s.fps }], onKf ? 'Remove keyframe' : 'Add keyframe')}><Icon name={onKf ? 'diamondOn' : 'diamond'} size={11} /></button>
											<button className="mbtn" disabled={!next} title="Go to Next Keyframe" onClick={() => next && useEd.getState().seek(clip.start + next.t)}><Icon name="chevRight" size={11} /></button>
										</span>
									) : <span className="ec-kfnav" />}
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
		<div className="effect-controls" onPointerDown={() => useEd.setState({ focus: 'effectControls' })}>
			<div className="ec-top">
				<span className="dim">{s.name}</span> › <b>{clip.name || it?.name}</b>
				<span className="grow" />
				{canPasteHere ? <button className="btn" title={`Paste ${EFFECT_BY_TYPE[copiedEffect!.type]?.name ?? copiedEffect!.type}`} onClick={() => pasteCopiedEffect(clip, track)}>Paste Effect</button> : null}
				<button className={`mbtn${showTl ? ' on' : ''}`} title="Show/Hide Timeline View" onClick={() => setShowTl(!showTl)}><Icon name="sequence" size={13} /></button>
			</div>
			{showTl ? <div className="ec-ruler" style={{ marginLeft: 'auto', width: W }}><span>{tc(clip.start, s.fps)}</span><span>{tc(clip.start + clip.duration, s.fps)}</span><div className="ec-ph" style={{ left: xOf(lt) }} /></div> : null}
			<div className="ec-scroll">
				<div className="ec-section">{track.kind === 'video' ? 'Video' : 'Audio'}</div>
				{clip.component ? (sourceOf(clip) ? <SceneEditor clip={clip} /> : <ComponentEditor clip={clip} look={s.look} />) : null}
				{fixed.map((e, i) => effectBlock(e, i, fixed))}
				{added.map((e, i) => effectBlock(e, i, added))}
				{added.length === 0 ? <div className="ec-hint dim">Drag effects here from the Effects panel, or double-click one with this clip selected.</div> : null}
			</div>
			<div className="ec-foot"><span className="tc tc-blue">{tc(time, s.fps)}</span></div>
		</div>
	);
};

const KeyDiamond: React.FC<{ x: number; k: { t: number; i: string }; clip: Clip; e: Effect; p: ParamDef; W: number; fps: number }> = ({ x, k, clip, e, p, W, fps }) => {
	const d = useRef<{ x0: number } | null>(null);
	const tOf = (dx: number) => Math.max(0, Math.min(clip.duration, k.t + (dx / W) * clip.duration));
	return (
		<span className={`ec-key i-${k.i}`} style={{ left: x }} title={`${k.t.toFixed(2)} s · ${k.i}`}
			onPointerDown={(ev) => { ev.stopPropagation(); (ev.target as Element).setPointerCapture(ev.pointerId); d.current = { x0: ev.clientX }; }}
			onPointerMove={(ev) => { if (!d.current) return; preview([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'move', t: k.t, to: Math.round(tOf(ev.clientX - d.current.x0) * fps) / fps }]); }}
			onPointerUp={(ev) => { const s = d.current; d.current = null; if (!s) return; const dx = ev.clientX - s.x0; if (Math.abs(dx) < 2) { useEd.getState().preview(null); useEd.getState().seek(clip.start + k.t); return; } run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'move', t: k.t, to: Math.round(tOf(dx) * fps) / fps }], 'Move keyframe'); }}
			onContextMenu={(ev) => openMenu(ev, [
				...(['linear', 'bezier', 'hold', 'ease-in', 'ease-out'] as const).map((i) => ({ label: { linear: 'Linear', bezier: 'Bezier', hold: 'Hold', 'ease-in': 'Ease In', 'ease-out': 'Ease Out' }[i], checked: k.i === i, run: () => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'interp', t: k.t, interp: i }], `Keyframe: ${i}`) })),
				{ sep: true },
				{ label: 'Clear', run: () => run([{ op: 'keyframe', id: clip.id, effect: e.id, param: p.key, action: 'remove', t: k.t }], 'Remove keyframe') },
			])} />
	);
};

const TransitionControls: React.FC<{ clip: Clip; track: Track; side: 'in' | 'out'; seq: Sequence }> = ({ clip, track, side, seq }) => {
	const project = useProject();
	const tr = side === 'in' ? clip.tIn : clip.tOut;
	if (!tr) return <div className="panel-empty">No transition</div>;
	const def = TRANSITION_BY_TYPE[tr.type];
	const itemsMap = new Map((project?.items ?? []).map((i) => [i.id, i]));
	const hs = transitionHandleStatus(track, clip, itemsMap, side);
	const set = (patch: Partial<{ type: string; duration: number; align: 'center' | 'start' | 'end'; params: Record<string, string | number | boolean> }>, done = true) => {
		const op: SeqOp = { op: 'set_transition', id: clip.id, side, type: patch.type ?? tr.type, duration: patch.duration, align: patch.align, params: patch.params };
		if (done) run([op], 'Transition settings'); else preview([op]);
	};
	return (
		<div className="effect-controls" onPointerDown={() => useEd.setState({ focus: 'effectControls' })}>
			<div className="ec-top"><span className="dim">{seq.name}</span> › <b>{def?.name ?? tr.type}</b></div>
			<div className="ec-scroll">
				{hs.insufficient ? (
					<div className="ec-note-warn">Insufficient media handles ({hs.headShort > 0.01 && hs.tailShort > 0.01 ? 'head and tail' : hs.headShort > 0.01 ? 'incoming head' : 'outgoing tail'}): boundary frames are repeated during part of this transition.</div>
				) : null}
				<div className="ec-row ec-param"><span className="ec-label">Transition</span><span className="ec-value"><select value={tr.type} onChange={(e) => set({ type: e.target.value })}>{TRANSITIONS.filter((t) => t.kind === track.kind).map((t) => <option key={t.type} value={t.type}>{t.category} › {t.name}</option>)}</select></span></div>
				<div className="ec-row ec-param"><span className="ec-label">Duration</span><span className="ec-value"><Scrub value={Math.round(tr.duration * seq.fps)} step={1} min={1} max={clip.duration * seq.fps} unit=" fr" onChange={(n, d) => set({ duration: n / seq.fps }, d)} /> <span className="dim">{tc(tr.duration, seq.fps)}</span></span></div>
				{side === 'in' ? <div className="ec-row ec-param"><span className="ec-label">Alignment</span><span className="ec-value"><select value={tr.align} onChange={(e) => set({ align: e.target.value as 'center' })}><option value="center">Center at Cut</option><option value="start">Start at Cut</option><option value="end">End at Cut</option></select></span></div> : null}
				{(def?.params ?? []).map((p) => (
					<div key={p.key} className="ec-row ec-param"><span className="ec-label">{p.label}</span><span className="ec-value">
						{p.type === 'select' ? <select value={String(tr.params[p.key] ?? p.default)} onChange={(e) => set({ params: { [p.key]: e.target.value } })}>{p.options?.map((o) => <option key={o}>{o}</option>)}</select>
							: <Scrub value={Number(tr.params[p.key] ?? p.default)} min={p.min} max={p.max} step={p.step ?? 1} onChange={(n, d) => set({ params: { [p.key]: n } }, d)} />}
					</span></div>
				))}
				<div className="ec-hint dim">{def?.description}</div>
				<button className="btn" onClick={() => { run([{ op: 'set_transition', id: clip.id, side, type: null }], 'Remove transition'); useEd.setState({ selectedTransition: null }); }}>Remove Transition</button>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Properties (cards)
export const PropertiesPanel: React.FC = () => {
	const t = useTarget();
	const project = useProject();
	const time = useEd((s) => s.time);
	if (!t || !project) return <div className="panel-empty" onPointerDown={() => useEd.setState({ focus: 'properties' })}>Select a clip to see its properties</div>;
	const { seq, clip, track } = t;
	const lt = Math.max(0, Math.min(clip.duration, time - clip.start));
	const it = itemById(project, clip.itemId);
	const cards = clip.effects.filter((e) => !(e.type === 'zoom' || e.type === 'mood') || true);
	return (
		<div className="properties" onPointerDown={() => useEd.setState({ focus: 'properties' })}>
			<div className="pr-card">
				<div className="pr-title">{clip.name || it?.name || 'Clip'}</div>
				<div className="pr-grid">
					<span>Start</span><span className="tc">{tc(clip.start, seq.fps)}</span>
					<span>Duration</span><span className="tc">{tc(clip.duration, seq.fps)}</span>
					<span>Speed</span><span><Scrub value={Math.round(clip.speed * 1000) / 10} step={1} min={1} max={10000} unit="%" onChange={(n, d) => { if (d) run([{ op: 'set_clip', id: clip.id, speed: n / 100, ripple: false }], `Speed ${n}%`); }} /></span>
					<span>Enabled</span><span><input type="checkbox" checked={clip.enabled} onChange={(e) => run([{ op: 'set_clip', id: clip.id, enabled: e.target.checked }], e.target.checked ? 'Enable' : 'Disable')} /></span>
					{track.kind === 'video' && it && (it.kind === 'video' || it.kind === 'image') ? <><span>Scaling</span><span><select value={clip.fit} onChange={(e) => run([{ op: 'set_clip', id: clip.id, fit: e.target.value as 'fit', alone: true }], 'Scaling')}><option value="fit">Set to Frame Size</option><option value="fill">Scale to Fill</option><option value="stretch">Stretch</option><option value="none">Native Size</option></select></span></> : null}
				</div>
			</div>
			{clip.graphic ? <GraphicEditor clip={clip} /> : null}
			{clip.component ? <div className="pr-card">{sourceOf(clip) ? <SceneEditor clip={clip} /> : <ComponentEditor clip={clip} look={seq.look} compact />}</div> : null}
			{cards.map((e) => {
				const def = EFFECT_BY_TYPE[e.type];
				const params = (def?.params ?? []).filter((p) => !p.hidden && p.type !== 'curve');
				return (
					<div key={e.id} className={`pr-card${e.enabled ? '' : ' bypassed'}`}>
						<div className="pr-title">
							<input type="checkbox" checked={e.enabled} title="On/off" onChange={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, enabled: !e.enabled }], `${def?.name}: ${e.enabled ? 'off' : 'on'}`)} />
							{def?.name ?? e.type}
							<span className="grow" />
							<button className="mbtn" title="Reset" onClick={() => run([{ op: 'set_effect', id: clip.id, effect: e.id, reset: true }], `Reset ${def?.name}`)}><Icon name="reset" size={12} /></button>
							{!def?.fixed ? <button className="mbtn" title="Remove" onClick={() => run([{ op: 'remove_effect', id: clip.id, effect: e.id }], `Remove ${def?.name}`)}><Icon name="close" size={12} /></button> : null}
						</div>
						<div className="pr-grid">
							{params.slice(0, def?.type === 'lumetri' ? 9 : 40).map((p) => (
								<React.Fragment key={p.key}>
									<span title={p.label}>{p.label}{isAnimated(e.params[p.key]) ? ' ◆' : ''}</span>
									<span><ParamEditor seq={seq} clip={clip} e={e} p={p} lt={lt} /></span>
								</React.Fragment>
							))}
						</div>
						{def?.type === 'lumetri' ? <div className="dim pr-more">Creative, Curves, Color Wheels and Vignette are in Effect Controls.</div> : null}
					</div>
				);
			})}
		</div>
	);
};

/** Text and shape layers of a graphic clip (Premiere's Properties for graphics). */
const GraphicEditor: React.FC<{ clip: Clip }> = ({ clip }) => {
	const [cur, setCur] = useState(0);
	const layers = clip.graphic!.layers;
	const l = layers[Math.min(cur, layers.length - 1)];
	if (!l) return null;
	const update = (patch: Partial<GraphicLayer> & Record<string, unknown>, done = true, note = 'Edit graphic') => {
		const next = layers.map((q, i) => (i === cur ? ({ ...q, ...patch } as GraphicLayer) : q));
		const op: SeqOp = { op: 'set_clip', id: clip.id, graphic: { layers: next }, alone: true };
		if (done) run([op], note); else preview([op]);
	};
	const style = l.type === 'text' ? l.style : null;
	const setStyle = (patch: Record<string, unknown>, done = true) => l.type === 'text' && update({ style: { ...l.style, ...patch } } as never, done, 'Text style');
	return (
		<div className="pr-card">
			<div className="pr-title">Graphic</div>
			<div className="pr-layers">
				{layers.map((q, i) => <div key={q.id} className={`pr-layer${i === cur ? ' on' : ''}`} onClick={() => setCur(i)}><Icon name={q.type === 'text' ? 'type' : q.type} size={13} /> {q.name}{q.type === 'text' ? ` · ${q.text.slice(0, 20)}` : ''}</div>)}
			</div>
			{l.type === 'text' && style ? (
				<div className="pr-grid">
					<span>Text</span><span><textarea value={l.text} rows={2} onChange={(e) => update({ text: e.target.value }, false)} onBlur={(e) => update({ text: e.target.value }, true, 'Edit text')} /></span>
					<span>Font</span><span><select value={style.font} onChange={(e) => setStyle({ font: e.target.value })}>{['Inter', 'Archivo Black', 'JetBrains Mono'].map((f) => <option key={f}>{f}</option>)}</select></span>
					<span>Size</span><span><Scrub value={style.size} min={4} max={1000} onChange={(n, d) => setStyle({ size: n }, d)} /></span>
					<span>Weight</span><span><select value={style.weight} onChange={(e) => setStyle({ weight: Number(e.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w}>{w}</option>)}</select></span>
					<span>Align</span><span><select value={style.align} onChange={(e) => setStyle({ align: e.target.value })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></span>
					<span>Tracking</span><span><Scrub value={style.tracking} min={-200} max={1000} onChange={(n, d) => setStyle({ tracking: n }, d)} /></span>
					<span>Fill</span><span><Swatch value={style.color} onChange={(c) => setStyle({ color: c })} /></span>
					<span>All Caps</span><span><input type="checkbox" checked={style.caps} onChange={(e) => setStyle({ caps: e.target.checked })} /></span>
					<span>Italic</span><span><input type="checkbox" checked={style.italic} onChange={(e) => setStyle({ italic: e.target.checked })} /></span>
					<span>Stroke</span><span><input type="checkbox" checked={!!style.stroke} onChange={(e) => setStyle({ stroke: e.target.checked ? { color: '#000000', width: 4 } : undefined })} />{style.stroke ? <><Swatch value={style.stroke.color} onChange={(c) => setStyle({ stroke: { ...style.stroke!, color: c } })} /><Scrub value={style.stroke.width} min={0} max={60} onChange={(n, d) => setStyle({ stroke: { ...style.stroke!, width: n } }, d)} /></> : null}</span>
					<span>Background</span><span><input type="checkbox" checked={!!style.background} onChange={(e) => setStyle({ background: e.target.checked ? { color: '#000000cc', padding: 16, radius: 8 } : undefined })} />{style.background ? <Swatch value={style.background.color.slice(0, 7)} onChange={(c) => setStyle({ background: { ...style.background!, color: c } })} /> : null}</span>
					<span>Shadow</span><span><input type="checkbox" checked={!!style.shadow} onChange={(e) => setStyle({ shadow: e.target.checked ? { color: '#000000', blur: 12, x: 4, y: 4 } : undefined })} /></span>
					<span>Position</span><span className="pe-point"><Scrub value={Math.round(l.x)} onChange={(n, d) => update({ x: n }, d, 'Move layer')} /><Scrub value={Math.round(l.y)} onChange={(n, d) => update({ y: n }, d, 'Move layer')} /></span>
				</div>
			) : l.type !== 'text' ? (
				<div className="pr-grid">
					<span>Fill</span><span><Swatch value={l.fill} onChange={(c) => update({ fill: c })} /></span>
					<span>Opacity</span><span><Scrub value={Math.round(l.opacity * 100)} min={0} max={100} unit="%" onChange={(n, d) => update({ opacity: n / 100 }, d)} /></span>
					{l.type === 'rect' ? <><span>Corner Radius</span><span><Scrub value={l.radius} min={0} max={1000} onChange={(n, d) => update({ radius: n }, d)} /></span></> : null}
					<span>Stroke</span><span><input type="checkbox" checked={!!l.stroke} onChange={(e) => update({ stroke: e.target.checked ? { color: '#ffffff', width: 4 } : undefined })} />{l.stroke ? <Swatch value={l.stroke.color} onChange={(c) => update({ stroke: { ...l.stroke!, color: c } })} /> : null}</span>
					<span>Position</span><span className="pe-point"><Scrub value={Math.round(l.x)} onChange={(n, d) => update({ x: n }, d, 'Move layer')} /><Scrub value={Math.round(l.y)} onChange={(n, d) => update({ y: n }, d, 'Move layer')} /></span>
					<span>Size</span><span className="pe-point"><Scrub value={Math.round(l.w)} min={1} onChange={(n, d) => update({ w: n }, d, 'Resize layer')} /><Scrub value={Math.round(l.h)} min={1} onChange={(n, d) => update({ h: n }, d, 'Resize layer')} /></span>
				</div>
			) : null}
			<div className="pr-row">
				<button className="btn" onClick={() => update({ hidden: !l.hidden } as never, true, l.hidden ? 'Show layer' : 'Hide layer')}>{l.hidden ? 'Show' : 'Hide'}</button>
				<button className="btn" disabled={layers.length < 2} onClick={() => { run([{ op: 'set_clip', id: clip.id, graphic: { layers: layers.filter((_, i) => i !== cur) }, alone: true }], 'Delete layer'); setCur(0); }}>Delete Layer</button>
			</div>
		</div>
	);
};
