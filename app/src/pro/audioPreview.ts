/**
 * Real-time Web Audio API preview engine for the Program Monitor.
 * Plays all active sequence audio tracks in sync with the Remotion Player, routing every clip through a live
 * Web Audio DSP graph matching the export's ffmpeg audio filters (EQ, highpass/lowpass, DeHummer, DeEsser,
 * DeNoise, Compressor, Hard Limiter, Vocal Enhancer, Studio Reverb, Delay, Pitch Shifter, Panner, Reverse,
 * Maintain Audio Pitch, volume keyframes, track volume, mute/solo, and crossfades).
 */
import { useEffect, useRef } from 'react';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { audioGainAt, dbToGain, transitionWindows } from '@cls/engine/src/seq/render';
import type { Clip, Effect, Item, Project, Sequence, Track } from '@cls/engine/src/seq/schema';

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

const decodedCache = new Map<string, Promise<AudioBuffer | null>>();
const reversedCache = new Map<string, AudioBuffer>();

function loadAudioBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
	let p = decodedCache.get(url);
	if (!p) {
		p = fetch(url)
			.then((r) => (r.ok ? r.arrayBuffer() : null))
			.then((ab) => (ab ? ctx.decodeAudioData(ab) : null))
			.catch(() => null);
		decodedCache.set(url, p);
	}
	return p;
}

function getReversedBuffer(ctx: AudioContext, url: string, orig: AudioBuffer): AudioBuffer {
	const hit = reversedCache.get(url);
	if (hit) return hit;
	const rev = ctx.createBuffer(orig.numberOfChannels, orig.length, orig.sampleRate);
	for (let ch = 0; ch < orig.numberOfChannels; ch++) {
		const src = orig.getChannelData(ch);
		const dst = rev.getChannelData(ch);
		for (let i = 0, j = src.length - 1; i < src.length; i++, j--) dst[i] = src[j];
	}
	reversedCache.set(url, rev);
	return rev;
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
	gainNode: GainNode;
	fxNodes: AudioNode[];
	fxTypes: string[];
	loading?: boolean;
}

function fxSignature(clip: Clip): string {
	return JSON.stringify([
		!!clip.reverse,
		clip.maintainPitch !== false,
		clip.effects.filter((e) => e.type !== 'volume').map((e) => [e.id, e.type, e.enabled, e.params]),
	]);
}

/** Hook mounted by ProgramMonitor: drives real-time Web Audio playback with all audio effects applied. */
export function useLiveAudioPreview(project: Project | null, seq: Sequence | null, assetBase: string, playing: boolean, time: number, rate: number, muteAll = false) {
	const slotsRef = useRef<Map<string, ActiveSlot>>(new Map());
	const stateRef = useRef({ project, seq, assetBase, playing, time, rate, muteAll });
	stateRef.current = { project, seq, assetBase, playing, time, rate, muteAll };

	const teardownSlot = (slot: ActiveSlot) => {
		try { slot.el?.pause(); if (slot.el) slot.el.src = ''; } catch { /* ignore */ }
		try { slot.bufSrc?.stop(); } catch { /* ignore */ }
		try { slot.mediaSrc?.disconnect(); } catch { /* ignore */ }
		for (const n of slot.fxNodes) try { n.disconnect(); } catch { /* ignore */ }
		try { slot.gainNode.disconnect(); } catch { /* ignore */ }
	};

	const teardownAll = () => {
		for (const s of slotsRef.current.values()) teardownSlot(s);
		slotsRef.current.clear();
		updateDebug();
	};

	const updateDebug = () => {
		const activeEffects: string[] = [];
		for (const s of slotsRef.current.values()) activeEffects.push(...s.fxTypes);
		(window as unknown as { __audioPreview?: unknown }).__audioPreview = {
			activeClips: slotsRef.current.size,
			activeEffects: [...new Set(activeEffects)],
			contextState: sharedCtx?.state ?? 'uninitialized',
		};
	};

	// Sync active audio slots on every frame/state change while playing; pause cleanly when stopped.
	useEffect(() => {
		if (!playing || muteAll || !project || !seq || rate <= 0) {
			teardownAll();
			return;
		}
		const ctx = getAudioContext();
		if (!ctx) return;

		const items = new Map<string, Item>(project.items.map((i) => [i.id, i]));
		const anySolo = seq.audioTracks.some((t) => t.solo);
		const wanted = new Map<string, { track: Track; clip: Clip; item: Item; url: string; effPre: number; lt: number; w: ReturnType<typeof transitionWindows> }>();

		for (const track of seq.audioTracks) {
			if (track.muted || (anySolo && !track.solo)) continue;
			for (const c of track.clips) {
				if (!c.enabled || !c.itemId) continue;
				const item = items.get(c.itemId);
				if (!item || !item.path || !(item.kind === 'audio' || (item.kind === 'video' && item.hasAudio))) continue;
				const w = transitionWindows(track, c);
				const headDeficit = Math.max(0, w.pre - c.srcIn / c.speed);
				const effPre = w.pre - headDeficit;
				const start = c.start - effPre;
				const end = c.start + c.duration + w.post;
				if (time < start - 0.02 || time >= end - 0.01) continue;
				const url = assetBase + item.path.split('/').map(encodeURIComponent).join('/');
				wanted.set(c.id, { track, clip: c, item, url, effPre, lt: time - c.start, w });
			}
		}

		// Stop slots no longer active or whose media/fx signature changed
		for (const [id, slot] of [...slotsRef.current.entries()]) {
			const w = wanted.get(id);
			if (!w || slot.url !== w.url || slot.fxSig !== fxSignature(w.clip)) {
				teardownSlot(slot);
				slotsRef.current.delete(id);
			}
		}

		// Start new slots and update gain/sync on existing ones
		for (const [id, info] of wanted.entries()) {
			const { track, clip, item, url, lt, w } = info;
			const gain = clamp(audioGainAt(track, clip, w, lt), 0, 4);
			const pitchFx = clip.effects.find((e) => e.type === 'pitch_shift' && e.enabled);
			const semitones = pitchFx ? Number(paramVal<number>(pitchFx, 'semitones', Math.max(0, lt))) : 0;
			const needBuffer = !!clip.reverse || Math.abs(semitones) > 0.05;
			const effRate = clamp(Math.abs(rate) * clip.speed, 0.0625, 16);
			const maxSrc = item.duration ?? 1e6;
			const expectedSrc = clamp(clip.reverse ? clip.srcIn + (clip.duration - lt) * clip.speed : clip.srcIn + lt * clip.speed, 0, Math.max(0, maxSrc - 0.01));

			let slot = slotsRef.current.get(id);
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
					// Browser support for preserving pitch on speed changes (Premiere "Maintain Audio Pitch").
					const elAny = el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
					const keepPitch = clip.maintainPitch !== false;
					if ('preservesPitch' in elAny) elAny.preservesPitch = keepPitch;
					if ('webkitPreservesPitch' in elAny) elAny.webkitPreservesPitch = keepPitch;
					el.currentTime = expectedSrc;

					const mediaSrc = ctx.createMediaElementSource(el);
					const { nodes, types } = buildFxChain(ctx, clip, Math.max(0, lt), mediaSrc, gainNode);
					slot = { clipId: id, url, fxSig: sig, mode: 'media', el, mediaSrc, gainNode, fxNodes: nodes, fxTypes: types };
					slotsRef.current.set(id, slot);
					void el.play().catch(() => undefined);
				} else {
					const input = ctx.createGain();
					const { nodes, types } = buildFxChain(ctx, clip, Math.max(0, lt), input, gainNode);
					if (Math.abs(semitones) > 0.05) types.push('pitch_shift');
					if (clip.reverse) types.push('reverse');
					slot = { clipId: id, url, fxSig: sig, mode: 'buffer', gainNode, fxNodes: [input, ...nodes], fxTypes: types, loading: true };
					slotsRef.current.set(id, slot);
					void loadAudioBuffer(ctx, url).then((buf) => {
						const curSlot = slotsRef.current.get(id);
						if (!buf || !curSlot || curSlot !== slot || !stateRef.current.playing) return;
						curSlot.loading = false;
						const useBuf = clip.reverse ? getReversedBuffer(ctx, url, buf) : buf;
						const srcNode = ctx.createBufferSource();
						srcNode.buffer = useBuf;
						srcNode.playbackRate.value = effRate;
						if (Math.abs(semitones) > 0.05) srcNode.detune.value = semitones * 100;
						srcNode.connect(input);
						const curLt = stateRef.current.time - clip.start;
						const offset = clip.reverse
							? clamp(buf.duration - (clip.srcIn + (clip.duration - curLt) * clip.speed), 0, Math.max(0, buf.duration - 0.02))
							: clamp(clip.srcIn + curLt * clip.speed, 0, Math.max(0, buf.duration - 0.02));
						srcNode.start(0, offset);
						curSlot.bufSrc = srcNode;
					});
				}
			} else {
				slot.gainNode.gain.setTargetAtTime(gain, ctx.currentTime, 0.015);
				if (slot.mode === 'media' && slot.el) {
					if (Math.abs(slot.el.playbackRate - effRate) > 0.005) slot.el.playbackRate = effRate;
					if (slot.el.readyState >= 2 && Math.abs(slot.el.currentTime - expectedSrc) > 0.1) {
						slot.el.currentTime = expectedSrc;
					}
					if (slot.el.paused) void slot.el.play().catch(() => undefined);
				}
			}
		}
		updateDebug();
	}, [project, seq, assetBase, playing, time, rate, muteAll]);

	// Cleanup on unmount
	useEffect(() => teardownAll, []);
}
