/**
 * Procedural 5-movement CC0-1.0 background underscore composer for the 5:30 Chumps Lab Studio YouTube launch video.
 * Shifts harmonic centers and groove across all 5 acts so a 5.5-minute video stays dynamic and never feels monotonous.
 *
 * Usage:
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-music.mts <durationSec> <outWav>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SR = 48000;
const CHANNELS = 2;

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
	return t * t * (3 - 2 * t);
};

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

interface Chord {
	bass: number;
	notes: number[];
}

// Five cohesive harmonic progressions across Acts 1-7 (~0-28s Hook, 28-108s Launch/Premiere, 108-185s Superpowers, 185-245s Local AI/Proof, 245-340s Pro Finish & Close)
const MOVEMENTS: { endSec: number; arpAmt: number; bassAmt: number; tickAmt: number; chords: Chord[] }[] = [
	{
		// M1: Tense Minimal Hook -> Reveal Drop (~0-28s)
		endSec: 28,
		arpAmt: 0.45,
		bassAmt: 0.85,
		tickAmt: 0.55,
		chords: [
			{ bass: 38, notes: [57, 60, 64, 67] }, // Dm11
			{ bass: 38, notes: [58, 62, 65, 69] }, // Bb/D
		],
	},
	{
		// M2: Driving Product Reveal (~28-108s) — Dm9 -> Fmaj7 -> Bbmaj7 -> C6
		endSec: 108,
		arpAmt: 1.0,
		bassAmt: 1.0,
		tickAmt: 0.9,
		chords: [
			{ bass: 38, notes: [57, 60, 64, 69] },
			{ bass: 41, notes: [57, 60, 64, 65] },
			{ bass: 46, notes: [58, 62, 65, 69] },
			{ bass: 48, notes: [60, 64, 67, 69] },
		],
	},
	{
		// M3: Creator Superpowers (~108-185s) — Brighter Gm9 -> C13 -> Fmaj9 -> Dm9
		endSec: 185,
		arpAmt: 0.85,
		bassAmt: 0.9,
		tickAmt: 0.75,
		chords: [
			{ bass: 43, notes: [58, 62, 65, 69] },
			{ bass: 48, notes: [58, 62, 64, 69] },
			{ bass: 41, notes: [57, 60, 64, 67] },
			{ bass: 38, notes: [57, 60, 64, 69] },
		],
	},
	{
		// M4: Local Qwen AI & Split-Screen Proof (~185-245s) — Energetic Am9 -> Fmaj9 -> Dm9 -> E7sus4
		endSec: 245,
		arpAmt: 1.05,
		bassAmt: 1.05,
		tickAmt: 1.0,
		chords: [
			{ bass: 45, notes: [60, 64, 67, 71] },
			{ bass: 41, notes: [57, 60, 64, 67] },
			{ bass: 38, notes: [57, 60, 64, 69] },
			{ bass: 40, notes: [57, 59, 64, 69] },
		],
	},
	{
		// M5: Pro Finishing, Offline Mode & Uplifting Close (~245s+) — Fmaj9 -> G6 -> Am9 -> Cmaj7
		endSec: 9999,
		arpAmt: 0.75,
		bassAmt: 0.85,
		tickAmt: 0.65,
		chords: [
			{ bass: 41, notes: [57, 60, 64, 67] },
			{ bass: 43, notes: [59, 62, 64, 67] },
			{ bass: 45, notes: [60, 64, 67, 71] },
			{ bass: 48, notes: [60, 64, 67, 71] },
		],
	},
];

export function generateYoutubeMusicBed(durationSec: number, seed = 20261210): Buffer {
	const dur = Math.max(12, durationSec);
	const n = Math.floor(dur * SR);
	const left = new Float64Array(n);
	const right = new Float64Array(n);
	const rng = mulberry32(seed);

	const bpm = 114;
	const beatSec = 60 / bpm;
	const chordSec = beatSec * 4;
	const arpOrder = [0, 2, 1, 3, 0, 2, 3, 1];
	const eighthSec = beatSec / 2;

	const tickLen = Math.floor(0.026 * SR);
	const tickBuf = new Float64Array(tickLen);
	for (let k = 0; k < tickLen; k++) {
		tickBuf[k] = (rng() * 2 - 1) * Math.exp(-k / (0.005 * SR));
	}

	for (let i = 0; i < n; i++) {
		const t = i / SR;
		let movIdx = 0;
		while (movIdx < MOVEMENTS.length - 1 && t >= MOVEMENTS[movIdx].endSec) movIdx++;
		const mov = MOVEMENTS[movIdx];

		const chordPos = t / chordSec;
		const cIdx = Math.floor(chordPos) % mov.chords.length;
		const cFrac = chordPos - Math.floor(chordPos);
		const chord = mov.chords[cIdx];

		// Dynamic arc: quiet tension 0..3.0s -> drop at 3.2s -> full polish -> resonant swell at meta -> clean fade out
		const hookLevel = 0.24 + 0.76 * smoothstep(2.6, 4.0, t);
		const endFade = 1 - smoothstep(Math.max(0, dur - 3.2), dur, t);
		const startFade = smoothstep(0, 0.5, t);
		const envMaster = startFade * endFade * hookLevel;

		const chordEnv = smoothstep(0, 0.08, cFrac) * (1 - 0.1 * smoothstep(0.88, 1, cFrac));

		let padL = 0;
		let padR = 0;
		for (let ni = 0; ni < chord.notes.length; ni++) {
			const hz = midiHz(chord.notes[ni]);
			const det = (ni % 2 === 0 ? 1 : -1) * 0.34;
			const phL = 2 * Math.PI * (hz + det) * t;
			const phR = 2 * Math.PI * (hz - det) * t;
			const w = 1 / chord.notes.length;
			padL += w * (0.78 * Math.sin(phL) + 0.16 * Math.sin(2 * phL) + 0.05 * Math.sin(3 * phL));
			padR += w * (0.78 * Math.sin(phR) + 0.16 * Math.sin(2 * phR) + 0.05 * Math.sin(3 * phR));
		}

		const bassActive = smoothstep(2.9, 4.1, t) * mov.bassAmt;
		const beatFrac = (t / beatSec) % 1;
		const bassEnv = Math.exp(-beatFrac * 2.5) * (0.65 + 0.35 * (1 - beatFrac));
		const bassHz = midiHz(chord.bass);
		const bass = bassActive * bassEnv * (0.85 * Math.sin(2 * Math.PI * bassHz * t) + 0.15 * Math.sin(4 * Math.PI * bassHz * t));

		const arpActive = smoothstep(3.4, 5.2, t) * (1 - smoothstep(Math.max(0, dur - 6.0), Math.max(1, dur - 2.8), t)) * mov.arpAmt;
		const stepIdx = Math.floor(t / eighthSec);
		const stepFrac = (t / eighthSec) - stepIdx;
		const noteIdx = arpOrder[stepIdx % arpOrder.length];
		const arpHz = midiHz(chord.notes[noteIdx] + 12);
		const arpEnv = Math.exp(-stepFrac * 5.8) * smoothstep(0, 0.02, stepFrac);
		const arpPan = noteIdx % 2 === 0 ? 0.40 : 0.60;
		const arpSig = arpActive * arpEnv * 0.17 * (Math.sin(2 * Math.PI * arpHz * t) + 0.2 * Math.sin(4 * Math.PI * arpHz * t));

		left[i] = envMaster * (0.40 * chordEnv * padL + 0.33 * bass + arpSig * (1 - arpPan));
		right[i] = envMaster * (0.40 * chordEnv * padR + 0.33 * bass + arpSig * arpPan);
	}

	const beatTotal = Math.floor(dur / beatSec);
	for (let b = 0; b < beatTotal; b++) {
		const bt = b * beatSec;
		if (bt < 3.4 || bt > dur - 3.5) continue;
		let movIdx = 0;
		while (movIdx < MOVEMENTS.length - 1 && bt >= MOVEMENTS[movIdx].endSec) movIdx++;
		const mov = MOVEMENTS[movIdx];
		const isBackbeat = b % 2 === 1;
		const amp = (isBackbeat ? 0.052 : 0.022) * mov.tickAmt;
		const startSample = Math.floor(bt * SR);
		const panL = isBackbeat ? 0.44 : 0.56;
		for (let k = 0; k < tickLen && startSample + k < n; k++) {
			left[startSample + k] += tickBuf[k] * amp * panL;
			right[startSample + k] += tickBuf[k] * amp * (1 - panL);
		}
	}

	lowpassStereo(left, right, 1750);
	lowpassStereo(left, right, 1750);

	let peak = 1e-6;
	for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
	const gain = Math.pow(10, -3.0 / 20) / peak;

	const headerSize = 44;
	const dataSize = n * CHANNELS * 2;
	const buf = Buffer.alloc(headerSize + dataSize);
	buf.write('RIFF', 0);
	buf.writeUInt32LE(36 + dataSize, 4);
	buf.write('WAVE', 8);
	buf.write('fmt ', 12);
	buf.writeUInt32LE(16, 16);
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

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('launch-yt-music.mts')) {
	const dur = Number(process.argv[2] ?? 338);
	const outPath = process.argv[3] ?? 'D:/ChumpsLabStudio/cache/launch-yt/launch-yt-music.wav';
	mkdirSync(path.dirname(outPath), { recursive: true });
	const wav = generateYoutubeMusicBed(dur);
	writeFileSync(outPath, wav);
	console.log(`Generated 5-movement CC0 underscore (${dur.toFixed(2)} s, ${(wav.length / 1e6).toFixed(2)} MB) -> ${outPath}`);
}
