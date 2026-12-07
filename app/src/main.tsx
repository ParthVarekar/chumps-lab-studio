import React from 'react';
import { createRoot } from 'react-dom/client';

// The UI is served over local HTTP, so the engine's staticFile('fonts/…') resolves to /fonts/… (Vite copies
// engine/public into dist). The UI's own font is registered here.
const base = new URL('.', document.baseURI).href.replace(/\/$/, '');
for (const [weight, file] of [['400', 'inter-latin-600-normal.woff2'], ['600', 'inter-latin-600-normal.woff2'], ['800', 'inter-latin-800-normal.woff2']] as const) {
	const face = new FontFace('Inter', `url(${base}/fonts/${file})`, { weight });
	(document.fonts as unknown as { add(f: FontFace): void }).add(face);
	void face.load();
}

const root = createRoot(document.getElementById('root')!);
if (new URLSearchParams(location.search).has('v1')) {
	// The previous editor (beat-based EDD), kept reachable at ?v1 while the Premiere-style editor settles in.
	await import('@xzdarcy/react-timeline-editor/dist/react-timeline-editor.css');
	await import('./styles.css');
	const { App } = await import('./App');
	const { useStudio } = await import('./store');
	(window as unknown as { __studio: typeof useStudio }).__studio = useStudio;
	root.render(<App />);
} else {
	const { Shell } = await import('./pro/Shell');
	const { useEd } = await import('./pro/store');
	(window as unknown as { __ed: typeof useEd }).__ed = useEd; // handle for tests and scripts that drive the editor in the browser
	root.render(<Shell />);
}
