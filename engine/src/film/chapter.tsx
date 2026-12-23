/**
 * Chapter: the video is a timeline and every chapter is a clip on it. The camera pulls back out of the clip we were in,
 * travels to the next one and dives in; that clip's colour becomes the ground of the scenes that follow.
 */
import React from 'react';
import { z } from 'zod';
import type { ComponentProps } from '../components/types';
import { at, Board, BOLD, CASE, clamp, CLIP_COLORS, EASE, fillText, FONT, INK, isNarrow, layoutText, lerp, MONO, PAPER, rd, safeOf, tk, typeWidth, useBoard, useFilm, Words, type ClipColor } from './kit';
import { camAt, project, World, type Cam, type CamKey } from './stage';
import { Accent } from './statement';

const Entry = z.object({ title: z.string(), color: Accent, icon: z.string().optional() });
export const ChapterProps = z.object({
	chapters: z.array(Entry).min(1).max(60).describe('every chapter of the video, in order'),
	from: z.number().int().min(-1).default(-1).describe('index of the chapter we leave (-1: start on the whole timeline)'),
	to: z.number().int().min(-1).default(0).describe('index of the chapter we enter (-1: end on the whole timeline)'),
	cues: z.array(z.number()).default([]).describe('seconds each word of the title arrives'),
	stops: z.array(z.object({ t: z.number(), index: z.number().int() })).default([]).describe('on the whole timeline: chapters to visit, and when'),
	diveAt: z.number().default(1.1),
	out: z.number().optional().describe('seconds when the title leaves after the dive'),
	time: z.number().default(0).describe('video time at the start of this scene, for the running timecode'),
});

const CW = 1180, CH = 300, SX = 452, SY = 322;
const box = (i: number) => ({ x: i * SX, y: -i * SY, w: CW, h: CH });
const hash = (n: number) => { const x = Math.sin(n * 91.7 + 47.3) * 24634.6345; return x - Math.floor(x); };

/** A slice of a real-looking waveform or a filmstrip: the texture that makes a coloured block read as a clip. */
const Texture: React.FC<{ i: number; w: number; h: number }> = ({ i, w, h }) => (
	<svg width={w} height={h} style={{ position: 'absolute', left: 0, bottom: 0 }}>
		{Array.from({ length: Math.floor(w / 9) }, (_, k) => { const a = (0.18 + 0.82 * hash(i * 97 + Math.floor(k / 3) * 3.1)) * (0.35 + 0.65 * hash(i * 31 + k)) * h * 0.46; return <rect key={k} x={k * 9 + 2} y={h - a - 14} width={4.4} height={a} rx={2.2} fill={INK} fillOpacity={0.2} />; })}
	</svg>
);

export const Chapter: React.FC<ComponentProps<z.infer<typeof ChapterProps>>> = ({ props: p, elapsed: t }) => {
	const n = p.chapters.length, film = useFilm(), b = useBoard(), narrow = isNarrow(b), safe = safeOf(b), COVER = Math.max(b.W / CW, b.H / CH) * 1.03, one = { x: 0, y: 0, w: 1, h: 1 };
	const all = { x: ((n - 1) * SX + CW) / 2, y: (-(n - 1) * SY + CH) / 2, z: Math.min((narrow ? b.W * 0.9 : 1760) / ((n - 1) * SX + CW), (narrow ? safe.h * 0.94 : 910) / ((n - 1) * SY + CH)) };
	const mid = (i: number) => { const r = box(i); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
	const keys: CamKey[] = [];
	if (p.from >= 0) keys.push({ t: 0, dur: 0, ...mid(p.from), z: COVER });
	else keys.push({ t: 0, dur: 0, x: all.x, y: all.y + 40, z: all.z * 0.94 });
	const dive = p.diveAt;
	if (p.from >= 0 && p.to >= 0) {
		const a = mid(p.from), b = mid(p.to);
		keys.push({ t: 0, dur: dive * 0.62, x: lerp(a.x, b.x, 0.42), y: lerp(a.y, b.y, 0.42), z: 0.6, ease: 'inOut' });
	} else if (p.from >= 0) keys.push({ t: 0, dur: 1.2, x: all.x, y: all.y + 40, z: all.z * 0.94, ease: 'inOut' });
	if (p.to < 0) for (const s of p.stops) { const m = mid(s.index); keys.push({ t: s.t - 0.1, dur: 0.85, x: lerp(all.x, m.x, 0.78), y: lerp(all.y, m.y, 0.86), z: 0.72, ease: 'inOut' }); }
	if (p.to >= 0) keys.push({ t: p.from >= 0 ? dive * 0.62 : dive, dur: p.from >= 0 ? dive * 0.62 : 0.8, ...mid(p.to), z: COVER, ease: 'inOut' });
	const landed = p.to >= 0 ? keys[keys.length - 1].t + keys[keys.length - 1].dur : Infinity;
	const cam: Cam = camAt(keys, t, p.to >= 0 && t > landed ? 0 : 0.004);
	const cur = [...p.stops].reverse().find((s) => t >= s.t);
	const grow = p.to >= 0 ? clamp((Math.log(cam.z) - Math.log(0.6)) / (Math.log(COVER) - Math.log(0.6))) : 0;
	const line = (i: number) => p.from < 0 && p.to < 0 ? at(t, 0.05 + i * 0.07, 0.55) : p.from < 0 ? 1 : 1;
	// The playhead rides with the camera and lands on the clip we enter.
	const phx = p.to >= 0 ? (p.from >= 0 ? lerp(box(p.from).x + CW * 0.8, box(p.to).x + CW * 0.18, EASE.inOut(clamp(t / (dive * 1.05)))) : box(0).x + CW * 0.18) : cur ? box(cur.index).x + CW * 0.18 : -60;
	const prevStop = cur ? p.stops[p.stops.indexOf(cur) - 1] : undefined;
	const ph = cur ? lerp(prevStop ? box(prevStop.index).x + CW * 0.18 : -200, box(cur.index).x + CW * 0.18, at(t, cur.t, 0.6, 'inOut')) : phx;
	const secs = p.time + t, tc = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}:${String(Math.floor((s % 1) * 30)).padStart(2, '0')}`;
	const top = project(cam, one, ph, 0, b);
	const titleOut = p.out;
	return (
		<Board bg={INK}>
			<World cam={cam}>
				{Array.from({ length: n + 4 }, (_, k) => <div key={k} style={{ position: 'absolute', left: -4000, top: box(k - 2).y + CH + (SY - CH) / 2, width: 13000, height: 2 / cam.z, background: 'rgba(246,246,242,0.09)' }} />)}
				{p.chapters.map((c, i) => {
					const r = box(i), col = CLIP_COLORS[c.color as ClipColor], active = cur ? cur.index === i : true, dimmed = p.from >= 0 && p.to >= 0 ? i > p.to : false;
					const w = r.w * line(i);
					return (
						<div key={i} style={{ position: 'absolute', left: r.x, top: r.y, width: w, height: r.h, borderRadius: rd(22 * (1 - grow)), background: dimmed ? `color-mix(in oklab, ${col} 34%, ${INK})` : active ? col : `color-mix(in oklab, ${col} 46%, ${INK})`, overflow: 'hidden', transform: cur?.index === i ? `scale(${1 + 0.05 * at(t, cur.t + 0.18, 0.5)})` : undefined }}>
							<div style={{ opacity: 1 - clamp(grow * 1.6) }}><Texture i={i} w={r.w} h={r.h} /></div>
							{p.to === i ? null : <div style={{ position: 'absolute', left: 34 / Math.max(cam.z, 0.34) * 0.36 + 10, top: 26, right: 20, display: 'flex', alignItems: 'baseline', gap: 26, whiteSpace: 'nowrap', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, letterSpacing: tk(-0.04), color: INK, fontSize: Math.min(90, (CW - 90) / (typeWidth(c.title, film, -0.04) + 0.95)), lineHeight: 1.05, opacity: p.from === i ? at(t, 0.12, 0.3) : clamp(line(i) * 2 - 1) }}><span style={{ opacity: 0.55 }}>{i + 1}</span><span>{c.title}</span></div>}
						</div>
					);
				})}
			</World>
			{grow < 0.98 ? (
				<div style={{ position: 'absolute', left: top[0], top: 0, height: b.H, width: 0, opacity: 1 - clamp(grow * 1.8 - 0.5) }}>
					<div style={{ position: 'absolute', left: -2, top: narrow ? safe.y - 30 : 58, width: 4, height: b.H, background: PAPER }} />
					<div style={{ position: 'absolute', left: top[0] > 0 ? Math.max(0, 104 - top[0]) : 0, top: narrow ? safe.y - 62 : 26, transform: 'translateX(-50%)', background: PAPER, color: INK, fontFamily: MONO, fontWeight: 500, fontSize: 26, letterSpacing: '-0.02em', padding: '6px 14px 7px', borderRadius: rd(8) }}>{tc(secs)}</div>
				</div>
			) : null}
			{p.to >= 0 ? (() => {
				const r = box(p.to), c = p.chapters[p.to], a = project(cam, one, r.x + 40, r.y + 34, b), fit = narrow ? fillText(c.title, { size: 210, maxWidth: safe.w, maxHeight: safe.h * 0.5 }, film) : { size: 188, lines: 2 };
				const e = EASE.std(grow), end = layoutText(c.title, { size: fit.size, maxWidth: narrow ? safe.w : 1180, maxLines: fit.lines, ...film });
				// Break the lines once, for the final size, so the title never reflows while the camera dives.
				const title = end.lines.map((l) => l.map((k) => k.text).join(' ')).join('\n');
				const small = Math.min(104 * Math.min(cam.z, 0.6), (CH * cam.z * 0.72) / end.lines.length), size = lerp(small, end.size, e);
				const x = lerp(a[0], narrow ? safe.x : 128, e), y = lerp(a[1], (narrow ? safe.y + safe.h : b.H - 132) - end.lines.length * end.size * film.leading, e), gone = titleOut === undefined ? 0 : at(t, titleOut, 0.3, 'exit');
				const c0 = project(cam, one, r.x, r.y, b), c1 = project(cam, one, r.x + r.w, r.y + r.h, b);
				return (
					<div style={{ position: 'absolute', inset: 0, clipPath: `inset(${Math.max(0, c0[1])}px ${Math.max(0, b.W - c1[0])}px ${Math.max(0, b.H - c1[1])}px ${Math.max(0, c0[0])}px)` }}>
						<div style={{ position: 'absolute', right: narrow ? 40 : 70, top: narrow ? safe.y - 90 : b.H / 2 - 520, height: 1040, overflow: 'hidden', opacity: clamp(e * 2 - 1) }}>
							<div style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: p.to >= 9 ? 760 : 1010, lineHeight: '1040px', letterSpacing: tk(-0.06), color: `color-mix(in oklab, ${CLIP_COLORS[c.color as ClipColor]} 84%, ${INK})`, transform: `translateY(${(1 - at(t, landed - 0.42, 0.7)) * 100 - gone * 104}%)` }}>{p.to + 1}</div>
						</div>
						<div style={{ position: 'absolute', left: x, top: y, color: INK }}>
							<Words text={title} t={t} cues={p.cues} start={dive * 0.5} size={Math.max(20, size)} maxWidth={b.W} maxLines={end.lines.length} color={INK} out={titleOut} />
						</div>
					</div>
				);
			})() : null}
		</Board>
	);
};
