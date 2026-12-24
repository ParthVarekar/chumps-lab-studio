/**
 * When a piece of sound was heard, on the clock of the PC.
 *
 * A piece carries a time of its own. It says precisely how far two pieces are apart, but not since when it counts, and the browser of the desktop app even changes that on the way: the
 * first piece counts since the microphone was opened, the second since now. (The recorder believed the first and left out all the others as long past. Recordings had no voice.)
 *
 * A piece can only arrive after it was heard. So the shortest way of the last seconds says how the two clocks lie to each other, whatever a single piece claims.
 */
export class SoundClock {
	private best = Infinity;
	private before = Infinity;
	private since = -Infinity;
	private last = -Infinity;
	/** `stamp`: the piece's own time, `long`: its length, `now`: when it arrived, all in seconds. Comes back with the moment it began. */
	heard(stamp: number, long: number, now: number): number {
		if (stamp < this.last) this.best = this.before = Infinity; // (it counts anew)
		this.last = stamp;
		if (now - this.since > 5) { this.before = this.best; this.best = Infinity; this.since = now; } // (sound cards run a little fast or slow: what was true long ago is not true now)
		this.best = Math.min(this.best, now - long - stamp);
		return stamp + Math.min(this.best, this.before);
	}
}

/** Sound that comes at another rate than at the beginning (a headset was plugged in): brought to the one of the file. */
export function atRate(data: Float32Array<ArrayBuffer>, channels: number, rate: number, wanted: number): { data: Float32Array<ArrayBuffer>; frames: number } {
	const long = data.length / channels, frames = Math.max(1, Math.round((long * wanted) / rate)), out = new Float32Array(frames * channels);
	for (let c = 0; c < channels; c++) for (let i = 0; i < frames; i++) { const x = Math.min(long - 1, (i * rate) / wanted), k = Math.floor(x), a = data[c * long + k], b = data[c * long + Math.min(long - 1, k + 1)]; out[c * frames + i] = a + (b - a) * (x - k); }
	return { data: out, frames };
}
