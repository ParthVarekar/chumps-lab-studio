import { renderFrames, type RenderFramesOptions } from '@remotion/renderer';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { h264Mp4Args, runFfmpeg, toBt709 } from './ffmpeg';

export class H264EncodingError extends Error {
	constructor(cause: unknown) {
		super(cause instanceof Error ? cause.message : String(cause), { cause });
	}
}

/** Render frames with Remotion and encode them with the same external FFmpeg as smart renders. */
export async function renderH264(
	output: string, encoderArgs: string[], width: number, height: number,
	render: Omit<RenderFramesOptions, 'outputDir' | 'imageFormat' | 'onStart'>,
) {
	const frameDir = mkdtempSync(join(dirname(resolve(output)), '.frames-'));
	try {
		const { frameCount, assetsInfo } = await renderFrames({
			...render, outputDir: frameDir, imageFormat: 'jpeg', onStart: () => {},
		});
		try {
			runFfmpeg([
				'-framerate', String(render.composition.fps), '-start_number', String(assetsInfo.firstFrameIndex),
				'-i', assetsInfo.imageSequenceName, '-an', '-vf', `scale=${width}:${height}:${toBt709({ matrix: 'bt601', range: 'pc' })},setsar=1`,
				...encoderArgs, ...h264Mp4Args, '-frames:v', String(frameCount), output,
			]);
		} catch (error) {
			throw new H264EncodingError(error);
		}
	} finally {
		rmSync(frameDir, { recursive: true, force: true });
	}
}
