/**
 * Real-time Web Audio API preview engine for the Program Monitor.
 * Plays all active sequence audio tracks in sync with the Remotion Player, routing every clip through a live
 * Web Audio DSP graph matching the export's ffmpeg audio filters (EQ, highpass/lowpass, DeHummer, DeEsser,
 * DeNoise, Compressor, Hard Limiter, Vocal Enhancer, Studio Reverb, Delay, Pitch Shifter, Panner, Reverse,
 * Maintain Audio Pitch, volume keyframes, track volume, mute/solo, and crossfades).
 */
import { useEffect } from 'react';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { audioGainAt, dbToGain, transitionWindows } from '@cls/engine/src/seq/render';
import type { Clip, Effect, Item, Project, Track } from '@cls/engine/src/seq/schema';
import { useEd } from './store';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

let sharedCtx: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
	if (typeof window === 'undefined') return null;
	const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!Ctor) return null;
	if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctor();
	if (sharedCtx.state === 'suspended') void sharedCtx.resume().catch(() => undefined);
	return sharedCtx;
}

const irCache = new Map<string, AudioBuffer>();
function reverbImpulse(ctx: AudioContext, decayPct: number): AudioBuffer {
	const key = `${ctx.sampleRate}-${Math.round(decayPct / 5) * 5}`;
	const hit = irCache.get(key);
	if (hit) return hit;
	const secs = 0.25 + (clamp(decayPct, 1, 100) / 100) * 2.4;
	const len = Math.max(1024, Math.floor(ctx.sampleRate * secs));
	const buf = ctx.createBuffer(2, len, ctx.sampleRate);
	// Deterministic seeded noise so reverb tail is stable across plays.
	let seed = 1337;
	const nextRand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
	for (let ch = 0; ch < 2; ch++) {
		const d = buf.getChannelData(ch);
		for (let i = 0; i < len; i++) {
			const env = Math.pow(1 - i / len, 2.4);
			d[i] = nextRand() * env * 0.5;
		}
	}
	irCache.set(key, buf);
	return buf;
}

/**
 * Decoded sound, for what an <audio> element cannot do (backwards, another pitch). Ten minutes of it are 200 MB, so only
 * what was used last is kept, up to `KEEP` bytes.
 */
const KEEP = 320e6;
const decoded = new Map<string, { buf: Promise<AudioBuffer | null>; bytes: number }>();
function remember(key: string, buf: Promise<AudioBuffer | null>): Promise<AudioBuffer | null> {
	const entry = { buf, bytes: 0 };
	decoded.set(key, entry);
	void buf.then((b) => {
		if (!b) { decoded.delete(key); return; } // not now: the next one who asks tries again
		entry.bytes = b.length * b.numberOfChannels * 4;
		let all = [...decoded.values()].reduce((n, e) => n + e.bytes, 0);
		for (const [k, e] of decoded) { if (all <= KEEP) break; if (k !== key) { decoded.delete(k); all -= e.bytes; } }
	});
	return buf;
}
function loadAudioBuffer(ctx: AudioContext, url: string, reversed: boolean): Promise<AudioBuffer | null> {
	const key = reversed ? `${url}#reversed` : url, hit = decoded.get(key);
	if (hit) { decoded.delete(key); decoded.set(key, hit); return hit.buf; }
	if (reversed) return remember(key, loadAudioBuffer(ctx, url, false).then((b) => (b ? turnedAround(ctx, b) : null)));
	return remember(key, fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab) => (ab ? ctx.decodeAudioData(ab) : null)).catch(() => null));
}
function turnedAround(ctx: AudioContext, from: AudioBuffer): AudioBuffer {
	const to = ctx.createBuffer(from.numberOfChannels, from.length, from.sampleRate);
	for (let ch = 0; ch < from.numberOfChannels; ch++) to.getChannelData(ch).set(from.getChannelData(ch).slice().reverse());
	return to;
}

function paramVal<T>(e: Effect, key: string, lt: number): T {
	const def = EFFECT_BY_TYPE[e.type]?.params.find((p) => p.key === key);
	return valueAt(e.params[key], lt, def?.default as never) as T;
}

/** Connect a clip's enabled audio effects chain between `input` and `output` (returning all created nodes for cleanup). */
function buildFxChain(ctx: AudioContext, clip: Clip, lt: number, input: AudioNode, output: AudioNode): { nodes: AudioNode[]; types: string[] } {
	const nodes: AudioNode[] = [];
	const types: string[] = [];
	let cur: AudioNode = input;
	const link = (next: AudioNode) => { cur.connect(next); nodes.push(next); cur = next; };

	for (const e of clip.effects) {
		if (!e.enabled) continue;
		switch (e.type) {
			case 'parametric_eq': {
				const bands: [number, number, number][] = [
					[100, 0.8, Number(paramVal<number>(e, 'low', lt))],
					[1000, 1.0, Number(paramVal<number>(e, 'mid', lt))],
					[8000, 0.8, Number(paramVal<number>(e, 'high', lt))],
				];
				for (const [freq, q, gain] of bands) {
					if (Math.abs(gain) < 0.05) continue;
					const f = ctx.createBiquadFilter();
					f.type = 'peaking'; f.frequency.value = freq; f.Q.value = q; f.gain.value = clamp(gain, -24, 24);
					link(f);
				}
				types.push('parametric_eq');
				break;
			}
			case 'highpass': {
				const f = ctx.createBiquadFilter();
				f.type = 'highpass'; f.frequency.value = clamp(Number(paramVal<number>(e, 'cutoff', lt)), 20, 20000); f.Q.value = 0.707;
				link(f); types.push('highpass');
				break;
			}
			case 'lowpass': {
				const f = ctx.createBiquadFilter();
				f.type = 'lowpass'; f.frequency.value = clamp(Number(paramVal<number>(e, 'cutoff', lt)), 200, 20000); f.Q.value = 0.707;
				link(f); types.push('lowpass');
				break;
			}
			case 'dehum': {
				const base = String(paramVal<string>(e, 'frequency', lt)).startsWith('50') ? 50 : 60;
				for (const mult of [1, 2, 3]) {
					const f = ctx.createBiquadFilter();
					f.type = 'notch'; f.frequency.value = base * mult; f.Q.value = 30;
					link(f);
				}
				types.push('dehum');
				break;
			}
			case 'deesser': {
				const amt = clamp(Number(paramVal<number>(e, 'amount', lt)), 0, 100) / 100;
				const f = ctx.createBiquadFilter();
				f.type = 'peaking'; f.frequency.value = 6500; f.Q.value = 2.2; f.gain.value = -10 * amt;
				link(f); types.push('deesser');
				break;
			}
			case 'denoise': {
				const amt = clamp(Number(paramVal<number>(e, 'amount', lt)), 0, 100) / 100;
				const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70 + amt * 40;
				const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 16000 - amt * 7000;
				const sh = ctx.createBiquadFilter(); sh.type = 'highshelf'; sh.frequency.value = 5000; sh.gain.value = -5 * amt;
				link(hp); link(lp); link(sh); types.push('denoise');
				break;
			}
			case 'compressor': {
				const comp = ctx.createDynamicsCompressor();
				comp.threshold.value = clamp(Number(paramVal<number>(e, 'threshold', lt)), -100, 0);
				comp.ratio.value = clamp(Number(paramVal<number>(e, 'ratio', lt)), 1, 20);
				comp.attack.value = clamp(Number(paramVal<number>(e, 'attack', lt)) / 1000, 0, 1);
				comp.release.value = clamp(Number(paramVal<number>(e, 'release', lt)) / 1000, 0.001, 1);
				link(comp);
				const makeup = Number(paramVal<number>(e, 'makeup', lt));
				if (Math.abs(makeup) > 0.05) {
					const g = ctx.createGain(); g.gain.value = dbToGain(makeup); link(g);
				}
				types.push('compressor');
				break;
			}
			case 'hard_limiter': {
				const lim = ctx.createDynamicsCompressor();
				lim.threshold.value = clamp(Number(paramVal<number>(e, 'ceiling', lt)), -24, 0);
				lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.05;
				link(lim); types.push('hard_limiter');
				break;
			}
			case 'vocal_enhancer': {
				const mode = String(paramVal<string>(e, 'mode', lt));
				if (mode === 'Music') {
					const lo = ctx.createBiquadFilter(); lo.type = 'peaking'; lo.frequency.value = 60; lo.Q.value = 1; lo.gain.value = 2;
					const hi = ctx.createBiquadFilter(); hi.type = 'peaking'; hi.frequency.value = 10000; hi.Q.value = 1; hi.gain.value = 2;
					link(lo); link(hi);
				} else if (mode === 'High Tone') {
					const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
					const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3500; pk.Q.value = 1; pk.gain.value = 3;
					link(hp); link(pk);
				} else {
					const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
					const lo = ctx.createBiquadFilter(); lo.type = 'peaking'; lo.frequency.value = 200; lo.Q.value = 1; lo.gain.value = 2;
					const hi = ctx.createBiquadFilter(); hi.type = 'peaking'; hi.frequency.value = 3000; hi.Q.value = 1; hi.gain.value = 2;
					link(hp); link(lo); link(hi);
				}
				types.push('vocal_enhancer');
				break;
			}
			case 'reverb': {
				const mix = clamp(Number(paramVal<number>(e, 'mix', lt)), 0, 100) / 100;
				const decay = Number(paramVal<number>(e, 'decay', lt));
				const sum = ctx.createGain();
				const dry = ctx.createGain(); dry.gain.value = 1 - mix * 0.4;
				const wet = ctx.createGain(); wet.gain.value = mix;
				const conv = ctx.createConvolver(); conv.buffer = reverbImpulse(ctx, decay);
				cur.connect(dry); dry.connect(sum);
				cur.connect(conv); conv.connect(wet); wet.connect(sum);
				nodes.push(dry, wet, conv, sum);
				cur = sum;
				types.push('reverb');
				break;
			}
			case 'delay': {
				const timeSec = clamp(Number(paramVal<number>(e, 'time', lt)) / 1000, 0.001, 2);
				const fb = clamp(Number(paramVal<number>(e, 'feedback', lt)) / 100, 0, 0.9);
				const mix = clamp(Number(paramVal<number>(e, 'mix', lt)) / 100, 0, 1);
				const sum = ctx.createGain();
				const dry = ctx.createGain(); dry.gain.value = 1;
				const wet = ctx.createGain(); wet.gain.value = mix;
				const del = ctx.createDelay(2.0); del.delayTime.value = timeSec;
				const fbGain = ctx.createGain(); fbGain.gain.value = fb;
				cur.connect(dry); dry.connect(sum);
				cur.connect(del); del.connect(fbGain); fbGain.connect(del);
				del.connect(wet); wet.connect(sum);
				nodes.push(dry, wet, del, fbGain, sum);
				cur = sum;
				types.push('delay');
				break;
			}
		}
	}

	// Fixed Panner balance (-100..100 -> StereoPannerNode -1..1)
	const pan = clip.effects.find((e) => e.type === 'panner');
	if (pan && pan.enabled) {
		const bal = clamp(Number(paramVal<number>(pan, 'balance', lt)) / 100, -1, 1);
		if (Math.abs(bal) > 0.005 && typeof ctx.createStereoPanner === 'function') {
			const sp = ctx.createStereoPanner();
			sp.pan.value = bal;
			link(sp);
			types.push('panner');
		}
	}

	cur.connect(output);
	return { nodes, types };
}

interface ActiveSlot {
	clipId: string;
	url: string;
	fxSig: string;
	mode: 'media' | 'buffer';
	el?: HTMLAudioElement;
	mediaSrc?: MediaElementAudioSourceNode;
	bufSrc?: AudioBufferSourceNode | null;
	/** buffer mode: the decoded (or reversed) buffer once loaded, and the node the source feeds */
	buf?: AudioBuffer | null;
	input?: AudioNode;
	gainNode: GainNode;
	fxNodes: AudioNode[];
	fxTypes: string[];
	loading?: boolean;
	/** performance.now() when this slot last (re)started playing: drift isn't judged while it warms up */
	startedAt?: number;
	/** true while playbackRate is nudged to ease back into sync */
	nudging?: boolean;
	/** last measured audio-minus-picture offset (s), for the debug readout */
	drift?: number;
}

/** What makes a clip need a new chain of effects. Asked for with every picture, so it is worked out once per clip. */
const signatures = new WeakMap<Clip, string>();
function fxSignature(clip: Clip): string {
	let sig = signatures.get(clip);
	if (sig === undefined) signatures.set(clip, (sig = JSON.stringify([!!clip.reverse, clip.maintainPitch !== false, clip.effects.filter((e) => e.type !== 'volume').map((e) => [e.id, e.type, e.enabled, e.params])])));
	return sig;
}

// Sync rules (the picture is the clock; audio follows it without audible jumps):
const WARMUP_MS = 300; // after (re)starting, an element needs a moment before its currentTime is trustworthy
const NUDGE_START = 0.08; // drift (s) at which playbackRate is nudged…
const NUDGE_STOP = 0.02; // …until it is back within this
const NUDGE = 0.04; // ±4 % speed: inaudible, closes 80 ms in 2 s
const HARD_SEEK = 0.3; // only a real jump (seek, stall) is corrected with a seek
const AHEAD = 1.5; // seconds: a clip that starts this soon is loaded and waits on its first word, so that no cut swallows it
const PARK_MS = 140; // while the playhead is dragged, sound files are only moved along once it rests

/** Plays the sound of the sequence. A slot is one clip that can be heard now or in a moment; it stays through play and pause. */
class LiveAudio {
	private slots = new Map<string, ActiveSlot>();
	private parking = 0;
	private items: { of: Project['items'] | null; map: Map<string, Item> } = { of: null, map: new Map() };

	constructor() {
		const slots = () => [...this.slots.values()];
		// What is playing right now, for tests and for looking at a problem in the console.
		Object.defineProperty(window, '__audioPreview', { configurable: true, get: () => ({
			activeClips: this.slots.size, playingClips: slots().filter((s) => (s.el ? !s.el.paused : !!s.bufSrc)).length,
			driftMs: slots().filter((s) => s.drift !== undefined && !!s.el && !s.el.paused).map((s) => Math.round(s.drift! * 1000)),
			activeEffects: [...new Set(slots().flatMap((s) => s.fxTypes))], contextState: sharedCtx?.state ?? 'uninitialized',
		}) });
	}

	private drop(id: string) {
		const slot = this.slots.get(id);
		if (!slot) return;
		this.slots.delete(id);
		try { slot.el?.pause(); if (slot.el) { slot.el.removeAttribute('src'); slot.el.load(); } } catch { /* already gone */ }
		try { slot.bufSrc?.stop(); } catch { /* not started */ }
		for (const n of [slot.mediaSrc, ...slot.fxNodes, slot.gainNode]) try { n?.disconnect(); } catch { /* not connected */ }
	}
	stop() { clearTimeout(this.parking); for (const id of [...this.slots.keys()]) this.drop(id); }

	/** Buffer mode (backwards, pitch): start the source at the playhead's place. */
	private startBuffer(ctx: AudioContext, slot: ActiveSlot, clip: Clip, effRate: number, semitones: number, time: number) {
		if (!slot.buf || !slot.input) return;
		try { slot.bufSrc?.stop(); } catch { /* not started */ }
		const src = ctx.createBufferSource(), lt = time - clip.start, d = slot.buf.duration;
		src.buffer = slot.buf;
		src.playbackRate.value = effRate;
		if (Math.abs(semitones) > 0.05) src.detune.value = semitones * 100;
		src.connect(slot.input);
		src.start(0, clip.reverse ? clamp(d - (clip.srcIn + (clip.duration - lt) * clip.speed), 0, Math.max(0, d - 0.02)) : clamp(clip.srcIn + lt * clip.speed, 0, Math.max(0, d - 0.02)));
		slot.bufSrc = src;
		slot.startedAt = performance.now();
	}

	/** Brings the sound in line with the editor. Called with every picture while it plays, and after every change. */
	sync(project: Project | null, assetBase: string, playing: boolean, time: number, rate: number, rested = false) {
		const seq = project ? project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0] : null;
		if (!project || !seq) { this.stop(); return; }
		const live = playing && rate > 0, ctx = getAudioContext();
		if (!ctx) return;
		// Dragging the playhead asks for sixty places a second. Files are moved, and the next clips loaded, once it rests.
		clearTimeout(this.parking);
		if (!live && !rested) this.parking = window.setTimeout(() => this.sync(project, assetBase, playing, time, rate, true), PARK_MS);
		if (this.items.of !== project.items) this.items = { of: project.items, map: new Map(project.items.map((i) => [i.id, i])) };
		const items = this.items.map, anySolo = seq.audioTracks.some((t) => t.solo), ahead = AHEAD * Math.max(1, Math.abs(rate));
		const wanted = new Map<string, { track: Track; clip: Clip; item: Item; url: string; lt: number; heard: boolean; w: ReturnType<typeof transitionWindows> }>();
		for (const track of seq.audioTracks) {
			if (track.muted || (anySolo && !track.solo)) continue;
			for (const c of track.clips) {
				const reach = Math.max(c.tIn?.duration ?? 0, c.tOut?.duration ?? 0, 1);
				if (!c.enabled || !c.itemId || time < c.start - reach - ahead || time > c.start + c.duration + reach) continue;
				const item = items.get(c.itemId);
				if (!item || !item.path || !(item.kind === 'audio' || (item.kind === 'video' && item.hasAudio))) continue;
				const w = transitionWindows(track, c), start = c.start - Math.min(w.pre, c.srcIn / c.speed), end = c.start + c.duration + w.post, heard = time >= start - 0.02;
				if (time >= end - 0.01 || (!heard && !(time >= start - ahead && (live || rested || this.slots.has(c.id))))) continue;
				wanted.set(c.id, { track, clip: c, item, url: assetBase + item.path.split('/').map(encodeURIComponent).join('/'), lt: (heard ? time : start) - c.start, heard, w });
			}
		}
		for (const [id, slot] of [...this.slots]) { const w = wanted.get(id); if (!w || slot.url !== w.url || slot.fxSig !== fxSignature(w.clip)) this.drop(id); }

		const now = performance.now();
		for (const [id, { track, clip, item, url, lt, heard, w }] of wanted) {
			const gain = heard ? clamp(audioGainAt(track, clip, w, lt), 0, 4) : 0, pitchFx = clip.effects.find((e) => e.type === 'pitch_shift' && e.enabled), semitones = pitchFx ? Number(paramVal<number>(pitchFx, 'semitones', Math.max(0, lt))) : 0;
			const needBuffer = !!clip.reverse || Math.abs(semitones) > 0.05, effRate = clamp(Math.abs(rate || 1) * clip.speed, 0.0625, 16), expectedSrc = clamp(clip.reverse ? clip.srcIn + (clip.duration - lt) * clip.speed : clip.srcIn + lt * clip.speed, 0, Math.max(0, (item.duration ?? 1e6) - 0.01)), go = live && heard;
			const slot = this.slots.get(id);
			if (!slot) {
				const gainNode = ctx.createGain();
				gainNode.gain.setValueAtTime(gain, ctx.currentTime);
				gainNode.connect(ctx.destination);
				const sig = fxSignature(clip);
				if (!needBuffer) {
					const el = document.createElement('audio');
					el.crossOrigin = 'anonymous';
					el.preload = 'auto';
					el.src = url;
					el.playbackRate = effRate;
					// Keeps the voice's pitch when the speed changes ("Maintain Audio Pitch").
					const own = el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }, keepPitch = clip.maintainPitch !== false;
					if ('preservesPitch' in own) own.preservesPitch = keepPitch;
					if ('webkitPreservesPitch' in own) own.webkitPreservesPitch = keepPitch;
					el.currentTime = expectedSrc;
					const mediaSrc = ctx.createMediaElementSource(el), { nodes, types } = buildFxChain(ctx, clip, Math.max(0, lt), mediaSrc, gainNode);
					this.slots.set(id, { clipId: id, url, fxSig: sig, mode: 'media', el, mediaSrc, gainNode, fxNodes: nodes, fxTypes: types, ...(go ? { startedAt: now } : {}) });
					if (go) void el.play().catch(() => undefined);
				} else {
					const input = ctx.createGain(), { nodes, types } = buildFxChain(ctx, clip, Math.max(0, lt), input, gainNode);
					if (Math.abs(semitones) > 0.05) types.push('pitch_shift');
					if (clip.reverse) types.push('reverse');
					const made: ActiveSlot = { clipId: id, url, fxSig: sig, mode: 'buffer', gainNode, input, fxNodes: [input, ...nodes], fxTypes: types, loading: true };
					this.slots.set(id, made);
					// Loaded: the next picture starts it, at the place the playhead has by then.
					void loadAudioBuffer(ctx, url, !!clip.reverse).then((buf) => { made.loading = false; made.buf = buf; });
				}
				continue;
			}
			slot.gainNode.gain.setTargetAtTime(gain, ctx.currentTime, 0.015);
			if (slot.mode === 'media' && slot.el) {
				const el = slot.el;
				if (!go) {
					// Resting: loaded and on its place, ready to start at once.
					if (!el.paused) el.pause();
					slot.startedAt = undefined;
					slot.nudging = false;
					if (Math.abs(el.playbackRate - effRate) > 0.001) el.playbackRate = effRate;
					if ((live || rested) && Math.abs(el.currentTime - expectedSrc) > 0.02) el.currentTime = expectedSrc;
				} else if (el.paused) {
					if (Math.abs(el.currentTime - expectedSrc) > 0.03) el.currentTime = expectedSrc;
					el.playbackRate = effRate;
					slot.startedAt = now;
					slot.nudging = false;
					void el.play().catch(() => undefined);
				} else if (now - (slot.startedAt ?? 0) > WARMUP_MS && el.readyState >= 2) {
					const drift = el.currentTime - expectedSrc; // > 0: audio ahead of the picture
					slot.drift = drift;
					if (Math.abs(drift) > HARD_SEEK) {
						el.currentTime = expectedSrc;
						el.playbackRate = effRate;
						slot.startedAt = now;
						slot.nudging = false;
					} else if (Math.abs(drift) > NUDGE_START || (slot.nudging && Math.abs(drift) > NUDGE_STOP)) {
						el.playbackRate = effRate * (drift > 0 ? 1 - NUDGE : 1 + NUDGE);
						slot.nudging = true;
					} else if (slot.nudging || Math.abs(el.playbackRate - effRate) > 0.001) {
						el.playbackRate = effRate;
						slot.nudging = false;
					}
				}
			} else if (slot.mode === 'buffer') {
				if (!go) { if (slot.bufSrc) { try { slot.bufSrc.stop(); } catch { /* over already */ } slot.bufSrc = null; } } else if (!slot.bufSrc && !slot.loading && slot.buf) this.startBuffer(ctx, slot, clip, effRate, semitones, time);
			}
		}
	}
}

/** Mounted by the Program Monitor: the sound of the sequence, in time with the picture. Nothing is drawn for it. */
export function useLiveAudioPreview(silent = false) {
	useEffect(() => {
		if (silent) return;
		const audio = new LiveAudio(), sync = (s: ReturnType<typeof useEd.getState>) => audio.sync(s.ghost ?? s.review?.shown.project ?? s.project, s.assetBase, s.playing, s.time, s.rate);
		sync(useEd.getState());
		const off = useEd.subscribe((s, p) => { if (s.time !== p.time || s.playing !== p.playing || s.rate !== p.rate || s.project !== p.project || s.ghost !== p.ghost || s.review !== p.review || s.assetBase !== p.assetBase) sync(s); });
		return () => { off(); audio.stop(); };
	}, [silent]);
}
