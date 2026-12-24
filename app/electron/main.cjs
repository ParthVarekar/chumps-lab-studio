// Chumps Lab Studio, desktop window. The editor itself is the web app served by server/main.ts at
// http://localhost:4173 (see `npm run web`); this just starts that server and shows it in a window.
const { app, BrowserWindow, dialog, ipcMain, safeStorage, screen, session, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { resolveAppPaths, pickFreePort } = require('./paths.cjs');
const { setupRecording } = require('./record.cjs');
const { clearElectronSecret, getElectronSecretStatus, loadElectronSecrets, saveElectronSecret } = require('./secrets.cjs');

const APP = path.resolve(__dirname, '..');
let server = null;
/** Starts the engine again the way it was started. */
let relaunch = null;
let mainWin = null;

const SECRET_ENV_KEYS = {
	openrouter: 'CLS_OPENROUTER_API_KEY',
	openai: 'CLS_OPENAI_API_KEY',
	anthropic: 'CLS_ANTHROPIC_API_KEY',
	custom: 'CLS_CUSTOM_API_KEY',
};

/**
 * Probe only authentic Chumps Lab Studio servers on port `port` so foreign apps on 4173 are never attached to.
 * Every /api/ route answers 403 without the X-Studio header (the server's CSRF guard), so the probe must send it;
 * /api/v2/cli is the cheapest route and identifies the server by its `{ api: 1 }` answer.
 */
const isStudioUp = (port) => new Promise((resolve) => {
	const req = http.get({ host: '127.0.0.1', port, path: '/api/v2/cli', timeout: 800, headers: { 'X-Studio': '1' } }, (r) => {
		let body = '';
		r.on('data', (c) => { body += c; });
		r.on('end', () => { try { resolve(r.statusCode === 200 && JSON.parse(body).api === 1); } catch { resolve(false); } });
	});
	req.on('timeout', () => req.destroy());
	req.on('error', () => resolve(false));
});

const readSavedSettings = (configFile) => {
	if (!fs.existsSync(configFile)) return {};
	try {
		const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'));
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
};

const pushRuntimeSecret = (port, ipcToken, provider, apiKey) => new Promise((resolve) => {
	const payload = JSON.stringify({ provider, apiKey });
	const req = http.request(
		{
			host: '127.0.0.1',
			port,
			path: '/api/v2/settings/runtime-secret',
			method: 'POST',
			headers: {
				'X-Studio': '1',
				'X-Studio-Ipc': ipcToken,
				'Content-Type': 'application/json',
				'Content-Length': Buffer.byteLength(payload),
			},
			timeout: 1500,
		},
		(res) => {
			res.resume();
			res.on('end', () => resolve(res.statusCode === 200));
		},
	);
	req.on('timeout', () => { req.destroy(); resolve(false); });
	req.on('error', () => resolve(false));
	req.end(payload);
});

const ALLOW = (process.env.CLS_OFFLINE_ALLOW || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isLocalUrl = (u) => {
	try {
		const h = new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase();
		return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h) || ALLOW.includes(h);
	} catch { return false; }
};

/** What the window shows until the editor answers. On the very first start Windows checks the new program, which takes a while. */
const splash = (line, detail = '') => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>Chumps Lab Studio</title><style>
	html,body{height:100%;margin:0;background:#121316;color:#909297;font:14px/1.55 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif}body{display:grid;place-items:center;-webkit-app-region:drag}main{width:420px;padding:24px}
	h1{margin:26px 0 6px;color:#f6f6f2;font-size:26px;line-height:1.15;font-weight:700;letter-spacing:-.03em}p{margin:0;white-space:pre-line;-webkit-app-region:no-drag;user-select:text}
	i{display:block;position:relative;height:4px;margin-top:26px;background:#2f3136;overflow:hidden}i::after{content:'';position:absolute;inset:0;width:26%;background:linear-gradient(90deg,#ffb224 0 14.3%,#9a8dff 0 28.6%,#ff8ab5 0 42.9%,#ff6a4a 0 57.1%,#3bd9a8 0 71.4%,#56b4ff 0 85.7%,#c9f24f 0) 0/385%;animation:go 1.6s cubic-bezier(.65,0,.35,1) infinite alternate}@keyframes go{from{transform:translateX(0);background-position:0 0}to{transform:translateX(285%);background-position:100% 0}}
	.stop i{display:none}</style><body class="${detail && !line ? 'stop' : ''}"><main><svg width="64" height="64" viewBox="0 0 64 64"><path fill="#ffb224" d="M11 0h19.5v64H11A11 11 0 0 1 0 53V11A11 11 0 0 1 11 0zM33.5 0H53a11 11 0 0 1 11 11v42a11 11 0 0 1-11 11H33.5z"/><path fill="none" stroke="#121316" stroke-width="7.2" d="M24.1 25.2A9.4 9.4 0 1 0 24.1 38.8"/><path fill="#121316" d="M39.5 19h7.2v19h9.8v7h-17z"/></svg><h1>${line || 'The editor did not start'}</h1><p>${detail}</p><i></i></main>`);

/** Where the window was last time, if that place is still on a screen. */
const lastPlace = (file) => {
	try {
		const p = JSON.parse(fs.readFileSync(file, 'utf8')), seen = [p.x, p.y, p.width, p.height].every(Number.isFinite) && screen.getAllDisplays().some(({ workArea: w }) => p.x < w.x + w.width - 200 && p.x + p.width > w.x + 200 && p.y >= w.y - 20 && p.y < w.y + w.height - 100);
		if (seen) return p;
	} catch { /* the first start */ }
	const { width, height } = screen.getPrimaryDisplay().workAreaSize;
	return { width: Math.min(1680, width), height: Math.min(1000, height), maximized: width < 1750 };
};

// A second start brings the window that is open to the front.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });

app.whenReady().then(async () => {
	if (!app.hasSingleInstanceLock()) return;
	// A new customer's projects go into their Videos folder, unless they choose another place on the first start.
	if (!process.env.CLS_DEFAULT_ROOT && app.isPackaged) try { process.env.CLS_DEFAULT_ROOT = path.join(app.getPath('videos'), 'Chumps Lab Studio'); } catch { /* no such folder: the usual place */ }
	const paths = resolveAppPaths({
		env: {
			...process.env,
			CLS_PACKAGED: app.isPackaged ? '1' : process.env.CLS_PACKAGED,
			CLS_RESOURCES_DIR: process.env.CLS_RESOURCES_DIR || (app.isPackaged ? process.resourcesPath : undefined),
		},
	});
	const saved = readSavedSettings(paths.configFile);
	const OFFLINE = process.env.CLS_OFFLINE !== undefined
		? /^(1|true|yes|on)$/i.test(process.env.CLS_OFFLINE.trim())
		: saved.offlineMode === true;

	if (OFFLINE) {
		session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => {
			const cancel = !isLocalUrl(d.url);
			if (cancel) console.warn(`Strict Offline Mode: blocked ${d.url}`);
			cb({ cancel });
		});
	}

	const icon = path.join(APP, 'assets', 'icon.png'), placeFile = path.join(paths.configDir, 'window.json'), { maximized, ...place } = lastPlace(placeFile);
	mainWin = new BrowserWindow({
		...place,
		minWidth: 1000,
		minHeight: 620,
		backgroundColor: '#121316',
		title: 'Chumps Lab Studio',
		// The menus of the editor are its title bar; Windows only draws its three buttons into it.
		titleBarStyle: 'hidden',
		titleBarOverlay: { color: '#121316', symbolColor: '#c4c5c4', height: 40 },
		...(fs.existsSync(icon) ? { icon } : {}),
		webPreferences: {
			preload: path.join(__dirname, 'preload.cjs'),
			contextIsolation: true,
			sandbox: true,
		},
	});
	if (maximized) mainWin.maximize();
	mainWin.removeMenu();
	mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
	// The window belongs to the editor: nothing dropped or clicked in it may lead somewhere else.
	mainWin.webContents.on('will-navigate', (e, url) => { if (!isLocalUrl(url)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
	mainWin.on('close', () => { try { const maximized = mainWin.isMaximized(), b = mainWin.getNormalBounds(); fs.mkdirSync(paths.configDir, { recursive: true }); fs.writeFileSync(placeFile, JSON.stringify({ ...b, maximized })); } catch { /* it opens in the usual place next time */ } });
	mainWin.on('closed', () => { mainWin = null; });
	// The page asks to stay when something is running that would end with the window (src/pro/Shell.tsx).
	mainWin.webContents.on('will-prevent-unload', (e) => {
		if (dialog.showMessageBoxSync(mainWin, { type: 'question', message: 'Something is still running', detail: 'An export or another piece of work is not finished. It stops when the window closes.', buttons: ['Keep it open', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true }) === 1) e.preventDefault();
	});
	mainWin.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && mainWin) { console.error('[window] the page ended:', d.reason); mainWin.webContents.reload(); } });
	// The choices somebody made in the page (see preload.cjs).
	const prefsFile = path.join(paths.configDir, 'prefs.json');
	ipcMain.on('prefs:load', (e) => { try { e.returnValue = JSON.parse(fs.readFileSync(prefsFile, 'utf8')); } catch { e.returnValue = {}; } });
	ipcMain.on('prefs:save', (_e, text) => { if (typeof text === 'string' && text.length < 5e6) try { fs.mkdirSync(paths.configDir, { recursive: true }); fs.writeFileSync(`${prefsFile}.part`, text); fs.renameSync(`${prefsFile}.part`, prefsFile); } catch { /* next time */ } });
	setupRecording({ window: () => mainWin });
	ipcMain.on('window:titlebar', (_e, color) => { if (mainWin && /^#[0-9a-f]{6}$/i.test(String(color))) try { mainWin.setTitleBarOverlay({ color, symbolColor: '#c4c5c4', height: 40 }); } catch { /* not on this system */ } });
	void mainWin.loadURL(splash('Starting…'));
	const slow = setTimeout(() => { if (mainWin) void mainWin.loadURL(splash('Starting…', 'The first start takes a little longer, because Windows checks the new program.')); }, 4000);

	const ipcToken = crypto.randomBytes(24).toString('hex');
	const explicitPort = Number(process.env.CLS_WEB_PORT || 0);
	let port = explicitPort > 0 ? explicitPort : 4173;
	const alreadyUp = explicitPort > 0 ? await isStudioUp(port) : false;

	if (!alreadyUp) {
		if (!(explicitPort > 0)) {
			port = await pickFreePort(4173, '127.0.0.1');
		}
		const decryptedSecrets = loadElectronSecrets(paths.configDir, safeStorage);
		const useDistServer = app.isPackaged || process.env.CLS_USE_DIST_SERVER === '1';
		const bundledEntry = path.join(app.isPackaged ? paths.resourcesDir : APP, 'dist-server', 'main.cjs');
		const tsx = path.resolve(APP, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
		const keepSysTmp = /^(1|true|yes)$/i.test((process.env.CLS_KEEP_SYSTEM_TEMP || '').trim());
		if (!keepSysTmp) fs.mkdirSync(paths.tmpDir, { recursive: true });
		const env = {
			...process.env,
			CLS_WEB_PORT: String(port),
			// (The folder is not handed over: the server finds it by the same rules, and has to know that nobody has chosen one yet.)
			CLS_RESOURCES_DIR: paths.resourcesDir,
			CLS_PACKAGED: paths.packaged ? '1' : '',
			CLS_IPC_TOKEN: ipcToken,
			...(!keepSysTmp ? { TEMP: paths.tmpDir, TMP: paths.tmpDir } : {}),
		};
		if (OFFLINE && process.env.CLS_OFFLINE === undefined) env.CLS_OFFLINE = '1';
		if (saved.localModelUrl && !process.env.CLS_QWEN_URL) env.CLS_QWEN_URL = String(saved.localModelUrl);
		if (saved.aiMode && !process.env.CLS_AI) env.CLS_AI = String(saved.aiMode);
		for (const [prov, envVar] of Object.entries(SECRET_ENV_KEYS)) {
			if (decryptedSecrets[prov] && !env[envVar]) env[envVar] = decryptedSecrets[prov];
		}

		const launch = () => (useDistServer && fs.existsSync(bundledEntry)
			? spawn(process.execPath, [bundledEntry], { cwd: app.isPackaged ? paths.resourcesDir : APP, stdio: 'inherit', shell: false, windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: '1' } })
			: spawn(process.execPath.includes('electron') ? 'node' : process.execPath, [tsx, 'server/main.ts'], { cwd: APP, stdio: 'inherit', shell: process.platform === 'win32', env }));
		relaunch = launch;
		server = launch();
		let ended = null;
		server.on('exit', (code) => { ended = code ?? -1; });
		server.on('error', (e) => { ended = e.message; });
		const until = Date.now() + 90000;
		while (Date.now() < until && ended === null && !(await isStudioUp(port))) await new Promise((r) => setTimeout(r, 250));
		if (!(await isStudioUp(port))) {
			clearTimeout(slow);
			if (mainWin) void mainWin.loadURL(splash('', `Please close this window and start it again. If that does not help, the reason is in\n${path.join(paths.logsDir, 'server.log')}${ended === null ? '' : `\n(the server ended: ${ended})`}`));
			return;
		}
	}
	clearTimeout(slow);
	if (!mainWin) return; // closed while it was starting
	// It should never end by itself. If it does, it is started again at the same address; the page notices and goes on from what was saved.
	if (!alreadyUp) {
		const ends = [];
		const watch = (child) => child.on('exit', (code) => {
			if (server !== child || !mainWin) return;
			ends.push(Date.now());
			console.error(`[window] the engine ended (${code}), starting it again`);
			if (ends.filter((t) => t > Date.now() - 120000).length > 4) { server = null; void mainWin.loadURL(splash('', `The engine of the editor keeps ending. Your projects are saved.\nThe reason is in ${path.join(paths.logsDir, 'server.log')}`)); return; }
			setTimeout(() => { if (server === child && mainWin) { server = relaunch(); watch(server); } }, 400);
		});
		watch(server);
	}

	ipcMain.handle('dialog:pickDirectory', async (_e, defaultPath) => {
		const res = await dialog.showOpenDialog(mainWin || undefined, {
			title: 'Choose Chumps Lab Studio Storage Folder',
			defaultPath: typeof defaultPath === 'string' && defaultPath.trim() ? defaultPath : paths.studioRoot,
			properties: ['openDirectory', 'createDirectory'],
		});
		return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
	});

	// A new folder for everything counts from the next start on.
	ipcMain.handle('app:restart', () => { stopServer(); app.relaunch(); app.exit(0); });

	ipcMain.handle('secrets:status', () => getElectronSecretStatus(paths.configDir, safeStorage));

	ipcMain.handle('secrets:set', async (_e, args) => {
		const provider = String(args?.provider || 'openrouter');
		const apiKey = String(args?.apiKey || '');
		saveElectronSecret(paths.configDir, safeStorage, provider, apiKey);
		await pushRuntimeSecret(port, ipcToken, provider, apiKey.trim());
		return getElectronSecretStatus(paths.configDir, safeStorage);
	});

	ipcMain.handle('secrets:clear', async (_e, args) => {
		const provider = String(args?.provider || 'openrouter');
		clearElectronSecret(paths.configDir, safeStorage, provider);
		await pushRuntimeSecret(port, ipcToken, provider, null);
		return getElectronSecretStatus(paths.configDir, safeStorage);
	});

	void mainWin.loadURL(`http://127.0.0.1:${port}/index.html`);
});

/** The server and whatever it has started: an export, a transcription. */
const stopServer = () => {
	if (!server || server.exitCode !== null) return;
	const { pid } = server;
	if (process.platform === 'win32' && pid) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
	else server.kill();
	server = null;
};
app.on('window-all-closed', () => { stopServer(); app.quit(); });
app.on('will-quit', stopServer);
