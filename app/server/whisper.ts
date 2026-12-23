/**
 * Whisper as the speech recognition, by the whisper.cpp that the desktop app brings along or one that is on the computer. This
 * finds the program and the model; sidecar/src/cls_sidecar/asr_whisper.py runs them and looks in the same order beside a program.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveAppPaths, type PathResolveOptions } from '../shared/app-paths';
import { loadSettings } from './settings';

const ORDER = ['large-v3-turbo', 'large-v3', 'large-v2', 'large-v1', 'medium.en', 'medium', 'small.en', 'small', 'base.en', 'base', 'tiny.en', 'tiny'];
const nameOf = (file: string) => path.basename(file, '.bin').replace(/^ggml-/, '').replace(/-q\d\w*$/, '');
const rank = (file: string) => { const i = ORDER.indexOf(nameOf(file)); return (i < 0 ? 99 : i) + (/-q\d/.test(file) ? 0.5 : 0); };
const isFile = (f: string) => !!statSync(f, { throwIfNoEntry: false })?.isFile();
const modelsIn = (dir: string): string[] => { try { return readdirSync(dir).filter((f) => /^ggml-.*\.bin$/.test(f) && !f.includes('for-tests')).map((f) => path.join(dir, f)).filter((f) => statSync(f).size > 20_000_000).sort((a, b) => rank(a) - rank(b)); } catch { return []; } };

/** Without a choice in the settings, Parakeet listens if its pack is installed (it knows more languages), otherwise Whisper. */
const parakeetHere = (studioRoot: string) => { const dir = path.join(studioRoot, 'models', 'parakeet-tdt-0.6b-v3-onnx'); return isFile(path.join(dir, 'vocab.txt')) && ['encoder-model.int8.onnx', 'encoder-model.onnx'].some((f) => isFile(path.join(dir, f))); };

export interface WhisperFound { chosen: boolean; ready: boolean; program?: string; model?: string; /** every model beside the program, best first */ models: { file: string; name: string; bytes: number }[]; message: string }
/** `cli`, `model`: what to look for instead of what the settings say, to try a folder before it is saved. */
export function findWhisper(o: { cli?: string; model?: string } = {}, opts?: PathResolveOptions): WhisperFound {
	const env = opts?.env ?? process.env, s = loadSettings(opts), engine = env.CLS_ASR_ENGINE?.trim() || s.speechEngine, paths = resolveAppPaths(opts), auto = engine === 'auto' && !parakeetHere(paths.studioRoot);
	let chosen = engine === 'whisper';
	const own = path.join(paths.studioRoot, 'models', 'whisper'), bundled = path.join(paths.resourcesDir, 'whisper'), exe = (opts?.platform ?? process.platform) === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
	const wanted = (o.cli ?? s.whisperProgram ?? env.CLS_WHISPER_CLI ?? '').trim().replace(/^"|"$/g, ''), wantedModel = (o.model ?? s.whisperModel ?? env.CLS_WHISPER_MODEL ?? '').trim().replace(/^"|"$/g, '');
	const places = wanted ? [wanted, path.join(wanted, exe), path.join(wanted, 'Release', exe), path.join(wanted, 'bin', exe), path.join(wanted, 'build', 'bin', 'Release', exe)] : [path.join(own, exe), path.join(own, 'Release', exe), path.join(bundled, exe), ...(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe))];
	const program = places.find(isFile);
	if (!program) return { chosen, ready: false, models: [], message: wanted ? `There is no ${exe} in ${wanted}.` : `whisper.cpp was not found. Name the folder it is in, or put it into ${own}.` };
	const dir = path.dirname(program), models = [...new Set([dir, path.join(dir, 'models'), path.join(dir, '..', 'models'), own, bundled].flatMap(modelsIn).map((f) => path.resolve(f)))].map((file) => ({ file, name: path.basename(file, '.bin').replace(/^ggml-/, ''), bytes: statSync(file).size }));
	const model = wantedModel ? (isFile(wantedModel) ? wantedModel : undefined) : models[0]?.file;
	if (!model) return { chosen, ready: false, program, models, message: wantedModel ? `The model ${wantedModel} does not exist.` : 'The program is there, but no model file (ggml-*.bin) beside it.' };
	chosen ||= auto;
	return { chosen, ready: true, program, model, models, message: `Ready: Whisper ${path.basename(model, '.bin').replace(/^ggml-/, '')}` };
}
/** What the speech recognition is started with. */
export const speechArgs = (w: WhisperFound): string[] => (w.chosen && w.ready ? ['--engine', 'whisper', '--whisper-cli', w.program!, '--whisper-model', w.model!] : ['--engine', 'parakeet']);
