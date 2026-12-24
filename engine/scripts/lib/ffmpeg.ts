import { spawn, spawnSync } from 'node:child_process';
import type { Writable } from 'node:stream';
import { resolveFfmpegBinary } from '../../../app/shared/app-paths';

export const ffmpegPath = () => resolveFfmpegBinary('ffmpeg');
export const ffprobePath = () => resolveFfmpegBinary('ffprobe');

export function parseFfmpegBuild(versionOutput: string, encoderOutput: string) {
	const configuration = /^configuration:\s*(.*)$/m.exec(versionOutput)?.[1] ?? '';
	const flags = new Set(configuration.split(/\s+/));
	return {
		version: /ffmpeg version (\S+)/i.exec(versionOutput)?.[1] ?? null,
		configurationKnown: !!configuration,
		gpl: flags.has('--enable-gpl') || flags.has('--enable-gplv3'),
		nonfree: flags.has('--enable-nonfree'),
		encoders: [...encoderOutput.matchAll(/^\s*[VAS][A-Z.]{5}\s+([\w-]+)/gm)].map((entry) => entry[1]),
	};
}

export type FfmpegBuild = ReturnType<typeof parseFfmpegBuild>;

export function probeFfmpeg(executable = ffmpegPath()) {
	const options = { encoding: 'utf8' as const, timeout: 5000, windowsHide: true };
	const version = spawnSync(executable, ['-version'], options);
	const ok = version.status === 0 && !!version.stdout;
	const encoders = ok ? spawnSync(executable, ['-hide_banner', '-encoders'], options).stdout : '';
	return { ok, executable, ...parseFfmpegBuild(ok ? version.stdout : '', encoders ?? '') };
}

export type FfmpegProbeResult = ReturnType<typeof probeFfmpeg>;

export const hardwareEncoders = ['h264_nvenc', 'h264_qsv', 'h264_amf'] as const;
export const softwareEncoders = ['h264_mf', 'libopenh264', 'libx264'] as const;
export const shippableH264Encoders = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libopenh264'] as const;
export const h264Encoders = [...hardwareEncoders, ...softwareEncoders] as const;
export type EncoderName = typeof h264Encoders[number];

/** The most a video of this size, speed and quality may take, in megabits per second. */
export const h264Bitrate = ({ width, height, fps, crf }: { width: number; height: number; fps: number; crf: number }) => Math.max(1, Math.round((crf <= 16 ? 22 : crf <= 19 ? 16 : crf <= 22 ? 11 : 6) * Math.min(4, Math.sqrt(width * height / (1920 * 1080))) * Math.sqrt(fps / 30)));
/** Use the actual output size and frame rate when translating the quality setting to bitrate-based encoders. */
export function h264Args(encoder: EncoderName, options: { width: number; height: number; fps: number; crf: number; preset: string; bitrate?: string }) {
	const { crf, preset } = options;
	const bitrate = options.bitrate ?? h264Bitrate(options) + 'M';
	const pixelFormat = encoder === 'h264_qsv' || encoder === 'h264_mf' ? 'nv12' : 'yuv420p';
	const settings = {
		h264_nvenc: ['-profile:v', 'main', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crf), '-b:v', bitrate, '-maxrate', bitrate],
		h264_qsv: ['-profile:v', 'main', '-global_quality', String(crf)],
		h264_amf: ['-profile:v', 'main', '-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf)],
		h264_mf: ['-hw_encoding', '0', '-rate_control', 'pc_vbr', '-b:v', bitrate],
		libopenh264: ['-rc_mode', 'bitrate', '-b:v', bitrate],
		libx264: ['-profile:v', 'main', '-preset', preset, '-crf', String(crf)],
	};
	return ['-c:v', encoder, ...settings[encoder], '-pix_fmt', pixelFormat];
}

/**
 * Every chunk of an export is BT.709, limited range, and says so: that is what YouTube and players expect of HD video.
 * The filters below convert the pixels; these arguments only label them.
 */
export const h264Mp4Args = [
	'-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
	'-bsf:v', 'h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', '-video_track_timescale', '90000',
];
/** The same for film from the browser's encoder, which puts colour samples in the middle of their four pixels. */
export const h264FilmArgs = h264Mp4Args.map((a) => (a.startsWith('h264_metadata=') ? `${a}:chroma_sample_loc_type=1` : a));
/** The HEVC encoder of the same graphics card. Those for the processor that may be given away take too long to be of use. */
export const HEVC_OF: Partial<Record<EncoderName, string>> = { h264_nvenc: 'hevc_nvenc', h264_qsv: 'hevc_qsv', h264_amf: 'hevc_amf' };
export function hevcArgs(encoder: EncoderName, options: { width: number; height: number; fps: number; crf: number }): string[] {
	const name = HEVC_OF[encoder]!, q = String(options.crf + 3), most = Math.max(1, Math.round(h264Bitrate(options) * 0.6)) + 'M';
	const settings = name === 'hevc_nvenc' ? ['-preset', 'p4', '-rc', 'vbr', '-cq', q, '-b:v', most, '-maxrate', most] : name === 'hevc_qsv' ? ['-global_quality', q] : ['-rc', 'cqp', '-qp_i', q, '-qp_p', q];
	return ['-c:v', name, ...settings, '-pix_fmt', name === 'hevc_qsv' ? 'nv12' : 'yuv420p'];
}
/** Labels for the pieces of a video (see h264Mp4Args); `hvc1` is the name under which Apple's players know it. */
const forHevc = (args: string[]) => [...args.map((a) => a.replace('h264_metadata=', 'hevc_metadata=')), '-tag:v', 'hvc1'];
export const mp4ArgsOf = (codec: 'h264' | 'hevc') => (codec === 'hevc' ? forHevc(h264Mp4Args) : h264Mp4Args), filmArgsOf = (codec: 'h264' | 'hevc') => (codec === 'hevc' ? forHevc(h264FilmArgs) : h264FilmArgs);
/**
 * Options for ffmpeg's `scale` filter that turn a source into the export's colours. Measured on interfaces, flat colour,
 * noise and a test pattern: without the rounding flags every frame comes out about two levels darker (of 255), and at the
 * same size any smooth scaler blurs fine colour, so colour samples are carried over one to one (`neighbor`).
 */
export const toBt709 = (from?: { matrix: string; range?: 'pc' | 'tv' }, scaler: 'neighbor' | 'lanczos' = 'neighbor') => `flags=${scaler}+accurate_rnd+full_chroma_int+full_chroma_inp:${from ? `in_color_matrix=${from.matrix}:${from.range ? `in_range=${from.range}:` : ''}` : ''}out_color_matrix=bt709:out_range=tv`;

const matrices = new Map<string, string>();
/** The colour matrix a video was made with; an unlabelled one is read the way browsers read it (HD is BT.709). */
export function sourceMatrix(file: string): string {
	const known = matrices.get(file);
	if (known) return known;
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true });
	const line = /Stream #.*Video:.*/.exec(r.stderr ?? '')?.[0] ?? '', height = Number(/\d{2,5}x(\d{2,5})/.exec(line)?.[1] ?? 1080);
	const matrix = /bt2020/.test(line) ? 'bt2020' : /bt709/.test(line) ? 'bt709' : /smpte170m|bt470bg|bt601/.test(line) ? 'bt601' : height >= 720 ? 'bt709' : 'bt601';
	matrices.set(file, matrix);
	return matrix;
}

export function runFfmpeg(args: string[]) {
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
	if (r.status !== 0) {
		const msg = r.error?.message || (r.stderr ?? '').trim().slice(-2000) || 'exit code ' + r.status;
		throw new Error('ffmpeg failed: ' + msg);
	}
}

/** The same without holding up everything else meanwhile. `feed` writes what the program reads from its input. Gives back what it said. */
export function ffmpegJob(args: string[], feed?: (input: Writable) => Promise<void>, loglevel = 'error'): Promise<string> {
	return new Promise((done, fail) => {
		const child = spawn(ffmpegPath(), ['-hide_banner', '-nostats', '-loglevel', loglevel, '-y', ...args], { stdio: [feed ? 'pipe' : 'ignore', 'ignore', 'pipe'], windowsHide: true });
		let said = '', wrong: Error | null = null;
		child.stderr!.setEncoding('utf8').on('data', (d: string) => { said = (said + d).slice(-64_000); });
		child.once('error', (e) => { wrong ??= e; });
		child.once('close', (code) => { if (code === 0 && !wrong) done(said); else fail(new Error('ffmpeg failed: ' + (said.trim().slice(-2000) || wrong?.message || `exit code ${code}`))); });
		// (When the program ends early, writing to it fails as well. What it said is the better answer.)
		child.stdin?.on('error', () => {});
		if (feed) feed(child.stdin!).then(() => child.stdin!.end(), (e) => { wrong = e; child.stdin!.destroy(); child.kill(); });
	});
}
