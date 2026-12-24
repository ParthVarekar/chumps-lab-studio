// Export a v2 sequence (studio.json) to MP4.
//   npx tsx scripts/export-seq.ts <project-dir> [--seq id] [--out file.mp4] [--range entire|inout|workarea|<from>-<to>]
//        [--scale 1] [--crf 18] [--preset veryfast] [--encoder auto|gpu|cpu] [--concurrency N]
//        [--captions burn|srt|none] [--loudness -14|off] [--no-cache] [--mark "text in the corner"] [--way fast|shots] [--lanes N]
//        [--kind mp4|gif|mp3|wav|png] [--gif 720x15] [--at seconds] [--codec h264|hevc]
// The last line printed is the output path.
import { exportGif, exportPicture, exportSequence, exportSound, type ExportKind, type ExportOptions } from './lib/pipeline2';

const args = process.argv.slice(2);
const dir = args[0];
if (!dir) { console.error('usage: export-seq.ts <project-dir> [options]'); process.exit(2); }
const flag = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const rangeArg = flag('--range');
const range = !rangeArg || rangeArg === 'entire' ? 'entire' : rangeArg === 'inout' || rangeArg === 'workarea' ? rangeArg : (() => { const [a, b] = rangeArg.split('-').map(Number); return { from: a, to: b }; })();
const loud = flag('--loudness');
async function main() {
	try {
		const kind = (flag('--kind') ?? 'mp4') as ExportKind, [gw, gf] = (flag('--gif') ?? '720x15').split('x').map(Number);
		const options: ExportOptions = {
			projectDir: dir, sequenceId: flag('--seq'), out: flag('--out'), range: range as ExportOptions['range'],
			scale: flag('--scale') ? Number(flag('--scale')) : undefined, crf: flag('--crf') ? Number(flag('--crf')) : undefined,
			preset: flag('--preset') as never, encoder: (flag('--encoder') as 'auto' | 'gpu' | 'cpu' | undefined) ?? 'auto',
			concurrency: flag('--concurrency') ? Number(flag('--concurrency')) : undefined,
			audioBitrate: flag('--audio-bitrate'), captions: flag('--captions') as never, loudness: loud === 'off' ? null : loud ? Number(loud) : undefined,
			useCache: !args.includes('--no-cache'), mark: flag('--mark'),
			way: flag('--way') as 'fast' | 'shots' | undefined, lanes: flag('--lanes') ? Number(flag('--lanes')) : undefined,
			kind, codec: flag('--codec') === 'hevc' ? 'hevc' : undefined, gif: { width: gw, fps: gf }, at: flag('--at') ? Number(flag('--at')) : undefined,
		};
		if (kind === 'mp3' || kind === 'wav' || kind === 'png') {
			const r = await (kind === 'png' ? exportPicture : exportSound)(options);
			console.log(`exported in ${r.seconds.toFixed(1)} s`);
			console.log(r.output);
			process.exit(0);
		}
		const r = await (kind === 'gif' ? exportGif : exportSequence)(options);
		console.log(`exported ${r.frames} frames (${r.renderedFrames} rendered, ${r.chunks} chunks, ${r.audioClips} audio clips, ${r.encoder}, ${r.gl}, ${r.concurrency} threads) in ${r.seconds.toFixed(1)} s`);
		console.log(r.output);
		process.exit(0);
	} catch (e) {
		console.error(`export failed: ${e instanceof Error ? e.message : e}`);
		process.exit(1);
	}
}
void main();
