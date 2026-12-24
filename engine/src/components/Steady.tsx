/** A recording held still, inside its own frame: what the movement uncovers at the edges is covered by making it a little larger. */
import React from 'react';
import { useAsset } from '../context';
import { room, steadier, steadyAt, type Shake } from '../seq/steady';
import { useNotes } from './notes';

/** `box`: where the whole recording lies in the frame. `from` and `to`: the seconds of it that the clip shows. */
export const Steady: React.FC<{ src: string; seconds: number; from: number; to: number; box: { x: number; y: number; w: number; h: number }; frame: { W: number; H: number }; smooth: number; most: number; children: React.ReactNode }> = ({ src, seconds, from, to, box, frame, smooth, most, children }) => {
	const url = useAsset(src), shake = useNotes<Shake>(src ? url : null, 'How the camera shook'), s = shake && steadier(shake, smooth), p = s ? steadyAt(s, seconds, room(s, from, to, box.w / box.h, most / 100), box.w) : null;
	return (
		<div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden' }}>
			<div style={{ position: 'absolute', left: -box.x, top: -box.y, width: frame.W, height: frame.H, transformOrigin: `${box.x + box.w / 2}px ${box.y + box.h / 2}px`, transform: p ? `translate(${p.x.toFixed(3)}px, ${p.y.toFixed(3)}px) rotate(${p.turn.toFixed(4)}deg) scale(${p.size.toFixed(5)})` : undefined }}>{children}</div>
		</div>
	);
};
