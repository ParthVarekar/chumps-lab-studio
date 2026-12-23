/** Scenes the viewer takes part in: a timed spot-it game, a vote between options, a rapid list with live pictures. */
import React from 'react';
import { useVideoConfig } from 'remotion';
import { z } from 'zod';
import { Captions } from '../components/Effects';
import type { ComponentProps } from '../components/types';
import type { Layer } from '../edd/schema';
import { Abs, at, Board, BOLD, CASE, clamp, CLIP_COLORS, EASE, fillText, FONT, ground, INK, isNarrow, lerp, rd, safeOf, tk, typeWidth, useBoard, useFilm, Words, type BoardSize, type ClipColor, type GroundName } from './kit';
import { camAt, fitBox, frameRegion, Marks, Media, Slab, World, type CamKey, type R } from './stage';
import { Accent, Ground } from './statement';
import { inCrop, MediaSpec } from './window';

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

// ------------------------------------------------------------------ Spot it
export const QuizProps = z.object({
	media: MediaSpec.describe('the picture to search'),
	accent: Accent.default('ember'),
	question: z.string().default('Find it.'),
	startAt: z.number().default(1).describe('seconds when the clock starts'),
	seconds: z.number().int().min(0).max(9).default(3),
	answers: z.array(z.object({ box: Rect, label: z.string(), t: z.number().describe('when it is revealed'), focus: z.number().optional().describe('when the camera goes to it') })).default([]),
	verdict: z.string().optional().describe('short word stamped at the end, e.g. "Two leaks"'),
	verdictAt: z.number().optional(),
	cues: z.array(z.number()).default([]),
	enter: z.enum(['drop', 'none']).default('drop'),
	aspect: z.number().default(16 / 9),
	crop: Rect.optional().describe('part of the picture to show, as fractions'),
});
/** Where the picture stands: inside a frame of the chapter colour that holds the question and the clock. */
export const quizSlab = (b: BoardSize, aspect = 16 / 9, framed = true): R => {
	if (!isNarrow(b)) { const r = framed ? { x: 176, y: 172, w: 1568, h: 882 } : { x: 110, y: 60, w: 1700, h: 956 }; return Math.abs(aspect - 16 / 9) < 0.02 ? r : fitBox(aspect, r); }
	const s = safeOf(b), head = framed ? 230 : 0;
	return fitBox(aspect, { x: 40, y: s.y + head, w: b.W - 80, h: s.h - head });
};
export const Quiz: React.FC<ComponentProps<z.infer<typeof QuizProps>>> = ({ props: p, elapsed: t, length }) => {
	const g = ground('ink', p.accent), game = p.seconds > 0, e = p.enter === 'none' ? 1 : EASE.out(clamp(t / 0.7));
	// The picture sits in a frame of the chapter colour: the question and the clock live in the frame, never on the picture.
	const b = useBoard(), film = useFilm(), narrow = isNarrow(b), crop = p.crop as R | undefined, slab = quizSlab(b, p.aspect * (crop ? crop.w / crop.h : 1), !!(game || p.verdict || p.question)), answers = p.answers.map((a) => ({ ...a, box: inCrop(a.box, crop) }));
	const end = p.startAt + p.seconds, left = Math.max(0, Math.ceil(end - Math.max(p.startAt, t) - 1e-6)), playing = game && t < end, beat = (t - p.startAt) % 1;
	const focus = answers.filter((a) => a.focus !== undefined);
	const keys: CamKey[] = [{ t: 0, dur: 0, x: b.W / 2, y: b.H / 2, z: 1 }, ...focus.map((a) => { const k = frameRegion(slab, a.box, { t: a.focus!, dur: 0.8, fill: 0.66, max: narrow ? 4 : 2.7, board: b }), hw = b.W / 2 / k.z + 6; return narrow && slab.w > hw * 2 ? { ...k, x: Math.min(slab.x + slab.w - hw, Math.max(slab.x + hw, k.x)) } : k; })];
	const cam = camAt(keys, t, 0.01), away = focus.length ? at(t, focus[0].focus! - 0.05, 0.3, 'exit') : 0;
	return (
		<Board bg={CLIP_COLORS[p.accent as ClipColor]}>
			<div style={{ position: 'absolute', inset: 0, transform: `translateY(${(1 - e) * (1000 + (b.H - 1080) * 0.8)}px)` }}>
				<World cam={cam}>
					<Slab r={slab} m={p.media} t={t} crop={crop} g={ground(p.accent as GroundName)} radius={20} />
					<Marks marks={answers.map((a, i) => ({ t: a.t, region: a.box, label: a.label, dim: i === 0, side: (a.box.x + a.box.w < 0.8 ? 'right' : 'top') as 'right' | 'top', pad: 12 }))} slab={slab} cam={cam} t={t} color={g.accent} on={INK} end={length} />
				</World>
			</div>
			<div style={{ position: 'absolute', left: narrow ? 72 : 176, right: narrow ? 72 : 176, top: narrow ? slab.y - 270 : 0, height: narrow ? 230 : 172, display: 'flex', alignItems: narrow ? 'flex-end' : 'center', opacity: 1 - away }}>
				<Words text={p.question} t={t} cues={p.cues} start={0.15} size={narrow ? 104 : 84} maxWidth={narrow ? b.W - 144 - (game ? 160 : 0) : game ? 1330 : 1568} maxLines={narrow ? 2 : 1} color={INK} emph={{ mode: 'block', color: INK, on: CLIP_COLORS[p.accent as ClipColor] }} />
				{game ? <div style={{ marginLeft: 'auto', width: 124, height: 124, borderRadius: rd(30), background: INK, color: CLIP_COLORS[p.accent as ClipColor], display: 'grid', placeItems: 'center', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 96, letterSpacing: tk(-0.05), lineHeight: 1, fontVariantNumeric: 'tabular-nums', transform: `scale(${at(t, 0.3, 0.4) * (playing && t > p.startAt ? 1 + 0.13 * (1 - EASE.out(clamp(beat / 0.45))) : 1)})` }}>{t < p.startAt ? p.seconds : left}</div> : null}
			</div>
			{game ? <div style={{ position: 'absolute', left: narrow ? slab.x : 176, top: narrow ? slab.y - 20 : 156, height: 8, borderRadius: rd(4), width: (narrow ? slab.w : 1568) * (1 - clamp((t - p.startAt) / p.seconds)), background: INK, opacity: (playing ? 1 : 0) * at(t, 0.4, 0.3) }} /> : null}
			{p.verdict && t > (p.verdictAt ?? 0) ? <Abs x={0} y={narrow ? 0 : 60} w={b.W} h={narrow ? b.H * 0.92 : b.H} style={{ display: 'grid', placeItems: 'center' }}><div style={{ background: CLIP_COLORS[p.accent as ClipColor], color: INK, borderRadius: rd(34), padding: '30px 70px 38px', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: narrow ? Math.min(210, (b.W - 250) / typeWidth(p.verdict, film, -0.05)) : 210, letterSpacing: tk(-0.05), lineHeight: 1, whiteSpace: narrow ? 'nowrap' : undefined, transform: `scale(${lerp(1.14, 1, at(t, p.verdictAt ?? 0, 0.28))})`, opacity: at(t, p.verdictAt ?? 0, 0.08, 'linear'), boxShadow: '0 40px 90px rgba(0,0,0,.45)' }}>{p.verdict}</div></Abs> : null}
		</Board>
	);
};

// ------------------------------------------------------------------ Vote: the caption styles, side by side
const Word = z.object({ text: z.string(), start: z.number(), end: z.number() });
export const VoteProps = z.object({
	ground: Ground.default('mint'),
	media: MediaSpec.describe('picture behind the captions'),
	words: z.array(Word).describe('sample line, in scene seconds'),
	options: z.array(z.object({ letter: z.string(), name: z.string(), style: z.enum(['pop', 'line', 'karaoke']), t: z.number() })).min(2).max(3),
	ask: z.string().default('Which one?'),
	askAt: z.number().default(2.5),
	cues: z.array(z.number()).default([]),
});
export const Vote: React.FC<ComponentProps<z.infer<typeof VoteProps>>> = ({ props: p, elapsed: t, layer, motion, frame, length }) => {
	const { width: W, height: H } = useVideoConfig();
	const g = ground(p.ground as GroundName), n = p.options.length, film = useFilm(), b = useBoard(), narrow = isNarrow(b), safe = safeOf(b), s = Math.min(W / b.W, H / b.H);
	// Side by side; on a narrow board under each other, each with its letter on the left.
	const rows = narrow, gap = narrow ? 28 : 40, ask = narrow ? fillText(p.ask, { size: 124, maxWidth: safe.w, maxHeight: safe.h * 0.2 }, film) : { size: 92, lines: 1 }, askH = narrow ? ask.lines * ask.size * film.leading + 44 : 0;
	const cw = rows ? safe.w - 150 : (b.W - 200 - gap * (n - 1)) / n, ch = rows ? (safe.h - askH - gap * (n - 1)) / n : 560;
	const view = rows ? b.W * 0.98 : 1180, k = cw / view; // each card is a window onto the middle of a real frame with the real captions
	return (
		<Board bg={g.bg}>
			{p.options.map((o, i) => {
				const e = at(t, 0.05 + i * 0.09, 0.6), sel = at(t, o.t, 0.35), x = rows ? safe.x + 150 : 100 + i * (cw + gap), top = rows ? safe.y + askH + i * (ch + gap) : 210, badge = rows ? 112 : 104;
				return (
					<div key={i} style={{ position: 'absolute', left: x, top, width: cw, transform: `translateY(${(1 - e) * 340 - sel * 16}px)`, opacity: clamp(e * 3) }}>
						<div style={{ position: 'relative', width: cw, height: ch, borderRadius: rd(26), overflow: 'hidden', background: INK, boxShadow: g.shadow }}>
							<div style={{ position: 'absolute', left: 0, top: 0, width: b.W, height: b.H, transformOrigin: '0 0', transform: `scale(${k}) translate(${-(b.W - view) / 2}px, ${-(b.H - ch / k)}px)` }}>
								<div style={{ position: 'absolute', inset: 0 }}><Media m={p.media} t={t} style={{ objectFit: 'cover' }} /></div>
								<div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `scale(${1 / s})` }}>
									<Captions props={{ words: p.words, style: o.style, position: 'bottom', color: ['#FFB224', '#FFFFFF', '#3BD9A8'][i], size: o.style === 'pop' ? 0.135 : 0.094, uppercase: o.style === 'pop', maxWords: o.style === 'pop' ? 1 : 4, breaks: 'count' }} layer={layer as Layer} motion={motion} frame={frame} time={t} elapsed={t} length={length} />
								</div>
							</div>
						</div>
						<div style={rows ? { position: 'absolute', left: -150, top: 0, width: 130, height: ch, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14 } : { display: 'flex', alignItems: 'center', gap: 22, marginTop: 30 }}>
							<div style={{ width: badge, height: badge, flexShrink: 0, borderRadius: rd(badge / 4), display: 'grid', placeItems: 'center', background: sel > 0 ? INK : 'transparent', boxShadow: `inset 0 0 0 6px ${INK}`, color: sel > 0 ? g.bg : INK, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: Math.round(badge * 0.673), letterSpacing: tk(-0.04), transform: `scale(${1 + 0.12 * Math.sin(sel * Math.PI)})` }}>{o.letter}</div>
							<div style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: rows ? 33 : 52, letterSpacing: tk(-0.04), color: INK }}>{o.name}</div>
						</div>
					</div>
				);
			})}
			<Abs x={narrow ? safe.x : 100} y={narrow ? safe.y : 70}><Words text={p.ask} t={t} cues={p.cues} start={p.askAt} size={ask.size} maxWidth={narrow ? safe.w : 1720} maxLines={ask.lines} color={INK} emph={{ mode: 'block', color: INK, on: g.bg }} /></Abs>
		</Board>
	);
};

// ------------------------------------------------------------------ Rapid list: words on the left, the real thing on the right
export const RapidProps = z.object({
	ground: Ground.default('sky'),
	accent: Accent.default('sky'),
	items: z.array(z.object({ label: z.string(), key: z.string().max(3).optional().describe('keyboard shortcut, drawn as a key'), t: z.number(), media: MediaSpec, crop: Rect.optional(), aspect: z.number().default(16 / 9) })).min(1).max(7),
	size: z.number().default(118),
	keysAt: z.number().optional().describe('seconds when the shortcut keys appear'),
	out: z.number().optional(),
});
export const Rapid: React.FC<ComponentProps<z.infer<typeof RapidProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent), n = p.items.length, film = useFilm(), b = useBoard(), narrow = isNarrow(b), safe = safeOf(b);
	const cur = Math.max(0, p.items.findLastIndex((i) => t >= i.t)), it = p.items[cur], asp = it.aspect * (it.crop ? it.crop.w / it.crop.h : 1);
	// On a narrow board the picture stands above the words.
	const lh = Math.min(p.size * (narrow ? 1.3 : 1.16), (narrow ? safe.h * 0.5 : 880) / n), picH = narrow ? Math.min(safe.h - lh * n - 50, (b.W - 80) / Math.min(...p.items.map((i) => i.aspect * (i.crop ? i.crop.w / i.crop.h : 1)))) : 0, top = narrow ? safe.y + (safe.h - picH - 50 - lh * n) / 2 + picH + 50 : (b.H - lh * n) / 2, inset = narrow ? safe.x : 96;
	// The words take only the width they need, so the picture gets the rest of the frame.
	const fs = Math.min(p.size, lh * 0.88), words = Math.max(...p.items.map((i) => typeWidth(i.label, film, -0.05) * fs + (i.key ? lh * 0.72 + 34 : 0))), left = 96 + words + 72;
	const box: R = narrow ? { x: 40, y: top - 50 - picH, w: b.W - 80, h: picH } : { x: left, y: 90, w: b.W - left - 64, h: 900 }, w = Math.min(box.w, box.h * asp), h = w / asp;
	const r: R = { x: box.x + (box.w - w) / (narrow ? 2 : 1), y: box.y + (box.h - h) / 2, w, h }, k = at(t, it.t, 0.4);
	return (
		<Board bg={g.bg}>
			{p.items.map((i, j) => { const a = at(t, i.t, 0.4), on = j === cur; return <div key={j} style={{ position: 'absolute', left: inset, top: top + j * lh, height: lh, overflow: 'hidden', display: 'flex', alignItems: 'center' }}><div style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: fs, letterSpacing: tk(-0.05), lineHeight: 1.05, color: g.fg, opacity: t < i.t ? 0.16 : on ? lerp(0.5, 1, a) : 0.42, whiteSpace: 'nowrap' }}>{i.label}</div></div>; })}
			{p.keysAt === undefined ? null : p.items.map((i, j) => { const a = at(t, p.keysAt! + j * 0.09, 0.4), press = at(t, p.keysAt! + j * 0.09 + 0.1, 0.18) - at(t, p.keysAt! + j * 0.09 + 0.3, 0.25), ks = lh * 0.72; return i.key ? <div key={`k${j}`} style={{ position: 'absolute', left: inset + typeWidth(i.label, film, -0.05) * fs + 34, top: top + j * lh + (lh - ks) / 2, width: Math.max(ks, i.key.length * ks * 0.62), height: ks, borderRadius: ks * 0.24, background: INK, color: g.bg, display: 'grid', placeItems: 'center', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: ks * 0.6, letterSpacing: tk(-0.02), boxShadow: `0 ${ks * 0.09 * (1 - press)}px 0 color-mix(in oklab, ${INK} 55%, ${g.bg})`, transform: `translateY(${press * ks * 0.09}px) scale(${lerp(0.6, 1, a)})`, opacity: clamp(a * 3) }}>{i.key}</div> : null; })}
			<div key={cur} style={{ position: 'absolute', inset: 0, transformOrigin: `${r.x + r.w / 2}px ${r.y + r.h / 2}px`, transform: `scale(${lerp(1.045, 1, k) + 0.009 * Math.max(0, t - it.t - 0.4)})` }}><Slab r={r} m={it.media} t={t - it.t} crop={it.crop as R | undefined} g={g} radius={20} /></div>
		</Board>
	);
};
export { inCrop };
