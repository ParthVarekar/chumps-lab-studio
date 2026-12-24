/**
 * Listens to recordings with arithmetic instead of AI: where the beats of a song are, how two recordings of the same moment lie to each
 * other, and what a voice needs to sound clean. Everything here takes numbers and gives numbers; `pcm` gets them out of a file.
 */
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { run } from './run';

/** A stretch of a file as one channel of samples. */
export async function pcm(file: string, rate: number, from = 0, seconds?: number): Promise<Float32Array> {
	const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', ...(from > 0 ? ['-ss', from.toFixed(4)] : []), ...(seconds ? ['-t', seconds.toFixed(4)] : []), '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 2e9 });
	if (r.status !== 0) throw new Error(`The sound of ${file.split(/[\\/]/).pop()} cannot be read.`);
	return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength - (r.stdout.byteLength % 4)));
}

// ------------------------------------------------------------------ arithmetic
/** Fourier transform in place; the length is a power of two. */
export function fft(re: Float64Array, im: Float64Array, back = false) {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
	for (let len = 2; len <= n; len <<= 1) {
		const half = len >> 1, a = ((back ? 2 : -2) * Math.PI) / len, cos = new Float64Array(half), sin = new Float64Array(half);
		for (let k = 0; k < half; k++) { cos[k] = Math.cos(a * k); sin[k] = Math.sin(a * k); }
		for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) { const p = i + k, q = p + half, x = re[q] * cos[k] - im[q] * sin[k], y = re[q] * sin[k] + im[q] * cos[k]; re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y; }
	}
	if (back) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const power = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));
const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / (a.length || 1); };
const spread = (a: ArrayLike<number>) => { const m = mean(a); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2; return Math.sqrt(s / (a.length || 1)) || 1; };
const share = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
const dB = (p: number) => 10 * Math.log10(p + 1e-14);
/** Where between three neighbours the top of a hill is, -0.5 to 0.5. */
const top = (a: number, b: number, c: number) => { const d = a - 2 * b + c; return d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0; };

/** The strength of each frequency, stretch by stretch. */
function* spectra(x: Float32Array, size: number, hop: number): Generator<Float64Array> {
	const win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)), re = new Float64Array(size), im = new Float64Array(size), out = new Float64Array(size / 2);
	for (let at = 0; at + size <= x.length; at += hop) { for (let i = 0; i < size; i++) { re[i] = x[at + i] * win[i]; im[i] = 0; } fft(re, im); for (let k = 0; k < size / 2; k++) out[k] = (re[k] ** 2 + im[k] ** 2) / (size * size * 0.09375); yield out; }
}

// ------------------------------------------------------------------ the beats of a song
export interface Beats { bpm: number; /** Seconds, counted on from `begin`. */ beats: number[]; /** Index of the first "one" of a bar of four. */ first: number; /** 0 to 1: how clearly the song keeps time. */ sure: number }
export const BEAT_RATE = 22050;
/** Dynamic programming after Ellis (2007): beats that lie on strong onsets and at an even distance at the same time. */
export function beatsOf(x: Float32Array, begin = 0): Beats | null {
	const hop = 220, fps = BEAT_RATE / hop, size = 1024, bands = 26, edge = Array.from({ length: bands + 1 }, (_, i) => Math.max(1, Math.round(((40 * (9000 / 40) ** (i / bands)) * size) / BEAT_RATE)));
	// `on`: how much begins there. `low`: how hard the bass drum hits.
	const on: number[] = [], low: number[] = [], past: Float64Array[] = [];
	for (const p of spectra(x, size, hop)) {
		const e = new Float64Array(bands); for (let b = 0; b < bands; b++) { let s = 0; for (let k = edge[b]; k < Math.max(edge[b] + 1, edge[b + 1]); k++) s += p[k]; e[b] = Math.log(1 + 1e5 * s); }
		const old = past.length > 1 ? past[past.length - 2] : e; let f = 0, l = 0; for (let b = 0; b < bands; b++) f += Math.max(0, e[b] - old[b]); for (let k = 2; k < 6; k++) l += p[k];
		on.push(f); low.push(Math.sqrt(l)); past.push(e); if (past.length > 2) past.shift();
	}
	if (on.length < fps * 4) return null;
	const n = on.length, around = Math.round(fps * 0.5), sum = new Float64Array(n + 1); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + on[i];
	const o = Float64Array.from(on, (v, i) => { const a = Math.max(0, i - around), b = Math.min(n, i + around + 1); return Math.max(0, v - (sum[b] - sum[a]) / (b - a)); }), sd = spread(o); for (let i = 0; i < n; i++) o[i] /= sd;
	// How well the song fits itself when it is moved by one beat, two beats, and so on.
	const N = power(n * 2), re = new Float64Array(N), im = new Float64Array(N), m = mean(o); for (let i = 0; i < n; i++) re[i] = o[i] - m; fft(re, im); for (let i = 0; i < N; i++) { re[i] = re[i] ** 2 + im[i] ** 2; im[i] = 0; } fft(re, im, true);
	const self = (lag: number) => { const k = Math.floor(lag), f = lag - k; return k + 1 >= n ? 0 : (re[k] * (1 - f)) / (n - k) + (re[k + 1] * f) / (n - k - 1); }, own = self(0) || 1;
	let P = 0, best = -Infinity, sure = 0;
	for (let bpm = 60; bpm <= 200; bpm += 0.25) { const lag = (fps * 60) / bpm; let s = 0, w = 0; for (let k = 1; k <= 8; k++) if (lag * k < n * 0.8) { s += self(lag * k) / k ** 0.5; w += 1 / k ** 0.5; } s /= w || 1; const v = s * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.85) ** 2); if (v > best) { best = v; P = lag; sure = s / own; } }
	if (!P || sure < 0.04) return null;
	const score = new Float64Array(n), from = new Int32Array(n).fill(-1), a = Math.round(P * 0.5), z = Math.round(P * 2);
	for (let t = 0; t < n; t++) { let v = 0, k = -1; for (let d = a; d <= z && d <= t; d++) { const c = score[t - d] - 100 * Math.log(d / P) ** 2; if (c > v) { v = c; k = t - d; } } score[t] = o[t] + v; from[t] = k; }
	let t = n - 1; for (let i = Math.max(0, n - Math.round(P * 1.5)); i < n; i++) if (score[i] > score[t]) t = i;
	const hits: number[] = []; for (; t >= 0; t = from[t]) hits.push(t); hits.reverse();
	// Before the song begins and after it ends there is nothing to tap to.
	const near = (i: number) => { let v = 0; for (let d = -3; d <= 3; d++) v = Math.max(v, o[i + d] ?? 0); return v; }, usual = share(hits.map(near).sort((p, q) => p - q), 0.5) * 0.3; while (hits.length && near(hits[0]) < usual) hits.shift(); while (hits.length && near(hits[hits.length - 1]) < usual) hits.pop();
	if (hits.length < 4) return null;
	// A sound begins a little after the middle of the first window that hears it (measured with songs whose beats are known).
	const beats = hits.map((i) => { let k = i; for (let d = -2; d <= 2; d++) if ((o[i + d] ?? 0) > o[k]) k = i + d; return ((k + top(o[k - 1] ?? 0, o[k], o[k + 1] ?? 0)) * hop + size * 0.552) / BEAT_RATE; });
	const strong = [0, 1, 2, 3].map((f) => { const v = hits.filter((_, i) => i % 4 === f); return v.reduce((s, i) => s + Math.max(low[i] ?? 0, low[i + 2] ?? 0, low[i + 4] ?? 0), 0) / v.length; }), first = strong.indexOf(Math.max(...strong));
	const steps = beats.slice(1).map((v, i) => v - beats[i]).sort((p, q) => p - q);
	return { bpm: Math.round((60 / mean(steps.slice(Math.floor(steps.length * 0.2), Math.ceil(steps.length * 0.8)))) * 10) / 10, beats: beats.map((v) => Math.max(0, Math.round((v + begin) * 1000) / 1000)), first, sure: Math.min(1, sure) };
}

// ------------------------------------------------------------------ two recordings of the same moment
export const MATCH_RATE = 8000;
export interface Match { /** Second t of the second recording is second t + offset of the first. */ offset: number; /** Above 1: they are the same moment. */ sure: number }
/** First roughly, by when it gets louder (a cheap microphone across the room agrees with a good one about that), then exactly, by the wave itself. */
export function matchSounds(a: Float32Array, b: Float32Array): Match | null {
	const hop = 80, rise = (x: Float32Array) => {
		const n = Math.max(0, Math.floor(x.length / hop) - 1), e = new Float64Array(n); let deep = 0; for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < hop; k++) { const v = x[i * hop + k]; deep += 0.12 * (v - deep); s += (v - deep) ** 2; } e[i] = s; }
		// Against its own noise: what a fan does between the words is not the talk.
		const floor = share([...e].sort((p, q) => p - q), 0.2) * 2 + 1e-7; for (let i = 0; i < n; i++) e[i] = Math.log(e[i] + floor);
		const r = new Float64Array(n); for (let i = 2; i < n; i++) r[i] = Math.max(0, e[i] - 0.5 * (e[i - 1] + e[i - 2])); const m = mean(r), sd = spread(r); for (let i = 0; i < n; i++) r[i] = Math.min(5, (r[i] - m) / sd); return r;
	};
	const A = rise(a), B = rise(b); if (A.length < 100 || B.length < 100) return null;
	const cross = (p: ArrayLike<number>, q: ArrayLike<number>, whiten: boolean) => {
		const N = power(p.length + q.length), ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N); ar.set(p as Float64Array); br.set(q as Float64Array); fft(ar, ai); fft(br, bi);
		for (let i = 0; i < N; i++) { const x = ar[i] * br[i] + ai[i] * bi[i], y = ai[i] * br[i] - ar[i] * bi[i], w = whiten ? 1 / (Math.hypot(x, y) + 1e-9) : 1; ar[i] = x * w; ai[i] = y * w; } fft(ar, ai, true); return ar;
	};
	const c = cross(A, B, false), N = c.length, at = (lag: number) => c[(lag + N) % N], least = Math.min(300, Math.min(A.length, B.length) / 3), fit = (lag: number) => { const over = Math.min(A.length, lag + B.length) - Math.max(0, lag); return over < least ? -Infinity : at(lag) / Math.sqrt(over); };
	let lag = 0, best = -Infinity; for (let k = -B.length + 1; k < A.length; k++) { const v = fit(k); if (v > best) { best = v; lag = k; } }
	let other = 0; for (let k = -B.length + 1; k < A.length; k++) if (Math.abs(k - lag) > 40) other = Math.max(other, fit(k));
	const sure = Math.min(best / 10.5, (best / (other || 1)) / 1.9); let offset = ((lag + top(at(lag - 1), at(lag), at(lag + 1))) * hop) / MATCH_RATE;
	if (sure < 1) return { offset, sure };
	// Exactly: the loudest twenty seconds that both have.
	const start = Math.max(0, Math.round(offset * MATCH_RATE)), end = Math.min(a.length, Math.round(offset * MATCH_RATE) + b.length), len = Math.min(20 * MATCH_RATE, end - start); let from = start, loud = -1;
	for (let s = start; s + len <= end; s += MATCH_RATE) { let v = 0; for (let k = s; k < s + len; k += 7) v += a[k] ** 2; if (v > loud) { loud = v; from = s; } }
	const base = from - Math.round(offset * MATCH_RATE), pa = a.subarray(from, from + len), pb = b.subarray(Math.max(0, base), Math.max(0, base) + len), w = cross(pa, pb, true), M = w.length, reach = Math.round(0.03 * MATCH_RATE), v = (k: number) => w[(k + M) % M];
	let k = 0; for (let d = -reach; d <= reach; d++) if (v(d) > v(k)) k = d;
	let noise = 0; for (let d = reach + 1; d < reach * 12; d++) noise = Math.max(noise, Math.abs(v(d)));
	if (v(k) > noise * 1.4) offset = (from - Math.max(0, base) + k + top(v(k - 1), v(k), v(k + 1))) / MATCH_RATE;
	return { offset, sure };
}

// ------------------------------------------------------------------ what a voice needs
export const VOICE_RATE = 16000;
export interface VoiceNeeds { /** dB between the voice and the noise behind it. */ above: number; hum: 0 | 50 | 60; rumble: boolean; sharp: boolean; uneven: boolean; level: number }
export function voiceNeeds(x: Float32Array): VoiceNeeds | null {
	const size = 1024, hz = VOICE_RATE / size, frames: { all: number; low: number; mid: number; high: number }[] = [], part = (p: Float64Array, a: number, b: number) => { let s = 0; for (let k = Math.max(1, Math.round(a / hz)); k <= Math.min(size / 2 - 1, Math.round(b / hz)); k++) s += p[k]; return s; };
	for (const p of spectra(x, size, size / 2)) frames.push({ all: dB(part(p, 80, 8000)), low: dB(part(p, 15, 42)), mid: dB(part(p, 200, 4000)), high: dB(part(p, 5000, 8000)) });
	const heard = frames.filter((f) => f.all > -95).sort((a, b) => a.all - b.all); if (heard.length < 40) return null;
	const quiet = heard.slice(0, Math.max(6, Math.round(heard.length * 0.08))), voice = heard.slice(Math.round(heard.length * 0.6)), mid = (l: typeof heard, k: keyof (typeof heard)[0]) => share(l.map((f) => f[k]).sort((a, b) => a - b), 0.5), level = mid(voice, 'all');
	// Mains hum: lines at 50 or 60 Hz and twice and three times that, which stand out from what is beside them.
	const long = 8192, h = VOICE_RATE / long, quietest: { e: number; p: Float64Array }[] = [];
	for (const p of spectra(x, long, long / 2)) { let e = 0; for (let k = 20; k < p.length; k++) e += p[k]; if (e > 1e-12) { quietest.push({ e, p: p.slice(0, 200) }); quietest.sort((a, b) => a.e - b.e); if (quietest.length > 12) quietest.pop(); } }
	const line = Float64Array.from({ length: 200 }, (_, k) => mean(quietest.map((q) => q.p[k]))), stands = (f: number) => { const c = Math.round(f / h); let hit = 0; for (let d = -1; d <= 1; d++) hit = Math.max(hit, line[c + d]); const by = [...Array(9).keys()].flatMap((d) => [line[c - 4 - d] ?? 0, line[c + 4 + d] ?? 0]).sort((a, b) => a - b); return dB(hit) - dB(share(by, 0.5)); };
	const humAt = (f: number) => [1, 2, 3].filter((k) => stands(f * k) > 12).length, h50 = humAt(50), h60 = humAt(60), hum = Math.max(h50, h60) >= 2 ? (h50 >= h60 ? 50 : 60) : 0;
	const hiss = heard.filter((f) => f.high > f.mid && f.all > level - 25), words: number[] = []; for (let i = 0; i + 8 <= frames.length; i += 8) { const m = Math.max(...frames.slice(i, i + 8).map((f) => f.all)); if (m > level - 22) words.push(m); } words.sort((a, b) => a - b);
	return { above: Math.round(level - mid(quiet, 'all')), hum, rumble: mid(quiet, 'low') > level - 34 || mid(heard, 'low') > level - 24, sharp: hiss.length > heard.length * 0.015 && mid(hiss, 'high') > level - 7, uneven: words.length > 6 && share(words, 0.9) - share(words, 0.2) > 9, level: Math.round(level) };
}
