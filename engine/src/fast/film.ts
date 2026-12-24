/**
 * The browser's own video encoder, which is the graphics card's. A finished picture goes straight into it and never leaves
 * the card, so there is nothing to carry: where Node had to pass on 300 MB each second, it gets a finished piece of film now.
 * Every piece starts with a key picture and is made with the same settings, so pieces are put together without encoding again.
 */
import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { Capture } from './capture';

export interface FilmWish {
	/** How coarsely colours are rounded, 0 to 51: 14 cannot be told from the original, 26 can. */
	q: number;
	/** Megabits per second it may grow to. Leaves and water would take ten times what a screen does. */
	most: number;
}

/** H.264 names the largest picture and rate a player has to cope with. */
const level = (w: number, h: number, fps: number) => { const blocks = Math.ceil(w / 16) * Math.ceil(h / 16), rate = blocks * fps; return blocks <= 8192 && rate <= 245760 ? '28' : blocks <= 8704 && rate <= 522240 ? '2a' : rate <= 983040 && blocks <= 36864 ? '33' : '34'; };
/** HEVC: about half as large at the same quality. */
export type Codec = 'h264' | 'hevc';
const hevcLevel = (w: number, h: number, fps: number) => { const rate = w * h * fps; return w * h <= 2228224 && rate <= 133693440 ? 123 : w * h <= 8912896 && rate <= 534773760 ? 153 : w * h <= 8912896 ? 156 : 186; };
export const filmConfig = (width: number, height: number, fps: number, codec: Codec = 'h264'): VideoEncoderConfig => ({ codec: codec === 'hevc' ? `hvc1.1.6.L${hevcLevel(width, height, fps)}.B0` : `avc1.6400${level(width, height, fps)}`, width, height, framerate: fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality', bitrateMode: 'quantizer', ...(codec === 'hevc' ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) } as VideoEncoderConfig);

export interface Film { add(picture: VideoFrame): Promise<void>; finish(): Promise<ArrayBuffer>; stop(): void }

export async function openFilm(config: VideoEncoderConfig, wish: FilmWish): Promise<Film> {
	const fps = config.framerate!, target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target }), source = new EncodedVideoPacketSource(config.codec.startsWith('hvc1') ? 'hevc' : 'avc');
	output.addVideoTrack(source, { frameRate: fps });
	await output.start();
	let wrong: Error | null = null, writing: Promise<void> = Promise.resolve(), n = 0, q = wish.q;
	const sizes: number[] = []; let second = 0;
	const encoder = new VideoEncoder({
		output: (chunk, meta) => {
			// Constant quality, but not at any price: when the last second was too large, the next pictures are coarser.
			sizes.push(chunk.byteLength); second += chunk.byteLength; if (sizes.length > fps) second -= sizes.shift()!;
			const now = (second * 8) / 1e6 / (Math.max(sizes.length, fps / 3) / fps);
			q = now > wish.most ? Math.min(40, q + (now > wish.most * 1.5 ? 2 : 1)) : now < wish.most * 0.75 && q > wish.q ? q - 1 : q;
			const packet = EncodedPacket.fromEncodedChunk(chunk);
			writing = writing.then(() => source.add(packet, meta)).catch((e) => { wrong ??= e as Error; });
		},
		error: (e) => { wrong ??= e; },
	});
	encoder.configure(config);
	const check = () => { if (wrong) throw new Error(`the graphics card's encoder failed: ${wrong.message}`); };
	return {
		async add(picture) {
			check();
			encoder.encode(picture, { keyFrame: n % (fps * 5) === 0, avc: { quantizer: q }, hevc: { quantizer: q } } as VideoEncoderEncodeOptions);
			picture.close(); n++;
			while (encoder.encodeQueueSize > 6 && !wrong) await new Promise<void>((done) => { encoder.addEventListener('dequeue', () => done(), { once: true }); setTimeout(done, 200); });
		},
		async finish() { await encoder.flush().catch((e) => { wrong ??= e as Error; }); await writing; check(); encoder.close(); await output.finalize(); return target.buffer!; },
		stop() { if (encoder.state !== 'closed') encoder.close(); },
	};
}

/** Can this computer encode, and what does its encoder do to colours? `shoot` draws known colours; `wanted` says what has to come back at some places. */
export async function tryFilm(config: VideoEncoderConfig, capture: Capture, shoot: () => Promise<VideoFrame>, wanted: { x: number; y: number; yuv: number[] }[]): Promise<boolean> {
	try { if (!(await VideoEncoder.isConfigSupported(config)).supported) return false; } catch { return false; }
	for (const range of ['full', 'limited'] as const) {
		capture.range = range;
		const chunks: EncodedVideoChunk[] = []; let meta: EncodedVideoChunkMetadata | undefined, wrong = false;
		const encoder = new VideoEncoder({ output: (c, m) => { chunks.push(c); meta ??= m; }, error: () => { wrong = true; } });
		try {
			encoder.configure(config);
			for (let i = 0; i < 3; i++) { const p = await shoot(); encoder.encode(p, { keyFrame: i === 0, avc: { quantizer: 10 }, hevc: { quantizer: 10 } } as VideoEncoderEncodeOptions); p.close(); }
			await encoder.flush();
			if (wrong || chunks.length !== 3 || !meta?.decoderConfig) return false;
			let last: VideoFrame | null = null;
			const decoder = new VideoDecoder({ output: (f) => { last?.close(); last = f; }, error: () => { wrong = true; } });
			decoder.configure({ ...meta.decoderConfig, hardwareAcceleration: config.codec.startsWith('hvc1') ? 'no-preference' : 'prefer-software' }); // (HEVC is only ever decoded by the graphics card)
			for (const c of chunks) decoder.decode(c);
			await decoder.flush(); decoder.close();
			const f = last as VideoFrame | null;
			if (wrong || !f) return false;
			const bytes = new Uint8Array(f.allocationSize()), planes = await f.copyTo(bytes), nv12 = f.format === 'NV12', at = (x: number, y: number) => {
				const [Y, U, V] = planes, u = nv12 ? U.offset + (y >> 1) * U.stride + (x >> 1) * 2 : U.offset + (y >> 1) * U.stride + (x >> 1);
				return [bytes[Y.offset + y * Y.stride + x], bytes[u], nv12 ? bytes[u + 1] : bytes[V.offset + (y >> 1) * V.stride + (x >> 1)]];
			};
			const good = wanted.every((w) => at(w.x, w.y).every((v, i) => Math.abs(v - w.yuv[i]) <= 4)), size = f.codedWidth >= config.width;
			f.close();
			if (good && size) return true;
		} catch { return false; } finally { if (encoder.state !== 'closed') encoder.close(); }
	}
	return false;
}
