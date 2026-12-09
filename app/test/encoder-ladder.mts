// Uses existing QA media. Keep the generated project outside of the Studio's project list.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpegPath, ffprobePath, h264Encoders, parseFfmpegBuild } from '@cls/engine/scripts/lib/ffmpeg';
import { encoderChoices, findRemotionBrowser, probeHardware } from '@cls/engine/scripts/lib/hw';
import { exportSequence } from '@cls/engine/scripts/lib/pipeline2';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps, type SeqOp } from '../shared/seqops';

const lgpl = parseFfmpegBuild('ffmpeg version fixture\nconfiguration: --disable-gpl --enable-ffnvcodec\n', [
	' V..... = Video', ' V....D h264_mf  H.264', ' V....D libopenh264', ' A....D aac',
].join('\n'));
assert.equal(lgpl.gpl, false);
assert.equal(lgpl.nonfree, false);
assert.deepEqual(lgpl.encoders, ['h264_mf', 'libopenh264', 'aac']);
const enabled = parseFfmpegBuild('ffmpeg version fixture\nconfiguration: --enable-gpl --enable-nonfree\n', '');
assert.equal(enabled.gpl, true);
assert.equal(enabled.nonfree, true);
const fake = {
	forceCpu: false,
	encoders: Object.fromEntries(h264Encoders.map((name) => [name, true])) as Record<typeof h264Encoders[number], boolean>,
	ffmpegBuild: lgpl,
};
assert.deepEqual(encoderChoices(fake, 'auto', ''), h264Encoders.slice(0, -1));
assert.deepEqual(encoderChoices({ ...fake, forceCpu: true }, 'auto', ''), ['h264_mf', 'libopenh264']);
assert.throws(() => encoderChoices(fake, 'auto', 'libx264'), /unavailable/);
assert.throws(() => encoderChoices({ ...fake, forceCpu: true }, 'auto', 'h264_nvenc'), /unavailable/);
assert.ok(findRemotionBrowser(), 'This test needs an existing Remotion browser.');

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
const outputRoot = path.join(studio, 'cache', 'encoder-ladder');
mkdirSync(outputRoot, { recursive: true });
const qa = mkdtempSync(path.join(outputRoot, '_qa-encoder-ladder-'));
const media = 'media/av-sync.mp4';
mkdirSync(path.join(qa, 'media'));
copyFileSync(path.join(studio, 'qa-media', 'av-sync.mp4'), path.join(qa, media));

const fps = 30;
const range = { from: 0.5, to: 2.5 };
const length = range.to - range.from;
const base = emptyProject('Encoder ladder flash and beep', 1280, 720, fps);
const seed: SeqOp[] = [
	{ op: 'add_item', item: { id: 'sync', name: 'Flash and beep', kind: 'video', width: 1280, height: 720, fps, duration: 10, hasAudio: true, hasVideo: true, path: media } },
	{ op: 'place', itemId: 'sync', at: 0, srcIn: 0, srcOut: 3, video: 'V1', audio: 'A1' },
];
const overlay: SeqOp = { op: 'add_clip', track: 'V2', at: 0, duration: 3, component: {
	component: 'Title', props: { text: 'Encoder QA' }, box: { x: 5, y: 5, w: 25, h: 12 }, space: 'screen', enter: { preset: 'cut' },
} };

function run(binary: string, args: string[]) {
	const r = spawnSync(binary, args, { windowsHide: true, maxBuffer: 8e6 });
	assert.equal(r.status, 0, r.error?.message ?? r.stderr.toString());
	return r.stdout;
}

type Stream = { codec_type: string; codec_name: string; start_time: string; duration: string; nb_frames: string };
function checkExport(output: string) {
	const { streams } = JSON.parse(run(ffprobePath(), ['-v', 'error', '-show_streams', '-of', 'json', output]).toString()) as { streams: Stream[] };
	const video = streams.find((s) => s.codec_type === 'video');
	const audio = streams.find((s) => s.codec_type === 'audio');
	assert.ok(video && audio, 'Expected video and audio streams');
	assert.equal(video.codec_name, 'h264');
	assert.equal(audio.codec_name, 'aac');
	assert.equal(Number(video.nb_frames), length * fps);
	for (const stream of [video, audio]) {
		assert.ok(Math.abs(Number(stream.duration) - length) <= 1 / fps, 'Expected two seconds of ' + stream.codec_type);
		assert.ok(Math.abs(Number(stream.start_time)) <= 1 / fps, 'Expected start at zero for ' + stream.codec_type);
	}
	const gray = run(ffmpegPath(), ['-v', 'error', '-i', output, '-an', '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-']);
	const pcm = run(ffmpegPath(), ['-v', 'error', '-i', output, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-']);
	const flash = Array.from({ length: gray.length / 256 }, (_, frame) => frame).filter((frame) => {
		const pixels = gray.subarray(256 * frame, 256 * (frame + 1));
		return pixels.reduce((sum, value) => sum + value, 0) / pixels.length > 180;
	}).map((frame) => frame / fps);
	const beeps: number[] = [];
	for (let offset = 0; offset + 384 <= pcm.length; offset += 384) {
		let energy = 0;
		for (let i = offset; i < offset + 384; i += 4) energy += pcm.readFloatLE(i) ** 2;
		if (Math.sqrt(energy / 96) > 0.12) {
			beeps.push(offset / (48000 * 4));
			offset += 48000 * 4 / 2;
		}
	}
	assert.equal(flash.length, 2, 'Expected two decoded flashes');
	assert.equal(beeps.length, 2, 'Expected two decoded beeps');
	const offset = Math.max(...flash.map((time, index) => Math.abs(time - beeps[index])));
	assert.ok(offset <= 1 / fps, 'Flash-to-beep offset exceeds one frame: ' + offset);
	return (offset * 1000).toFixed(1) + ' ms maximum flash/beep offset';
}

for (const forceCpu of [false, true]) {
	process.env.CLS_FORCE_CPU = forceCpu ? '1' : '0';
	delete process.env.CLS_H264_ENCODER;
	const hw = await probeHardware({ refresh: true, skipChromeGl: true });
	const encoders = encoderChoices(hw, 'auto', '');
	assert.ok(encoders.length, 'This test needs a working H.264 encoder.');
	console.log((forceCpu ? 'Forced CPU' : 'Normal') + ' · working ' + encoders.join(', '));
	for (const encoder of encoders) {
		process.env.CLS_H264_ENCODER = encoder;
		for (const composed of [false, true]) {
			const variant = composed ? 'composed' : 'smart';
			const applied = applySeqOps(base, [...seed, ...(composed ? [overlay] : [])]);
			assert.ok(applied.notes.every((note) => note.ok), applied.notes.map((note) => note.message).join(' · '));
			writeFileSync(path.join(qa, 'studio.json'), JSON.stringify(applied.project));
			const output = path.join(qa, [forceCpu ? 'cpu' : 'normal', encoder, variant].join('-') + '.mp4');
			const messages: string[] = [];
			const report = await exportSequence({ projectDir: qa, out: output, range, scale: 0.5, loudness: null, useCache: false, log: (message) => messages.push(message) });
			assert.equal(report.encoder, encoder);
			assert.equal(report.forceCpu, forceCpu);
			assert.ok(messages.some((message) => message.includes(composed ? '/1 rendered' : '/1 smart-rendered')), messages.join('\n'));
			if (forceCpu) {
				assert.equal(report.gl, 'swangle');
				assert.equal(report.hardware, false);
			}
			console.log(output.split(path.sep).at(-1) + ' · ' + checkExport(output) + ' · ' + report.seconds.toFixed(1) + ' s');
		}
	}
}
