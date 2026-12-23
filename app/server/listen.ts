/**
 * Listening to a sequence: its sound is mixed to one voice track, a model on this PC writes the words down (Parakeet or
 * Whisper, sidecar/src/cls_sidecar/asr.py), and every word is tied to its recording, so that it follows later cuts and moves.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { activeSequence, sequenceDuration, type Project } from '@cls/engine/src/seq/schema';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { probeHardware } from '@cls/engine/scripts/lib/hw';
import { audioGraph } from '@cls/engine/scripts/lib/pipeline2';
import { resolveAppPaths } from '../shared/app-paths';
import { anchorWords } from '../shared/transcript';
import { invalidateContext, loadContext } from './context';
import { buildSidecarEnv, formatSidecarError, preflightPack, resolveSidecarRunner, type PackDefinition, type PackId } from './packs';
import { run } from './run';
import { writeWhole } from './safe-file';
import { findWhisper, speechArgs } from './whisper';

export interface Heard {
	words?: ReturnType<typeof loadContext>['words']; count?: number; device?: string; engine?: 'whisper' | 'parakeet';
	error?: string; code?: string; packId?: PackId; pack?: PackDefinition; freeDiskBytes?: number | null; offlineMode?: boolean;
}
export const STOPPED = 'Stopped. Nothing was written down.';
/** One at a time for a project. Whoever asks meanwhile (Auto Edit, a second window) waits for the same answer. */
const going = new Map<string, { answer: Promise<Heard>; stop: AbortController; told: Set<(share: number) => void> }>();

export function listen(dir: string, project: Project, emit: (e: unknown) => void, progress?: (share: number) => void): Promise<Heard> {
	const now = going.get(dir);
	if (now) { if (progress) now.told.add(progress); return now.answer; }
	const stop = new AbortController(), told = new Set(progress ? [progress] : []), tell = (share: number | null) => { emit({ type: 'listen', dir, share }); if (share !== null) for (const f of told) f(share); };
	const answer = work(dir, project, stop.signal, tell, (text) => emit({ type: 'log', text: `${text}\n` })).then((h) => (stop.signal.aborted ? { error: STOPPED, code: 'STOPPED' } : h)).finally(() => { going.delete(dir); tell(null); });
	going.set(dir, { answer, stop, told });
	tell(0);
	return answer;
}
export function stopListening(dir: string): boolean { const now = going.get(dir); now?.stop.abort(); return !!now; }

async function work(dir: string, project: Project, signal: AbortSignal, tell: (share: number) => void, log: (line: string) => void): Promise<Heard> {
	const pre = preflightPack('speech'), runner = resolveSidecarRunner();
	if (!pre.ready || !runner.available) return { error: pre.message, code: 'PACK_MISSING', packId: 'speech', pack: pre.pack, freeDiskBytes: pre.freeDiskBytes, offlineMode: pre.offlineMode };
	const seq = activeSequence(project), total = sequenceDuration(seq), analysis = path.join(dir, 'analysis'), filter = path.join(analysis, 'transcribe.filter.txt');
	mkdirSync(analysis, { recursive: true });
	let voice = path.join(analysis, 'transcribe_16k.wav');
	const sound = total > 0 ? audioGraph(project, seq, dir, total) : { inputs: [], graph: [], count: 0 };
	if (sound.count > 0) {
		writeFileSync(filter, sound.graph.join(';\n'));
		const r = await run(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...sound.inputs, '-filter_complex_script', filter, '-map', '[mix]', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', voice], { signal });
		if (r.status !== 0) return { error: `The sound could not be read: ${(r.error?.message ?? r.stderr).slice(-400)}` };
	} else if (existsSync(path.join(dir, 'media', 'narration_16k.wav'))) voice = path.join(dir, 'media', 'narration_16k.wav');
	else return { error: 'There is no sound in this sequence to listen to.' };

	const hw = await probeHardware(), whisper = findWhisper(), out = path.join(dir, '.words.new.json'), mine = path.join(resolveAppPaths().tmpDir, `listen-${process.pid}-${Date.now()}`);
	mkdirSync(mine, { recursive: true });
	// (It writes into the project's folder because it looks there for names as they are written on the screen and in the script.)
	try {
		// (Its scratch files get a folder of their own: a program that is stopped does not clean up after itself.)
		const env = { ...buildSidecarEnv(runner, resolveAppPaths(), hw.forceCpu ? { CLS_FORCE_CPU: '1', CUDA_VISIBLE_DEVICES: '-1' } : undefined), TEMP: mine, TMP: mine };
		const r = await run(runner.command, [...runner.baseArgs, '-m', 'cls_sidecar.asr', voice, '--out', out, '--no-download', ...speechArgs(whisper), ...(hw.asrMode === 'cpu-int8' ? ['--cpu', '--int8'] : [])], {
			cwd: runner.cwd || path.join(resolveAppPaths().repoRoot, 'sidecar'), env, signal,
			line: (l) => { log(l); const p = /^\[asr\] \w+: (\d+) %/.exec(l); if (p) tell(Number(p[1]) / 100); },
		});
		if (r.status !== 0) {
			const mapped = formatSidecarError(`${r.stdout.toString()}\n${r.stderr}\n${r.error?.message ?? ''}`, 'Transcription');
			return { error: mapped.error, ...(mapped.code ? { code: mapped.code } : {}), ...(mapped.packId ? { packId: mapped.packId, pack: preflightPack(mapped.packId).pack } : {}) };
		}
		const heard = JSON.parse(readFileSync(out, 'utf8')) as { words?: Parameters<typeof anchorWords>[0] };
		// (Whole or not at all: the transcript somebody has already stays until the new one is complete.)
		writeWhole(path.join(dir, 'words.json'), JSON.stringify(sound.count > 0 ? { ...heard, words: anchorWords(heard.words ?? [], seq, project.items) } : heard));
	} finally { rmSync(out, { force: true }); rmSync(mine, { recursive: true, force: true }); }
	invalidateContext(dir);
	const words = loadContext(dir).words;
	return { words, device: hw.asrMode, count: words.length, engine: whisper.chosen ? 'whisper' : 'parakeet' };
}
