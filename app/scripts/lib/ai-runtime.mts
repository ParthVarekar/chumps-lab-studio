/**
 * The Python that the desktop app brings along: a relocatable one (python-build-standalone, as uv installs it) with only the
 * packages that the editor's own features load, everything on the processor. It is put together from what the development
 * environment has; nothing is downloaded. Speech needs a model on top (the speech pack, or a Whisper of one's own).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

/** Folders in site-packages. No torch, no CUDA, and nothing of the synthetic voice, which is GPL in parts. */
const PACKAGES = ['PIL', 'attr', 'attrs', 'certifi', 'charset_normalizer', 'colorama', 'colorlog', 'cv2', 'flatbuffers', 'google', 'idna', 'numpy', 'numpy.libs', 'omegaconf', 'onnx_asr', 'onnxruntime', 'packaging', 'psutil', 'pyclipper', 'rapidocr', 'requests', 'shapely', 'shapely.libs', 'six.py', 'tqdm', 'typing_extensions.py', 'urllib3', 'yaml', '_yaml', 'antlr4'];
const LEAVE_OUT = [/providers_(cuda|tensorrt)/i, /[\\/]__pycache__([\\/]|$)/, /[\\/]tests?([\\/]|$)/, /\.pyi$/, /[\\/]onnxruntime[\\/](transformers|quantization|tools|backend|datasets)([\\/]|$)/];
const PYTHON_OUT = /[\\/](test|idlelib|tkinter|turtledemo|ensurepip|lib2to3|pydoc_data|site-packages|__pycache__|curses|venv)$/;
const DLLS_OUT = /^(_tkinter|tcl|tk|_test|_ctypes_test|xxlimited)/i;

export interface AiRuntime { dir: string; python: string; packages: string[] }
export function stageAiRuntime(out: string, o: { venv: string; source: string }): AiRuntime {
	const site = path.join(o.venv, 'Lib', 'site-packages'), home = /^home\s*=\s*(.+)$/m.exec(readFileSync(path.join(o.venv, 'pyvenv.cfg'), 'utf8'))?.[1]?.trim();
	if (!home || !existsSync(path.join(home, 'python.exe'))) throw new Error(`The Python of ${o.venv} was not found.`);
	if (!existsSync(path.join(home, 'BUILD')) && !existsSync(path.join(home, 'LICENSE.txt'))) throw new Error(`${home} is not a relocatable Python; make the environment with uv.`);
	rmSync(out, { recursive: true, force: true });
	mkdirSync(path.join(out, 'Lib', 'site-packages'), { recursive: true });
	for (const f of readdirSync(home)) if (/^(python3?\d*|vcruntime.*|LICENSE)\.(exe|dll|txt)$/i.test(f) && f !== 'pythonw.exe') cpSync(path.join(home, f), path.join(out, f));
	cpSync(path.join(home, 'DLLs'), path.join(out, 'DLLs'), { recursive: true, filter: (s) => !DLLS_OUT.test(path.basename(s)) });
	cpSync(path.join(home, 'Lib'), path.join(out, 'Lib'), { recursive: true, filter: (s) => !PYTHON_OUT.test(s) && !/config-\d/.test(path.basename(s)) });
	mkdirSync(path.join(out, 'Lib', 'site-packages'), { recursive: true });

	const taken = new Set<string>();
	for (const p of PACKAGES) { const from = path.join(site, p); if (!existsSync(from)) continue; taken.add(p); cpSync(from, path.join(out, 'Lib', 'site-packages', p), { recursive: true, filter: (s) => !LEAVE_OUT.some((x) => x.test(s)) }); }
	// The licence of each, and what Python wants to know about it.
	const packages: string[] = [];
	for (const d of readdirSync(site).filter((n) => n.endsWith('.dist-info'))) {
		const record = path.join(site, d, 'RECORD');
		if (!existsSync(record) || !readFileSync(record, 'utf8').split(/\r?\n/).some((l) => taken.has(l.split(/[\\/,]/)[0]))) continue;
		packages.push(d.replace('.dist-info', ''));
		cpSync(path.join(site, d), path.join(out, 'Lib', 'site-packages', d), { recursive: true });
	}
	const code = path.join(out, 'Lib', 'site-packages', 'cls_sidecar');
	cpSync(o.source, code, { recursive: true, filter: (s) => !/__pycache__/.test(s) && !/(film_voice|gpu_check|key_check|openrouter_check|prototype)\.py$/.test(s) });
	const python = path.join(out, 'python.exe'), env = { ...process.env, PYTHONPATH: undefined, PYTHONHOME: undefined, PYTHONNOUSERSITE: '1' };
	// Translated beforehand: the folder may be read-only later, and dates change when it is unpacked.
	const c = spawnSync(python, ['-m', 'compileall', '-q', '-j', '0', '--invalidation-mode', 'unchecked-hash', path.join(out, 'Lib')], { env, encoding: 'utf8', windowsHide: true, timeout: 300000 });
	if (c.error) throw c.error;
	// Everything that the editor starts has to load here, without a graphics card and without the development environment.
	const t = spawnSync(python, ['-c', 'from cls_sidecar import asr, asr_whisper, film_look, film_sound, ocr, redact, smartzoom, style_probe; import onnx_asr, onnxruntime; from rapidocr import RapidOCR; print("ok")'], { cwd: out, env: { ...env, CLS_FORCE_CPU: '1' }, encoding: 'utf8', windowsHide: true, timeout: 120000 });
	if (t.stdout?.trim().split(/\s+/).at(-1) !== 'ok') throw new Error(`The bundled Python does not load everything it needs:\n${(t.stderr || t.stdout || String(t.error)).slice(-1200)}`);
	return { dir: out, python, packages: packages.sort() };
}
