import { loadFont } from '@remotion/fonts';
import { continueRender, delayRender, staticFile } from 'remotion';

/**
 * Fonts are bundled files (copied from @fontsource by scripts/copy-fonts.mjs), never fetched from
 * the web, so renders are offline and reproducible. loadFont() holds the render until they load.
 *
 * Looks may also name fonts that Windows brings along (Georgia, Bahnschrift, Courier New…), always with a bundled one after
 * them. Those are used where they are installed and are never shipped.
 */
const FONTS = [
	{ family: 'Archivo Black', file: 'archivo-black-latin-400-normal.woff2', weight: '400' },
	// The display face of the launch look: components ask for weight 400 because Archivo Black has no other.
	{ family: 'Inter Display', file: 'inter-latin-700-normal.woff2', weight: '400' },
	{ family: 'Inter', file: 'inter-latin-600-normal.woff2', weight: '600' },
	{ family: 'Inter', file: 'inter-latin-700-normal.woff2', weight: '700' },
	{ family: 'Inter', file: 'inter-latin-800-normal.woff2', weight: '800' },
	{ family: 'JetBrains Mono', file: 'jetbrains-mono-latin-500-normal.woff2', weight: '500' },
	{ family: 'JetBrains Mono', file: 'jetbrains-mono-latin-800-normal.woff2', weight: '800' },
] as const;
/** Windows fonts whose family name is not the one they are known by. Skipped where they are missing: the look names another font after them. */
const LOCAL = [{ family: 'Franklin Condensed', names: ['Franklin Gothic Medium Cond', 'FranklinGothic-MediumCond'] }] as const;
const local = async (f: (typeof LOCAL)[number]) => { for (const name of f.names) try { const face = await new FontFace(f.family, `local("${name}")`, { weight: '400' }).load(); (document.fonts as unknown as { add: (f: FontFace) => void }).add(face); return; } catch { /* not on this computer */ } };

/** The file as a local URL. A page that opens next to several others can have a connection dropped; one lost font must not end an export. */
async function fetched(url: string): Promise<string> {
	for (let tries = 1; ; tries++) {
		try { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return URL.createObjectURL(await r.blob()); } catch (e) { if (tries >= 5) throw e; await new Promise((done) => setTimeout(done, 120 * tries)); }
	}
}

let loaded: Promise<unknown> | null = null;

export const ensureFonts = () => {
	if (!loaded) {
		const hold = delayRender('Loading the fonts');
		loaded = Promise.all(FONTS.map(async (f) => loadFont({ family: f.family, url: await fetched(staticFile(`fonts/${f.file}`)), format: 'woff2', weight: f.weight })).concat(LOCAL.map(local) as never)).then((all) => { continueRender(hold); return all; });
	}
	return loaded;
};
