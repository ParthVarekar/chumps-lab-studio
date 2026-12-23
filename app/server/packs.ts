/**
 * AI Pack registry, zero-network preflight checks, opt-in streaming installer, and plain-English
 * sidecar error sanitizer (T-0067).
 *
 * Design rules:
 * - Zero silent multi-GB downloads: every missing pack fails fast and asks the user explicitly.
 * - Strict Offline Mode (`CLS_OFFLINE=1` or Settings `offlineMode`) blocks all non-local downloads.
 * - Kokoro TTS (`GPL-3.0` phonemizer-fork + espeak-ng) stays out of core builds as an excluded creator pack.
 * - Raw Python tracebacks are logged to `<logsDir>/sidecar.log` and never sent to the UI.
 */
import { findWhisper } from './whisper';
import { createHash, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import {
	appendFileSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statfsSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { resolveAppPaths, type AppPaths, type PathResolveOptions } from '../shared/app-paths';
import { appendRotatingLog } from './logger';
import { isLocalHost, OFFLINE, offlineGuardInstalled } from './offline';
import { getSecretStatus, loadSettings } from './settings';

export type PackId = 'speech' | 'ocr' | 'cuda' | 'kokoro-creator';
export type PackStatus = 'ready' | 'missing' | 'downloading' | 'verifying' | 'extracting' | 'error' | 'excluded';

export interface PackLicenseInfo {
	spdx: string;
	summary: string;
	attribution?: string;
}

export interface PackDefinition {
	id: PackId;
	name: string;
	tagline: string;
	downloadBytes: number;
	diskBytes: number;
	tier: 'core-optional' | 'creator-optional';
	includedInCore: boolean;
	commercialAllowed: boolean;
	excludedReason?: string;
	checksumAlgorithm: 'sha256';
	license: PackLicenseInfo;
	features: string[];
	targetSubdir: string;
}

export interface PackPreflightResult {
	packId: PackId;
	ready: boolean;
	status: PackStatus;
	reason: 'ready' | 'missing_runtime' | 'missing_model' | 'excluded_from_core';
	message: string;
	pack: PackDefinition;
	freeDiskBytes: number | null;
	offlineMode: boolean;
	runtimeAvailable: boolean;
	runtimeSource: SidecarRunnerInfo['source'];
	modelDir: string;
	variant?: string;
	missingFiles?: string[];
}

export interface PackJobState {
	packId: PackId;
	state: 'idle' | 'downloading' | 'verifying' | 'extracting' | 'ready' | 'cancelled' | 'failed';
	downloadedBytes: number;
	totalBytes: number;
	pct: number;
	sha256?: string;
	error?: string;
	startedAt?: number;
	finishedAt?: number;
}

export interface PackView extends PackPreflightResult {
	job: PackJobState;
	installedReceipt?: {
		version?: string;
		sha256?: string;
		installedAt?: string;
		source?: string;
	} | null;
}

export interface SidecarRunnerInfo {
	available: boolean;
	command: string;
	baseArgs: string[];
	cwd: string;
	pythonExe: string | null;
	source: 'env' | 'pack' | 'bundled' | 'dev-venv' | 'dev-uv' | 'missing';
}

export interface PacksSummary {
	speech: PackStatus;
	ocr: PackStatus;
	cuda: PackStatus;
	kokoroCreator: PackStatus;
}

export interface PacksSnapshot {
	studioRoot: string;
	freeDiskBytes: number | null;
	offlineMode: boolean;
	manifestConfigured: boolean;
	runtime: {
		available: boolean;
		source: SidecarRunnerInfo['source'];
	};
	packs: PackView[];
	summary: PacksSummary;
	ai: {
		mode: 'auto' | 'local' | 'cloud' | 'off';
		localModelUrl: string;
		cloudProvider: string;
		cloudConfigured: boolean;
		offlineMode: boolean;
		configured: boolean;
	};
}

export const AI_PACKS: Record<PackId, PackDefinition> = {
	speech: {
		id: 'speech',
		name: 'Speech-to-Text (Parakeet TDT v3)',
		tagline: 'Word-level transcription and one-click auto captions, running locally on CPU or GPU.',
		downloadBytes: 670_500_000,
		diskBytes: 720_000_000,
		tier: 'core-optional',
		includedInCore: false,
		commercialAllowed: true,
		checksumAlgorithm: 'sha256',
		license: {
			spdx: 'CC-BY-4.0',
			summary: 'NVIDIA Parakeet TDT 0.6B v3 int8 (ONNX) — attribution required; optional CPU/ONNX runtime.',
			attribution: 'NVIDIA Corporation — Parakeet TDT 0.6B v3 (CC-BY-4.0)',
		},
		features: ['Transcribe sequence audio', 'Word-level text editing', 'One-click auto captions'],
		targetSubdir: 'models/parakeet-tdt-0.6b-v3-onnx',
	},
	ocr: {
		id: 'ocr',
		name: 'Screen OCR Pack (RapidOCR)',
		tagline: 'Reads on-screen UI text locally for Secret/PII Inspection and Clickless Smart Zoom.',
		downloadBytes: 22_000_000,
		diskBytes: 65_000_000,
		tier: 'core-optional',
		includedInCore: false,
		commercialAllowed: true,
		checksumAlgorithm: 'sha256',
		license: {
			spdx: 'Apache-2.0',
			summary: 'RapidOCR & PP-OCR ONNX models (Apache-2.0).',
		},
		features: ['Pre-Export Secret & PII Inspector', 'Clickless Smart Zoom', 'On-screen text scan'],
		targetSubdir: 'models/rapidocr',
	},
	cuda: {
		id: 'cuda',
		name: 'NVIDIA CUDA Acceleration Add-on',
		tagline: 'Optional GPU acceleration runtime for NVIDIA cards (speeds up ASR and OCR).',
		downloadBytes: 750_000_000,
		diskBytes: 1_500_000_000,
		tier: 'core-optional',
		includedInCore: false,
		commercialAllowed: true,
		checksumAlgorithm: 'sha256',
		license: {
			spdx: 'MIT AND LicenseRef-NVIDIA-CUDA-EULA',
			summary: 'ONNX Runtime GPU (MIT) + NVIDIA CUDA / cuDNN redistributable libraries.',
		},
		features: ['GPU-accelerated transcription & screen OCR on NVIDIA GPUs'],
		targetSubdir: 'packs/cuda',
	},
	'kokoro-creator': {
		id: 'kokoro-creator',
		name: 'Kokoro TTS (Creator-Only Optional Pack)',
		tagline: 'Local text-to-speech voiceover pack kept outside core commercial builds due to GPL dependencies.',
		downloadBytes: 355_000_000,
		diskBytes: 420_000_000,
		tier: 'creator-optional',
		includedInCore: false,
		commercialAllowed: false,
		excludedReason:
			'Kokoro TTS is excluded from core commercial builds because its pipeline pulls GPL-3.0 dependencies (phonemizer-fork and espeak-ng; see docs/legal/licensing.md). It remains a creator-only optional pack.',
		checksumAlgorithm: 'sha256',
		license: {
			spdx: 'Apache-2.0 AND GPL-3.0-or-later',
			summary: 'Kokoro-82M weights (Apache-2.0) + phonemizer-fork & espeak-ng (GPL-3.0+ — excluded from core).',
		},
		features: ['Creator-side placeholder narration only (non-core)'],
		targetSubdir: 'models/kokoro',
	},
};

export const CORE_PACK_IDS: readonly PackId[] = ['speech', 'ocr', 'cuda'] as const;
export const ALL_PACK_IDS: readonly PackId[] = ['speech', 'ocr', 'cuda', 'kokoro-creator'] as const;

const PARAKEET_COMMON = ['config.json', 'vocab.txt'] as const;
const PARAKEET_INT8 = ['encoder-model.int8.onnx', 'decoder_joint-model.int8.onnx'] as const;
const PARAKEET_FP32 = ['encoder-model.onnx', 'encoder-model.onnx.data', 'decoder_joint-model.onnx'] as const;
const KOKORO_FILES = ['kokoro-v1.0.onnx', 'voices-v1.0.bin'] as const;

export class PackMissingError extends Error {
	code = 'PACK_MISSING';
	packId: PackId;
	preflight: PackPreflightResult;
	constructor(preflight: PackPreflightResult) {
		super(preflight.message);
		this.name = 'PackMissingError';
		this.packId = preflight.packId;
		this.preflight = preflight;
	}
}

export function formatBytesHuman(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
	if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}

export function getFreeDiskBytes(targetPath: string): number | null {
	try {
		let cur = path.resolve(targetPath);
		while (!existsSync(cur)) {
			const parent = path.dirname(cur);
			if (parent === cur) break;
			cur = parent;
		}
		if (!existsSync(cur)) return null;
		const st = statfsSync(cur);
		return Number(st.bavail) * Number(st.bsize);
	} catch {
		return null;
	}
}

function isTruthyEnv(val: string | undefined): boolean {
	return /^(1|true|yes|on)$/i.test((val ?? '').trim());
}

function isRuntimeOffline(opts?: PathResolveOptions): boolean {
	const env = opts?.env ?? process.env;
	if (env.CLS_OFFLINE !== undefined) return isTruthyEnv(env.CLS_OFFLINE);
	if (offlineGuardInstalled() || OFFLINE) return true;
	return loadSettings(opts).offlineMode;
}

/** Resolve the sidecar Python command cleanly without triggering package sync or downloads. */
export function resolveSidecarRunner(opts?: PathResolveOptions): SidecarRunnerInfo {
	const env = opts?.env ?? process.env;
	const paths = resolveAppPaths(opts);
	const sidecarDir = path.join(paths.repoRoot, 'sidecar');
	const cwd = existsSync(sidecarDir) ? sidecarDir : paths.studioRoot;

	const envPy = env.CLS_SIDECAR_PYTHON?.trim();
	if (envPy && existsSync(envPy)) {
		return { available: true, command: envPy, baseArgs: [], cwd, pythonExe: envPy, source: 'env' };
	}

	const packPyCandidates = [
		path.join(paths.packsDir, 'sidecar', 'python.exe'),
		path.join(paths.packsDir, 'sidecar', 'Scripts', 'python.exe'),
		path.join(paths.packsDir, 'sidecar', 'bin', 'python'),
		path.join(paths.packsDir, 'speech', 'python.exe'),
		path.join(paths.packsDir, 'speech', 'Scripts', 'python.exe'),
	];
	for (const candidate of packPyCandidates) {
		if (existsSync(candidate)) {
			return { available: true, command: candidate, baseArgs: [], cwd, pythonExe: candidate, source: 'pack' };
		}
	}

	// What the app itself brings along (scripts/pack.mts): reading the screen, music and finding things in a video work without a download.
	const bundled = path.join(paths.resourcesDir, 'sidecar', 'python.exe');
	if (paths.packaged && existsSync(bundled)) return { available: true, command: bundled, baseArgs: [], cwd: paths.studioRoot, pythonExe: bundled, source: 'bundled' };

	const ignoreDev = paths.packaged || isTruthyEnv(env.CLS_IGNORE_DEV_SIDECAR);
	if (!ignoreDev) {
		const devVenvCandidates = [
			path.join(sidecarDir, '.venv', 'Scripts', 'python.exe'),
			path.join(sidecarDir, '.venv', 'bin', 'python'),
			'D:\\ChumpsLabStudio\\envs\\sidecar\\Scripts\\python.exe',
		];
		for (const candidate of devVenvCandidates) {
			if (existsSync(candidate)) {
				return { available: true, command: candidate, baseArgs: [], cwd, pythonExe: candidate, source: 'dev-venv' };
			}
		}
		if (existsSync(path.join(sidecarDir, 'pyproject.toml'))) {
			return {
				available: true,
				command: 'uv',
				baseArgs: ['run', '--no-sync', 'python'],
				cwd: sidecarDir,
				pythonExe: null,
				source: 'dev-uv',
			};
		}
	}

	return { available: false, command: '', baseArgs: [], cwd, pythonExe: null, source: 'missing' };
}

export function buildSidecarEnv(
	runner: SidecarRunnerInfo,
	paths: AppPaths,
	extra?: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
	const sidecarSrc = path.join(paths.repoRoot, 'sidecar', 'src');
	const prevPyPath = process.env.PYTHONPATH;
	const pyPath = existsSync(sidecarSrc)
		? prevPyPath
			? `${sidecarSrc}${path.delimiter}${prevPyPath}`
			: sidecarSrc
		: prevPyPath;

	const base: NodeJS.ProcessEnv = {
		...process.env,
		CLS_STUDIO_ROOT: paths.studioRoot,
		CLS_CONFIG_DIR: paths.configDir,
		CLS_NO_AUTO_DOWNLOAD: '1',
		HF_HUB_OFFLINE: '1',
		TEMP: paths.tmpDir,
		TMP: paths.tmpDir,
		PYTHONIOENCODING: 'utf-8',
		...(pyPath && runner.source !== 'bundled' ? { PYTHONPATH: pyPath } : {}),
		// The app folder may be read-only, somebody else's Python must not mix in, and the libraries for graphics cards are not part of it.
		...(runner.source === 'bundled' ? { PYTHONPATH: undefined, PYTHONHOME: undefined, PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1', CLS_FORCE_CPU: '1' } : {}),
	};
	if (extra) {
		for (const [k, v] of Object.entries(extra)) {
			if (v !== undefined) base[k] = v;
		}
	}
	return base;
}

function readPackReceipt(paths: AppPaths, packId: PackId): PackView['installedReceipt'] {
	const file = path.join(paths.packsDir, packId, 'pack.json');
	if (!existsSync(file)) return null;
	try {
		return JSON.parse(readFileSync(file, 'utf8')) as PackView['installedReceipt'];
	} catch {
		return null;
	}
}

function directoryHasFiles(dir: string, ext?: string): boolean {
	if (!existsSync(dir)) return false;
	try {
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, ent.name);
			if (ent.isFile() && (!ext || ent.name.toLowerCase().endsWith(ext))) return true;
			if (ent.isDirectory() && directoryHasFiles(full, ext)) return true;
		}
	} catch {
		return false;
	}
	return false;
}

function devVenvHasDist(runner: SidecarRunnerInfo, packageStem: string): boolean {
	if (!runner.pythonExe) return false;
	const venvRoot = path.dirname(path.dirname(runner.pythonExe));
	const siteDirs = [
		path.join(venvRoot, 'Lib', 'site-packages'),
		path.join(venvRoot, 'lib', 'site-packages'),
	];
	for (const site of siteDirs) {
		if (!existsSync(site)) continue;
		try {
			const hit = readdirSync(site).some((name) => name.toLowerCase().startsWith(packageStem.toLowerCase()));
			if (hit) return true;
		} catch {
			// continue
		}
	}
	return false;
}

function findDevRapidOcrModelsDir(runner: SidecarRunnerInfo): string | null {
	if (!runner.pythonExe) return null;
	const venvRoot = path.dirname(path.dirname(runner.pythonExe));
	const candidates = [
		path.join(path.dirname(runner.pythonExe), 'Lib', 'site-packages', 'rapidocr', 'models'), // the bundled Python has no Scripts folder
		path.join(venvRoot, 'Lib', 'site-packages', 'rapidocr', 'models'),
		path.join(venvRoot, 'lib', 'site-packages', 'rapidocr', 'models'),
	];
	for (const c of candidates) {
		if (directoryHasFiles(c, '.onnx')) return c;
	}
	return null;
}

function activeJobFor(packId: PackId): PackJobState {
	return activeJobs.get(packId) ?? { packId, state: 'idle', downloadedBytes: 0, totalBytes: 0, pct: 0 };
}

/** Perform zero-network, zero-spawn preflight verification for a single AI pack. */
export function preflightPack(packId: PackId, opts?: PathResolveOptions): PackPreflightResult {
	const def = AI_PACKS[packId];
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const runner = resolveSidecarRunner(opts);
	const offlineMode = isRuntimeOffline(opts);
	const freeDiskBytes = getFreeDiskBytes(paths.studioRoot);
	const targetDir = path.join(paths.studioRoot, def.targetSubdir);

	if (packId === 'kokoro-creator') {
		const allowCreator = isTruthyEnv(env.CLS_ALLOW_CREATOR_PACKS);
		if (paths.packaged && !allowCreator) {
			return {
				packId,
				ready: false,
				status: 'excluded',
				reason: 'excluded_from_core',
				message: def.excludedReason ?? 'Kokoro TTS is excluded from core builds.',
				pack: def,
				freeDiskBytes,
				offlineMode,
				runtimeAvailable: runner.available,
				runtimeSource: runner.source,
				modelDir: targetDir,
			};
		}
		const kokoroReady =
			runner.available &&
			KOKORO_FILES.every((f) => existsSync(path.join(targetDir, f)));
		return {
			packId,
			ready: kokoroReady,
			status: kokoroReady ? 'ready' : 'missing',
			reason: kokoroReady ? 'ready' : runner.available ? 'missing_model' : 'missing_runtime',
			message: kokoroReady
				? 'Kokoro TTS creator pack is present.'
				: 'Kokoro TTS is an optional creator-only pack (excluded from core commercial builds due to GPL dependencies).',
			pack: def,
			freeDiskBytes,
			offlineMode,
			runtimeAvailable: runner.available,
			runtimeSource: runner.source,
			modelDir: targetDir,
		};
	}

	if (packId === 'speech') {
		// Somebody who listens with Whisper does not need the Parakeet model.
		const whisper = findWhisper({}, opts);
		if (whisper.chosen) {
			const ready = runner.available && whisper.ready;
			return { packId, ready, status: ready ? 'ready' : 'missing', reason: ready ? 'ready' : runner.available ? 'missing_model' : 'missing_runtime', message: ready ? `${whisper.message.replace(/^Ready: /, '')} listens (whisper.cpp, MIT)${/\.en\b/.test(whisper.model ?? '') ? '. It knows English only; for other languages install this pack, or choose a larger Whisper model in the settings' : ''}.` : runner.available ? `Whisper is chosen in the settings. ${whisper.message}` : 'The AI sidecar runtime is not installed.', pack: def, freeDiskBytes, offlineMode, runtimeAvailable: runner.available, runtimeSource: runner.source, modelDir: whisper.model ? path.dirname(whisper.model) : targetDir };
		}
		const hasCommon = PARAKEET_COMMON.every((f) => existsSync(path.join(targetDir, f)));
		const hasInt8 = hasCommon && PARAKEET_INT8.every((f) => existsSync(path.join(targetDir, f)));
		const hasFp32 = hasCommon && PARAKEET_FP32.every((f) => existsSync(path.join(targetDir, f)));
		const hasModels = hasInt8 || hasFp32;
		const ready = runner.available && hasModels;
		const missingFiles = !hasModels
			? [...PARAKEET_COMMON, ...PARAKEET_INT8].filter((f) => !existsSync(path.join(targetDir, f)))
			: [];
		const reason = ready ? 'ready' : !runner.available ? 'missing_runtime' : 'missing_model';
		const message = ready
			? `Speech pack ready (${hasInt8 ? 'int8' : 'fp32'}).`
			: !runner.available
				? `Speech-to-Text AI pack runtime is not installed. Download ${def.name} (${formatBytesHuman(def.downloadBytes)}, ${def.license.spdx}) or import an .srt subtitle file manually.`
				: `Speech-to-Text model weights (Parakeet TDT v3) are missing from ${targetDir}. Install the ${def.name} pack (${formatBytesHuman(def.downloadBytes)}, ${def.license.spdx}) or import an .srt file manually.`;

		return {
			packId,
			ready,
			status: ready ? 'ready' : 'missing',
			reason,
			message,
			pack: def,
			freeDiskBytes,
			offlineMode,
			runtimeAvailable: runner.available,
			runtimeSource: runner.source,
			modelDir: targetDir,
			variant: hasInt8 && hasFp32 ? 'fp32+int8' : hasInt8 ? 'int8' : hasFp32 ? 'fp32' : undefined,
			missingFiles,
		};
	}

	if (packId === 'ocr') {
		const ignoreDev = paths.packaged || isTruthyEnv(env.CLS_IGNORE_DEV_SIDECAR);
		const customOcrDir = env.CLS_OCR_MODELS_DIR?.trim() ? path.resolve(env.CLS_OCR_MODELS_DIR.trim()) : targetDir;
		const hasStudioModels = directoryHasFiles(customOcrDir, '.onnx') || !!readPackReceipt(paths, 'ocr');
		const devRapidDir = !ignoreDev || runner.source === 'bundled' ? findDevRapidOcrModelsDir(runner) : null;
		const hasModels = hasStudioModels || !!devRapidDir;
		const ready = runner.available && hasModels;
		const reason = ready ? 'ready' : !runner.available ? 'missing_runtime' : 'missing_model';
		const message = ready
			? 'Screen OCR pack is ready.'
			: !runner.available
				? `Screen OCR AI pack is not installed (${formatBytesHuman(def.downloadBytes)}, ${def.license.spdx}). Install it from Settings or when prompted.`
				: `Screen OCR models (RapidOCR) are missing from ${customOcrDir}. Install ${def.name} (${formatBytesHuman(def.downloadBytes)}, ${def.license.spdx}) to run OCR features.`;

		return {
			packId,
			ready,
			status: ready ? 'ready' : 'missing',
			reason,
			message,
			pack: def,
			freeDiskBytes,
			offlineMode,
			runtimeAvailable: runner.available,
			runtimeSource: runner.source,
			modelDir: hasStudioModels ? customOcrDir : devRapidDir ?? customOcrDir,
		};
	}

	// cuda
	const ignoreDev = paths.packaged || isTruthyEnv(env.CLS_IGNORE_DEV_SIDECAR);
	const hasPackCuda = !!readPackReceipt(paths, 'cuda') || directoryHasFiles(targetDir, '.dll');
	const hasDevCuda = !ignoreDev && runner.available && devVenvHasDist(runner, 'onnxruntime_gpu');
	const ready = runner.available && (hasPackCuda || hasDevCuda);
	return {
		packId,
		ready,
		status: ready ? 'ready' : 'missing',
		reason: ready ? 'ready' : !runner.available ? 'missing_runtime' : 'missing_model',
		message: ready
			? 'NVIDIA CUDA acceleration add-on is ready.'
			: `NVIDIA CUDA acceleration add-on is not installed (${formatBytesHuman(def.downloadBytes)}). CPU mode works without it.`,
		pack: def,
		freeDiskBytes,
		offlineMode,
		runtimeAvailable: runner.available,
		runtimeSource: runner.source,
		modelDir: targetDir,
	};
}

export function getPacksSummary(opts?: PathResolveOptions): PacksSummary {
	const statusOf = (id: PackId): PackStatus => {
		const job = activeJobFor(id);
		if (job.state === 'downloading' || job.state === 'verifying' || job.state === 'extracting') return job.state;
		return preflightPack(id, opts).status;
	};
	return {
		speech: statusOf('speech'),
		ocr: statusOf('ocr'),
		cuda: statusOf('cuda'),
		kokoroCreator: statusOf('kokoro-creator'),
	};
}

export function getPacksSnapshot(opts?: PathResolveOptions): PacksSnapshot {
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const runner = resolveSidecarRunner(opts);
	const offlineMode = isRuntimeOffline(opts);
	const freeDiskBytes = getFreeDiskBytes(paths.studioRoot);
	const settings = loadSettings(opts);
	const secrets = getSecretStatus(opts);
	const cloudConfigured = Object.values(secrets.configured).some(Boolean);
	const aiConfigured =
		settings.aiMode === 'off'
			? false
			: settings.aiMode === 'cloud'
				? !offlineMode && cloudConfigured
				: !!settings.localModelUrl.trim() || (!offlineMode && cloudConfigured);

	const packs: PackView[] = ALL_PACK_IDS.map((id) => {
		const pre = preflightPack(id, opts);
		const job = { ...activeJobFor(id) };
		const receipt = readPackReceipt(paths, id);
		let status: PackStatus = pre.status;
		if (job.state === 'downloading' || job.state === 'verifying' || job.state === 'extracting') status = job.state;
		else if (job.state === 'failed' && !pre.ready) status = 'error';
		return {
			...pre,
			status,
			job,
			installedReceipt: receipt,
		};
	});

	return {
		studioRoot: paths.studioRoot,
		freeDiskBytes,
		offlineMode,
		manifestConfigured: !!(env.CLS_PACK_MANIFEST_URL?.trim() || BUILTIN_PACK_MANIFEST_URL),
		runtime: {
			available: runner.available,
			source: runner.source,
		},
		packs,
		summary: {
			speech: packs.find((p) => p.packId === 'speech')?.status ?? 'missing',
			ocr: packs.find((p) => p.packId === 'ocr')?.status ?? 'missing',
			cuda: packs.find((p) => p.packId === 'cuda')?.status ?? 'missing',
			kokoroCreator: packs.find((p) => p.packId === 'kokoro-creator')?.status ?? 'excluded',
		},
		ai: {
			mode: settings.aiMode,
			localModelUrl: settings.localModelUrl,
			cloudProvider: settings.cloudProvider,
			cloudConfigured,
			offlineMode,
			configured: aiConfigured,
		},
	};
}

// ------------------------------------------------------------------ Safe pure-Node ZIP extractor

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

/**
 * Safely extract a `.zip` archive (methods 0=store, 8=deflate) into `destDir`.
 * Rejects path traversal (`..`), absolute/drive paths, and zip symlinks.
 */
export function extractZipSafe(zipPath: string, destDir: string): string[] {
	const buf = readFileSync(zipPath);
	if (buf.length < 22) throw new Error('Pack archive is empty or truncated.');

	const minOffset = Math.max(0, buf.length - 65557);
	let eocdOffset = -1;
	for (let i = buf.length - 22; i >= minOffset; i--) {
		if (buf.readUInt32LE(i) === EOCD_SIG) {
			const commentLen = buf.readUInt16LE(i + 20);
			if (i + 22 + commentLen === buf.length) {
				eocdOffset = i;
				break;
			}
		}
	}
	if (eocdOffset < 0) throw new Error('Pack archive is not a valid ZIP file (missing EOCD).');

	const entryCount = buf.readUInt16LE(eocdOffset + 10);
	const cdOffset = buf.readUInt32LE(eocdOffset + 16);
	const destRoot = path.resolve(destDir);
	mkdirSync(destRoot, { recursive: true });
	const destPrefix = destRoot.endsWith(path.sep) ? destRoot : destRoot + path.sep;

	const written: string[] = [];
	let ptr = cdOffset;
	for (let i = 0; i < entryCount; i++) {
		if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== CD_SIG) {
			throw new Error('Pack archive has a malformed ZIP central directory.');
		}
		const compression = buf.readUInt16LE(ptr + 10);
		const compSize = buf.readUInt32LE(ptr + 20);
		const nameLen = buf.readUInt16LE(ptr + 28);
		const extraLen = buf.readUInt16LE(ptr + 30);
		const commentLen = buf.readUInt16LE(ptr + 32);
		const extAttrs = buf.readUInt32LE(ptr + 38);
		const localOff = buf.readUInt32LE(ptr + 42);
		const rawName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
		ptr += 46 + nameLen + extraLen + commentLen;

		if (!rawName || rawName.endsWith('/') || rawName.endsWith('\\')) continue;
		if ((extAttrs >>> 16 & 0o170000) === 0o120000) {
			throw new Error(`Refusing symlink entry inside pack archive: ${rawName}`);
		}
		const norm = rawName.replace(/\\/g, '/');
		if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) {
			throw new Error(`Refusing absolute entry path inside pack archive: ${rawName}`);
		}
		const parts = norm.split('/').filter(Boolean);
		if (parts.some((p) => p === '.' || p === '..')) {
			throw new Error(`Refusing unsafe path traversal entry inside pack archive: ${rawName}`);
		}
		const outPath = path.resolve(destRoot, ...parts);
		if (!outPath.startsWith(destPrefix)) {
			throw new Error(`Refusing escaped entry path inside pack archive: ${rawName}`);
		}

		if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== LFH_SIG) {
			throw new Error(`Malformed local header for ZIP entry: ${rawName}`);
		}
		const lfNameLen = buf.readUInt16LE(localOff + 26);
		const lfExtraLen = buf.readUInt16LE(localOff + 28);
		const dataStart = localOff + 30 + lfNameLen + lfExtraLen;
		const dataEnd = dataStart + compSize;
		if (dataEnd > buf.length) {
			throw new Error(`Truncated data for ZIP entry: ${rawName}`);
		}
		const compressedSlice = buf.subarray(dataStart, dataEnd);
		let data: Buffer;
		if (compression === 0) {
			data = compressedSlice;
		} else if (compression === 8) {
			data = inflateRawSync(compressedSlice);
		} else {
			throw new Error(`Unsupported ZIP compression method ${compression} for ${rawName}`);
		}

		mkdirSync(path.dirname(outPath), { recursive: true });
		writeFileSync(outPath, data);
		written.push(norm);
	}
	return written;
}

function copyTreeMerge(srcDir: string, destDir: string): string[] {
	const copied: string[] = [];
	mkdirSync(destDir, { recursive: true });
	for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
		const s = path.join(srcDir, ent.name);
		const d = path.join(destDir, ent.name);
		if (ent.isDirectory()) {
			copied.push(...copyTreeMerge(s, d));
		} else if (ent.isFile()) {
			const tmp = `${d}.tmp.${process.pid}`;
			copyFileSync(s, tmp);
			renameSync(tmp, d);
			copied.push(d);
		}
	}
	return copied;
}

// ------------------------------------------------------------------ Opt-in streaming downloader & manifest signing

export const PACK_MANIFEST_DOMAIN = 'cls-pack-manifest-v1\n';
export const PACK_MANIFEST_KEY_ID = 'cls-packs-v1';
/** Populated at release packaging once hosted pack CDN & Ed25519 signing key are approved (T-0033). */
export const BUILTIN_PACK_MANIFEST_URL = '';
export const PACK_MANIFEST_PUBLIC_KEY_PEM = '';

export interface PackManifestEntry {
	url: string;
	sha256: string;
	version?: string;
	sizeBytes?: number;
}

export interface PackManifestPayload {
	version?: string;
	issuedAt?: string;
	packs: Partial<Record<PackId, PackManifestEntry>>;
}

export interface SignedPackManifest {
	schemaVersion: 1;
	manifest: PackManifestPayload;
	signature: {
		algorithm: 'ed25519';
		keyId: string;
		value: string;
	};
}

const activeJobs = new Map<PackId, PackJobState>();
const activeAborts = new Map<PackId, AbortController>();

export interface InstallPackRequest {
	packId: PackId;
	acceptedLicense: boolean;
	downloadUrl?: string;
	sha256?: string;
	manifestUrl?: string;
	version?: string;
}

export interface PackInstallOptions extends PathResolveOptions {
	emit?: (e: unknown) => void;
	/** Internal/test hook representing the compiled built-in manifest URL (never exposed over HTTP). */
	builtinManifestUrl?: string;
	/** Internal/test hook overriding `PACK_MANIFEST_PUBLIC_KEY_PEM` (never exposed over HTTP). */
	manifestPublicKeyPem?: string;
}

interface ResolvedPackSource {
	url: string;
	sha256: string;
	version?: string;
	sizeBytes?: number;
}

function normalizeSha256(s: string | undefined): string {
	return (s ?? '').trim().toLowerCase().replace(/^sha256:/, '');
}

function canonicalizeJson(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item))).join(',')}]`;
	const obj = value as Record<string, unknown>;
	return `{${Object.keys(obj)
		.filter((k) => obj[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`)
		.join(',')}}`;
}

/** Deterministic domain-separated byte representation signed by Ed25519. */
export function canonicalizePackManifest(manifest: PackManifestPayload): Buffer {
	return Buffer.from(PACK_MANIFEST_DOMAIN + canonicalizeJson(manifest), 'utf8');
}

/** Sign a pack manifest payload with an Ed25519 private key (PEM string or KeyObject). */
export function signPackManifest(
	manifest: PackManifestPayload,
	privateKeyPem: string | KeyObject,
	keyId = PACK_MANIFEST_KEY_ID,
): SignedPackManifest {
	const sig = sign(null, canonicalizePackManifest(manifest), privateKeyPem).toString('base64');
	return {
		schemaVersion: 1,
		manifest,
		signature: {
			algorithm: 'ed25519',
			keyId,
			value: sig,
		},
	};
}

/**
 * Verify a downloaded pack manifest JSON document.
 * Packaged builds (`requireSignature: true`) refuse unsigned manifests, invalid/tampered
 * Ed25519 signatures, or missing verification keys.
 */
export function verifyPackManifest(
	rawDoc: unknown,
	opts: { publicKeyPem?: string; requireSignature: boolean },
): PackManifestPayload {
	if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
		throw new Error('Pack manifest is not a valid JSON object.');
	}
	const doc = rawDoc as Record<string, unknown>;
	if ('manifest' in doc || 'signature' in doc) {
		const manifest = doc.manifest as PackManifestPayload | undefined;
		const sig = doc.signature as Record<string, unknown> | undefined;
		if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || !manifest.packs || typeof manifest.packs !== 'object') {
			throw new Error('Signed pack manifest is missing its manifest.packs object.');
		}
		if (!sig || typeof sig !== 'object') {
			if (opts.requireSignature) {
				throw new Error('Pack manifest is unsigned; packaged builds require a valid Ed25519 signature.');
			}
			return manifest;
		}
		if (sig.algorithm !== 'ed25519' || typeof sig.value !== 'string' || !sig.value.trim()) {
			throw new Error('Pack manifest signature verification failed (unsupported signature format).');
		}
		const pem = (opts.publicKeyPem ?? PACK_MANIFEST_PUBLIC_KEY_PEM).trim();
		if (!pem) {
			throw new Error('Pack manifest signing key is not configured in this build (awaiting release key setup in T-0033).');
		}
		let valid = false;
		try {
			const sigBuf = Buffer.from(sig.value.trim(), 'base64');
			if (sigBuf.length === 64) {
				valid = verify(null, canonicalizePackManifest(manifest), createPublicKey(pem), sigBuf);
			}
		} catch {
			valid = false;
		}
		if (!valid) {
			throw new Error('Pack manifest signature verification failed (manifest may be tampered or signed by an untrusted key).');
		}
		return manifest;
	}

	if (opts.requireSignature) {
		throw new Error('Pack manifest is unsigned; packaged builds require a valid Ed25519 signature.');
	}
	const packs = doc.packs as PackManifestPayload['packs'] | undefined;
	if (!packs || typeof packs !== 'object' || Array.isArray(packs)) {
		throw new Error('Pack manifest is missing its packs object.');
	}
	return { packs };
}

/**
 * Validate a pack manifest or archive URL: requires HTTPS everywhere (localhost/127.0.0.1/::1
 * permitted for local test fixtures), rejects embedded credentials, and enforces Strict Offline Mode.
 */
export function assertSafePackUrl(
	rawUrl: string,
	opts: { offlineMode: boolean; label: string },
): URL {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid ${opts.label}: ${rawUrl}`);
	}
	if (parsed.username || parsed.password) {
		throw new Error(`${opts.label} must not embed credentials.`);
	}
	const proto = parsed.protocol.toLowerCase();
	const local = isLocalHost(parsed.hostname);
	if (proto !== 'https:' && !(proto === 'http:' && local)) {
		throw new Error(`${opts.label} must use HTTPS (refused "${parsed.protocol}//${parsed.host || rawUrl}").`);
	}
	if (opts.offlineMode && !local) {
		throw new Error(
			'Strict Offline Mode is enabled: external AI pack downloads are blocked. Disable Strict Offline Mode in Settings (Ctrl+,) first.',
		);
	}
	return parsed;
}

/** Fetch a pack manifest or archive using manual redirects, validating HTTPS + offline policy on every hop. */
export async function fetchPackChecked(
	rawUrl: string,
	opts: { offlineMode: boolean; signal: AbortSignal; label: string; maxRedirects?: number },
): Promise<Response> {
	const maxRedirects = opts.maxRedirects ?? 5;
	let current = assertSafePackUrl(rawUrl, opts).href;
	for (let hop = 0; hop <= maxRedirects; hop++) {
		const res = await fetch(current, { redirect: 'manual', signal: opts.signal });
		if (res.status >= 300 && res.status < 400) {
			await res.body?.cancel().catch(() => undefined);
			const location = res.headers.get('location');
			if (!location) {
				throw new Error(`${opts.label} returned redirect (HTTP ${res.status}) with no Location header.`);
			}
			const nextHref = new URL(location, current).href;
			current = assertSafePackUrl(nextHref, opts).href;
			continue;
		}
		return res;
	}
	throw new Error(`${opts.label} exceeded maximum redirects (${maxRedirects}).`);
}

async function resolvePackDownloadSource(
	req: InstallPackRequest,
	offlineMode: boolean,
	opts?: PackInstallOptions,
): Promise<ResolvedPackSource> {
	const env = opts?.env ?? process.env;
	const paths = resolveAppPaths(opts);
	const allowDevOverrides = !paths.packaged || isTruthyEnv(env.CLS_PACK_DEV_OVERRIDES);

	let manifestUrl = '';
	if (!allowDevOverrides) {
		// Packaged lockdown: ignore all caller-supplied downloadUrl/sha256/manifestUrl and CLS_PACK_MANIFEST_URL.
		manifestUrl = (opts?.builtinManifestUrl ?? BUILTIN_PACK_MANIFEST_URL).trim();
		if (!manifestUrl) {
			throw new Error(
				'No signed pack manifest is configured in this build yet (hosted pack archives wait for release approval in T-0033). Use Import SRT Manually in Captions.',
			);
		}
	} else if (req.downloadUrl?.trim()) {
		const url = assertSafePackUrl(req.downloadUrl.trim(), { offlineMode, label: 'Pack download URL' }).href;
		const sha = normalizeSha256(req.sha256);
		if (!/^[a-f0-9]{64}$/.test(sha)) {
			throw new Error('Pack installation requires a valid 64-character SHA-256 checksum.');
		}
		return { url, sha256: sha, version: req.version };
	} else {
		manifestUrl =
			req.manifestUrl?.trim() ||
			env.CLS_PACK_MANIFEST_URL?.trim() ||
			opts?.builtinManifestUrl?.trim() ||
			BUILTIN_PACK_MANIFEST_URL.trim();
		if (!manifestUrl) {
			throw new Error(
				'No pack download server or local archive is configured in this build yet (hosted pack archives wait for release approval in T-0033). Use Import SRT Manually in Captions or configure a local pack archive.',
			);
		}
	}

	const r = await fetchPackChecked(manifestUrl, {
		offlineMode,
		signal: AbortSignal.timeout(10000),
		label: 'Pack manifest URL',
	});
	if (!r.ok) throw new Error(`Could not fetch pack manifest (HTTP ${r.status}).`);
	const rawDoc = await r.json();
	const verified = verifyPackManifest(rawDoc, {
		publicKeyPem: opts?.manifestPublicKeyPem ?? PACK_MANIFEST_PUBLIC_KEY_PEM,
		requireSignature: !allowDevOverrides,
	});

	const entry = verified.packs?.[req.packId];
	if (!entry?.url || !entry?.sha256) {
		throw new Error(`Pack "${req.packId}" is not available in the configured pack manifest.`);
	}
	const safeArchiveUrl = assertSafePackUrl(entry.url, { offlineMode, label: 'Pack archive URL' }).href;
	const sha = normalizeSha256(entry.sha256);
	if (!/^[a-f0-9]{64}$/.test(sha)) {
		throw new Error(`Pack manifest entry for "${req.packId}" is missing a valid SHA-256 checksum.`);
	}
	return { url: safeArchiveUrl, sha256: sha, version: entry.version, sizeBytes: entry.sizeBytes };
}

export function cancelPackInstall(packId: PackId): { ok: boolean; job: PackJobState } {
	const ctrl = activeAborts.get(packId);
	if (ctrl) {
		ctrl.abort();
		activeAborts.delete(packId);
	}
	const prev = activeJobFor(packId);
	const cancelled: PackJobState = {
		...prev,
		packId,
		state: 'cancelled',
		finishedAt: Date.now(),
		error: 'Download cancelled.',
	};
	activeJobs.set(packId, cancelled);
	return { ok: true, job: cancelled };
}

/**
 * Start an explicit, opt-in AI pack installation (never invoked automatically).
 * Streams the archive, verifies SHA-256, extracts safely in staging, and writes an atomic receipt.
 */
export async function startPackInstall(
	req: InstallPackRequest,
	opts?: PackInstallOptions,
): Promise<{ ok: boolean; job: PackJobState; error?: string; preflight?: PackPreflightResult }> {
	const pack = AI_PACKS[req.packId];
	const emit = opts?.emit;
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const offlineMode = isRuntimeOffline(opts);

	const fail = (message: string, state: 'failed' | 'cancelled' = 'failed') => {
		const cur = activeJobFor(req.packId);
		const failed: PackJobState = {
			...cur,
			packId: req.packId,
			state,
			error: message,
			finishedAt: Date.now(),
		};
		activeJobs.set(req.packId, failed);
		emit?.({ type: 'pack', job: failed });
		return { ok: false, job: failed, error: message };
	};

	if (!pack) return fail(`Unknown AI pack: ${String(req.packId)}`);
	if (req.acceptedLicense !== true) {
		return fail(`Please review and accept the ${pack.license.spdx} licence before installing ${pack.name}.`);
	}
	if (req.packId === 'kokoro-creator' && !isTruthyEnv(env.CLS_ALLOW_CREATOR_PACKS)) {
		return fail(pack.excludedReason ?? 'Kokoro TTS is excluded from core builds.');
	}

	const inFlight = activeJobs.get(req.packId);
	if (inFlight && (inFlight.state === 'downloading' || inFlight.state === 'verifying' || inFlight.state === 'extracting')) {
		return { ok: true, job: { ...inFlight } };
	}

	let resolved: ResolvedPackSource;
	try {
		resolved = await resolvePackDownloadSource(req, offlineMode, opts);
	} catch (err) {
		return fail(err instanceof Error ? err.message : String(err));
	}

	let parsedUrl: URL;
	try {
		parsedUrl = assertSafePackUrl(resolved.url, { offlineMode, label: 'Pack archive URL' });
	} catch (err) {
		return fail(err instanceof Error ? err.message : String(err));
	}
	const freeBytes = getFreeDiskBytes(paths.studioRoot);
	const requiredBytes = resolved.sizeBytes && resolved.sizeBytes < pack.diskBytes
		? Math.max(resolved.sizeBytes * 2, 1024 * 1024)
		: pack.diskBytes + 256 * 1024 * 1024;
	if (freeBytes !== null && freeBytes < requiredBytes) {
		return fail(
			`Not enough free space on ${paths.studioRoot} (${formatBytesHuman(freeBytes)} free, need ${formatBytesHuman(requiredBytes)}).`,
		);
	}

	const dlDir = path.join(paths.packsDir, '.downloads');
	const stagingDir = path.join(paths.packsDir, '.staging', `${req.packId}-${Date.now()}`);
	const partPath = path.join(dlDir, `${req.packId}.part`);
	mkdirSync(dlDir, { recursive: true });
	rmSync(partPath, { force: true });

	const controller = new AbortController();
	activeAborts.set(req.packId, controller);
	const expectedTotal = resolved.sizeBytes ?? pack.downloadBytes;
	const job: PackJobState = {
		packId: req.packId,
		state: 'downloading',
		downloadedBytes: 0,
		totalBytes: expectedTotal,
		pct: 0,
		startedAt: Date.now(),
	};
	activeJobs.set(req.packId, job);
	emit?.({ type: 'pack', job: { ...job } });

	try {
		const res = await fetchPackChecked(resolved.url, {
			offlineMode,
			signal: controller.signal,
			label: 'Pack archive URL',
		});
		if (!res.ok) {
			throw new Error(`Download failed (HTTP ${res.status}).`);
		}
		const contentLen = Number(res.headers.get('content-length') || '0');
		if (Number.isFinite(contentLen) && contentLen > 0) {
			job.totalBytes = contentLen;
		}
		if (!res.body) {
			throw new Error('Server returned an empty download stream.');
		}

		const hash = createHash('sha256');
		const reader = res.body.getReader();
		let lastEmit = 0;
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				const chunk = Buffer.from(value);
				hash.update(chunk);
				appendFileSync(partPath, chunk);
				job.downloadedBytes += chunk.byteLength;
				job.pct = job.totalBytes > 0 ? Math.min(99, Math.round((job.downloadedBytes / job.totalBytes) * 100)) : 0;
				const now = Date.now();
				if (now - lastEmit > 150) {
					lastEmit = now;
					emit?.({ type: 'pack', job: { ...job } });
				}
			}
		} finally {
			reader.releaseLock();
		}

		if (controller.signal.aborted) {
			return fail('Download cancelled.', 'cancelled');
		}

		job.state = 'verifying';
		job.pct = 100;
		emit?.({ type: 'pack', job: { ...job } });

		const actualSha = hash.digest('hex').toLowerCase();
		if (actualSha !== resolved.sha256) {
			throw new Error('Checksum mismatch (SHA-256 verification failed). Download was discarded.');
		}
		job.sha256 = actualSha;

		job.state = 'extracting';
		emit?.({ type: 'pack', job: { ...job } });

		const extracted = extractZipSafe(partPath, stagingDir);
		if (!extracted.length) {
			throw new Error('Pack archive contained no extractable files.');
		}

		const targetDir = path.join(paths.studioRoot, pack.targetSubdir);
		const expectedLeaf = path.basename(targetDir);
		const nestedLeaf = path.join(stagingDir, expectedLeaf);
		const topEntries = readdirSync(stagingDir);
		const copyFrom =
			topEntries.length === 1 && topEntries[0] === expectedLeaf && existsSync(nestedLeaf) && statSync(nestedLeaf).isDirectory()
				? nestedLeaf
				: stagingDir;

		copyTreeMerge(copyFrom, targetDir);

		const receiptDir = path.join(paths.packsDir, req.packId);
		mkdirSync(receiptDir, { recursive: true });
		const receiptFile = path.join(receiptDir, 'pack.json');
		const receiptTmp = `${receiptFile}.tmp.${process.pid}`;
		writeFileSync(
			receiptTmp,
			JSON.stringify(
				{
					id: req.packId,
					version: resolved.version ?? '1',
					sha256: actualSha,
					license: pack.license.spdx,
					installedAt: new Date().toISOString(),
					source: parsedUrl.hostname,
					fileCount: extracted.length,
				},
				null,
				2,
			),
			'utf8',
		);
		renameSync(receiptTmp, receiptFile);

		job.state = 'ready';
		job.finishedAt = Date.now();
		emit?.({ type: 'pack', job: { ...job } });
		return { ok: true, job: { ...job }, preflight: preflightPack(req.packId, opts) };
	} catch (err) {
		const aborted = controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
		const msg = aborted ? 'Download cancelled.' : err instanceof Error ? err.message : String(err);
		return fail(msg, aborted ? 'cancelled' : 'failed');
	} finally {
		activeAborts.delete(req.packId);
		rmSync(partPath, { force: true });
		rmSync(stagingDir, { recursive: true, force: true });
	}
}

// ------------------------------------------------------------------ Clean Sidecar Error Mapping + Logs

export function appendSidecarLog(context: string, rawOutput: string, opts?: PathResolveOptions): string {
	const paths = resolveAppPaths(opts);
	const logPath = path.join(paths.logsDir, 'sidecar.log');
	try {
		const stamp = new Date().toISOString();
		const trimmed = (rawOutput || '').trim();
		if (trimmed) {
			appendRotatingLog(logPath, `\n[${stamp}] [${context}]\n${trimmed}\n`);
		}
	} catch {
		// Logging failures must never crash a request
	}
	return logPath;
}

/**
 * Convert raw sidecar stdout/stderr into a concise plain-English error for the UI,
 * logging any full traceback to `<logsDir>/sidecar.log` instead of exposing it.
 */
export function formatSidecarError(
	rawOutput: string,
	actionLabel: string,
	opts?: PathResolveOptions,
): { error: string; code?: string; packId?: PackId; logPath: string } {
	const logPath = appendSidecarLog(actionLabel, rawOutput, opts);
	const raw = (rawOutput || '').trim();

	for (const line of raw.split(/\r?\n/).reverse()) {
		const idx = line.indexOf('CLS_ERROR_JSON:');
		if (idx >= 0) {
			try {
				const parsed = JSON.parse(line.slice(idx + 'CLS_ERROR_JSON:'.length)) as {
					code?: string;
					packId?: PackId;
					message?: string;
				};
				if (parsed.message) {
					return {
						error: parsed.message,
						code: parsed.code,
						packId: parsed.packId,
						logPath,
					};
				}
			} catch {
				// continue to heuristic mapping
			}
		}
	}

	if (/CLS_OFFLINE_BLOCKED|OfflineBlocked|Strict Offline Mode/i.test(raw)) {
		const needsModel = /parakeet|onnx_asr|huggingface|MODEL_MISSING/i.test(raw);
		const needsOcr = /rapidocr/i.test(raw);
		return {
			error: needsModel
				? 'Transcription model is not installed locally and Strict Offline Mode blocks downloads. Install the Speech-to-Text pack or import an .srt file.'
				: needsOcr
					? 'Screen OCR model is not installed locally and Strict Offline Mode blocks downloads. Install the Screen OCR pack first.'
					: `${actionLabel} could not connect externally because Strict Offline Mode is enabled.`,
			code: needsModel || needsOcr ? 'PACK_MISSING' : 'OFFLINE_BLOCKED',
			packId: needsModel ? 'speech' : needsOcr ? 'ocr' : undefined,
			logPath,
		};
	}

	if (/MODEL_MISSING|LocalEntryNotFoundError|SnapshotDownload|parakeet-tdt|model weights.*missing/i.test(raw)) {
		return {
			error: 'Speech-to-Text model weights are missing. Install the Speech-to-Text pack (~640 MB, CC-BY-4.0) or import an .srt file.',
			code: 'PACK_MISSING',
			packId: 'speech',
			logPath,
		};
	}

	if (/CREATOR_PACK_EXCLUDED|kokoro_onnx|phonemizer|espeak/i.test(raw)) {
		return {
			error: 'Kokoro TTS is excluded from the core build due to GPL dependencies. Use system voices or the optional creator pack.',
			code: 'CREATOR_PACK_EXCLUDED',
			packId: 'kokoro-creator',
			logPath,
		};
	}

	if (/No module named ['"]rapidocr['"]|PACK_MISSING.*ocr|RapidOCR models.*missing/i.test(raw)) {
		return {
			error: 'Screen OCR pack (RapidOCR) is not installed. Install the Screen OCR pack before running OCR.',
			code: 'PACK_MISSING',
			packId: 'ocr',
			logPath,
		};
	}

	if (/No module named ['"](onnx_asr|onnxruntime)['"]|spawn uv ENOENT/i.test(raw)) {
		return {
			error: 'The AI sidecar runtime is not installed on this machine. Install the required AI pack first.',
			code: 'PACK_MISSING',
			packId: /transcrib/i.test(actionLabel) ? 'speech' : 'ocr',
			logPath,
		};
	}

	if (/cannot open video|invalid video dimensions/i.test(raw)) {
		return {
			error: `${actionLabel} could not read the source video file. Check that the media file exists and is playable.`,
			logPath,
		};
	}

	if (/Traceback \(most recent call last\)|^\s*File ".*", line \d+/m.test(raw)) {
		const lines = raw
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean)
			.filter((l) => !/^Traceback \(most recent call last\):?$/i.test(l) && !/^File ".*", line \d+/.test(l) && !/^~+\^+$/.test(l));
		const lastLine = lines.at(-1) ?? '';
		const clean = lastLine.replace(/^[A-Za-z0-9_.]+(?:Error|Exception):\s*/, '').trim();
		const safeDetail = clean && clean.length < 220 ? clean : 'Check Help / Logs (sidecar.log) for technical details.';
		return {
			error: `${actionLabel} could not finish: ${safeDetail}`,
			logPath,
		};
	}

	const compact = raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.slice(-2)
		.join(' ')
		.slice(0, 220);

	return {
		error: compact ? `${actionLabel} failed: ${compact}` : `${actionLabel} failed. See sidecar.log for details.`,
		logPath,
	};
}
