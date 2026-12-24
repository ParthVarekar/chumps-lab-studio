/// <reference lib="webworker" />
/**
 * Encodes a recording while it is made. It lives in a worker because a page nobody looks at is slowed down by the browser,
 * and while somebody records, nobody looks at ours.
 *
 * A screen only sends a picture when something changes. Here every beat gets one, the last if there is no new one, so the
 * file has an even rate, which is what an editor needs. Equal pictures cost next to nothing. What is encoded leaves every
 * second (the server appends it to a file), so that length needs no memory.
 */
import { EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny';
import { atRate, SoundClock } from './soundclock';

export interface VideoPart { stream: ReadableStream<VideoFrame>; width: number; height: number; fps: number }
export interface AudioPart { stream: ReadableStream<AudioData>; rate: number; channels: number }
export interface FilePart { name: 'screen' | 'camera' | 'sound'; video?: VideoPart; audio?: AudioPart }
export type ToWorker = { type: 'start'; url: string; files: FilePart[] } | { type: 'pause' } | { type: 'resume' } | { type: 'stop' };
export type FromWorker =
	| { type: 'began'; at: number }
	| { type: 'state'; seconds: number; bytes: number; level: number; late: number }
	| { type: 'stopped'; pauses: [number, number][]; fullRange: boolean; files: FilePart['name'][]; seconds: number }
	| { type: 'failed'; message: string };

const say = (m: FromWorker) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
/** Seconds since 1970, finer than Date.now(). The helper that follows the pointer uses the same clock. */
const now = () => (performance.timeOrigin + performance.now()) / 1000;

let began = 0, stopping = false, pausedAt = 0, bytes = 0, level = 0, late = 0, fullRange = false, failed = false;
const pauses: [number, number][] = [], closers: (() => Promise<void>)[] = [], names: FilePart['name'][] = [];
/** Seconds of the recording at a moment: pauses don't count. */
const recorded = (t: number) => { let s = t - began; for (const [a, b] of pauses) if (t >= b) s -= b - a; else if (t > a) s -= t - a; if (pausedAt && t > pausedAt) s -= t - pausedAt; return s; };
const fail = (e: unknown) => { if (failed) return; failed = true; stopping = true; say({ type: 'failed', message: e instanceof Error ? e.message : String(e) }); };

/** Sends the bytes of one file, in order. A second of waiting in line is normal; a server that is gone is not. */
function sender(url: string, name: string) {
	let line: Promise<void> = Promise.resolve(), waiting = 0;
	return new WritableStream<{ data: Uint8Array; position: number }>({
		write: ({ data }) => {
			const body = new Blob([data.slice()]);
			waiting++; bytes += body.size;
			line = line.then(async () => {
				for (let tries = 1; ; tries++) try { const r = await fetch(`${url}&file=${name}`, { method: 'POST', body, headers: { 'X-Studio': '1' } }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`); break; } catch (e) { if (tries >= 4) { fail(new Error(`The recording cannot be saved: ${(e as Error).message}`)); return; } await new Promise((d) => setTimeout(d, 400 * tries)); }
			}).finally(() => { waiting--; });
			return waiting > 20 ? line : undefined;
		},
		close: () => line,
	});
}

const level264 = (w: number, h: number, fps: number) => { const blocks = Math.ceil(w / 16) * Math.ceil(h / 16), rate = blocks * fps; return blocks <= 8192 && rate <= 245760 ? '28' : blocks <= 8704 && rate <= 522240 ? '2a' : blocks <= 36864 && rate <= 983040 ? '33' : '34'; };
async function videoConfig(w: number, h: number, fps: number): Promise<{ config: VideoEncoderConfig; q: number | null }> {
	const base = { codec: `avc1.6400${level264(w, h, fps)}`, width: w, height: h, framerate: fps, latencyMode: 'realtime' as const, avc: { format: 'avc' as const } }, rate = Math.round(18e6 * Math.min(4, (w * h) / (1920 * 1080)) * Math.sqrt(fps / 30));
	for (const o of [{ hardwareAcceleration: 'prefer-hardware', bitrateMode: 'quantizer' }, { hardwareAcceleration: 'prefer-hardware', bitrate: rate, bitrateMode: 'variable' }, { hardwareAcceleration: 'no-preference', bitrate: rate, bitrateMode: 'variable' }] as Partial<VideoEncoderConfig>[]) {
		const config = { ...base, ...o } as VideoEncoderConfig;
		try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, q: o.bitrateMode === 'quantizer' ? 17 : null }; } catch { /* the next one */ }
	}
	throw new Error('This computer has no way to record video (no H.264 encoder).');
}

async function film(part: VideoPart, add: (p: EncodedPacket, m?: EncodedVideoChunkMetadata) => Promise<void>) {
	const w = part.width & ~1, h = part.height & ~1, fps = part.fps, { config, q } = await videoConfig(w, h, fps);
	let last: VideoFrame | null = null, n = 0, over = false, writing: Promise<unknown> = Promise.resolve();
	const encoder = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.colorSpace?.fullRange) fullRange = true; const p = EncodedPacket.fromEncodedChunk(c); writing = writing.then(() => add(p, m)).catch(fail); }, error: fail });
	encoder.configure(config);
	const reader = part.stream.getReader();
	void (async () => { for (;;) { const { value, done } = await reader.read(); if (done || over) { value?.close(); return; } last?.close(); last = value; } })().catch(() => {});
	/** A window that was made larger or smaller keeps its place in a picture that stays as large as it was at the start. */
	const canvas = new OffscreenCanvas(w, h), x = canvas.getContext('2d', { alpha: false })!;
	const fitting = (f: VideoFrame, time: number): VideoFrame => {
		const o = { timestamp: time, duration: Math.round(1e6 / fps) };
		if (f.displayWidth >= w && f.displayWidth - w < 2 && f.displayHeight >= h && f.displayHeight - h < 2) return f.displayWidth === w && f.displayHeight === h ? new VideoFrame(f, o) : new VideoFrame(f, { ...o, visibleRect: { x: f.visibleRect!.x, y: f.visibleRect!.y, width: w, height: h } });
		const k = Math.min(w / f.displayWidth, h / f.displayHeight); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.drawImage(f, (w - f.displayWidth * k) / 2, (h - f.displayHeight * k) / 2, f.displayWidth * k, f.displayHeight * k);
		return new VideoFrame(canvas, o);
	};
	return {
		first: async () => { for (let i = 0; !last && !stopping && i < 200; i++) await new Promise((d) => setTimeout(d, 25)); if (!last && !stopping) throw new Error('No picture came from what you chose.'); },
		/** Encodes every beat that is due. */
		beat: (t: number) => {
			const due = Math.floor(recorded(t) * fps + 1e-6);
			// An encoder that cannot keep up gets the time it needs: the beats follow later, nothing is left out.
			for (let made = 0; n <= due && made < 8 && encoder.encodeQueueSize < 12; n++, made++) { if (!last) return; const f = fitting(last, Math.round((n * 1e6) / fps)); encoder.encode(f, { keyFrame: n % (fps * 2) === 0, ...(q === null ? {} : { avc: { quantizer: q } }) } as VideoEncoderEncodeOptions); f.close(); }
			late = Math.max(0, due - n) / fps;
		},
		close: async () => { over = true; await reader.cancel().catch(() => {}); await encoder.flush().catch(fail); if (encoder.state !== 'closed') encoder.close(); last?.close(); await writing; },
	};
}

/** A sound and what it really is. What a track says about itself is what was asked for; its first piece is what comes. */
async function listen(part: AudioPart): Promise<{ reader: ReadableStreamDefaultReader<AudioData>; first: AudioData | null; rate: number; channels: number }> {
	const reader = part.stream.getReader(), coming = reader.read(), first = await Promise.race([coming.then((r) => r.value ?? null), new Promise<undefined>((r) => setTimeout(r, 400))]);
	if (first === undefined) { // (Nothing yet: a headset that has to wake up, or a PC on which nothing plays. It is not waited for, and what comes later is taken.)
		const next = reader.read.bind(reader); let waiting: typeof coming | null = coming;
		reader.read = (() => { const w = waiting; waiting = null; return w ?? next(); }) as typeof reader.read;
	}
	return { reader, first: first ?? null, rate: first?.sampleRate ?? part.rate, channels: Math.min(2, first?.numberOfChannels ?? part.channels) };
}

async function sound({ reader, first, rate, channels }: Awaited<ReturnType<typeof listen>>, main: boolean, add: (p: EncodedPacket, m?: EncodedAudioChunkMetadata) => Promise<void>) {
	let config: AudioEncoderConfig | null = null;
	for (const codec of ['mp4a.40.2', 'opus']) { const c = { codec, sampleRate: rate, numberOfChannels: channels, bitrate: 192_000 }; try { if ((await AudioEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch { /* the next one */ } }
	if (!config) throw new Error('This computer has no way to record sound.');
	let writing: Promise<unknown> = Promise.resolve(), over = false, samples = 0, pieces = 0; const times = new SoundClock();
	const encoder = new AudioEncoder({ output: (c, m) => { const p = EncodedPacket.fromEncodedChunk(c); writing = writing.then(() => add(p, m)).catch(fail); }, error: fail });
	encoder.configure(config);
	const put = (data: Float32Array<ArrayBuffer>, frames: number) => { const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: frames, numberOfChannels: channels, timestamp: Math.round((samples / rate) * 1e6), data }); encoder.encode(a); a.close(); samples += frames; };
	const silence = (frames: number) => { for (let left = frames; left > 0; left -= rate) put(new Float32Array(Math.min(left, rate) * channels), Math.min(left, rate)); };
	const reading = (async () => {
		for (let kept = first; ; kept = null) {
			const { value: a, done } = kept ? { value: kept, done: false } : await reader.read();
			if (done || over || !a) { a?.close(); return; }
			const t = now(), long = a.numberOfFrames / a.sampleRate;
			const start = times.heard(a.timestamp / 1e6, long, t); pieces++;
			if (!began || pausedAt || start + long < began) { a.close(); continue; }
			let data = new Float32Array(a.numberOfFrames * channels), frames = a.numberOfFrames;
			for (let c = 0; c < channels; c++) a.copyTo(data.subarray(c * a.numberOfFrames, (c + 1) * a.numberOfFrames), { planeIndex: Math.min(c, a.numberOfChannels - 1), format: 'f32-planar' });
			if (a.sampleRate !== rate) ({ data, frames } = atRate(data, channels, a.sampleRate, rate));
			const behind = Math.round(recorded(start) * rate) - samples; a.close();
			if (main) { let top = 0; for (let i = 0; i < frames; i += 4) top = Math.max(top, Math.abs(data[i])); level = Math.max(top, level * 0.85); }
			if (behind > rate * 0.06) silence(behind); // (something is missing: a pause, or a hiccup of the sound card)
			if (behind < -rate * 0.06) continue; // (too much: this piece is left out, a hundredth of a second)
			put(data, frames);
		}
	})().catch((e) => { if (!over) fail(e); });
	return {
		/** A few pieces say when they are heard; one alone may have waited in line. */
		ready: async () => { for (let i = 0; pieces < 12 && !stopping && i < (pieces ? 24 : 4); i++) await new Promise((d) => setTimeout(d, 25)); },
		/** Where nothing comes (a microphone that was pulled out or never says a thing) there is silence. The file waits for every sound it has: without this nothing would be saved. */
		fill: (t: number) => { const behind = Math.floor((recorded(t) - 0.5) * rate) - samples; if (behind > rate) silence(behind); },
		close: async () => { over = true; await reader.cancel().catch(() => {}); await reading; await encoder.flush().catch(fail); if (encoder.state !== 'closed') encoder.close(); await writing; },
	};
}

async function start(url: string, files: FilePart[]) {
	const films: Awaited<ReturnType<typeof film>>[] = [], sounds: Awaited<ReturnType<typeof sound>>[] = [], heard = await Promise.all(files.map((f) => (f.audio ? listen(f.audio) : null)));
	for (const [i, f] of files.entries()) {
		// In pieces of a second, each complete in itself: a file that ends in the middle is whole up to the piece before.
		const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }), target: new StreamTarget(sender(url, f.name)) }), parts: { close: () => Promise<void> }[] = [];
		const v = f.video ? new EncodedVideoPacketSource('avc') : null, from = heard[i], a = from ? new EncodedAudioPacketSource((await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: from.rate, numberOfChannels: from.channels, bitrate: 192_000 }).catch(() => ({ supported: false }))).supported ? 'aac' : 'opus') : null;
		if (v) output.addVideoTrack(v, { frameRate: f.video!.fps });
		if (a) output.addAudioTrack(a);
		await output.start();
		if (v) { const m = await film(f.video!, (p, meta) => v.add(p, meta)); films.push(m); parts.push({ close: async () => { await m.close(); v.close(); } }); }
		if (a) { const m = await sound(from!, f.name === 'screen', (p, meta) => a.add(p, meta)); sounds.push(m); parts.push({ close: async () => { await m.close(); a.close(); } }); }
		names.push(f.name);
		closers.push(async () => { await Promise.all(parts.map((p) => p.close())); await output.finalize(); });
	}
	await Promise.all([...films.map((m) => m.first()), ...sounds.map((m) => m.ready())]);
	if (stopping) return;
	began = now();
	say({ type: 'began', at: began });
	let told = 0;
	const tick = () => {
		if (stopping) return;
		const t = now();
		try { if (!pausedAt) { for (const m of films) m.beat(t); for (const m of sounds) m.fill(t); } } catch (e) { fail(e); return; }
		if (t - told > 0.1) { told = t; say({ type: 'state', seconds: recorded(t), bytes, level, late }); level *= 0.6; }
		setTimeout(tick, 5);
	};
	tick();
}

self.onmessage = (m: MessageEvent<ToWorker>) => {
	const d = m.data;
	if (d.type === 'start') void start(d.url, d.files).catch(fail);
	else if (d.type === 'pause') { if (!pausedAt) pausedAt = now(); }
	else if (d.type === 'resume') { if (pausedAt) { const from = pausedAt; pausedAt = 0; pauses.push([from, now()]); } }
	else if (d.type === 'stop') void (async () => {
		if (pausedAt) { const from = pausedAt; pausedAt = 0; pauses.push([from, now()]); }
		const seconds = recorded(now());
		stopping = true;
		for (const close of closers) await close();
		say({ type: 'stopped', pauses, fullRange, files: names, seconds });
	})().catch(fail);
};
