/**
 * Unified path & runtime resource resolver for Chumps Lab Studio (T-0062).
 *
 * Precedence for studioRoot (writable user data: projects, caches, logs, models, packs, user library):
 *   1. CLS_STUDIO_ROOT environment variable
 *   2. %APPDATA%\ChumpsLabStudio\config.json (`studioRoot`)
 *   3. Existing legacy D:\ChumpsLabStudio (auto-adopted when projects/, library/, or models/ exists)
 *   4. OS default user data directory (%LOCALAPPDATA%\ChumpsLabStudio on Windows)
 *
 * Read-only application assets resolve from CLS_RESOURCES_DIR (Electron `process.resourcesPath` when
 * packaged, defaulting to the repo root during local development).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type StudioRootSource = 'env' | 'settings' | 'adopted' | 'localappdata';

export interface PathResolveOptions {
	env?: Record<string, string | undefined>;
	platform?: NodeJS.Platform;
	homeDir?: string;
	/** Override the legacy auto-adoption root (pass '' to simulate a clean PC without D:\ChumpsLabStudio). */
	legacyRoot?: string;
	repoRoot?: string;
}

export interface AppPaths {
	studioRoot: string;
	studioRootSource: StudioRootSource;
	configDir: string;
	configFile: string;
	resourcesDir: string;
	repoRoot: string;
	packaged: boolean;
	projectsDir: string;
	cacheDir: string;
	tmpDir: string;
	logsDir: string;
	modelsDir: string;
	packsDir: string;
	userLibraryDir: string;
	bundledLibraryDir: string;
	webDistDir: string;
}

const APP_FOLDER_NAME = 'ChumpsLabStudio';
const DEFAULT_LEGACY_ROOT = 'D:\\ChumpsLabStudio';

function resolveConfigDirInternal(
	env: Record<string, string | undefined>,
	platform: NodeJS.Platform,
	homeDir: string,
): string {
	const override = env.CLS_CONFIG_DIR?.trim();
	if (override) return path.resolve(override);
	if (platform === 'win32') {
		const appData = env.APPDATA?.trim() || path.join(homeDir, 'AppData', 'Roaming');
		return path.join(appData, APP_FOLDER_NAME);
	}
	if (platform === 'darwin') {
		return path.join(homeDir, 'Library', 'Application Support', APP_FOLDER_NAME);
	}
	const xdg = env.XDG_CONFIG_HOME?.trim() || path.join(homeDir, '.config');
	return path.join(xdg, APP_FOLDER_NAME);
}

function resolveDefaultDataDirInternal(
	env: Record<string, string | undefined>,
	platform: NodeJS.Platform,
	homeDir: string,
): string {
	if (platform === 'win32') {
		const hidden = path.join(env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local'), APP_FOLDER_NAME);
		// The desktop app names the Videos folder: work belongs where people see it, and where uninstalling does not reach.
		const wanted = env.CLS_DEFAULT_ROOT?.trim();
		return wanted && !hasExistingStudioData(hidden) ? path.resolve(wanted) : hidden;
	}
	if (platform === 'darwin') {
		return path.join(homeDir, 'Library', 'Application Support', APP_FOLDER_NAME);
	}
	const xdgData = env.XDG_DATA_HOME?.trim() || path.join(homeDir, '.local', 'share');
	return path.join(xdgData, APP_FOLDER_NAME);
}

function readSettingsStudioRoot(configFile: string): string | null {
	if (!existsSync(configFile)) return null;
	try {
		const parsed = JSON.parse(readFileSync(configFile, 'utf8')) as { studioRoot?: unknown };
		if (typeof parsed?.studioRoot === 'string' && parsed.studioRoot.trim()) {
			return path.resolve(parsed.studioRoot.trim());
		}
	} catch {
		return null;
	}
	return null;
}

function hasExistingStudioData(dir: string): boolean {
	return (
		existsSync(path.join(dir, 'projects')) ||
		existsSync(path.join(dir, 'library')) ||
		existsSync(path.join(dir, 'models'))
	);
}

function moduleDir(): string {
	if (typeof import.meta !== 'undefined' && typeof import.meta.dirname === 'string') {
		return import.meta.dirname;
	}
	if (typeof __dirname === 'string') {
		return __dirname;
	}
	return process.cwd();
}

function findDevRepoRoot(startDir: string): string {
	let cur = path.resolve(startDir);
	for (let i = 0; i < 5; i++) {
		if (existsSync(path.join(cur, 'app', 'package.json')) && existsSync(path.join(cur, 'engine', 'package.json'))) {
			return cur;
		}
		const parent = path.dirname(cur);
		if (parent === cur) break;
		cur = parent;
	}
	return path.resolve(startDir, '..', '..');
}

export function resolveAppPaths(opts: PathResolveOptions = {}): AppPaths {
	const env = opts.env ?? process.env;
	const platform = opts.platform ?? process.platform;
	const homeDir = opts.homeDir ?? os.homedir();
	const packaged = /^(1|true|yes)$/i.test((env.CLS_PACKAGED ?? '').trim());
	const procResources = (process as { resourcesPath?: string }).resourcesPath;
	const envResources = env.CLS_RESOURCES_DIR?.trim();
	const devAnchorRoot = opts.repoRoot ? path.resolve(opts.repoRoot) : findDevRepoRoot(moduleDir());
	const resourcesDir = envResources
		? path.resolve(envResources)
		: (packaged && procResources ? path.resolve(procResources) : devAnchorRoot);
	const repoRoot = opts.repoRoot
		? path.resolve(opts.repoRoot)
		: (packaged ? resourcesDir : devAnchorRoot);

	const configDir = resolveConfigDirInternal(env, platform, homeDir);
	const configFile = path.join(configDir, 'config.json');

	const legacyCandidate = opts.legacyRoot !== undefined
		? opts.legacyRoot.trim()
		: env.CLS_LEGACY_ROOT?.trim() ?? (platform === 'win32' ? DEFAULT_LEGACY_ROOT : '');

	let studioRoot: string;
	let studioRootSource: StudioRootSource;

	const envRoot = env.CLS_STUDIO_ROOT?.trim();
	if (envRoot) {
		studioRoot = path.resolve(envRoot);
		studioRootSource = 'env';
	} else {
		const fromSettings = readSettingsStudioRoot(configFile);
		if (fromSettings) {
			studioRoot = fromSettings;
			studioRootSource = 'settings';
		} else if (legacyCandidate && hasExistingStudioData(legacyCandidate)) {
			studioRoot = path.resolve(legacyCandidate);
			studioRootSource = 'adopted';
		} else {
			studioRoot = path.resolve(resolveDefaultDataDirInternal(env, platform, homeDir));
			studioRootSource = 'localappdata';
		}
	}

	const userLibraryDir = path.join(studioRoot, 'library');
	const resLibrary = path.join(resourcesDir, 'library');
	const bundledLibraryDir = existsSync(resLibrary) ? resLibrary : userLibraryDir;

	const envDist = env.CLS_WEB_DIST?.trim();
	const asarDist = path.join(resourcesDir, 'app.asar', 'dist');
	const resDist = path.join(resourcesDir, 'dist');
	const devDist = path.join(repoRoot, 'app', 'dist');
	const webDistDir = envDist
		? path.resolve(envDist)
		: existsSync(asarDist)
			? asarDist
			: existsSync(resDist)
				? resDist
				: devDist;

	const cacheDir = path.join(studioRoot, 'cache');
	return {
		studioRoot,
		studioRootSource,
		configDir,
		configFile,
		resourcesDir,
		repoRoot,
		packaged,
		projectsDir: path.join(studioRoot, 'projects'),
		cacheDir,
		tmpDir: path.join(cacheDir, 'tmp'),
		logsDir: path.join(studioRoot, 'logs'),
		modelsDir: path.join(studioRoot, 'models'),
		packsDir: path.join(studioRoot, 'packs'),
		userLibraryDir,
		bundledLibraryDir,
		webDistDir,
	};
}

export const getAppPaths = (opts?: PathResolveOptions) => resolveAppPaths(opts);
export const getStudioRoot = (opts?: PathResolveOptions) => resolveAppPaths(opts).studioRoot;
export const getConfigDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).configDir;
export const getConfigFile = (opts?: PathResolveOptions) => resolveAppPaths(opts).configFile;
export const getResourcesDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).resourcesDir;
export const getProjectsDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).projectsDir;
export const getCacheDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).cacheDir;
export const getTmpDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).tmpDir;
export const getLogsDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).logsDir;
export const getModelsDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).modelsDir;
export const getPacksDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).packsDir;
export const getUserLibraryDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).userLibraryDir;
export const getBundledLibraryDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).bundledLibraryDir;
export const getWebDistDir = (opts?: PathResolveOptions) => resolveAppPaths(opts).webDistDir;

export function resolveLibraryAssetDir(sub: 'sfx' | 'memes' | 'icons' | 'elements', opts?: PathResolveOptions): string {
	const paths = resolveAppPaths(opts);
	const userSub = path.join(paths.userLibraryDir, sub);
	const bundledSub = path.join(paths.bundledLibraryDir, sub);
	if (existsSync(path.join(userSub, 'catalog.json')) || existsSync(userSub)) return userSub;
	return bundledSub;
}

export function resolveIconsJsonPath(opts?: PathResolveOptions): string {
	const paths = resolveAppPaths(opts);
	const candidates = [
		path.join(paths.resourcesDir, 'library', 'simple-icons.json'),
		path.join(paths.repoRoot, 'node_modules', '@iconify-json', 'simple-icons', 'icons.json'),
		path.join(paths.repoRoot, 'app', 'node_modules', '@iconify-json', 'simple-icons', 'icons.json'),
	];
	for (const candidate of candidates) {
		if (existsSync(candidate)) return candidate;
	}
	return candidates[1];
}

export function resolveFfmpegBinary(name: 'ffmpeg' | 'ffprobe', opts?: PathResolveOptions): string {
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const platform = opts?.platform ?? process.platform;
	const override = env[name === 'ffmpeg' ? 'CLS_FFMPEG' : 'CLS_FFPROBE']?.trim();
	if (override) return override;
	const exe = platform === 'win32' ? `${name}.exe` : name;
	const candidates = [
		path.join(paths.resourcesDir, 'bin', exe),
		path.join(paths.repoRoot, 'app', 'bin', exe),
	];
	for (const candidate of candidates) {
		if (existsSync(candidate)) return candidate;
	}
	return name;
}

export function resolveRemotionBundleDir(opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const envBundle = env.CLS_REMOTION_BUNDLE?.trim();
	if (envBundle) {
		return existsSync(path.join(envBundle, 'index.html')) ? path.resolve(envBundle) : null;
	}
	const packagedBundle = path.join(paths.resourcesDir, 'remotion-bundle');
	if (existsSync(path.join(packagedBundle, 'index.html'))) {
		return packagedBundle;
	}
	const wantStagedPrebuilt =
		(!opts?.env && process.env.CLS_BUNDLED_SERVER === '1') ||
		env.CLS_BUNDLED_SERVER === '1' ||
		/^(1|true|yes)$/i.test((env.CLS_USE_PREBUILT_BUNDLE ?? '').trim());
	if (!paths.packaged && !env.CLS_RESOURCES_DIR?.trim() && wantStagedPrebuilt) {
		const stagedBundle = path.join(paths.repoRoot, 'app', 'build-resources', 'remotion-bundle');
		if (existsSync(path.join(stagedBundle, 'index.html'))) {
			return stagedBundle;
		}
	}
	return null;
}

export function resolveRemotionBrowser(opts?: PathResolveOptions): string | null {
	const paths = resolveAppPaths(opts);
	const env = opts?.env ?? process.env;
	const platform = opts?.platform ?? process.platform;
	const override = env.CLS_BROWSER_EXECUTABLE?.trim();
	if (override) {
		return existsSync(override) ? path.resolve(override) : null;
	}

	const exeName = platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
	const walk = (dir: string, depth = 0): string | null => {
		if (depth > 4 || !existsSync(dir)) return null;
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, ent.name);
			if (ent.isFile() && ent.name === exeName) return full;
			if (ent.isDirectory()) {
				const hit = walk(full, depth + 1);
				if (hit) return hit;
			}
		}
		return null;
	};

	const strictBundled = paths.packaged || /^(1|true|yes)$/i.test((env.CLS_STRICT_BUNDLED_BROWSER ?? '').trim());
	const roots = [
		path.join(paths.resourcesDir, 'chrome-headless-shell'),
		...(strictBundled
			? []
			: [
				...(!env.CLS_RESOURCES_DIR?.trim() ? [path.join(paths.repoRoot, 'app', 'build-resources', 'chrome-headless-shell')] : []),
				path.join(paths.repoRoot, 'engine', 'node_modules', '.remotion', 'chrome-headless-shell'),
				path.join(paths.repoRoot, 'app', 'node_modules', '.remotion', 'chrome-headless-shell'),
				path.join(paths.repoRoot, 'node_modules', '.remotion', 'chrome-headless-shell'),
			]),
	];
	for (const root of roots) {
		const hit = walk(root);
		if (hit) return hit;
	}
	return null;
}
