// The catalogue of styles: every preset and trait is valid, readable and different.   node ../node_modules/tsx/dist/cli.mjs test/styles.test.mts   (from app/)
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { getLook, LOOKS } from '@cls/engine/src/look/index';
import { aboutStyle, composeStyle, FAMILY_NAMES, HOUSE_STYLES, STYLE_CATALOGUE, styleFamilies, stylesByFamily, type StyleProfile } from '../shared/style';

const presets = Object.values(STYLE_CATALOGUE.presets) as StyleProfile[], traits = Object.values(STYLE_CATALOGUE.traits).filter((t) => !!t);
const lookOf = (p: StyleProfile) => (typeof p.look === 'string' ? getLook(p.look) : p.look);
const files = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

// ---- the data is complete, and the index knows all of it
assert.deepEqual(files('shared/styles/presets'), presets.map((p) => p.id).sort(), 'run scripts/gen-styles.mts');
assert.deepEqual(files('shared/styles/traits'), traits.map((t) => t.id).sort(), 'run scripts/gen-styles.mts');
assert.ok(presets.length >= 40 && traits.length >= 50, `${presets.length} styles, ${traits.length} traits`);
for (const f of styleFamilies) assert.ok(presets.filter((p) => p.family === f).length >= 3, `${f} has at least three styles`);
assert.equal(stylesByFamily().flatMap((f) => f.styles).length, presets.length, 'every style is offered exactly once');
assert.deepEqual(stylesByFamily()[0].styles.map((s) => s.id), [...HOUSE_STYLES]);
assert.ok(styleFamilies.every((f) => FAMILY_NAMES[f]));
for (const p of presets) {
	assert.ok(typeof p.look === 'string' && Object.hasOwn(LOOKS, p.look), `${p.id}: the look ${String(p.look)} exists`);
	assert.ok(p.name.length <= 34 && aboutStyle(p).length <= 160 && /^[A-Z0-9]/.test(p.name), `${p.id}: a short name and description`);
	assert.ok(p.fit.keywords.length >= 4 && p.fit.topics.length >= 3 && p.fit.references.length >= 1, `${p.id}: enough to be found by`);
	assert.deepEqual(composeStyle({ preset: p.id, traits: [], knobs: [] }).id, p.id);
}
assert.equal(new Set(presets.map((p) => p.name)).size, presets.length, 'no two styles share a name');

// ---- traits: conflicts are mutual, refused, and every trait works on styles of different families
const by = new Map(traits.map((t) => [t.id, t]));
for (const t of traits) {
	for (const c of t.conflicts) {
		assert.ok(by.get(c)?.conflicts.includes(t.id), `${t.id} and ${c} name each other`);
		assert.throws(() => composeStyle({ preset: 'launch-film', traits: [t.id, c], knobs: [] }), /Conflicting/);
	}
	const fine = new Set(presets.filter((p) => { try { composeStyle({ preset: p.id, traits: [t.id], knobs: [] }); return true; } catch { return false; } }).map((p) => p.family));
	assert.ok(fine.size >= 3, `${t.id} works in ${fine.size} families`);
}
assert.throws(() => composeStyle({ preset: 'nope', traits: [], knobs: [] }), /Unknown style preset/);

// ---- looks: readable, and in fonts that are there
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), lum = (hex: string) => { const [r, g, b] = rgb(hex).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const BUNDLED = ['Archivo Black', 'Inter', 'Inter Display', 'JetBrains Mono'], WINDOWS = ['Palatino Linotype', 'Georgia', 'Trebuchet MS', 'Candara', 'Impact', 'Sitka Banner', 'Segoe UI Variable Display', 'Segoe UI', 'Segoe UI Black', 'Bahnschrift', 'Franklin Condensed', 'Courier New', 'Segoe Print', 'Lucida Console'];
for (const f of ['archivo-black-latin-400-normal', 'inter-latin-600-normal', 'inter-latin-700-normal', 'inter-latin-800-normal', 'jetbrains-mono-latin-500-normal', 'jetbrains-mono-latin-800-normal']) assert.ok(existsSync(`../engine/public/fonts/${f}.woff2`), f);
for (const [id, l] of new Map(presets.map((p) => [String(p.look), lookOf(p)]))) {
	const film = l.film;
	for (const stack of [l.fontDisplay, l.fontBody, film?.font].filter((x): x is string => !!x)) {
		const names = stack.split(',').map((s) => s.trim());
		assert.ok(names.every((n) => BUNDLED.includes(n) || WINDOWS.includes(n)), `${id}: ${stack} is bundled or comes with Windows`);
		assert.ok(BUNDLED.includes(names[names.length - 1]), `${id}: ${stack} ends with a font that is always there`);
	}
	if (!film) continue;
	assert.ok(contrast(film.ink, film.paper) >= 7, `${id}: ink on paper ${contrast(film.ink, film.paper).toFixed(1)}`);
	for (const c of film.colors) assert.ok(contrast(film.ink, c) >= 4.5, `${id}: ink on ${c} ${contrast(film.ink, c).toFixed(1)}`);
	// Captions stand on a plate in the look's background, and the word being said in its accent.
	assert.ok(contrast(l.text, l.background) >= 7 && contrast(l.accent, l.background) >= 4.5, `${id}: captions ${contrast(l.text, l.background).toFixed(1)} / ${contrast(l.accent, l.background).toFixed(1)}`);
}

// ---- no two styles are the same style with another name
const far = (a: string, b: string) => { const x = rgb(a), y = rgb(b); return Math.hypot(...x.map((v, i) => v - y[i])) > 0.22; }, off = (a: number, b: number, share: number) => Math.abs(a - b) > share * Math.max(Math.abs(a), Math.abs(b), 0.001);
const top = (p: StyleProfile) => Object.entries(p.devices).filter(([, d]) => (d?.weight ?? 0) > 0.05).sort((a, b) => b[1]!.weight - a[1]!.weight || a[0].localeCompare(b[0])).slice(0, 7).map(([d]) => d);
const differences = (a: StyleProfile, b: StyleProfile): string[] => {
	const la = lookOf(a), lb = lookOf(b), mid = (p: StyleProfile) => (p.pacing.visualsPerMin.body[0] + p.pacing.visualsPerMin.body[1]) / 2, ta = top(a), tb = top(b);
	return [
		off(mid(a), mid(b), 0.15) && 'pace', a.text.captions.mode !== b.text.captions.mode && 'captions', a.camera.zoom.inFrames !== b.camera.zoom.inFrames && off(a.camera.zoom.inFrames, b.camera.zoom.inFrames, 0.2) && 'zoom speed',
		off(a.camera.zoom.scale[1], b.camera.zoom.scale[1], 0.12) && 'zoom size', la.fontDisplay !== lb.fontDisplay && 'type', far(la.film?.colors[0] ?? la.accent, lb.film?.colors[0] ?? lb.accent) && 'colour', (la.film?.ground ?? 'colour') !== (lb.film?.ground ?? 'colour') && 'ground',
		(a.sound.music.presence !== b.sound.music.presence || a.sound.music.mood !== b.sound.music.mood) && 'music', off(a.sound.sfx.density, b.sound.sfx.density, 0.3) && 'sounds', a.copy.memes !== b.copy.memes && 'stickers',
		ta.filter((d) => tb.includes(d)).length <= 4 && 'devices', a.transitions.betweenSections !== b.transitions.betweenSections && 'cuts', a.color.mood !== b.color.mood && 'grade',
	].filter((x): x is string => !!x);
};
let least = { n: 99, pair: '', on: '' };
for (const [i, a] of presets.entries()) for (const b of presets.slice(i + 1)) { const d = differences(a, b); if (d.length < least.n) least = { n: d.length, pair: `${a.id} / ${b.id}`, on: d.join(', ') }; }
assert.ok(least.n >= 3, `the two closest styles, ${least.pair}, differ only in ${least.on}`);

// ---- each has its moving picture for the catalogue
const missing = presets.filter((p) => !existsSync(`src/pro/previews/style-${p.id}.webp`) || !existsSync(`src/pro/previews/style-${p.id}.still.webp`)).map((p) => p.id);
if (!process.env.NO_PREVIEWS) assert.deepEqual(missing, [], 'run scripts/style-previews.mts');
if (!process.env.NO_PREVIEWS) for (const p of presets) assert.ok(readFileSync(`src/pro/previews/style-${p.id}.still.webp`).length > 1500, `${p.id}: the still shows something`);
console.log(`styles: ${presets.length} styles and ${traits.length} traits checked; the two closest (${least.pair}) differ in ${least.n} ways: ${least.on}`);
