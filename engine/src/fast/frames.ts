/**
 * Reads the pictures of a recording inside the page: mediabunny takes the file apart, the browser's own decoder (on the
 * graphics card where there is one) makes the pictures. Made for reading forward, which is what an export does: it decodes a
 * few pictures ahead, and jumps to a key picture only when it must.
 */
import { ALL_FORMATS, EncodedPacketSink, Input, UrlSource, type EncodedPacket, type InputVideoTrack } from 'mediabunny';

/** How many decoded pictures may wait. A decoder has few places for them on the graphics card and stands still when all are taken. */
const AHEAD = 4;

/** The index of a file is read once, however many places show it: for a recording of hours it is several megabytes. */
const files = new Map<string, Promise<{ track: InputVideoTrack; config: VideoDecoderConfig; rotation: number }>>();
function fileOf(url: string) {
	let file = files.get(url);
	if (!file) {
		file = (async () => {
			const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url, { maxCacheSize: 48 * 1024 * 1024 }) }), track = await input.getPrimaryVideoTrack();
			if (!track) throw new Error(`no picture in ${url}`);
			const config = await track.getDecoderConfig();
			if (!config || !(await VideoDecoder.isConfigSupported(config)).supported) throw new Error(`the browser cannot decode ${url} (${config?.codec ?? 'unknown codec'})`);
			// Many recorders don't say how their colours are meant. The editor (and ffmpeg.ts) then takes them for HD from 720 lines on, and for television below. Decoders
			// have ideas of their own: on a graphics card everything is HD, on the processor everything is television. What the pictures themselves say still counts more.
			if (!config.colorSpace?.matrix) { const like = (config.codedHeight ?? 1080) >= 720 ? 'bt709' : 'smpte170m'; config.colorSpace = { primaries: like, transfer: like, matrix: like, fullRange: config.colorSpace?.fullRange ?? false }; }
			return { track, config, rotation: (track as unknown as { rotation?: number }).rotation ?? 0 };
		})();
		files.set(url, file);
	}
	return file;
}

export class Recording {
	rotation = 0;
	private sink!: EncodedPacketSink;
	private config!: VideoDecoderConfig;
	private decoder: VideoDecoder | null = null;
	private pictures: VideoFrame[] = []; // in the order they are shown
	private next: EncodedPacket | null = null; // the packet that is fed next
	private fedTo = -1; // order number of the last packet that was fed
	private ended = false; // decoded up to the last picture
	private searching = false; // somebody waits for a picture that is not there yet
	private run = 0; // changes with every jump: what still works for an earlier one stops
	private waiting: (() => void)[] = [];
	private failed: Error | null = null;
	private turn: Promise<unknown>;

	constructor(readonly url: string) { this.turn = this.open(); }

	private async open() {
		const { track, config, rotation } = await fileOf(this.url);
		this.config = config; this.rotation = rotation; this.sink = new EncodedPacketSink(track);
	}

	private signal() { const all = this.waiting; this.waiting = []; for (const go of all) go(); }
	private moved() { return new Promise<void>((done) => { this.waiting.push(done); }); }

	private jump(key: EncodedPacket) {
		this.drop();
		const run = ++this.run;
		this.decoder = new VideoDecoder({
			output: (picture) => { if (run !== this.run) { picture.close(); return; } this.pictures.push(picture); this.signal(); },
			error: (e) => { if (run === this.run) { this.failed = e; this.signal(); } },
		});
		this.decoder.configure(this.config);
		this.decoder.addEventListener('dequeue', () => this.signal());
		this.ended = false; this.next = key;
		this.pump(run).catch((e) => { if (run === this.run) { this.failed = e instanceof Error ? e : new Error(String(e)); this.signal(); } });
	}

	/** The only place that feeds the decoder: as far as there is room, and further while a picture is being looked for. */
	private async pump(run: number) {
		for (;;) {
			while (run === this.run && this.decoder!.decodeQueueSize + this.pictures.length >= AHEAD + (this.searching ? 12 : 0)) await this.moved();
			if (run !== this.run) return;
			this.decoder!.decode(this.next!.toEncodedVideoChunk());
			this.fedTo = this.next!.sequenceNumber;
			this.next = await this.sink.getNextPacket(this.next!);
			if (run !== this.run) return;
			if (!this.next) { await this.decoder!.flush(); if (run === this.run) { this.ended = true; this.signal(); } return; }
		}
	}

	/** The picture shown at `seconds`. It belongs to this recording: draw it before asking for the next one. */
	at(seconds: number): Promise<VideoFrame> { const mine = this.turn.then(() => this.find(seconds)); this.turn = mine.then(() => {}, () => {}); return mine; }

	private async find(seconds: number): Promise<VideoFrame> {
		const want = Math.round(seconds * 1e6) + 1000; // (a millisecond of play, for times that were rounded in the file)
		const first = () => this.pictures[0], last = () => this.pictures[this.pictures.length - 1];
		if (!this.decoder || (first() && want < first().timestamp) || (!this.ended && (!last() || want > last().timestamp + 0.7e6))) {
			// Not among the next few: is there a key picture nearer to it than where the decoder is?
			const key = await this.sink.getKeyPacket(seconds + 0.001) ?? await this.sink.getFirstKeyPacket();
			if (!key) throw new Error(`no picture at ${seconds} s in ${this.url}`);
			if (!this.decoder || (first() && want < first().timestamp && key.timestamp * 1e6 <= first().timestamp - 1) || key.sequenceNumber > this.fedTo) this.jump(key);
		}
		try {
			for (;;) {
				if (this.failed) throw this.failed;
				let went = false;
				while (this.pictures.length > 1 && this.pictures[1].timestamp <= want) { this.pictures.shift()!.close(); went = true; }
				if (went) this.signal();
				const p = this.pictures[0], after = this.pictures[1];
				if (p && (p.timestamp > want || after || this.ended || (p.duration && p.timestamp + p.duration > want))) return p;
				this.searching = true; this.signal();
				await this.moved();
			}
		} finally { this.searching = false; }
	}

	private drop() { for (const p of this.pictures) p.close(); this.pictures = []; if (this.decoder && this.decoder.state !== 'closed') this.decoder.close(); this.decoder = null; }
	close() { this.run++; this.drop(); this.signal(); }
}
