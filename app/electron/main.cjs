// Chumps Lab Studio, desktop window. The editor itself is the web app served by server/main.ts at
// http://localhost:4173 (see `npm run web`); this just starts that server and shows it in a window.
const { app, BrowserWindow, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const { resolveAppPaths, pickFreePort } = require('./paths.cjs');

const APP = path.resolve(__dirname, '..');
let server = null;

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

// Strict Offline Mode (CLS_OFFLINE=1): the window may load only from this computer. The server and the Python
// sidecar inherit the variable and guard their own sockets (server/offline.ts, cls_sidecar/offline.py).
const OFFLINE = /^(1|true|yes|on)$/i.test((process.env.CLS_OFFLINE || '').trim());
const ALLOW = (process.env.CLS_OFFLINE_ALLOW || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isLocalUrl = (u) => {
	try {
		const h = new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase();
		return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h) || ALLOW.includes(h);
	} catch { return false; }
};

app.whenReady().then(async () => {
	if (OFFLINE) {
		session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => {
			const cancel = !isLocalUrl(d.url);
			if (cancel) console.warn(`Strict Offline Mode: blocked ${d.url}`);
			cb({ cancel });
		});
	}
	const paths = resolveAppPaths({
		env: {
			...process.env,
			CLS_PACKAGED: app.isPackaged ? '1' : process.env.CLS_PACKAGED,
			CLS_RESOURCES_DIR: process.env.CLS_RESOURCES_DIR || (app.isPackaged ? process.resourcesPath : undefined),
		},
	});
	const explicitPort = Number(process.env.CLS_WEB_PORT || 0);
	let port = explicitPort > 0 ? explicitPort : 4173;
	const alreadyUp = explicitPort > 0 ? await isStudioUp(port) : false;

	if (!alreadyUp) {
		if (!(explicitPort > 0)) {
			port = await pickFreePort(4173, '127.0.0.1');
		}
		// tsx runs the TypeScript server in development; T-0064 switches packaged builds to dist-server/main.cjs.
		const tsx = path.resolve(APP, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
		const env = {
			...process.env,
			CLS_WEB_PORT: String(port),
			CLS_STUDIO_ROOT: paths.studioRoot,
			CLS_RESOURCES_DIR: paths.resourcesDir,
			CLS_PACKAGED: paths.packaged ? '1' : '',
		};
		server = spawn(process.execPath.includes('electron') ? 'node' : process.execPath, [tsx, 'server/main.ts'], {
			cwd: APP,
			stdio: 'inherit',
			shell: process.platform === 'win32',
			env,
		});
		for (let i = 0; i < 60 && !(await isStudioUp(port)); i++) await new Promise((r) => setTimeout(r, 500));
	}
	const win = new BrowserWindow({ width: 1680, height: 1000, backgroundColor: '#101114', title: 'Chumps Lab Studio', webPreferences: { sandbox: true } });
	win.removeMenu();
	win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
	win.loadURL(`http://127.0.0.1:${port}/index.html`);
});

app.on('window-all-closed', () => { if (server) server.kill(); app.quit(); });
