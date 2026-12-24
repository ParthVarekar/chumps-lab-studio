// The only bridge between the page and the machine: a small, explicit API (electron/main.cjs answers it).
const { contextBridge, ipcRenderer } = require('electron');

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
	onRecordCommand: (f) => { const l = (_e, what) => f(what); ipcRenderer.on('record:command', l); return () => ipcRenderer.removeListener('record:command', l); },
});
