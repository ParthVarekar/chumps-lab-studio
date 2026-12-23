/**
 * CommonJS mirror of app/shared/app-paths.ts for Electron main & core processes (T-0062),
 * plus an ephemeral port picker that avoids binding conflicts when 4173 is occupied.
 */
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const APP_FOLDER_NAME = 'ChumpsLabStudio';
const DEFAULT_LEGACY_ROOT = 'D:\\ChumpsLabStudio';

function resolveConfigDir(env, platform, homeDir) {
	const override = typeof env.CLS_CONFIG_DIR === 'string' ? env.CLS_CONFIG_DIR.trim() : '';
	if (override) return path.resolve(override);
	if (platform === 'win32') {
		const appData = (typeof env.APPDATA === 'string' && env.APPDATA.trim()) || path.join(homeDir, 'AppData', 'Roaming');
		return path.join(appData, APP_FOLDER_NAME);
	}
	if (platform === 'darwin') {
		return path.join(homeDir, 'Library', 'Application Support', APP_FOLDER_NAME);
	}
	const xdg = (typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.trim()) || path.join(homeDir, '.config');
	return path.join(xdg, APP_FOLDER_NAME);
}

function resolveDefaultDataDir(env, platform, homeDir) {
	if (platform === 'win32') {
		const hidden = path.join((typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim()) || path.join(homeDir, 'AppData', 'Local'), APP_FOLDER_NAME);
		const wanted = typeof env.CLS_DEFAULT_ROOT === 'string' ? env.CLS_DEFAULT_ROOT.trim() : '';
		return wanted && !hasExistingStudioData(hidden) ? path.resolve(wanted) : hidden;
	}
	if (platform === 'darwin') {
		return path.join(homeDir, 'Library', 'Application Support', APP_FOLDER_NAME);
	}
	const xdgData = (typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim()) || path.join(homeDir, '.local', 'share');
	return path.join(xdgData, APP_FOLDER_NAME);
}

function readSettingsStudioRoot(configFile) {
	if (!fs.existsSync(configFile)) return null;
	try {
		const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
		if (parsed && typeof parsed.studioRoot === 'string' && parsed.studioRoot.trim()) {
			return path.resolve(parsed.studioRoot.trim());
		}
	} catch {
		return null;
	}
	return null;
}

function hasExistingStudioData(dir) {
	return (
		fs.existsSync(path.join(dir, 'projects')) ||
		fs.existsSync(path.join(dir, 'library')) ||
		fs.existsSync(path.join(dir, 'models'))
	);
}

function resolveAppPaths(opts = {}) {
	const env = opts.env || process.env;
	const platform = opts.platform || process.platform;
	const homeDir = opts.homeDir || os.homedir();
	const repoRoot = opts.repoRoot ? path.resolve(opts.repoRoot) : path.resolve(__dirname, '..', '..');

	const configDir = resolveConfigDir(env, platform, homeDir);
	const configFile = path.join(configDir, 'config.json');
	const legacyCandidate = opts.legacyRoot !== undefined
		? String(opts.legacyRoot).trim()
		: (typeof env.CLS_LEGACY_ROOT === 'string' ? env.CLS_LEGACY_ROOT.trim() : (platform === 'win32' ? DEFAULT_LEGACY_ROOT : ''));

	let studioRoot;
	let studioRootSource;
	const envRoot = typeof env.CLS_STUDIO_ROOT === 'string' ? env.CLS_STUDIO_ROOT.trim() : '';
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
			studioRoot = path.resolve(resolveDefaultDataDir(env, platform, homeDir));
			studioRootSource = 'localappdata';
		}
	}

	const packaged = /^(1|true|yes)$/i.test(String(env.CLS_PACKAGED || '').trim());
	const envResources = typeof env.CLS_RESOURCES_DIR === 'string' ? env.CLS_RESOURCES_DIR.trim() : '';
	const resourcesDir = envResources
		? path.resolve(envResources)
		: (packaged && process.resourcesPath ? path.resolve(process.resourcesPath) : repoRoot);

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
		userLibraryDir: path.join(studioRoot, 'library'),
	};
}

function getStudioRoot(opts) { return resolveAppPaths(opts).studioRoot; }
function getProjectsDir(opts) { return resolveAppPaths(opts).projectsDir; }

function tryBindPort(port, host) {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.unref();
		srv.once('error', reject);
		srv.listen(port, host, () => {
			const addr = srv.address();
			const actual = addr && typeof addr === 'object' ? addr.port : port;
			srv.close(() => resolve(actual));
		});
	});
}

/**
 * Pick `preferredPort` when available on `host` (127.0.0.1), otherwise allocate a free ephemeral port.
 * Never returns port 8080 (reserved on developer machines).
 */
async function pickFreePort(preferredPort = 4173, host = '127.0.0.1') {
	const wanted = Number(preferredPort);
	if (Number.isInteger(wanted) && wanted > 0 && wanted <= 65535 && wanted !== 8080) {
		try {
			return await tryBindPort(wanted, host);
		} catch {
			// fall through to OS ephemeral allocation
		}
	}
	for (let attempt = 0; attempt < 8; attempt++) {
		const port = await tryBindPort(0, host);
		if (port !== 8080) return port;
	}
	throw new Error('Could not find an available local port for Chumps Lab Studio server.');
}

module.exports = { resolveAppPaths, getStudioRoot, getProjectsDir, pickFreePort };
