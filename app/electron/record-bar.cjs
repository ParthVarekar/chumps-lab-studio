// The page of the small recording bar (record.cjs): shows the time, passes on two buttons.
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
	const at = (id) => document.getElementById(id);
	at('pause').addEventListener('click', () => ipcRenderer.send('record:button', 'pause'));
	at('stop').addEventListener('click', () => ipcRenderer.send('record:button', 'stop'));
	ipcRenderer.on('record:zoom', (_e, on) => { at('zoom').className = on ? 'on' : ''; });
	ipcRenderer.on('record:show', (_e, s) => { at('voice').firstElementChild.style.width = `${Math.round((s.level || 0) * 100)}%`; at('mute').className = s.quiet && !s.paused ? 'on' : ''; at('time').textContent = s.time; at('pause').textContent = s.paused ? 'Go on' : 'Pause'; at('dot').className = s.paused ? '' : 'on'; });
});
