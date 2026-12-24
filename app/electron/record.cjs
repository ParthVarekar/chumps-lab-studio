// Recording in the desktop app: which screens and windows there are, and the small bar that controls it while our own window is away.
// Windows leaves the bar out of every recording (setContentProtection).
const path = require('node:path');
const { BrowserWindow, desktopCapturer, ipcMain, screen, session } = require('electron');

const PAGE = `<!doctype html><meta charset="utf-8"><title>Recording</title><style>
	html, body { margin: 0; height: 100%; overflow: hidden; background: #f6f6f2; color: #121316; font: 600 13px 'Segoe UI Variable Text', 'Segoe UI', sans-serif; user-select: none; }
	body { display: flex; align-items: center; gap: 10px; padding: 0 8px 0 14px; box-sizing: border-box; -webkit-app-region: drag; }
	i { width: 11px; height: 11px; border-radius: 50%; background: #b9bab4; } i.on { background: #e5342a; }
	b { font: 700 18px 'Bahnschrift', 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums; flex: 1; }
	button { -webkit-app-region: no-drag; font: inherit; height: 30px; padding: 0 13px; border: 0; border-radius: 4px; background: #e2e2dc; color: #121316; } button:hover { background: #d3d3cb; }
	button.main { background: #121316; color: #f6f6f2; } button.main:hover { background: #2f3136; } button:focus-visible { outline: 2px solid #121316; outline-offset: 2px; }
</style><body><i id="dot"></i><b id="time">0:00</b><button id="pause">Pause</button><button id="stop" class="main">Stop</button></body>`;

/** @param {{ window: () => import('electron').BrowserWindow | null }} o */
function setupRecording({ window }) {
	let chosen = null, sound = false, bar = null;
	session.defaultSession.setDisplayMediaRequestHandler(async (_request, answer) => {
		const id = chosen; chosen = null;
		const source = id && (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.id === id);
		try { answer(source ? { video: source, ...(sound ? { audio: 'loopback' } : {}) } : {}); } catch { /* it was called off */ }
	});
	ipcMain.handle('record:sources', async () => {
		const own = window()?.getMediaSourceId(), list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 400, height: 250 } });
		return list.filter((s) => s.id !== own && s.name).map((s) => ({ id: s.id, name: s.name, screen: s.id.startsWith('screen'), picture: s.thumbnail.isEmpty() ? '' : `data:image/jpeg;base64,${s.thumbnail.toJPEG(80).toString('base64')}` }));
	});
	ipcMain.on('record:choose', (_e, id, withSound) => { chosen = id; sound = withSound; });
	ipcMain.on('record:bar', (_e, state) => {
		const main = window();
		if (state === 'stop') { const b = bar; bar = null; b?.destroy(); if (main) { main.webContents.setBackgroundThrottling(true); main.setProgressBar(-1); if (main.isMinimized()) main.restore(); main.focus(); } return; }
		if (state !== 'start') { bar?.webContents.send('record:show', state); return; }
		if (bar) return;
		main?.webContents.setBackgroundThrottling(false); // (a page nobody sees is slowed down otherwise)
		const area = (main ? screen.getDisplayMatching(main.getBounds()) : screen.getPrimaryDisplay()).workArea, width = 282, height = 48;
		bar = new BrowserWindow({ width, height, x: Math.round(area.x + (area.width - width) / 2), y: area.y + area.height - height - 14, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: false, show: false, title: 'Recording', backgroundColor: '#f6f6f2', webPreferences: { preload: path.join(__dirname, 'record-bar.cjs'), contextIsolation: true, sandbox: true } });
		bar.setContentProtection(true);
		bar.setAlwaysOnTop(true, 'screen-saver');
		bar.on('close', (e) => { if (bar) { e.preventDefault(); window()?.webContents.send('record:command', 'stop'); } });
		bar.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
		bar.once('ready-to-show', () => { bar?.showInactive(); main?.minimize(); });
	});
	ipcMain.on('record:button', (e, what) => { if (bar && e.sender === bar.webContents && (what === 'stop' || what === 'pause')) window()?.webContents.send('record:command', what); });
}
module.exports = { setupRecording };
