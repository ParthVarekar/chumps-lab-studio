// Recording in the desktop app: which screens and windows there are, and the small bar that controls it while our own window is away.
// Windows leaves the bar out of every recording (setContentProtection).
const path = require('node:path');
const { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session } = require('electron');

const PAGE = `<!doctype html><meta charset="utf-8"><title>Recording</title><style>
	html, body { margin: 0; height: 100%; overflow: hidden; background: #f6f6f2; color: #121316; font: 600 13px 'Segoe UI Variable Text', 'Segoe UI', sans-serif; user-select: none; }
	body { display: flex; align-items: center; gap: 10px; padding: 0 8px 0 14px; box-sizing: border-box; -webkit-app-region: drag; }
	i, em, span, button { flex: none; white-space: nowrap; }
	i { width: 11px; height: 11px; border-radius: 50%; background: #b9bab4; } i.on { background: #e5342a; }
	span { width: 46px; height: 5px; border-radius: 3px; background: #d3d3cb; overflow: hidden; } span u { display: block; height: 100%; width: 0; background: #1f9d6b; transition: width .12s; }
	em { display: none; font-style: normal; padding: 2px 8px; border-radius: 4px; background: #ffb224; } em.on { display: block; } #mute { background: #e5342a; color: #fff; } #mute.on + span { display: none; }
	b { font: 700 18px 'Bahnschrift', 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums; flex: 1; }
	button { -webkit-app-region: no-drag; font: inherit; height: 30px; padding: 0 13px; border: 0; border-radius: 4px; background: #e2e2dc; color: #121316; } button:hover { background: #d3d3cb; }
	button.main { background: #121316; color: #f6f6f2; } button.main:hover { background: #2f3136; } button:focus-visible { outline: 2px solid #121316; outline-offset: 2px; }
</style><body><i id="dot"></i><b id="time">0:00</b><em id="zoom">Zoom</em><em id="mute">No voice</em><span id="voice" title="Your microphone"><u></u></span><button id="pause">Pause</button><button id="stop" class="main">Stop</button></body>`;

/** What lies over the screen while it records, for the eyes of whoever records only: a frame around the part that will be enlarged. */
const FRAME = `<!doctype html><meta charset="utf-8"><title>Zoom</title><style>
	html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; }
	#f { position: absolute; box-sizing: border-box; border: 4px solid #ffb224; border-radius: 10px; opacity: 0; transition: opacity .14s; box-shadow: 0 0 0 1.5px rgba(18,19,22,.75), inset 0 0 0 1.5px rgba(18,19,22,.75); } #f.on { opacity: 1; }
	#f b { position: absolute; left: -4px; top: -4px; padding: 3px 11px 5px; border-radius: 9px 0 9px 0; background: #ffb224; color: #121316; font: 700 14px 'Segoe UI Variable Text', 'Segoe UI', sans-serif; }
</style><body><div id="f"><b>Zoom</b></div>`;

/** @param {{ window: () => import('electron').BrowserWindow | null }} o */
function setupRecording({ window }) {
	let chosen = null, sound = false, bar = null, filmed = ''; // (filmed: the screen that is recorded, if it is one)
	session.defaultSession.setDisplayMediaRequestHandler(async (_request, answer) => {
		const id = chosen; chosen = null;
		const source = id && (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.id === id);
		filmed = source?.id.startsWith('screen') ? source.display_id : '';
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
		const area = (main ? screen.getDisplayMatching(main.getBounds()) : screen.getPrimaryDisplay()).workArea, width = 410, height = 48;
		bar = new BrowserWindow({ width, height, x: Math.round(area.x + (area.width - width) / 2), y: area.y + area.height - height - 14, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: false, show: false, title: 'Recording', backgroundColor: '#f6f6f2', webPreferences: { preload: path.join(__dirname, 'record-bar.cjs'), contextIsolation: true, sandbox: true } });
		bar.setContentProtection(true);
		bar.setAlwaysOnTop(true, 'screen-saver');
		bar.on('close', (e) => { if (bar) { e.preventDefault(); window()?.webContents.send('record:command', 'stop'); } });
		bar.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
		bar.once('ready-to-show', () => { bar?.showInactive(); main?.minimize(); });
	});
	// ---- the shortcut that zooms. It is taken from Windows while it records, so the program in the picture does not react to it. What is noted for the edit comes from the helper
	// that follows the pointer (sidecar pointer.py), which sees the keys all the same; here is only what the person sees of it.
	let held = null, frame = null, timer = null, shown = false;
	const draw = (js) => { if (frame && !frame.isDestroyed()) frame.webContents.executeJavaScript(js).catch(() => {}); };
	const over = () => { clearTimeout(timer); shown = false; draw(`document.getElementById('f').className = ''`); bar?.webContents.send('record:zoom', false); setTimeout(() => { if (!shown && frame && !frame.isDestroyed()) frame.hide(); }, 250); }; // (faded out, then really gone: some programs that fill the screen dislike windows over them)
	const pressed = (o) => {
		if (o.seconds <= 0 && shown) { over(); return; }
		const p = screen.getCursorScreenPoint(), here = screen.getDisplayNearestPoint(p), b = here.bounds, s = 1 / o.amount, at = (v) => Math.min(1 - s, Math.max(0, v - s / 2)) * 100; // (the same frame as viewAround in seq/pointer.ts)
		if (filmed && String(here.id) !== filmed) return; // (the pointer is on another screen: nothing there is recorded, so nothing is enlarged)
		shown = true; clearTimeout(timer); if (o.seconds > 0) timer = setTimeout(over, o.seconds * 1000);
		bar?.webContents.send('record:zoom', true);
		if (!o.screen || !frame || frame.isDestroyed()) return;
		frame.setBounds(b); draw(`Object.assign(document.getElementById('f').style, { left: '${at((p.x - b.x) / b.width)}%', top: '${at((p.y - b.y) / b.height)}%', width: '${s * 100}%', height: '${s * 100}%' }); document.getElementById('f').className = 'on'`);
		frame.showInactive();
	};
	ipcMain.handle('record:keys', (_e, o) => {
		if (held) { globalShortcut.unregister(held); held = null; }
		if (!o) { over(); frame?.destroy(); frame = null; return true; }
		const keys = String(o.keys), wish = { seconds: Math.max(0, Number(o.seconds) || 0), amount: Math.min(6, Math.max(1.1, Number(o.amount) || 2)), screen: !!o.screen };
		try { if (!globalShortcut.register(keys, () => { if (held) pressed(wish); })) return false; } catch { return false; }
		if (o.test) { globalShortcut.unregister(keys); return true; }
		held = keys;
		if (wish.screen && !frame) {
			frame = new BrowserWindow({ ...screen.getPrimaryDisplay().bounds, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false, focusable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Zoom', webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
			frame.setIgnoreMouseEvents(true); frame.setContentProtection(true); frame.setAlwaysOnTop(true, 'screen-saver');
			frame.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(FRAME));
		}
		return true;
	});
	ipcMain.on('record:button', (e, what) => { if (bar && e.sender === bar.webContents && (what === 'stop' || what === 'pause')) window()?.webContents.send('record:command', what); });
}
module.exports = { setupRecording };
