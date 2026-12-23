// Chumps Lab Studio, desktop window. The editor itself is the web app served by server/main.ts at
// http://localhost:4173 (see `npm run web`); this just starts that server and shows it in a window.
const { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { resolveAppPaths, pickFreePort } = require('./paths.cjs');
const { clearElectronSecret, getElectronSecretStatus, loadElectronSecrets, saveElectronSecret } = require('./secrets.cjs');

const APP = path.resolve(__dirname, '..');
let server = null;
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
	html,body{height:100%;margin:0;background:#101114;color:#c8c8c8;font:14px 'Segoe UI',system-ui,sans-serif}body{display:grid;place-items:center}main{text-align:center;max-width:560px;padding:24px}
	b{display:inline-block;font:800 34px 'Segoe UI',sans-serif;color:#fff;background:linear-gradient(135deg,#2d8ceb,#7b5cff);border-radius:16px;padding:10px 16px;letter-spacing:-1px}h1{font-size:20px;font-weight:600;color:#ececec;margin:20px 0 6px}p{margin:0;line-height:1.5;color:#8a8a8a;white-space:pre-wrap}
	i{display:block;width:180px;height:3px;margin:22px auto 0;border-radius:2px;background:#26272b;overflow:hidden}i::after{content:'';display:block;width:40%;height:100%;border-radius:2px;background:#2d8ceb;animation:go 1.2s ease-in-out infinite}@keyframes go{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
	.stop i{display:none}</style><body class="${detail && !line ? 'stop' : ''}"><main><b>CL</b><h1>${line || 'The editor did not start'}</h1><p>${detail}</p><i></i></main>`);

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

	const icon = path.join(APP, 'assets', 'icon.png');
	mainWin = new BrowserWindow({
		width: 1680,
		height: 1000,
		backgroundColor: '#101114',
		title: 'Chumps Lab Studio',
		...(fs.existsSync(icon) ? { icon } : {}),
		webPreferences: {
			preload: path.join(__dirname, 'preload.cjs'),
			contextIsolation: true,
			sandbox: true,
		},
	});
	mainWin.removeMenu();
	mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
	mainWin.on('closed', () => { mainWin = null; });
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

		if (useDistServer && fs.existsSync(bundledEntry)) {
			server = spawn(process.execPath, [bundledEntry], {
				cwd: app.isPackaged ? paths.resourcesDir : APP,
				stdio: 'inherit',
				shell: false,
				windowsHide: true,
				env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
			});
		} else {
			server = spawn(process.execPath.includes('electron') ? 'node' : process.execPath, [tsx, 'server/main.ts'], {
				cwd: APP,
				stdio: 'inherit',
				shell: process.platform === 'win32',
				env,
			});
		}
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
