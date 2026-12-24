/** What all cameras see at the playhead. A click, or its number, cuts to one, also while it plays. */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { assetUrl } from '@cls/engine/src/context';
import { camerasAt, type Angle } from '../../../shared/cameras';
import { letSoundChoose, switchCamera, useAsCameras } from '../cameras';
import { itemById, useEd, useProject, useSeq } from '../store';

/** One camera: a video that follows the playhead without drawing the panel again. */
const Tile: React.FC<{ a: Angle; src: string; name: string }> = ({ a, src, name }) => {
	const video = useRef<HTMLVideoElement>(null), clip = useRef(a.clip); clip.current = a.clip;
	useEffect(() => {
		const follow = (t: number, playing: boolean) => {
			const v = video.current, c = clip.current; if (!v) return; const want = Math.max(0, c.srcIn + (t - c.start) * c.speed);
			if (playing) { if (Math.abs(v.currentTime - want) > 0.18) v.currentTime = want; v.playbackRate = Math.min(4, Math.max(0.25, c.speed)); if (v.paused) void v.play().catch(() => undefined); } else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.012) v.currentTime = want; }
		};
		const st = useEd.getState(); follow(st.time, st.playing);
		return useEd.subscribe((s, p) => { if (s.time !== p.time || s.playing !== p.playing) follow(s.time, s.playing); });
	}, [src]);
	return (
		<button type="button" className={`cam-tile${a.clip.enabled ? ' on' : ''}`} aria-pressed={a.clip.enabled} data-testid={`camera-${a.n}`} title={`Cut to ${name} (${a.n}). Alt: change this whole piece`} onClick={(e) => void switchCamera(a.n, e.altKey)}>
			<video ref={video} src={src} muted playsInline preload="auto" /><b>{a.n}</b><span>{name}</span>
		</button>
	);
};

/** The pictures as large as they can be, all of them in sight. */
function useTiles(box: React.RefObject<HTMLDivElement | null>, n: number): React.CSSProperties {
	const [t, set] = useState({ w: 200, c: 1 });
	useLayoutEffect(() => {
		const el = box.current; if (!el) return;
		const fit = () => { const W = el.clientWidth - 20, H = el.clientHeight - 20; let w = 0, c = 1; for (let k = 1; k <= n; k++) { const rows = Math.ceil(n / k), x = Math.min((W - 8 * (k - 1)) / k, (((H - 8 * (rows - 1)) / rows) * 16) / 9); if (x > w) { w = x; c = k; } } w = Math.floor(Math.max(96, w)); set((o) => (o.w === w && o.c === c ? o : { w, c })); };
		const o = new ResizeObserver(fit); o.observe(el); fit(); return () => o.disconnect();
	}, [box, n]);
	return { gridTemplateColumns: `repeat(${t.c}, ${t.w}px)` };
}

export const CamerasPanel: React.FC = () => {
	const seq = useSeq(), project = useProject(), assetBase = useEd((s) => s.assetBase);
	// Only when another piece is under the playhead is the panel drawn again.
	const here = useEd((s) => (seq ? camerasAt(seq, s.time).map((a) => a.clip.id).join() : '')), angles = here && seq ? camerasAt(seq, useEd.getState().time) : [], grid = useRef<HTMLDivElement>(null), tiles = useTiles(grid, angles.length);
	if (!seq || !project) return <div className="panel-empty">Open a project to work with several cameras.</div>;
	if (angles.length < 2) return <div className="panel-empty cam-none"><p>Did several cameras film the same thing? Put their clips on the timeline, select them, and they are laid over each other by their sound.</p><button type="button" className="btn" data-testid="cameras-use" onClick={() => void useAsCameras()}>Use the selected clips as cameras</button></div>;
	return (
		<div className="cam-panel" onPointerDown={() => useEd.setState({ focus: 'program' })}>
			<div className="cam-grid" ref={grid} style={tiles}>{angles.map((a) => { const it = itemById(project, a.clip.itemId); return it?.path ? <Tile key={`${a.set}/${a.n}`} a={a} src={assetUrl(assetBase, it.path)} name={it.name.replace(/\.\w+$/, '')} /> : null; })}</div>
			<div className="cam-bar"><button type="button" className="btn" data-testid="cameras-sound" title="Cuts to whoever speaks: the camera in which it is loudest" onClick={() => void letSoundChoose()}>Let the sound choose</button><span className="dim">1 to {angles.length} cut to a camera, also while it plays. With Alt the whole piece changes.</span></div>
		</div>
	);
};
