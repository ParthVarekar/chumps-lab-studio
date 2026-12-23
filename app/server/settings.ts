/**
 * Application settings, first-run storage picker metadata, DPAPI encrypted BYOK fallback, and Legal/Notices
 * loader for Chumps Lab Studio (T-0063).
 *
 * Plaintext API keys are NEVER written to config.json, studio.json, or log files.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { resolveAppPaths, type AppPaths, type PathResolveOptions } from '../shared/app-paths';

export type CloudProvider = 'openrouter' | 'openai' | 'anthropic' | 'custom';
export type AiMode = 'auto' | 'local' | 'cloud' | 'off';

export const CLOUD_PROVIDERS: readonly CloudProvider[] = ['openrouter', 'openai', 'anthropic', 'custom'] as const;

export const SECRET_ENV_VARS: Record<CloudProvider, readonly string[]> = {
	openrouter: ['CLS_OPENROUTER_API_KEY'],
	openai: ['CLS_OPENAI_API_KEY', 'OPENAI_API_KEY'],
	anthropic: ['CLS_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY'],
	custom: ['CLS_CUSTOM_API_KEY'],
};

export const AppSettingsZ = z.object({
	version: z.literal(1).default(1),
	setupCompleted: z.boolean().default(false),
	studioRoot: z.string().optional(),
	localModelUrl: z.string().default('http://127.0.0.1:8081'),
	localModelName: z.string().optional(),
	cloudProvider: z.enum(['openrouter', 'openai', 'anthropic', 'custom']).default('openrouter'),
	cloudBaseUrl: z.string().optional(),
	cloudModel: z.string().optional(),
	aiMode: z.enum(['auto', 'local', 'cloud', 'off']).default('auto'),
	offlineMode: z.boolean().default(false),
	/** Who listens: Parakeet (the speech pack), a whisper.cpp (whisper.ts), or by itself whichever is there. */
	speechEngine: z.enum(['auto', 'parakeet', 'whisper']).default('auto'),
	whisperProgram: z.string().optional(),
	whisperModel: z.string().optional(),
});

export type AppSettings = z.infer<typeof AppSettingsZ>;

export interface StorageDriveInfo {
	drive: string;
	targetPath: string;
	freeGb: number;
	totalGb: number;
	recommended: boolean;
}

export interface SecretStatus {
	backend: 'electron-safestorage' | 'win-dpapi' | 'env-only' | 'unavailable';
	dpapiAvailable: boolean;
	configured: Record<CloudProvider, boolean>;
	envConfigured: Record<CloudProvider, boolean>;
	updatedAt: Partial<Record<CloudProvider, string>>;
}

interface SecretEntry {
	backend?: string;
	cipher?: string;
	updatedAt?: string;
}

interface SecretsDoc {
	v: number;
	keys: Partial<Record<CloudProvider, SecretEntry>>;
}

const runtimeSecrets = new Map<string, string | null>();
const runtimeKey = (configDir: string, provider: CloudProvider) => `${path.resolve(configDir)}::${provider}`;

function atomicWriteJson(filePath: string, data: unknown): void {
	const dir = path.dirname(filePath);
	mkdirSync(dir, { recursive: true });
	const tmp = `${filePath}.tmp.${process.pid}`;
	writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
	renameSync(tmp, filePath);
}

/** Load user settings from `%APPDATA%\ChumpsLabStudio\config.json` (or CLS_CONFIG_DIR). */
export function loadSettings(opts?: PathResolveOptions): AppSettings {
	const paths = resolveAppPaths(opts);
	if (!existsSync(paths.configFile)) return AppSettingsZ.parse({});
	try {
		const raw = JSON.parse(readFileSync(paths.configFile, 'utf8'));
		const parsed = AppSettingsZ.safeParse(raw);
		if (parsed.success) return parsed.data;
	} catch {
		// Corrupted config falls back cleanly to safe defaults
	}
	return AppSettingsZ.parse({});
}

/** Merge & persist settings patch atomically into config.json. */
export function saveSettings(patch: Partial<AppSettings>, opts?: PathResolveOptions): AppSettings {
	const paths = resolveAppPaths(opts);
	const current = loadSettings(opts);
	const mergedInput: Record<string, unknown> = { ...current, ...patch, version: 1 };
	if (typeof patch.studioRoot === 'string') {
		const trimmed = patch.studioRoot.trim();
		if (trimmed) {
			const resolved = path.resolve(trimmed);
			mkdirSync(resolved, { recursive: true });
			mergedInput.studioRoot = resolved;
		} else {
			delete mergedInput.studioRoot;
		}
	}
	if (typeof patch.localModelUrl === 'string') {
		const clean = patch.localModelUrl.trim().replace(/\/+$/, '');
		mergedInput.localModelUrl = clean || 'http://127.0.0.1:8081';
	}
	if (typeof patch.cloudBaseUrl === 'string') {
		const clean = patch.cloudBaseUrl.trim().replace(/\/+$/, '');
		if (clean) mergedInput.cloudBaseUrl = clean;
		else delete mergedInput.cloudBaseUrl;
	}
	for (const k of ['whisperProgram', 'whisperModel'] as const) if (typeof patch[k] === 'string') { const clean = patch[k]!.trim().replace(/^"|"$/g, ''); if (clean) mergedInput[k] = clean; else delete mergedInput[k]; }
	const next = AppSettingsZ.parse(mergedInput);
	atomicWriteJson(paths.configFile, next);
	return next;
}

/** True only on clean first run when neither an explicit root, saved setting, nor legacy D:\ChumpsLabStudio exists. */
export function needsFirstRunPicker(opts?: PathResolveOptions): boolean {
	const env = opts?.env ?? process.env;
	if (/^(1|true|yes)$/i.test((env.CLS_FORCE_FIRST_RUN ?? '').trim())) return true;
	if (/^(1|true|yes)$/i.test((env.CLS_DISABLE_FIRST_RUN ?? '').trim())) return false;
	const settings = loadSettings(opts);
	if (settings.setupCompleted) return false;
	const paths = resolveAppPaths(opts);
	return paths.studioRootSource === 'localappdata';
}

/** Enumerate candidate drives with free disk space so first-run / settings can warn about tight C: drives. */
export function listStorageDrives(opts?: PathResolveOptions): StorageDriveInfo[] {
	const paths = resolveAppPaths(opts);
	const platform = opts?.platform ?? process.platform;
	const env = opts?.env ?? process.env;
	const homeDir = opts?.homeDir ?? os.homedir();
	const out: StorageDriveInfo[] = [];

	if (platform === 'win32') {
		const localAppData = env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local');
		const localDefault = env.CLS_DEFAULT_ROOT?.trim() || path.join(localAppData, 'ChumpsLabStudio');
		let cFree = 999;

		for (let code = 67; code <= 90; code++) {
			const letter = String.fromCharCode(code);
			const root = `${letter}:\\`;
			if (!existsSync(root)) continue;
			try {
				const st = statfsSync(root);
				const freeGb = Math.round(((st.bavail * st.bsize) / 1e9) * 10) / 10;
				const totalGb = Math.round(((st.blocks * st.bsize) / 1e9) * 10) / 10;
				if (totalGb < 1) continue;
				if (letter === 'C') cFree = freeGb;
				out.push({
					drive: `${letter}:`,
					targetPath: letter === 'C' ? localDefault : path.join(root, 'ChumpsLabStudio'),
					freeGb,
					totalGb,
					recommended: false,
				});
			} catch {
				// Skip unready removable drives
			}
		}
		if (out.length) {
			const nonC = out.filter((d) => d.drive !== 'C:').sort((a, b) => b.freeGb - a.freeGb);
			const best = cFree < 20 && nonC.length ? nonC[0] : (out.find((d) => d.drive === 'C:') ?? out[0]);
			best.recommended = true;
		}
	} else {
		try {
			const st = statfsSync(paths.studioRoot);
			out.push({
				drive: '/',
				targetPath: paths.studioRoot,
				freeGb: Math.round(((st.bavail * st.bsize) / 1e9) * 10) / 10,
				totalGb: Math.round(((st.blocks * st.bsize) / 1e9) * 10) / 10,
				recommended: true,
			});
		} catch {
			// Ignore statfs errors
		}
	}
	return out;
}

// ------------------------------------------------------------------ Encrypted BYOK secrets (Electron safeStorage / Windows DPAPI)
function secretsFile(opts?: PathResolveOptions): string {
	return path.join(resolveAppPaths(opts).configDir, 'secrets.bin');
}

function readSecretsDoc(opts?: PathResolveOptions): SecretsDoc {
	const file = secretsFile(opts);
	if (!existsSync(file)) return { v: 1, keys: {} };
	try {
		const raw = JSON.parse(readFileSync(file, 'utf8')) as SecretsDoc;
		if (raw && typeof raw === 'object' && raw.keys && typeof raw.keys === 'object') {
			return { v: 1, keys: { ...raw.keys } };
		}
	} catch {
		// Unreadable secrets file behaves as empty
	}
	return { v: 1, keys: {} };
}

function runWinDpapi(mode: 'protect' | 'unprotect', b64Input: string): string | null {
	if (process.platform !== 'win32') return null;
	const script =
		mode === 'protect'
			? [
					'Add-Type -AssemblyName System.Security',
					'$raw = [Console]::In.ReadToEnd().Trim()',
					'$bytes = [Convert]::FromBase64String($raw)',
					'$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
					'[Console]::Out.Write([Convert]::ToBase64String($enc))',
				].join('; ')
			: [
					'Add-Type -AssemblyName System.Security',
					'$raw = [Console]::In.ReadToEnd().Trim()',
					'$bytes = [Convert]::FromBase64String($raw)',
					'$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
					'[Console]::Out.Write([Convert]::ToBase64String($dec))',
				].join('; ');
	const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
		input: b64Input,
		encoding: 'utf8',
		windowsHide: true,
		timeout: 8000,
	});
	if (res.status !== 0 || !res.stdout) return null;
	return res.stdout.trim();
}

/** Set or clear an in-memory runtime API key (used by Electron IPC push & DPAPI route). */
export function setRuntimeSecret(provider: CloudProvider, plaintext: string | null, opts?: PathResolveOptions): void {
	const paths = resolveAppPaths(opts);
	const key = runtimeKey(paths.configDir, provider);
	runtimeSecrets.set(key, plaintext && plaintext.trim() ? plaintext.trim() : null);
}

/** Save an API key encrypted under current-user Windows DPAPI in `secrets.bin` (Node standalone fallback). */
export function saveNodeDpapiSecret(provider: CloudProvider, plaintext: string, opts?: PathResolveOptions): void {
	const trimmed = plaintext.trim();
	if (!trimmed) throw new Error('API key cannot be empty.');
	const b64Plain = Buffer.from(trimmed, 'utf8').toString('base64');
	const cipher = runWinDpapi('protect', b64Plain);
	if (!cipher) {
		throw new Error('Windows DPAPI encryption is unavailable on this host.');
	}
	const doc = readSecretsDoc(opts);
	doc.keys[provider] = {
		backend: 'win-dpapi',
		cipher,
		updatedAt: new Date().toISOString(),
	};
	atomicWriteJson(secretsFile(opts), doc);
	setRuntimeSecret(provider, trimmed, opts);
}

/** Remove a stored BYOK key from `secrets.bin` and runtime cache. */
export function clearNodeDpapiSecret(provider: CloudProvider, opts?: PathResolveOptions): void {
	const doc = readSecretsDoc(opts);
	if (doc.keys[provider]) {
		delete doc.keys[provider];
		atomicWriteJson(secretsFile(opts), doc);
	}
	setRuntimeSecret(provider, null, opts);
}

/** Read & decrypt a `win-dpapi` entry from `secrets.bin`, or check Electron-injected env/runtime cache. */
export function getSecretValue(provider: CloudProvider, opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	const rKey = runtimeKey(paths.configDir, provider);
	if (runtimeSecrets.has(rKey)) {
		return runtimeSecrets.get(rKey) ?? null;
	}

	const env = opts?.env ?? process.env;
	for (const varName of SECRET_ENV_VARS[provider]) {
		const v = env[varName]?.trim();
		if (v) return v;
	}

	const entry = readSecretsDoc(opts).keys[provider];
	if (entry?.backend === 'win-dpapi' && entry.cipher) {
		const b64Plain = runWinDpapi('unprotect', entry.cipher);
		if (b64Plain) {
			const val = Buffer.from(b64Plain, 'base64').toString('utf8').trim();
			if (val) {
				runtimeSecrets.set(rKey, val);
				return val;
			}
		}
	}
	return null;
}

/** Non-sensitive key status summary for Settings UI and health endpoints (never exposes plaintext). */
export function getSecretStatus(opts?: PathResolveOptions): SecretStatus {
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const doc = readSecretsDoc(opts);
	const configured = {} as Record<CloudProvider, boolean>;
	const envConfigured = {} as Record<CloudProvider, boolean>;
	const updatedAt: Partial<Record<CloudProvider, string>> = {};
	let hasElectronEntry = false;

	for (const prov of CLOUD_PROVIDERS) {
		const rKey = runtimeKey(paths.configDir, prov);
		const inRuntime = runtimeSecrets.has(rKey) ? !!runtimeSecrets.get(rKey) : undefined;
		const inEnv = SECRET_ENV_VARS[prov].some((k) => !!env[k]?.trim());
		const entry = doc.keys[prov];
		if (entry?.backend === 'electron-safestorage' && entry.cipher) hasElectronEntry = true;
		const inFile = !!(entry?.cipher && inRuntime !== null);
		envConfigured[prov] = inEnv;
		configured[prov] = inRuntime !== undefined ? inRuntime : (inEnv || inFile);
		if (entry?.updatedAt) updatedAt[prov] = entry.updatedAt;
	}

	const dpapiAvailable = process.platform === 'win32';
	const backend: SecretStatus['backend'] = hasElectronEntry
		? 'electron-safestorage'
		: dpapiAvailable
			? 'win-dpapi'
			: 'env-only';
	return { backend, dpapiAvailable, configured, envConfigured, updatedAt };
}

// ------------------------------------------------------------------ Legal Notices & Attributions (audit item #8)
function firstExisting(candidates: string[]): string | null {
	for (const c of candidates) {
		if (c && existsSync(c)) return c;
	}
	return null;
}

export function resolveThirdPartyNoticesPath(opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	return firstExisting([
		path.join(paths.resourcesDir, 'THIRD_PARTY_NOTICES.md'),
		path.join(paths.repoRoot, 'THIRD_PARTY_NOTICES.md'),
	]);
}

export function resolveMemeCreditsPath(opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	return firstExisting([
		path.join(paths.userLibraryDir, 'memes', 'CREDITS.md'),
		path.join(paths.bundledLibraryDir, 'memes', 'CREDITS.md'),
		path.join(paths.resourcesDir, 'library', 'memes', 'CREDITS.md'),
		path.join(paths.repoRoot, 'library', 'memes', 'CREDITS.md'),
	]);
}

export function resolveChromiumLicensesPath(opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	return firstExisting([
		path.join(path.dirname(process.execPath), 'LICENSES.chromium.html'),
		path.join(paths.resourcesDir, 'LICENSES.chromium.html'),
		path.join(paths.repoRoot, 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html'),
		path.join(paths.repoRoot, 'app', 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html'),
	]);
}

export interface NoticesPayload {
	thirdPartyNotices: { available: boolean; path: string | null; markdown: string };
	chromium: { available: boolean; sizeBytes: number; url: string; note: string };
	ccByCredits: { available: boolean; path: string | null; markdown: string; note: string };
	modelAttributions: Array<{
		id: string;
		name: string;
		license: string;
		source: string;
		attribution: string;
		notes: string;
	}>;
}

export function loadNotices(opts?: PathResolveOptions): NoticesPayload {
	const tpPath = resolveThirdPartyNoticesPath(opts);
	const memePath = resolveMemeCreditsPath(opts);
	const chrPath = resolveChromiumLicensesPath(opts);

	const tpMd = tpPath ? readFileSync(tpPath, 'utf8') : 'THIRD_PARTY_NOTICES.md not found in resources.';
	const memeMd = memePath
		? readFileSync(memePath, 'utf8')
		: 'Optional CC-BY sticker/reaction pack not installed on disk.';
	const chrSize = chrPath ? statSync(chrPath).size : 0;

	return {
		thirdPartyNotices: { available: !!tpPath, path: tpPath, markdown: tpMd },
		chromium: {
			available: !!chrPath,
			sizeBytes: chrSize,
			url: '/notices/chromium',
			note: 'Electron ships Chromium, Node.js, and ffmpeg.dll. Open /notices/chromium for the full upstream LICENSES.chromium.html notice bundle.',
		},
		ccByCredits: {
			available: !!memePath,
			path: memePath,
			markdown: memeMd,
			note: 'Bundled SFX library uses CC0-1.0 (attribution not required). Optional reaction stickers (library/memes) are CC-BY-4.0 and require credit in published descriptions or end cards.',
		},
		modelAttributions: [
			{
				id: 'parakeet-tdt-0.6b-v3',
				name: 'NVIDIA Parakeet TDT 0.6B v3 (ONNX)',
				license: 'CC-BY-4.0',
				source: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 · ONNX by istupakov/onnx-asr',
				attribution: 'Speech recognition powered by NVIDIA Parakeet TDT 0.6B v3 (NVIDIA NeMo), licensed under CC-BY-4.0. Training corpus includes LDC Fisher English.',
				notes: 'Optional downloaded AI Pack (never bundled in core installer).',
			},
			{
				id: 'rapidocr-ppocr',
				name: 'RapidOCR (PP-OCRv4 ONNX)',
				license: 'Apache-2.0',
				source: 'https://github.com/RapidAI/RapidOCR',
				attribution: 'Local screen text recognition powered by RapidOCR / PaddleOCR models (Apache-2.0).',
				notes: 'Optional AI Pack used for Clickless Smart Zoom and Pre-Export Secret/PII Inspector.',
			},
			{
				id: 'local-llm-byo',
				name: 'Local LLM (Qwen / OpenAI-compatible Server)',
				license: 'Apache-2.0 (model-dependent)',
				source: 'User-configured local server (default http://127.0.0.1:8081)',
				attribution: 'Connects to user-run llama.cpp, Ollama, or LM Studio instance; weights are never bundled in the installer.',
				notes: 'All prompts remain on-device when Strict Offline Mode is enabled.',
			},
		],
	};
}

export function buildSettingsSnapshot(opts?: PathResolveOptions): {
	settings: AppSettings;
	paths: Pick<AppPaths, 'studioRoot' | 'studioRootSource' | 'configFile' | 'packaged' | 'projectsDir'>;
	drives: StorageDriveInfo[];
	secrets: SecretStatus;
	needsFirstRun: boolean;
} {
	const paths = resolveAppPaths(opts);
	const settings = loadSettings(opts);
	return {
		settings,
		paths: {
			studioRoot: paths.studioRoot,
			studioRootSource: paths.studioRootSource,
			configFile: paths.configFile,
			packaged: paths.packaged,
			projectsDir: paths.projectsDir,
		},
		drives: listStorageDrives(opts),
		secrets: getSecretStatus(opts),
		needsFirstRun: needsFirstRunPicker(opts),
	};
}
