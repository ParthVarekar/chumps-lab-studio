/**
 * Procedural original CC0-1.0 background music generator for the Chumps Lab Studio launch video.
 * Synthesizes warm, subtle 48 kHz 16-bit stereo WAV beds (no external dependencies, deterministic).
 *
 * Usage:
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-music.mts <durationSec> <outWav>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SR = 48000;
const CHANNELS = 2;

/** Deterministic PRNG (Mulberry32) for repeatable subtle percussion texture. */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** MIDI note number to Hz. */
const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** Smooth step 0..1. */
const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
	return t * t * (3 - 2 * t);
};

/** One-pole low-pass filter applied in-place to a stereo buffer. */
function lowpassStereo(left: Float64Array, right: Float64Array, cutoffHz: number): void {
	const rc = 1 / (2 * Math.PI * cutoffHz);
	const dt = 1 / SR;
	const alpha = dt / (rc + dt);
	let pl = 0;
	let pr = 0;
	for (let i = 0; i < left.length; i++) {
		pl += alpha * (left[i] - pl);
		pr += alpha * (right[i] - pr);
		left[i] = pl;
		right[i] = pr;
	}
}

/**
 * Generates a subtle, warm tech-tutorial underscore bed (CC0-1.0).
 * Progression: Dm9 -> Fmaj7 -> Bbmaj7 -> C6 at 112 BPM (2 bars per chord = ~4.286 s per chord).
 */
export function generateMusicBed(durationSec: number, seed = 20261209): Buffer {
	const dur = Math.max(6, durationSec);
	const n = Math.floor(dur * SR);
	const left = new Float64Array(n);
	const right = new Float64Array(n);
	const rng = mulberry32(seed);

	const bpm = 112;
	const beatSec = 60 / bpm; // ~0.5357 s
	const chordSec = beatSec * 4; // 1 bar per chord = ~2.143 s

	// Warm voicings (MIDI): Dm9, Fmaj7, Bbmaj7, C6
	const chords: { bass: number; notes: number[] }[] = [
		{ bass: 38, notes: [57, 60, 64, 69] }, // D2 | A3 C4 E4 A4
		{ bass: 41, notes: [57, 60, 64, 65] }, // F2 | A3 C4 E4 F4
		{ bass: 46, notes: [58, 62, 65, 69] }, // Bb2 | Bb3 D4 F4 A4
		{ bass: 48, notes: [60, 64, 67, 69] }, // C3 | C4 E4 G4 A4
	];

	// Arpeggio step order for gentle Rhodes-like movement
	const arpOrder = [0, 2, 1, 3, 0, 2, 3, 1];
	const eighthSec = beatSec / 2;

	// Precompute gentle filtered noise burst for soft brush tick
	const tickLen = Math.floor(0.028 * SR);
	const tickBuf = new Float64Array(tickLen);
	for (let k = 0; k < tickLen; k++) {
		const env = Math.exp(-k / (0.0055 * SR));
		tickBuf[k] = (rng() * 2 - 1) * env;
	}

	for (let i = 0; i < n; i++) {
		const t = i / SR;
		const chordPos = t / chordSec;
		const cIdx = Math.floor(chordPos) % chords.length;
		const cFrac = chordPos - Math.floor(chordPos);
		const chord = chords[cIdx];

		// Section dynamics: quiet under hook (0..2.4s), lift at snap, steady groove, warm fade-out
		const hookLevel = 0.28 + 0.72 * smoothstep(2.0, 3.6, t);
		const endFade = 1 - smoothstep(Math.max(0, dur - 2.6), dur, t);
		const startFade = smoothstep(0, 0.7, t);
		const envMaster = startFade * endFade * hookLevel;

		// Soft chord envelope to avoid clicks at chord boundaries
		const chordEnv = smoothstep(0, 0.08, cFrac) * (1 - 0.12 * smoothstep(0.88, 1, cFrac));

		// Warm Rhodes-like pad (fundamental + soft 2nd/3rd harmonics with gentle stereo detune)
		let padL = 0;
		let padR = 0;
		for (let ni = 0; ni < chord.notes.length; ni++) {
			const hz = midiHz(chord.notes[ni]);
			const det = (ni % 2 === 0 ? 1 : -1) * 0.32;
			const phL = 2 * Math.PI * (hz + det) * t;
			const phR = 2 * Math.PI * (hz - det) * t;
			const w = 1 / chord.notes.length;
			padL += w * (0.78 * Math.sin(phL) + 0.16 * Math.sin(2 * phL) + 0.05 * Math.sin(3 * phL));
			padR += w * (0.78 * Math.sin(phR) + 0.16 * Math.sin(2 * phR) + 0.05 * Math.sin(3 * phR));
		}

		// Gentle sub-bass pulse entering after the hook (~2.4s)
		const bassActive = smoothstep(2.1, 3.4, t);
		const beatFrac = (t / beatSec) % 1;
		const bassEnv = Math.exp(-beatFrac * 2.4) * (0.65 + 0.35 * (1 - beatFrac));
		const bassHz = midiHz(chord.bass);
		const bass = bassActive * bassEnv * (0.85 * Math.sin(2 * Math.PI * bassHz * t) + 0.15 * Math.sin(4 * Math.PI * bassHz * t));

		// Subtle plucked electric-piano arp on 8th notes during middle section
		const arpActive = smoothstep(3.2, 5.0, t) * (1 - smoothstep(Math.max(0, dur - 5.0), Math.max(0.5, dur - 2.5), t));
		const stepIdx = Math.floor(t / eighthSec);
		const stepFrac = (t / eighthSec) - stepIdx;
		const noteIdx = arpOrder[stepIdx % arpOrder.length];
		const arpHz = midiHz(chord.notes[noteIdx] + 12);
		const arpEnv = Math.exp(-stepFrac * 5.5) * smoothstep(0, 0.02, stepFrac);
		const arpPan = noteIdx % 2 === 0 ? 0.42 : 0.58;
		const arpSig = arpActive * arpEnv * 0.18 * (Math.sin(2 * Math.PI * arpHz * t) + 0.2 * Math.sin(4 * Math.PI * arpHz * t));

		left[i] = envMaster * (0.42 * chordEnv * padL + 0.34 * bass + arpSig * (1 - arpPan));
		right[i] = envMaster * (0.42 * chordEnv * padR + 0.34 * bass + arpSig * arpPan);
	}

	// Add subtle soft brush ticks on beats 2 & 4 after hook (softened by low-pass pass below)
	const beatTotal = Math.floor(dur / beatSec);
	for (let b = 0; b < beatTotal; b++) {
		const bt = b * beatSec;
		if (bt < 3.2 || bt > dur - 3.0) continue;
		const isBackbeat = b % 2 === 1;
		const amp = isBackbeat ? 0.055 : 0.025;
		const startSample = Math.floor(bt * SR);
		const panL = isBackbeat ? 0.45 : 0.55;
		for (let k = 0; k < tickLen && startSample + k < n; k++) {
			left[startSample + k] += tickBuf[k] * amp * panL;
			right[startSample + k] += tickBuf[k] * amp * (1 - panL);
		}
	}

	// Double-pass 1-pole lowpass (~1.5 kHz) for smooth, warm non-fatiguing studio underscore
	lowpassStereo(left, right, 1650);
	lowpassStereo(left, right, 1650);

	// Peak normalize to -3.0 dBFS (~0.7079)
	let peak = 1e-6;
	for (let i = 0; i < n; i++) {
		peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
	}
	const targetPeak = Math.pow(10, -3.0 / 20);
	const gain = targetPeak / peak;

	const headerSize = 44;
	const dataSize = n * CHANNELS * 2;
	const buf = Buffer.alloc(headerSize + dataSize);
	buf.write('RIFF', 0);
	buf.writeUInt32LE(36 + dataSize, 4);
	buf.write('WAVE', 8);
	buf.write('fmt ', 12);
	buf.writeUInt32LE(16, 16); // PCM
	buf.writeUInt16LE(1, 20);
	buf.writeUInt16LE(CHANNELS, 22);
	buf.writeUInt32LE(SR, 24);
	buf.writeUInt32LE(SR * CHANNELS * 2, 28);
	buf.writeUInt16LE(CHANNELS * 2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write('data', 36);
	buf.writeUInt32LE(dataSize, 40);

	let off = 44;
	for (let i = 0; i < n; i++) {
		const l = Math.max(-1, Math.min(1, left[i] * gain));
		const r = Math.max(-1, Math.min(1, right[i] * gain));
		buf.writeInt16LE(Math.round(l * 32767), off);
		buf.writeInt16LE(Math.round(r * 32767), off + 2);
		off += 4;
	}
	return buf;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('launch-music.mts')) {
	const dur = Number(process.argv[2] ?? 88.5);
	const outPath = process.argv[3] ?? 'D:/ChumpsLabStudio/cache/launch-assets/launch-music-bed.wav';
	mkdirSync(path.dirname(outPath), { recursive: true });
	const wav = generateMusicBed(dur);
	writeFileSync(outPath, wav);
	console.log(`Generated CC0 procedural music bed (${dur.toFixed(2)} s, ${(wav.length / 1e6).toFixed(2)} MB) -> ${outPath}`);
}
