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
});
