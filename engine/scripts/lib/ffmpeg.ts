import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const appDir = path.resolve(import.meta.dirname, '../../../app');

function binary(name: 'ffmpeg' | 'ffprobe') {
	const override = process.env[name === 'ffmpeg' ? 'CLS_FFMPEG' : 'CLS_FFPROBE']?.trim();
	if (override) return override;
	const bundled = path.join(appDir, 'bin', process.platform === 'win32' ? name + '.exe' : name);
	return existsSync(bundled) ? bundled : name;
}

export const ffmpegPath = () => binary('ffmpeg');
export const ffprobePath = () => binary('ffprobe');

export function parseFfmpegBuild(versionOutput: string, encoderOutput: string) {
	const configuration = /^configuration:\s*(.*)$/m.exec(versionOutput)?.[1] ?? '';
	const flags = new Set(configuration.split(/\s+/));
	return {
		version: /ffmpeg version (\S+)/i.exec(versionOutput)?.[1] ?? null,
		configurationKnown: !!configuration,
		gpl: flags.has('--enable-gpl'),
		nonfree: flags.has('--enable-nonfree'),
		encoders: [...encoderOutput.matchAll(/^\s*[VAS][A-Z.]{5}\s+([\w-]+)/gm)].map((entry) => entry[1]),
	};
}

export type FfmpegBuild = ReturnType<typeof parseFfmpegBuild>;

export function probeFfmpeg() {
	const executable = ffmpegPath();
	const options = { encoding: 'utf8' as const, timeout: 5000, windowsHide: true };
	const version = spawnSync(executable, ['-version'], options);
	const ok = version.status === 0 && !!version.stdout;
	const encoders = ok ? spawnSync(executable, ['-hide_banner', '-encoders'], options).stdout : '';
	return { ok, executable, ...parseFfmpegBuild(ok ? version.stdout : '', encoders ?? '') };
}

export const hardwareEncoders = ['h264_nvenc', 'h264_qsv', 'h264_amf'] as const;
export const softwareEncoders = ['h264_mf', 'libopenh264', 'libx264'] as const;
export const h264Encoders = [...hardwareEncoders, ...softwareEncoders] as const;
export type EncoderName = typeof h264Encoders[number];

/** Use the actual output size and frame rate when translating the quality setting to bitrate-based encoders. */
export function h264Args(encoder: EncoderName, options: { width: number; height: number; fps: number; crf: number; preset: string; bitrate?: string }) {
	const { width, height, fps, crf, preset } = options;
	const hdMbps = crf <= 16 ? 22 : crf <= 19 ? 16 : crf <= 22 ? 11 : 6;
	const sizeFactor = Math.min(4, Math.sqrt(width * height / (1920 * 1080)));
	const rateFactor = Math.sqrt(fps / 30);
	const bitrate = options.bitrate ?? Math.max(1, Math.round(hdMbps * sizeFactor * rateFactor)) + 'M';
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

export const h264Mp4Args = ['-color_range', 'pc', '-bsf:v', 'h264_metadata=video_full_range_flag=1', '-video_track_timescale', '90000'];

export function runFfmpeg(args: string[]) {
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
	if (r.status !== 0) {
		const msg = r.error?.message || (r.stderr ?? '').trim().slice(-2000) || 'exit code ' + r.status;
		throw new Error('ffmpeg failed: ' + msg);
	}
}
