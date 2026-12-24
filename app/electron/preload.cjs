// The only bridge between the page and the machine: a small, explicit API (electron/main.cjs answers it).
const { contextBridge, ipcRenderer } = require('electron');

// What somebody has chosen in the windows of the page is kept by the browser for one address with its port. When the usual port is taken, the app gets another one and would have
// forgotten everything: so it is also kept in a file, and put back at the start.
try { for (const [k, v] of Object.entries(ipcRenderer.sendSync('prefs:load') || {})) window.localStorage.setItem(k, v); } catch { /* the first start */ }
let kept = '';
const keep = () => { try { const o = {}; for (let i = 0; i < window.localStorage.length; i++) { const k = window.localStorage.key(i); if (k.startsWith('cls.')) o[k] = window.localStorage.getItem(k); } const now = JSON.stringify(o); if (now !== kept && now !== '{}') { kept = now; ipcRenderer.send('prefs:save', now); } } catch { /* a page of somebody else */ } };
window.addEventListener('pagehide', keep); setInterval(keep, 4000);

contextBridge.exposeInMainWorld('studio', {
	isElectron: true,
	/** The page draws the title bar, Windows only its three buttons. */
	frameless: true,
	titleBar: (color) => ipcRenderer.send('window:titlebar', color),
	pickDirectory: (defaultPath) => ipcRenderer.invoke('dialog:pickDirectory', defaultPath),
	secretsStatus: () => ipcRenderer.invoke('secrets:status'),
	setSecret: (provider, apiKey) => ipcRenderer.invoke('secrets:set', { provider, apiKey }),
	clearSecret: (provider) => ipcRenderer.invoke('secrets:clear', { provider }),
	restart: () => ipcRenderer.invoke('app:restart'),
	/** Recording: Windows has no window of its own that asks which screen, so the page shows these. */
	recordSources: () => ipcRenderer.invoke('record:sources'),
	recordChoose: (id, sound) => ipcRenderer.send('record:choose', String(id), !!sound),
	/** 'start': our window steps aside and a small bar takes its place. 'stop': it comes back. Otherwise what the bar shows. */
	recordBar: (state) => ipcRenderer.send('record:bar', state),
	/** The shortcut that zooms while it records: taken from Windows, or given back (null). False: another program has it. */
	recordKeys: (o) => ipcRenderer.invoke('record:keys', o),
	onRecordCommand: (f) => { const l = (_e, what) => f(what); ipcRenderer.on('record:command', l); return () => ipcRenderer.removeListener('record:command', l); },
});
