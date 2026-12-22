/**
 * Lumetri Scopes (Waveform, RGB Parade, Vectorscope YUV, Histogram) and Color Mode Clip Grid.
 * Samples the active frame at the playhead onto a compact 192×108 analysis buffer and applies the exact same
 * `lumetriTables` LUT + basic color effects used by the renderer, so scopes update live as sliders/curves move.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { lumetriTables } from '@cls/engine/src/seq/render';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import type { Clip, Effect, Item, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { Icon } from '../icons';
import { findClip, itemById, tc, useEd, useProject, useSeq } from '../store';
import { useStrip } from './Monitors';

type ScopeKind = 'waveform' | 'parade' | 'vectorscope' | 'histogram';
const SW = 192;
const SH = 108;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function evalParam(e: Effect, key: string, lt: number, W: number, H: number): unknown {
	const def = EFFECT_BY_TYPE[e.type]?.params.find((p) => p.key === key);
	let fb: unknown = def?.default;
	if (def?.type === 'point' && Array.isArray(fb)) fb = [(fb[0] as number) * W, (fb[1] as number) * H];
	return valueAt(e.params[key], lt, fb as never);
}

/** Apply a clip's color effects (Lumetri, Brightness/Contrast, Hue/Sat, B&W, Invert) to RGBA pixels in-place. */
function applyColorEffectsToPixels(data: Uint8ClampedArray, effects: Effect[], lt: number, W: number, H: number) {
	for (const e of effects) {
		if (!e.enabled) continue;
		if (e.type === 'lumetri') {
			const L = lumetriTables((k) => evalParam(e, k, lt, W, H));
			const [tR, tG, tB] = L.tables;
			const N = tR.length - 1;
			const rr = 1 + 0.14 * L.temp;
			const gg = 1 - 0.1 * L.tint;
			const bb = 1 - 0.14 * L.temp;
			const sat = clamp(L.sat, 0, 4);
			const lut = (tbl: number[], v: number) => {
				const idx = v * N;
				const i0 = Math.min(N, Math.floor(idx));
				const i1 = Math.min(N, i0 + 1);
				const f = idx - i0;
				return tbl[i0] + (tbl[i1] - tbl[i0]) * f;
			};
			for (let i = 0; i < data.length; i += 4) {
				let r = lut(tR, data[i] / 255) * rr;
				let g = lut(tG, data[i + 1] / 255) * gg;
				let b = lut(tB, data[i + 2] / 255) * bb;
				if (Math.abs(sat - 1) > 0.005) {
					const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
					r = luma + (r - luma) * sat;
					g = luma + (g - luma) * sat;
					b = luma + (b - luma) * sat;
				}
				data[i] = clamp(Math.round(r * 255), 0, 255);
				data[i + 1] = clamp(Math.round(g * 255), 0, 255);
				data[i + 2] = clamp(Math.round(b * 255), 0, 255);
			}
		} else if (e.type === 'brightness_contrast') {
			const br = 1 + Number(evalParam(e, 'brightness', lt, W, H)) / 100;
			const ct = 1 + Number(evalParam(e, 'contrast', lt, W, H)) / 100;
			for (let i = 0; i < data.length; i += 4) {
				for (let c = 0; c < 3; c++) {
					const v = ((data[i + c] / 255) * br - 0.5) * ct + 0.5;
					data[i + c] = clamp(Math.round(v * 255), 0, 255);
				}
			}
		} else if (e.type === 'black_white') {
			const amt = clamp(Number(evalParam(e, 'amount', lt, W, H)) / 100, 0, 1);
			for (let i = 0; i < data.length; i += 4) {
				const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
				data[i] = Math.round(data[i] * (1 - amt) + l * amt);
				data[i + 1] = Math.round(data[i + 1] * (1 - amt) + l * amt);
				data[i + 2] = Math.round(data[i + 2] * (1 - amt) + l * amt);
			}
		} else if (e.type === 'invert') {
			const amt = 1 - clamp(Number(evalParam(e, 'blend', lt, W, H)) / 100, 0, 1);
			for (let i = 0; i < data.length; i += 4) {
				for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * (1 - amt) + (255 - data[i + c]) * amt);
			}
		}
	}
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number, labels = true) {
	ctx.fillStyle = '#0c0d10';
	ctx.fillRect(0, 0, w, h);
	ctx.strokeStyle = 'rgba(255,255,255,0.12)';
	ctx.fillStyle = 'rgba(255,255,255,0.45)';
	ctx.font = '9px JetBrains Mono, monospace';
	ctx.lineWidth = 1;
	for (const ire of [0, 20, 40, 60, 80, 100]) {
		const y = Math.round(h - 6 - (ire / 100) * (h - 14)) + 0.5;
		ctx.beginPath();
		ctx.moveTo(labels ? 22 : 0, y);
		ctx.lineTo(w, y);
		ctx.stroke();
		if (labels) ctx.fillText(String(ire), 2, y + 3);
	}
}

function renderWaveform(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, w: number, h: number, rgbMode: boolean) {
	drawGrid(ctx, w, h, true);
	const left = 24;
	const plotW = Math.max(1, w - left - 4);
	const plotH = Math.max(1, h - 14);
	const img = ctx.getImageData(0, 0, w, h);
	const out = img.data;
	const gain = rgbMode ? 12 : 18;
	for (let y = 0; y < SH; y++) {
		const row = y * SW;
		for (let x = 0; x < SW; x++) {
			const p = (row + x) * 4;
			const r = data[p], g = data[p + 1], b = data[p + 2];
			const sx = left + Math.min(plotW - 1, Math.floor((x / SW) * plotW));
			if (rgbMode) {
				const ys = [
					h - 6 - Math.floor((r / 255) * plotH),
					h - 6 - Math.floor((g / 255) * plotH),
					h - 6 - Math.floor((b / 255) * plotH),
				];
				for (let c = 0; c < 3; c++) {
					const sy = clamp(ys[c], 0, h - 1);
					const op = (sy * w + sx) * 4 + c;
					out[op] = Math.min(255, out[op] + gain);
				}
			} else {
				const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
				const sy = clamp(h - 6 - Math.floor((luma / 255) * plotH), 0, h - 1);
				const op = (sy * w + sx) * 4;
				out[op] = Math.min(255, out[op] + gain * 0.55);
				out[op + 1] = Math.min(255, out[op + 1] + gain);
				out[op + 2] = Math.min(255, out[op + 2] + gain * 0.75);
			}
		}
	}
	ctx.putImageData(img, 0, 0);
}

function renderParade(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, w: number, h: number) {
	drawGrid(ctx, w, h, true);
	const left = 24;
	const colW = Math.max(1, Math.floor((w - left - 8) / 3));
	const plotH = Math.max(1, h - 14);
	const img = ctx.getImageData(0, 0, w, h);
	const out = img.data;
	for (let y = 0; y < SH; y++) {
		const row = y * SW;
		for (let x = 0; x < SW; x++) {
			const p = (row + x) * 4;
			const dx = Math.min(colW - 1, Math.floor((x / SW) * colW));
			for (let c = 0; c < 3; c++) {
				const sx = left + c * (colW + 2) + dx;
				const sy = clamp(h - 6 - Math.floor((data[p + c] / 255) * plotH), 0, h - 1);
				const op = (sy * w + sx) * 4;
				out[op + c] = Math.min(255, out[op + c] + 22);
				out[op + ((c + 1) % 3)] = Math.min(255, out[op + ((c + 1) % 3)] + 3);
			}
		}
	}
	ctx.putImageData(img, 0, 0);
	ctx.font = '9px JetBrains Mono, monospace';
	const cols = ['#ff6b6b', '#6bff8a', '#6ba8ff'];
	['R', 'G', 'B'].forEach((lbl, i) => {
		ctx.fillStyle = cols[i];
		ctx.fillText(lbl, left + i * (colW + 2) + 4, 11);
	});
}

function renderVectorscope(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, w: number, h: number) {
	ctx.fillStyle = '#0c0d10';
	ctx.fillRect(0, 0, w, h);
	const cx = w / 2, cy = h / 2;
	const rad = Math.min(w, h) * 0.44;

	// Graticule rings, crosshairs, skin-tone I-line (123 deg), and 75% color targets
	ctx.strokeStyle = 'rgba(255,255,255,0.14)';
	ctx.lineWidth = 1;
	for (const r of [rad, rad * 0.75, rad * 0.5]) {
		ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
	}
	ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
	// Skin-tone I-line (approx 123 deg in Cb/Cr plane: (-0.54, +0.84) in screen coords with Y up)
	ctx.strokeStyle = 'rgba(255, 200, 140, 0.45)';
	ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - rad * 0.54, cy - rad * 0.84); ctx.stroke();

	const targets: [string, number, number, string][] = [
		['R', -0.169, 0.5, '#ff5252'], ['Mg', 0.331, 0.419, '#e040fb'], ['B', 0.5, -0.081, '#448aff'],
		['Cy', 0.169, -0.5, '#18ffff'], ['G', -0.331, -0.419, '#69f0ae'], ['Yl', -0.5, 0.081, '#ffd740'],
	];
	ctx.font = '9px JetBrains Mono, monospace';
	for (const [name, cb, cr, col] of targets) {
		const tx = cx + cb * rad * 1.5;
		const ty = cy - cr * rad * 1.5;
		ctx.strokeStyle = col;
		ctx.strokeRect(tx - 4, ty - 4, 8, 8);
		ctx.fillStyle = col;
		ctx.fillText(name, tx + 6, ty + 3);
	}

	const img = ctx.getImageData(0, 0, w, h);
	const out = img.data;
	for (let i = 0; i < data.length; i += 4) {
		const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
		const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
		const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
		const sx = Math.round(cx + cb * rad * 1.9);
		const sy = Math.round(cy - cr * rad * 1.9);
		if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
			const op = (sy * w + sx) * 4;
			out[op] = Math.min(255, out[op] + Math.round(14 + r * 26));
			out[op + 1] = Math.min(255, out[op + 1] + Math.round(14 + g * 26));
			out[op + 2] = Math.min(255, out[op + 2] + Math.round(14 + b * 26));
		}
	}
	ctx.putImageData(img, 0, 0);
}

function renderHistogram(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, w: number, h: number) {
	ctx.fillStyle = '#0c0d10';
	ctx.fillRect(0, 0, w, h);
	const binsR = new Uint32Array(128);
	const binsG = new Uint32Array(128);
	const binsB = new Uint32Array(128);
	const binsY = new Uint32Array(128);
	for (let i = 0; i < data.length; i += 4) {
		const r = data[i], g = data[i + 1], b = data[i + 2];
		const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
		binsR[r >> 1]++; binsG[g >> 1]++; binsB[b >> 1]++; binsY[y >> 1]++;
	}
	let peak = 1;
	for (let i = 1; i < 127; i++) peak = Math.max(peak, binsR[i], binsG[i], binsB[i], binsY[i]);
	const plotH = h - 10;
	const drawChan = (bins: Uint32Array, stroke: string, fill: string) => {
		ctx.beginPath();
		ctx.moveTo(0, h - 2);
		for (let i = 0; i < 128; i++) {
			const x = (i / 127) * w;
			const y = h - 2 - Math.min(1, bins[i] / peak) * plotH;
			ctx.lineTo(x, y);
		}
		ctx.lineTo(w, h - 2);
		ctx.closePath();
		ctx.fillStyle = fill;
		ctx.fill();
		ctx.strokeStyle = stroke;
		ctx.lineWidth = 1;
		ctx.stroke();
	};
	drawChan(binsR, 'rgba(255,90,90,0.85)', 'rgba(255,60,60,0.18)');
	drawChan(binsG, 'rgba(90,255,120,0.85)', 'rgba(60,255,90,0.18)');
	drawChan(binsB, 'rgba(90,150,255,0.85)', 'rgba(60,120,255,0.18)');
	drawChan(binsY, 'rgba(235,235,235,0.9)', 'rgba(255,255,255,0.1)');
}

/** Find topmost visible media clip + any adjustment layer effects above it at sequence time t. */
function activeVisualAt(seq: Sequence, items: Map<string, Item>, t: number): { clip: Clip; item: Item; lt: number; effects: Effect[] } | null {
	const adjEffects: Effect[] = [];
	for (let ti = seq.videoTracks.length - 1; ti >= 0; ti--) {
		const tr = seq.videoTracks[ti];
		if (tr.hidden) continue;
		for (const c of tr.clips) {
			if (!c.enabled || t < c.start || t >= c.start + c.duration) continue;
			const it = c.itemId ? items.get(c.itemId) : undefined;
			if (it?.kind === 'adjustment') {
				for (const e of c.effects) if (e.enabled) adjEffects.push(e);
				continue;
			}
			if (it && (it.kind === 'video' || it.kind === 'image' || it.kind === 'color' || it.kind === 'black')) {
				return { clip: c, item: it, lt: t - c.start, effects: [...c.effects, ...adjEffects] };
			}
		}
	}
	return null;
}

/** Resolves true once the video shows a decoded frame at its current time (false if it never gets there). */
const frameReady = (v: HTMLVideoElement, ms: number) => new Promise<boolean>((res) => {
	const events = ['loadeddata', 'seeked', 'canplay'] as const, ok = () => v.readyState >= 2 && !v.seeking;
	if (ok()) { res(true); return; }
	const check = () => { if (ok()) finish(true); };
	const timer = setTimeout(() => finish(ok()), ms);
	const finish = (done: boolean) => { clearTimeout(timer); for (const e of events) v.removeEventListener(e, check); res(done); };
	for (const e of events) v.addEventListener(e, check);
});

export const ScopesPanel: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const time = useEd((s) => s.time);
	const assetBase = useEd((s) => s.assetBase);
	const [enabled, setEnabled] = useState<Record<ScopeKind, boolean>>({ waveform: true, parade: true, vectorscope: true, histogram: false });
	const [waveRgb, setWaveRgb] = useState(true);
	const [stats, setStats] = useState<{ minIre: number; avgIre: number; maxIre: number }>({ minIre: 0, avgIre: 0, maxIre: 0 });

	const refs = {
		waveform: useRef<HTMLCanvasElement>(null),
		parade: useRef<HTMLCanvasElement>(null),
		vectorscope: useRef<HTMLCanvasElement>(null),
		histogram: useRef<HTMLCanvasElement>(null),
	};
	const offCanvas = useRef<HTMLCanvasElement | null>(null);
	const mediaCache = useRef<{ url: string; kind: 'video' | 'image'; el: HTMLVideoElement | HTMLImageElement } | null>(null);

	const itemsMap = useMemo(() => new Map((project?.items ?? []).map((i) => [i.id, i])), [project]);
	const active = useMemo(() => (seq ? activeVisualAt(seq, itemsMap, time) : null), [seq, itemsMap, time]);

	// Serialize color effect params so slider/curve previews re-trigger scope redraw immediately.
	const fxSig = useMemo(() => (active ? JSON.stringify(active.effects.map((e) => [e.id, e.type, e.enabled, e.params])) : ''), [active]);

	useEffect(() => {
		if (!seq) return;
		let alive = true;
		if (!offCanvas.current) {
			offCanvas.current = document.createElement('canvas');
			offCanvas.current.width = SW;
			offCanvas.current.height = SH;
		}
		const octx = offCanvas.current.getContext('2d', { willReadFrequently: true });
		if (!octx) return;

		const paintScopes = (rgba: Uint8ClampedArray) => {
			if (!alive) return;
			let minY = 255, maxY = 0, sumY = 0;
			const count = SW * SH;
			for (let i = 0; i < rgba.length; i += 4) {
				const y = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
				sumY += y;
			}
			setStats({ minIre: Math.round((minY / 255) * 100), avgIre: Math.round((sumY / count / 255) * 100), maxIre: Math.round((maxY / 255) * 100) });

			const drawOne = (kind: ScopeKind, fn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
				if (!enabled[kind]) return;
				const cv = refs[kind].current;
				if (!cv) return;
				const w = Math.max(160, Math.floor(cv.clientWidth || 260));
				const h = Math.max(110, Math.floor(cv.clientHeight || 150));
				if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
				const g = cv.getContext('2d');
				if (g) fn(g, w, h);
			};
			drawOne('waveform', (g, w, h) => renderWaveform(g, rgba, w, h, waveRgb));
			drawOne('parade', (g, w, h) => renderParade(g, rgba, w, h));
			drawOne('vectorscope', (g, w, h) => renderVectorscope(g, rgba, w, h));
			drawOne('histogram', (g, w, h) => renderHistogram(g, rgba, w, h));
		};

		const analyzeFromSource = async () => {
			octx.fillStyle = '#000000';
			octx.fillRect(0, 0, SW, SH);
			if (active) {
				const { clip, item, lt, effects } = active;
				if (item.kind === 'color') {
					octx.fillStyle = item.color ?? '#000000';
					octx.fillRect(0, 0, SW, SH);
				} else if (item.kind === 'black') {
					octx.fillStyle = '#000000';
					octx.fillRect(0, 0, SW, SH);
				} else if (item.path) {
					const url = assetBase + item.path.split('/').map(encodeURIComponent).join('/');
					// First prefer the live Program Monitor <video> element if it matches our clip & is already decoded. Only one loaded with
					// CORS: drawing any other taints this canvas for good and every scope stays black from then on.
					const liveVid = item.kind === 'video' ? Array.from(document.querySelectorAll<HTMLVideoElement>('.monitor video')).find((v) => v.crossOrigin !== null && v.readyState >= 2 && decodeURIComponent(v.currentSrc || v.src).includes(item.path!)) : null;
					if (liveVid) {
						try { octx.drawImage(liveVid, 0, 0, SW, SH); } catch { /* fall through */ }
					} else if (item.kind === 'image') {
						let cached = mediaCache.current;
						if (!cached || cached.url !== url || cached.kind !== 'image') {
							const img = new Image();
							img.crossOrigin = 'anonymous';
							img.src = url;
							await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); });
							cached = { url, kind: 'image', el: img };
							mediaCache.current = cached;
						}
						try { octx.drawImage(cached.el as HTMLImageElement, 0, 0, SW, SH); } catch { /* ignore */ }
					} else if (item.kind === 'video') {
						let cached = mediaCache.current;
						if (!cached || cached.url !== url || cached.kind !== 'video') {
							const v = document.createElement('video');
							v.muted = true; v.playsInline = true; v.crossOrigin = 'anonymous'; v.preload = 'auto'; v.src = url;
							await frameReady(v, 4000);
							if (!alive) return;
							cached = { url, kind: 'video', el: v };
							mediaCache.current = cached;
						}
						const v = cached.el as HTMLVideoElement;
						const effLt = clip.reverse ? Math.max(0, clip.duration - lt) : lt;
						const target = Math.max(0, Math.min(Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.01) : 1e6, clip.srcIn + effLt * clip.speed));
						if (Math.abs(v.currentTime - target) > 0.025) {
							v.currentTime = target;
							await frameReady(v, 4000);
						}
						// No frame yet: keep the last good scopes instead of painting black.
						if (!alive || v.readyState < 2) return;
						try { octx.drawImage(v, 0, 0, SW, SH); } catch { /* ignore */ }
					}
				}
				const imgData = octx.getImageData(0, 0, SW, SH);
				applyColorEffectsToPixels(imgData.data, effects, lt, seq.width, seq.height);
				paintScopes(imgData.data);
				return;
			}
			paintScopes(octx.getImageData(0, 0, SW, SH).data);
		};

		const timer = setTimeout(() => { void analyzeFromSource(); }, 16);
		return () => { alive = false; clearTimeout(timer); };
	}, [seq, active, fxSig, assetBase, enabled, waveRgb]);

	if (!seq) return <div className="panel-empty">No active sequence</div>;
	const toggle = (k: ScopeKind) => setEnabled((s) => ({ ...s, [k]: !s[k] }));
	const activeList = (['waveform', 'parade', 'vectorscope', 'histogram'] as ScopeKind[]).filter((k) => enabled[k]);
	return (
		<div className="scopes-panel" onPointerDown={() => useEd.setState({ focus: 'scopes' })}>
			<div className="sc-top">
				<button className={`sc-chip${enabled.waveform ? ' on' : ''}`} onClick={() => toggle('waveform')}>Waveform</button>
				<button className={`sc-chip${enabled.parade ? ' on' : ''}`} onClick={() => toggle('parade')}>RGB Parade</button>
				<button className={`sc-chip${enabled.vectorscope ? ' on' : ''}`} onClick={() => toggle('vectorscope')}>Vectorscope</button>
				<button className={`sc-chip${enabled.histogram ? ' on' : ''}`} onClick={() => toggle('histogram')}>Histogram</button>
				<span className="grow" />
				{enabled.waveform ? <button className={`sc-chip${waveRgb ? ' on' : ''}`} title="Toggle Waveform RGB / Luma" onClick={() => setWaveRgb((v) => !v)}>{waveRgb ? 'RGB' : 'Luma'}</button> : null}
			</div>
			<div className={`sc-grid n-${Math.max(1, activeList.length)}`}>
				{activeList.map((k) => (
					<div key={k} className="sc-card">
						<div className="sc-label">{k === 'waveform' ? `Waveform (${waveRgb ? 'RGB' : 'Luma'})` : k === 'parade' ? 'RGB Parade' : k === 'vectorscope' ? 'Vectorscope YUV' : 'Histogram'}</div>
						<canvas ref={refs[k]} className="sc-canvas" />
					</div>
				))}
				{activeList.length === 0 ? <div className="panel-empty">Enable one or more scopes above.</div> : null}
			</div>
			<div className="sc-foot">
				<span>Min <b>{stats.minIre}</b> IRE</span>
				<span>Avg <b>{stats.avgIre}</b> IRE</span>
				<span className={stats.maxIre >= 99 ? 'warn' : ''}>Peak <b>{stats.maxIre}</b> IRE</span>
				<span className="grow" />
				<span className="dim">{active?.clip.name ?? 'Black'}</span>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Color Mode Clip Grid
let copiedGrade: Effect['params'] | null = null;

export const ColorClipGrid: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const selection = useEd((s) => s.selection);
	const dir = useEd((s) => s.dir);
	const assetBase = useEd((s) => s.assetBase);
	const [filter, setFilter] = useState<'all' | 'graded' | 'ungraded'>('all');
	const [q, setQ] = useState('');
	const [, bump] = useState(0);

	const clips = useMemo(() => {
		if (!seq) return [];
		const list: { track: Track; clip: Clip; lumetri?: Effect }[] = [];
		for (const tr of seq.videoTracks) {
			for (const c of tr.clips) {
				const it = itemById(project, c.itemId);
				if (it?.kind === 'adjustment') continue;
				const lumetri = c.effects.find((e) => e.type === 'lumetri');
				list.push({ track: tr, clip: c, lumetri });
			}
		}
		return list.sort((a, b) => a.clip.start - b.clip.start);
	}, [seq, project]);

	if (!seq || !project) return <div className="panel-empty">No sequence</div>;
	const ql = q.trim().toLowerCase();
	const shown = clips.filter(({ clip, lumetri }) => {
		if (filter === 'graded' && !lumetri) return false;
		if (filter === 'ungraded' && lumetri) return false;
		if (ql && !(clip.name || clip.id).toLowerCase().includes(ql)) return false;
		return true;
	});

	const selClip = selection.map((id) => findClip(seq, id)).find((f) => f && f.track.kind === 'video')?.clip ?? null;
	const selLum = selClip?.effects.find((e) => e.type === 'lumetri');

	const addLumetri = (clipId: string) => void useEd.getState().run([{ op: 'add_effect', ids: [clipId], type: 'lumetri' }], 'Add Lumetri Color');
	const copyGrade = () => {
		if (!selLum) { useEd.setState({ status: 'Selected clip has no Lumetri Color effect' }); return; }
		copiedGrade = structuredClone(selLum.params);
		bump((n) => n + 1);
		useEd.setState({ status: `Copied Lumetri grade from ${selClip?.name ?? selClip?.id}` });
	};
	const pasteGrade = () => {
		if (!copiedGrade || !selection.length) return;
		const ops: SeqOp[] = [];
		for (const id of selection) {
			const f = findClip(seq, id);
			if (!f || f.track.kind !== 'video') continue;
			const existing = f.clip.effects.find((e) => e.type === 'lumetri');
			if (existing) {
				ops.push({ op: 'set_effect', id, effect: existing.id, reset: true, enabled: true });
				for (const [param, raw] of Object.entries(copiedGrade)) {
					ops.push({ op: 'set_param', id, effect: existing.id, param, value: structuredClone(raw) as never });
				}
			} else {
				ops.push({ op: 'add_effect', ids: [id], type: 'lumetri', params: structuredClone(copiedGrade) });
			}
		}
		if (ops.length) void useEd.getState().run(ops, 'Paste Lumetri Grade');
	};

	return (
		<div className="color-grid-panel" onPointerDown={() => useEd.setState({ focus: 'colorGrid' })}>
			<div className="cg-top">
				<div className="cg-filters">
					{(['all', 'graded', 'ungraded'] as const).map((f) => (
						<button key={f} className={`sc-chip${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>{f === 'all' ? `All (${clips.length})` : f === 'graded' ? 'Graded' : 'Ungraded'}</button>
					))}
				</div>
				<input className="cg-search" placeholder="Filter clips…" value={q} onChange={(e) => setQ(e.target.value)} />
				<span className="grow" />
				<button className="btn" disabled={!selClip || !!selLum} onClick={() => selClip && addLumetri(selClip.id)}>+ Lumetri</button>
				<button className="btn" disabled={!selLum} onClick={copyGrade}>Copy Grade</button>
				<button className="btn primary" disabled={!copiedGrade || !selection.length} onClick={pasteGrade}>Paste Grade</button>
			</div>
			<div className="cg-cards">
				{shown.map(({ track, clip, lumetri }) => (
					<ColorClipCard key={clip.id} clip={clip} track={track} lumetri={lumetri} item={itemById(project, clip.itemId)} seq={seq} dir={dir} assetBase={assetBase} selected={selection.includes(clip.id)} />
				))}
				{shown.length === 0 ? <div className="panel-empty">No clips match this filter.</div> : null}
			</div>
		</div>
	);
};

const ColorClipCard: React.FC<{ clip: Clip; track: Track; lumetri?: Effect; item?: Item; seq: Sequence; dir: string | null; assetBase: string; selected: boolean }> = ({ clip, track, lumetri, item, seq, dir, assetBase, selected }) => {
	const strip = useStrip(dir, item?.kind === 'video' ? item.path : undefined);
	const thumbStyle: React.CSSProperties = {};
	if (item?.kind === 'image' && item.path) {
		thumbStyle.backgroundImage = `url("${assetBase}${item.path.split('/').map(encodeURIComponent).join('/')}")`;
	} else if (strip?.url && item?.duration) {
		const frac = clamp((clip.srcIn + (clip.duration * clip.speed) / 2) / item.duration, 0, 0.99);
		const k = Math.min(strip.n - 1, Math.floor(frac * strip.n));
		thumbStyle.backgroundImage = `url("${assetBase}${strip.url.split('/').map(encodeURIComponent).join('/')}")`;
		thumbStyle.backgroundSize = `${strip.n * 100}% 100%`;
		thumbStyle.backgroundPosition = `${(k / Math.max(1, strip.n - 1)) * 100}% 0`;
	} else if (item?.kind === 'color') {
		thumbStyle.background = item.color;
	}
	const look = lumetri ? String(lumetri.params.look ?? 'None') : null;
	const onClick = (e: React.MouseEvent) => {
		useEd.getState().select([clip.id], e.shiftKey || e.ctrlKey, true);
		useEd.getState().seek(clip.start + Math.min(clip.duration / 2, 0.5));
	};
	return (
		<div className={`cg-card${selected ? ' sel' : ''}`} onClick={onClick} title={`${clip.name || item?.name} (${track.name} · ${tc(clip.start, seq.fps)})`}>
			<div className="cg-thumb" style={thumbStyle}>
				<span className="cg-track">{track.name}</span>
				<span className="cg-tc">{tc(clip.start, seq.fps)}</span>
				{lumetri ? (
					<button className={`cg-fx${lumetri.enabled ? ' on' : ''}`} title="Toggle Lumetri Color" onClick={(e) => { e.stopPropagation(); void useEd.getState().run([{ op: 'set_effect', id: clip.id, effect: lumetri.id, enabled: !lumetri.enabled }], 'Toggle Lumetri'); }}>
						{look && look !== 'None' ? look : 'Lumetri'}
					</button>
				) : null}
			</div>
			<div className="cg-name"><Icon name={item?.kind === 'image' ? 'image' : 'video'} size={11} /> {clip.name || item?.name || clip.id}</div>
		</div>
	);
};
