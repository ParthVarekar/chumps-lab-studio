/** Scenes that explain an idea with drawn UI: listening and matching, prompts, transcripts, switches, a terminal. */
import React from 'react';
import { z } from 'zod';
import type { ComponentProps } from '../components/types';
import { Abs, at, Board, BODY, BOLD, CASE, clamp, EASE, fillText, FONT, ground, INK, isNarrow, layoutText, lerp, Line, MONO, PAPER, rd, safeOf, tk, typeWidth, useBoard, useFilm, Words, type FilmType, type GroundName } from './kit';
import { fitBox, Slab, type R } from './stage';
import { Accent, Ground } from './statement';
import { MediaSpec } from './window';

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const Word = z.object({ text: z.string(), start: z.number(), end: z.number() });
const emphFor = (g: ReturnType<typeof ground>) => (g.dark ? { mode: 'color' as const, color: g.accent } : { mode: 'block' as const, color: g.fg, on: g.bg });

// ------------------------------------------------------------------ Listen: speech meets screen text
export const ListenProps = z.object({
	ground: Ground.default('mango'),
	accent: Accent.default('mango'),
	media: MediaSpec.describe('the recording being read'),
	aspect: z.number().default(16 / 9),
	words: z.array(Word).describe('the voice, word by word (this is what appears as it is heard)'),
	levels: z.array(z.number()).default([]).describe('loudness of the voice, 30 values per second, 0…1'),
	reads: z.array(z.object({ box: Rect, text: z.string() })).default([]).describe('text found on the screen, as fractions of the picture'),
	readAt: z.number().default(1.8),
	matchAt: z.number().default(3.6),
	zoomAt: z.number().default(4.6),
	match: z.object({ word: z.string(), read: z.number().int() }).describe('the spoken phrase and the index of the line it matches'),
	heard: z.string().default('while loop').describe('the phrase the demo speaker says'),
});
export const Listen: React.FC<ComponentProps<z.infer<typeof ListenProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent);
	const b = useBoard(), narrow = isNarrow(b), safe = safeOf(b), sw = narrow ? b.W - 80 : 1320;
	const slab: R = { x: b.W / 2 - sw / 2, y: narrow ? safe.y + safe.h * 0.36 : 322, w: sw, h: sw / p.aspect };
	const rises = at(t, p.readAt - 0.28, 0.75), hit = p.reads[p.match.read]?.box ?? { x: 0.2, y: 0.24, w: 0.16, h: 0.05 };
	const m = at(t, p.matchAt, 0.55), zp = EASE.inOut(clamp((t - p.zoomAt) / 0.85));
	const target = { x: slab.x + (hit.x + hit.w / 2) * slab.w, y: slab.y + (hit.y + hit.h / 2) * slab.h };
	const zoom = Math.exp(Math.log((narrow ? b.W * 0.86 : 1420) / (hit.w * slab.w)) * zp);
	const cx = lerp(b.W / 2, target.x, zp), cy = lerp(b.H / 2, target.y, zp);
	const scan = clamp((t - p.readAt) / Math.max(0.6, p.matchAt - p.readAt - 0.25));
	const waveY = lerp(b.H / 2 - 70, narrow ? safe.y + 90 : 150, EASE.inOut(clamp((t - p.readAt + 0.6) / 0.7)));
	const dock = EASE.inOut(clamp((t - p.readAt + 0.6) / 0.7)); // 0: only the voice, 1: docked above the screen
	const recent = p.words.filter((w) => t >= w.start - 0.04).slice(-(narrow ? lerp(3, 5, Math.round(dock)) : lerp(5, 8, Math.round(dock))));
	const n = narrow ? 42 : 76, now = Math.floor(t * 30), bar = lerp(22, narrow ? 19 : 15, dock);
	return (
		<Board bg={g.bg}>
			<div style={{ position: 'absolute', left: b.W / 2, top: b.H / 2, width: 0, height: 0, transform: `scale(${zoom}) translate(${-cx}px, ${-cy}px)` }}>
				<div style={{ position: 'absolute', transform: `translateY(${(1 - rises) * (820 + (b.H - 1080) * 0.6)}px)` }}>
					<Slab r={slab} m={p.media} t={t} g={g} radius={18}>
						{p.reads.map((r, i) => {
							const on = scan > r.box.y + r.box.h * 0.5 ? at(t, p.readAt + (r.box.y + r.box.h * 0.5) * (p.matchAt - p.readAt - 0.25), 0.3) : 0, hitOne = i === p.match.read;
							return on > 0 ? <div key={i} style={{ position: 'absolute', left: `${r.box.x * 100}%`, top: `${r.box.y * 100}%`, width: `${r.box.w * 100}%`, height: `${r.box.h * 100}%`, borderRadius: rd(5), boxShadow: `0 0 0 ${lerp(6, 2, on)}px ${hitOne && m > 0 ? '#FFB224' : `rgba(246,246,242,${0.62 * on * (1 - (hitOne ? 0 : m) * 0.7)})`}`, background: hitOne ? `rgba(255,178,36,${0.22 * m})` : undefined }} /> : null;
						})}
						{scan > 0 && scan < 1 ? <div style={{ position: 'absolute', left: 0, right: 0, top: `${scan * 100}%`, height: 3, background: '#FFB224', boxShadow: '0 -26px 40px 10px rgba(255,178,36,0.16)' }} /> : null}
					</Slab>
				</div>
			</div>
			{/* What it hears */}
			<div style={{ position: 'absolute', left: 0, right: 0, top: waveY, height: 0, opacity: 1 - zp * 3 }}>
				<svg width={b.W} height={440} style={{ position: 'absolute', top: -220 }}>
					{Array.from({ length: n }, (_, i) => { const lv = p.levels[now - (n - 1 - i)] ?? 0, h = 8 + lv * lerp(400, 104, dock); return <rect key={i} x={b.W / 2 - (n * bar) / 2 + i * bar} y={220 - h / 2} width={bar * 0.54} height={h} rx={bar * 0.27} fill={g.fg} fillOpacity={0.25 + 0.75 * (i / n)} />; })}
				</svg>
			</div>
			<div style={{ position: 'absolute', left: 0, right: 0, top: waveY + lerp(250, 66, dock), display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: lerp(24, 13, dock), whiteSpace: 'nowrap', opacity: 1 - zp * 3 }}>
				{m <= 0 ? recent.map((w, i) => <span key={`${w.text}${w.start}`} style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: lerp(narrow ? 90 : 104, narrow ? 54 : 44, dock), lineHeight: 1.1, letterSpacing: tk(-0.045), color: g.fg, opacity: (0.28 + 0.72 * ((i + 1) / recent.length) ** 1.5) * at(t, w.start - 0.04, 0.16, 'linear'), transform: `translateY(${(1 - at(t, w.start - 0.04, 0.35)) * 16}px)` }}>{w.text}</span>)
					: <span style={{ background: INK, color: g.bg, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 44, letterSpacing: tk(-0.03), padding: '12px 24px 14px', borderRadius: rd(12), transform: `scale(${lerp(0.94, 1, m)})` }}>“{p.heard}”</span>}
			</div>
			{m > 0 && zp < 0.15 ? (
				<svg width={b.W} height={b.H} style={{ position: 'absolute', inset: 0, opacity: 1 - zp * 7 }}>
					{(() => { const x0 = b.W / 2, y0 = waveY + 142, x1 = slab.x + (hit.x + hit.w) * slab.w + 12, y1 = target.y, d = `M${x0} ${y0} C ${x0} ${y0 + 150}, ${x1 + 190} ${y1 - 30}, ${x1} ${y1}`; return <path d={d} fill="none" stroke={INK} strokeWidth={6} strokeLinecap="round" strokeDasharray={900} strokeDashoffset={900 * (1 - at(t, p.matchAt + 0.05, 0.6, 'inOut'))} />; })()}
				</svg>
			) : null}
		</Board>
	);
};

// ------------------------------------------------------------------ Ask: a prompt bar, then what comes back
const Action = z.object({ label: z.string(), detail: z.string().optional(), t: z.number() });
export const AskProps = z.object({
	ground: Ground.default('iris'),
	accent: Accent.default('iris'),
	prompt: z.string().describe('what gets typed'),
	typeAt: z.number().default(0.3),
	cps: z.number().default(22).describe('typing speed, characters per second'),
	sendAt: z.number().optional(),
	advice: z.array(z.string()).default([]).describe('the useless answer: a wall of text and steps'),
	adviceAt: z.number().optional(),
	actions: z.array(Action).default([]).describe('the useful answer: edits that land on the timeline'),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
	name: z.string().default('Assistant'),
	out: z.number().optional(),
});
export const Ask: React.FC<ComponentProps<z.infer<typeof AskProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent);
	const send = p.sendAt ?? p.typeAt + p.prompt.length / p.cps + 0.25, typed = p.prompt.slice(0, Math.floor(clamp((t - p.typeAt) * p.cps, 0, p.prompt.length)));
	const up = EASE.inOut(clamp((t - send) / 0.6)), out = p.out === undefined ? 0 : at(t, p.out, 0.3, 'exit');
	const b = useBoard(), film = useFilm(), narrow = isNarrow(b), safe = safeOf(b), fs = narrow ? 54 : 62;
	const W = narrow ? safe.w : 1500, x = (b.W - W) / 2, rows = layoutText(p.prompt, { size: fs, maxWidth: W - 200, maxLines: narrow ? 6 : 3, weight: 600, tracking: -0.035, family: film.body }).lines.length;
	// Answers start under the bar, however many lines the request takes; the whole stack is centred.
	const barH = 82 + Math.max(84, rows * (narrow ? fs * 1.18 : 73.2)), n = p.actions.length, rowH = Math.min(166, ((narrow ? safe.h : b.H - 190) - barH) / Math.max(1, n)), stack = barH + 26 + n * rowH - 24;
	const barTop = narrow ? safe.y + (n ? Math.max(0, (safe.h - stack) / 2) : 0) : n ? Math.max(76, (b.H - stack) / 2 - 10) : 104, barY = lerp(b.H / 2 + (p.text ? 20 : -88), barTop, up);
	const caret = t < send && (t * 1.9) % 1 < 0.6;
	const adv = p.adviceAt ?? send + 0.35, roll = Math.max(0, t - adv - 0.9) * 120;
	return (
		<Board bg={g.bg}>
			{p.text ? <Abs x={x} y={narrow ? b.H / 2 - 40 : 250} style={{ opacity: 1 - up, transform: narrow ? 'translateY(-100%)' : undefined }}><Words text={p.text} t={t} cues={p.cues} size={narrow ? 112 : 96} maxWidth={W} maxLines={narrow ? 5 : 2} color={g.fg} emph={emphFor(g)} /></Abs> : null}
			<div style={{ position: 'absolute', left: x, top: barY, width: W, borderRadius: rd(26), background: INK, boxShadow: g.shadow, padding: '40px 44px 42px', boxSizing: 'border-box', transform: `translateY(${(1 - at(t, 0, 0.6)) * 90 - out * 500}px)`, opacity: at(t, 0, 0.2, 'linear'), display: 'flex', alignItems: 'center', gap: 22 }}>
				<div style={{ flex: 1, fontFamily: BODY, fontWeight: 600, fontSize: fs, letterSpacing: '-0.035em', color: PAPER, lineHeight: 1.18, minHeight: 74 }}>{typed}<span style={{ display: 'inline-block', width: 5, height: fs, marginLeft: 4, marginBottom: -8, background: caret ? ground('ink', p.accent).accent : 'transparent' }} /></div>
				<div style={{ width: 84, height: 84, borderRadius: rd(22), background: ground('ink', p.accent).accent, display: 'grid', placeItems: 'center', flex: 'none', transform: `scale(${t > send - 0.05 && t < send + 0.15 ? 0.9 : 1})` }}><svg width={42} height={42} viewBox="0 0 30 30"><path d="M15 25 V6 M7 13 L15 5 L23 13" fill="none" stroke={INK} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" /></svg></div>
			</div>
			{p.advice.length && t > adv ? (
				<div style={{ position: 'absolute', left: x, top: narrow ? barTop + barH + 24 : 290, width: W, bottom: narrow ? b.H - safe.y - safe.h : 0, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 60px, #000 80%, transparent)', maskImage: 'linear-gradient(to bottom, transparent 0, #000 60px, #000 80%, transparent)' }}>
					<div style={{ transform: `translateY(${70 - roll - out * 300}px)`, fontFamily: BODY, fontWeight: 600, fontSize: 48, lineHeight: 1.42, letterSpacing: '-0.025em', color: g.soft }}>
						{p.advice.map((l, i) => { const s = adv + i * 0.17; return t > s ? <div key={i} style={{ opacity: at(t, s, 0.25, 'linear'), marginBottom: 16 }}>{l}</div> : null; })}
					</div>
				</div>
			) : null}
			{p.actions.length ? <Actions list={p.actions} t={t} g={g} accent={ground('ink', p.accent).accent} x={x} y={barTop + barH + 26} row={rowH} w={W} out={out} narrow={narrow} film={film} /> : null}
		</Board>
	);
};
const Actions: React.FC<{ list: z.infer<typeof Action>[]; t: number; g: ReturnType<typeof ground>; accent: string; x: number; y: number; row: number; w: number; out: number; narrow: boolean; film: FilmType }> = ({ list, t, g, accent, x, y, row, w, out, narrow, film }) => (
	<>
		{list.map((a, i) => {
			const p = at(t, a.t, 0.5), done = at(t, a.t + 0.45, 0.35);
			return t < a.t ? null : (
				<div key={i} style={{ position: 'absolute', left: x, top: y + i * row, width: w, height: row - 24, borderRadius: rd(22), background: INK, boxShadow: g.shadow, display: 'flex', alignItems: 'center', gap: 28, padding: '0 34px', boxSizing: 'border-box', clipPath: p < 1 ? `inset(-160px calc(${(1 - p) * 100}% - ${p * 160}px) -200px -160px)` : undefined, transform: `translateX(${(1 - p) * -40 + out * 1400}px)` }}>
					<div style={{ width: 56, height: 56, borderRadius: rd(14), background: done > 0 ? accent : '#2A2C31', display: 'grid', placeItems: 'center', flex: 'none' }}><svg width={34} height={34} viewBox="0 0 34 34"><path d="M7 18 l7 7 l14 -16" fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={40} strokeDashoffset={40 * (1 - done)} /></svg></div>
					<div style={narrow ? { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } : { display: 'contents' }}>
						<div style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: narrow ? Math.min(54, (w - 160) / Math.max(1, typeWidth(a.label, film, -0.04))) : 58, letterSpacing: tk(-0.04), color: PAPER, whiteSpace: narrow ? 'nowrap' : undefined }}>{a.label}</div>
						{a.detail ? <div style={{ marginLeft: narrow ? undefined : 'auto', fontFamily: MONO, fontWeight: 500, fontSize: narrow ? 30 : 36, color: '#A9ABB2' }}>{a.detail}</div> : null}
					</div>
				</div>
			);
		})}
	</>
);

// ------------------------------------------------------------------ Switches: things that go off (or on)
export const SwitchesProps = z.object({
	ground: Ground.default('iris'),
	accent: Accent.default('iris'),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
	items: z.array(z.object({ label: z.string(), t: z.number(), to: z.enum(['on', 'off']).default('off') })).min(1).max(5),
	out: z.number().optional(),
});
export const Switches: React.FC<ComponentProps<z.infer<typeof SwitchesProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent), n = p.items.length, hasText = !!p.text, solo = n === 1 && !hasText, film = useFilm(), b = useBoard(), narrow = isNarrow(b), safe = safeOf(b), sw = solo ? (narrow ? 1.5 : 2.1) : 1;
	// On a narrow board the headline stands above the list and both use the full width.
	const rowH = solo ? 320 : narrow ? Math.min(190, (safe.h * (hasText ? 0.56 : 0.9)) / n) : Math.min(170, 760 / n), head = narrow && hasText ? fillText(p.text!, { size: 168, maxWidth: safe.w, maxHeight: safe.h - rowH * n - 60 }, film) : { size: 132, lines: 3 }, headH = narrow && hasText ? head.lines * head.size * film.leading + 60 : 0;
	const top = narrow ? safe.y + (safe.h - headH - rowH * n) / 2 + headH : (b.H - rowH * n) / 2, x = narrow ? safe.x : hasText ? 1010 : solo ? 200 : 420, w = narrow ? safe.w : hasText ? 790 : solo ? 1520 : 1080;
	const fs = Math.min(solo ? 190 : narrow ? 88 : 78, rowH * (solo ? 0.62 : 0.48), ...p.items.map((it) => (w - 148 * sw - 48) / typeWidth(it.label, film)));
	// While the headline is still to come, the list has the frame to itself; it steps aside as the first word lands.
	const cue = p.cues[0] ?? 0, wait = hasText && cue > 1 ? 1 - EASE.inOut(clamp((t - cue + 0.45) / 0.65)) : 0, mid = (b.W - w) / 2 - x;
	return (
		<Board bg={g.bg}>
			<div style={{ position: 'absolute', inset: 0, transform: `scale(${1 + 0.0065 * Math.min(6, t)})` }}>
			{p.text ? <Abs x={narrow ? safe.x : 128} y={narrow ? top - headH : b.H / 2 - 170}><Words text={p.text} t={t} cues={p.cues} size={head.size} maxWidth={narrow ? safe.w : 820} maxLines={head.lines} color={g.fg} out={p.out} emph={emphFor(g)} /></Abs> : null}
			<div style={{ position: 'absolute', inset: 0, transformOrigin: `${x + w / 2}px ${b.H / 2}px`, transform: wait > 0 ? (narrow ? `translateY(${(-headH / 2) * wait}px)` : `translateX(${mid * wait}px) scale(${1 + 0.32 * wait})`) : undefined }}>{p.items.map((it, i) => {
				const a = at(t, 0.02 + i * 0.06, 0.45), k = at(t, it.t, 0.32, 'inOut'), on = it.to === 'on' ? k : 1 - k, q = p.out === undefined ? 0 : at(t, p.out + i * 0.03, 0.26, 'exit');
				return (
					<div key={i} style={{ position: 'absolute', left: x, top: top + i * rowH, width: w, height: rowH, display: 'flex', alignItems: 'center', borderBottom: i < n - 1 ? `3px solid ${g.line}` : undefined, transform: `translateY(${(1 - a) * 40}px)`, opacity: a * (1 - q) }}>
						<span style={{ position: 'relative', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: fs, letterSpacing: tk(-0.045), color: g.fg, opacity: it.to === 'off' ? lerp(1, 0.55, k) : lerp(0.55, 1, k), whiteSpace: 'nowrap' }}>{it.label}{it.to === 'off' ? <span style={{ position: 'absolute', left: -6, right: -6, top: '54%', height: 7, background: g.fg, transformOrigin: '0 50%', transform: `scaleX(${at(t, it.t + 0.05, 0.4)})` }} /> : null}</span>
						<div style={{ marginLeft: 'auto', position: 'relative', width: 148, height: 82, transform: solo ? `scale(${sw})` : undefined, transformOrigin: '100% 50%', borderRadius: rd(41), background: g.dark ? (on > 0.5 ? g.accent : '#34363C') : `color-mix(in oklab, ${INK} ${lerp(24, 100, on)}%, ${g.bg})` }}><div style={{ position: 'absolute', top: 9, left: lerp(9, 75, on), width: 64, height: 64, borderRadius: rd(32), background: PAPER, boxShadow: '0 4px 12px rgba(0,0,0,.28)' }} /></div>
					</div>
				);
			})}</div>
			</div>
		</Board>
	);
};

// ------------------------------------------------------------------ Transcript: delete words, the timeline closes
export const TranscriptProps = z.object({
	ground: Ground.default('mint'),
	accent: Accent.default('mint'),
	before: z.string(),
	cut: z.string().describe('the words that get deleted'),
	after: z.string(),
	selectAt: z.number().default(1.4),
	cutAt: z.number().default(2.6),
	levels: z.array(z.number()).default([]).describe('waveform of the take, any length'),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
});
export const Transcript: React.FC<ComponentProps<z.infer<typeof TranscriptProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent);
	const words = [...p.before.split(/\s+/).map((w) => ({ w, k: 0 })), ...p.cut.split(/\s+/).map((w) => ({ w, k: 1 })), ...p.after.split(/\s+/).map((w) => ({ w, k: 2 }))];
	const total = words.reduce((a, w) => a + w.w.length + 1, 0), upto = (k: number) => words.filter((w) => w.k < k).reduce((a, w) => a + w.w.length + 1, 0) / total;
	const a = upto(1), b = upto(2), sel = at(t, p.selectAt, 0.6, 'inOut'), gone = at(t, p.cutAt, 0.24, 'exit'), close = EASE.inOut(clamp((t - p.cutAt - 0.24) / 0.6));
	const board = useBoard(), narrow = isNarrow(board), safe = safeOf(board);
	const TX = narrow ? safe.x : 160, TW = narrow ? safe.w : 1600, TY = narrow ? safe.y + safe.h - 250 : 772, TH = 178, tl = (f: number) => TX + f * TW, n = 200;
	const cutWords = words.filter((w) => w.k === 1).length;
	let ci = 0;
	const clip = (from: number, to: number, shift: number, key: string, fade = 0) => (
		<div key={key} style={{ position: 'absolute', left: tl(from) - shift, top: TY, width: (to - from) * TW - 4, height: TH, borderRadius: rd(14), background: INK, overflow: 'hidden', opacity: 1 - fade, transform: fade ? `translateY(${fade * 70}px)` : undefined }}>
			<svg width={(to - from) * TW} height={TH}>{Array.from({ length: Math.ceil((to - from) * n) }, (_, i) => { const u = from + i / n, lv = p.levels.length ? p.levels[Math.floor(u * (p.levels.length - 1))] : 0.2 + 0.6 * Math.abs(Math.sin(u * 47) * Math.sin(u * 13 + 1)); const h = 6 + lv * (TH - 46); return <rect key={i} x={(i / n) * TW + 2} y={(TH - h) / 2} width={4.6} height={h} rx={2.3} fill={key === 'c' ? '#FF6A4A' : g.bg} />; })}</svg>
		</div>
	);
	const ph = tl(a) + (key(t, p.cutAt + 0.8) ? (t - p.cutAt - 0.8) * 60 : 0);
	return (
		<Board bg={g.bg}>
			<div style={{ position: 'absolute', left: TX, top: narrow ? safe.y + 30 : 130, width: TW, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: narrow && board.H < 1300 ? 62 : 82, lineHeight: 1.24, letterSpacing: tk(-0.04), color: g.fg }}>
				{words.map((w, i) => {
					const s = at(t, 0.05 + i * 0.022, 0.3), cutW = w.k === 1, ii = cutW ? ci++ : 0, on = cutW ? clamp(sel * cutWords - ii) : 0;
					return <span key={i} style={{ display: 'inline-block', opacity: s * (cutW ? 1 - gone : 1), overflow: 'hidden', verticalAlign: 'top', maxWidth: cutW ? `${lerp(12, 0, close)}em` : undefined, background: on > 0 ? INK : undefined, color: on > 0 ? g.bg : undefined, padding: '0 0.13em', margin: '0 -0.02em', borderRadius: rd(4) }}>{w.w}</span>;
				})}
			</div>
			{clip(0, a, 0, 'a')}
			{gone < 1 ? clip(a, b, 0, 'c', gone) : null}
			{clip(b, 1, close * (b - a) * TW, 'b')}
			{sel > 0 && gone < 1 ? <div style={{ position: 'absolute', left: tl(a) - 6, top: TY - 8, width: ((b - a) * TW + 6) * sel, height: TH + 16, borderRadius: rd(18), boxShadow: `inset 0 0 0 6px ${PAPER}`, opacity: 1 - gone }} /> : null}
			<div style={{ position: 'absolute', left: ph - 2, top: TY - 44, width: 4, height: TH + 88, background: PAPER }} /><div style={{ position: 'absolute', left: ph - 15, top: TY - 62, width: 30, height: 24, background: PAPER, clipPath: 'polygon(0 0,100% 0,100% 45%,50% 100%,0 45%)' }} />
		</Board>
	);
};
const key = (t: number, a: number) => t > a;

// ------------------------------------------------------------------ Terminal: commands and what they did
export const ShellProps = z.object({
	ground: Ground.default('ink'),
	accent: Accent.default('lime'),
	lines: z.array(z.object({ cmd: z.string(), result: z.string().optional(), t: z.number(), done: z.number().optional(), media: MediaSpec.optional().describe('what the app looks like once this command is done') })).min(1).max(8),
	media: MediaSpec.optional().describe('the app, live, beside the terminal'),
	mediaAspect: z.number().default(16 / 9),
	mediaCrop: Rect.optional().describe('part of the app to show'),
	mediaAt: z.number().default(0.12),
	cps: z.number().default(38),
	title: z.string().default('agent'),
});
export const Shell: React.FC<ComponentProps<z.infer<typeof ShellProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent), acc = ground('ink', p.accent).accent, side = !!p.media, b = useBoard(), narrow = isNarrow(b), safe = safeOf(b);
	// The window is as tall as what is typed in it, and the type as large as the longest command allows.
	const wide = narrow ? safe.w : side ? 900 : 1560, long = Math.max(...p.lines.map((l) => Math.max(l.cmd.length + 3, (l.result?.length ?? 0) * 0.82 + 3)));
	// On a narrow board long commands wrap instead of getting too small to read, and the app stands below the terminal.
	const fs = narrow ? Math.max(38, Math.min(60, (wide - 84) / (long * 0.575))) : Math.min(side ? 46 : 66, (wide - 84) / (long * 0.575)), lh = fs * 1.42, rows = (chars: number) => (narrow ? Math.ceil((chars * fs * 0.6) / (wide - 84)) : 1), body = p.lines.reduce((a, l) => a + lh * rows(l.cmd.length + 3) + fs * 0.42 + (l.result ? lh * 0.86 * rows(l.result.length * 0.82 + 2) : 0), 0) + 78;
	const asp = p.mediaAspect * (p.mediaCrop ? p.mediaCrop.w / p.mediaCrop.h : 1), appH = narrow && side ? Math.min((b.W - 80) / asp, safe.h * 0.52) : 0;
	const box: R = { x: narrow ? safe.x : side ? 64 : (b.W - wide) / 2, w: wide, h: Math.min(narrow ? safe.h - (appH ? appH + 40 : 0) : 940, 64 + body), y: 0 }; box.y = narrow ? safe.y + (safe.h - box.h - (appH ? appH + 40 : 0)) / 2 : (b.H - box.h) / 2;
	const done = (l: { t: number; cmd: string; done?: number }) => l.done ?? l.t + l.cmd.length / p.cps + 0.12, state = [...p.lines].reverse().find((l) => l.media && t >= done(l));
	return (
		<Board bg={g.bg}>
			<div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: rd(20), background: g.dark ? '#1A1C20' : INK, boxShadow: g.shadow, transform: `translateY(${(1 - at(t, 0, 0.7)) * 120}px)`, opacity: at(t, 0, 0.2, 'linear'), overflow: 'hidden' }}>
				<div style={{ height: 64, display: 'flex', alignItems: 'center', gap: 10, padding: '0 22px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>{[0, 1, 2].map((i) => <i key={i} style={{ width: 13, height: 13, borderRadius: rd(7), background: '#3A3D44' }} />)}<span style={{ marginLeft: 12, fontFamily: BODY, fontWeight: 600, fontSize: 26, color: '#A0A3AB', letterSpacing: '-0.01em' }}>{p.title}</span></div>
				<div style={{ padding: '34px 42px', fontFamily: MONO, fontWeight: 500, fontSize: fs, lineHeight: `${lh}px`, letterSpacing: '-0.03em', color: PAPER }}>
					{p.lines.map((l, i) => {
						if (t < l.t) return null;
						const n = Math.floor((t - l.t) * p.cps), full = n >= l.cmd.length, d = done(l), last = i === p.lines.length - 1 || t < p.lines[i + 1].t;
						return (
							<div key={i} style={{ marginBottom: fs * 0.42 }}>
								<div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}><span style={{ color: acc }}>› </span>{l.cmd.slice(0, n)}{!full || (last && (t * 1.9) % 1 < 0.6) ? <span style={{ display: 'inline-block', width: fs * 0.5, height: fs * 1.05, marginBottom: -fs * 0.2, background: full ? '#5B5E66' : acc }} /> : null}</div>
								{l.result && t > d ? <div style={{ color: '#A9ACB5', fontSize: fs * 0.82, lineHeight: `${lh * 0.86}px`, opacity: at(t, d, 0.15, 'linear') }}><span style={{ color: acc }}>✓ </span>{l.result}</div> : null}
							</div>
						);
					})}
				</div>
			</div>
			{p.media && t >= p.mediaAt ? (() => { const r = fitBox(asp, narrow ? { x: 40, y: box.y + box.h + 40, w: b.W - 80, h: appH } : { x: 1000, y: 70, w: 860, h: 940 }), e = at(t, p.mediaAt, 0.8); return <div style={{ position: 'absolute', inset: 0, transform: `translateX(${(1 - e) * 220}px)`, opacity: at(t, p.mediaAt, 0.2, 'linear') }}><Slab r={r} m={state?.media ?? p.media} t={t - p.mediaAt} crop={p.mediaCrop as R | undefined} g={g} radius={18} /></div>; })() : null}
		</Board>
	);
};
export { Line };
