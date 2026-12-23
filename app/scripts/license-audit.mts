// Third-party licence audit: every production npm package, every Python package in the sidecar environment, and the
// runtimes, models, fonts and sound/sticker packs the app ships or downloads. Writes THIRD_PARTY_NOTICES.md at the
// repo root and exits non-zero if anything is strong copyleft or unknown in what would ship.
//   cd app && node ../node_modules/tsx/dist/cli.mjs scripts/license-audit.mts [--python <python.exe>] [--check]
// --check: print the summary only (no file written); used by the guard test.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUDIO = 'D:/ChumpsLabStudio';

export type LicClass = 'permissive' | 'weak-copyleft' | 'strong-copyleft' | 'attribution' | 'custom' | 'unknown';
export interface Entry { name: string; version: string; license: string; cls: LicClass; source: string; note?: string }

// ------------------------------------------------------------------ classification
const PERMISSIVE = /^(MIT|MIT-0|ISC|BSD-[234]-Clause(-Clear)?|BSD|0BSD|Apache-2\.0|Apache|Unlicense|CC0-1\.0|CC0|Zlib|BlueOak-1\.0\.0|Python-2\.0|PSF-2\.0|PSF|WTFPL|OFL-1\.1|HPND|BSL-1\.0|X11|Unicode-DFS-2016|Unicode-3\.0|CC-PDDC|MIT-CMU)$/i;
const WEAK = /^(LGPL|MPL|EPL|CDDL|CPL)/i;
const STRONG = /^(GPL|AGPL|SSPL|OSL|EUPL)/i;
const ATTR = /^CC-BY(-\d|$)(?!.*-SA)|^CC-BY-[\d.]+$/i;
const SHAREALIKE = /^CC-BY-(NC-)?SA/i;

/** One SPDX id → class. */
function classOne(id: string): LicClass {
	const s = id.trim().replace(/^\(|\)$/g, '').replace(/\+$/, '').replace(/-(only|or-later)$/i, '');
	if (!s || s === 'UNKNOWN' || s === 'UNLICENSED') return 'unknown';
	if (/^Remotion/i.test(s)) return 'custom';
	if (PERMISSIVE.test(s)) return 'permissive';
	if (STRONG.test(s) || SHAREALIKE.test(s)) return 'strong-copyleft';
	if (WEAK.test(s)) return 'weak-copyleft';
	if (ATTR.test(s)) return 'attribution';
	return 'unknown';
}
const RANK: Record<LicClass, number> = { permissive: 0, attribution: 1, 'weak-copyleft': 2, custom: 3, unknown: 4, 'strong-copyleft': 5 };

/** An SPDX expression → class: OR takes the most permissive option, AND the most restrictive. */
export function classify(expr: string): LicClass {
	const e = expr.trim();
	if (!e) return 'unknown';
	const or = splitTop(e, 'OR');
	if (or.length > 1) return or.map(classify).sort((a, b) => RANK[a] - RANK[b])[0];
	const and = splitTop(e, 'AND');
	if (and.length > 1) return and.map(classify).sort((a, b) => RANK[b] - RANK[a])[0];
	if (/^\(.*\)$/.test(e)) return classify(e.slice(1, -1));
	return classOne(e.replace(/\s+WITH\s+.*$/i, ''));
}
function splitTop(e: string, op: 'OR' | 'AND'): string[] {
	const out: string[] = []; let depth = 0, cur = '';
	const toks = e.split(/(\(|\)|\s+)/).filter((t) => t !== '');
	for (const t of toks) {
		if (t === '(') depth++;
		if (t === ')') depth--;
		if (depth === 0 && t.toUpperCase() === op) { out.push(cur.trim()); cur = ''; continue; }
		cur += t;
	}
	out.push(cur.trim());
	return out.filter(Boolean);
}

// ------------------------------------------------------------------ npm (production tree of the workspaces)
function licenseOfPkg(dir: string): string {
	try {
		const p = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { license?: string | { type?: string }; licenses?: { type?: string }[] };
		const see = typeof p.license === 'string' ? /^SEE LICEN[CS]E IN (.+)$/i.exec(p.license.trim()) : null;
		if (see) {
			const f = path.join(dir, see[1].trim());
			const t = existsSync(f) ? readFileSync(f, 'utf8').slice(0, 400) : '';
			return /Remotion License/i.test(t) ? 'Remotion-License' : 'UNKNOWN';
		}
		if (typeof p.license === 'string') return p.license;
		if (p.license && typeof p.license === 'object' && p.license.type) return p.license.type;
		if (Array.isArray(p.licenses)) return p.licenses.map((l) => l.type).filter(Boolean).join(' OR ');
	} catch { /* fall through */ }
	const lic = existsSync(dir) ? readdirSync(dir).find((f) => /^licen[cs]e/i.test(f)) : undefined;
	if (lic) {
		const t = readFileSync(path.join(dir, lic), 'utf8').slice(0, 400);
		if (/Remotion License/i.test(t)) return 'Remotion-License';
		if (/MIT License|Permission is hereby granted, free of charge/i.test(t)) return 'MIT';
		if (/Apache License/i.test(t)) return 'Apache-2.0';
	}
	if (/[\\/]node_modules[\\/](@remotion[\\/]|remotion$)/.test(dir)) return 'Remotion-License'; // Remotion packages without a licence field
	return 'UNKNOWN';
}

/** Where a package is installed: looked for from the package that needs it upwards, as Node does, and in the right version. */
function folderOf(name: string, version: string, from: string): string | undefined {
	for (let d = from; ; d = path.dirname(d)) {
		const file = path.join(d, 'node_modules', name, 'package.json');
		if (existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version === version) return path.dirname(file);
		if (d === ROOT || path.dirname(d) === d) return undefined;
	}
}

export function npmEntries(): Entry[] {
	const r = spawnSync('npm ls --omit=dev --all --json', { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 64e6 });
	const tree = JSON.parse(r.stdout || '{}') as { dependencies?: Record<string, Node> };
	type Node = { version?: string; dependencies?: Record<string, Node>; path?: string; missing?: boolean };
	const out = new Map<string, Entry>();
	const walk = (deps: Record<string, Node> | undefined, parentDir: string) => {
		for (const [name, node] of Object.entries(deps ?? {})) {
			if (name.startsWith('@cls/')) { walk(node.dependencies, path.join(ROOT, name === '@cls/app' ? 'app' : 'engine')); continue; }
			if (!node.version || node.missing) continue; // optional for another platform, or an absent peer: not installed, not shipped
			const key = `${name}@${node.version}`;
			if (out.has(key)) continue;
			const dir = folderOf(name, node.version, parentDir) ?? path.join(ROOT, 'node_modules', name);
			const license = licenseOfPkg(dir);
			out.set(key, { name, version: node.version ?? '?', license, cls: classify(license), source: 'npm' });
			walk(node.dependencies, dir);
		}
	};
	walk(tree.dependencies, ROOT);
	return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ Python (the sidecar environment)
const PY_SCRIPT = `
import json, importlib.metadata as md
out = []
for d in md.distributions():
    m = d.metadata
    lic = m.get('License-Expression') or ''
    if not lic:
        cls = [c.split('::')[-1].strip() for c in (m.get_all('Classifier') or []) if c.startswith('License ::')]
        lic = ' OR '.join(cls) if cls else (m.get('License') or '')
    out.append({'name': m.get('Name') or '?', 'version': m.get('Version') or '?', 'license': (lic or '').strip()[:120]})
print(json.dumps(out))
`;
const PY_CLASSIFIER_MAP: [RegExp, string][] = [
	[/^MIT License$/i, 'MIT'], [/^BSD License$/i, 'BSD'], [/Apache Software License/i, 'Apache-2.0'], [/^ISC License/i, 'ISC'],
	[/Python Software Foundation License/i, 'PSF-2.0'], [/Mozilla Public License 2\.0/i, 'MPL-2.0'], [/GNU Lesser General Public License/i, 'LGPL'],
	[/GNU Library or Lesser General Public License/i, 'LGPL'], [/GNU Affero General Public License/i, 'AGPL'], [/GNU General Public License/i, 'GPL'],
	[/Historical Permission Notice/i, 'HPND'], [/The Unlicense/i, 'Unlicense'], [/zlib/i, 'Zlib'], [/Public Domain/i, 'Unlicense'],
	[/^(new |modified |3-clause |2-clause )?BSD/i, 'BSD'], [/^Apache[- ]?(License)?[ ,-]*(Version )?2(\.0)?/i, 'Apache-2.0'], [/^MIT/i, 'MIT'],
];
function normPy(lic: string): string {
	if (!lic) return 'UNKNOWN';
	return lic.split(/\s+OR\s+/).map((part) => {
		const p = part.trim();
		for (const [re, id] of PY_CLASSIFIER_MAP) if (re.test(p)) return id;
		return /\s/.test(p) && p.length > 30 ? 'UNKNOWN' : p; // long free text = a whole licence pasted in
	}).join(' OR ');
}
/** Packages whose metadata is missing or misleading, checked by hand against the files they install (9 Dec 2026). */
const PY_OVERRIDES: Record<string, { license: string; note: string }> = {
	'kokoro-onnx': { license: 'MIT', note: 'dist-info/licenses/LICENSE is MIT.' },
	'espeakng-loader': { license: 'GPL-3.0-or-later', note: 'Bundles espeak-ng.dll and its data; espeak-ng is GPL-3.0+. Pulled in by Kokoro TTS.' },
	'phonemizer-fork': { license: 'GPL-3.0', note: 'Kokoro TTS uses it to turn text into phonemes.' },
};
const PY_SELF = new Set(['cls-sidecar']);
export function pythonEntries(python: string): Entry[] {
	if (!existsSync(python)) return [];
	const r = spawnSync(python, ['-I', '-c', PY_SCRIPT], { encoding: 'utf8', maxBuffer: 16e6 });
	const rows = JSON.parse(r.stdout || '[]') as { name: string; version: string; license: string }[];
	const seen = new Set<string>();
	return rows.filter((x) => !PY_SELF.has(x.name.toLowerCase()) && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase()))
		.map((x) => {
			const o = PY_OVERRIDES[x.name.toLowerCase()];
			const license = o?.license ?? normPy(x.license);
			return { name: x.name, version: x.version, license, cls: classify(license), source: 'python', note: o?.note } as Entry;
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ runtimes, models and asset packs (hand-listed, checked by humans)
function electronVersion(): string {
	try { return (JSON.parse(readFileSync(path.join(ROOT, 'app', 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> }).devDependencies?.electron ?? '?'; } catch { return '?'; }
}
export function staticEntries(): Entry[] {
	const e: Entry[] = [
		{ name: 'Electron (ships Chromium, Node.js, ffmpeg.dll)', version: electronVersion(), license: 'MIT', cls: 'permissive', source: 'runtime', note: 'Ship Electron\'s LICENSES.chromium.html with the app.' },
		{ name: 'FFmpeg', version: '7.1.5 (BtbN, n7.1.5-12-g1fdbca85aa)', license: 'LGPL-3.0-or-later', cls: 'weak-copyleft', source: 'runtime', note: 'In the app for customers: programs and libraries, unchanged. Licence and source: resources/bin/FFMPEG-LICENSE.txt. A test build has the GPL build of the PC it was made on, and must not be passed on.' },
		{ name: 'NVIDIA Parakeet TDT 0.6B v3 (ONNX export by istupakov)', version: 'int8', license: 'CC-BY-4.0', cls: 'attribution', source: 'model', note: 'Downloaded on first use, not bundled. Credit NVIDIA. Training data includes LDC Fisher (see docs/legal/licensing.md).' },
		{ name: 'whisper.cpp (The ggml authors)', version: '1.9.5', license: 'MIT', cls: 'permissive', source: 'runtime', note: 'Comes with the desktop app; notice in resources/whisper/LICENSE.txt.' },
		{ name: 'Whisper base.en (OpenAI)', version: 'ggml', license: 'MIT', cls: 'permissive', source: 'model', note: 'Comes with the desktop app.' },
		{ name: 'Microsoft Visual C++ runtime', version: '14', license: 'LicenseRef-Microsoft-Distributable-Code', cls: 'custom', source: 'runtime', note: 'Five DLLs beside the programs that need them.' },
		{ name: 'chrome-headless-shell (Chromium)', version: 'as Remotion pins it', license: 'BSD-3-Clause', cls: 'permissive', source: 'runtime', note: 'Its notices are in LICENSE.headless_shell.' },
		{ name: 'Kokoro-82M (hexgrad)', version: 'onnx', license: 'Apache-2.0', cls: 'permissive', source: 'model', note: 'D:\\ChumpsLabStudio\\models\\kokoro' },
		{ name: 'RapidOCR (PP-OCR models)', version: 'onnx', license: 'Apache-2.0', cls: 'permissive', source: 'model' },
		{ name: 'Qwen4-35B-A3B (local llama.cpp server)', version: 'UD-IQ2_S', license: 'user-supplied, not shipped', cls: 'permissive', source: 'model', note: 'Runs on the user\'s own server; never bundled.' },
		{ name: 'Simple Icons (@iconify-json/simple-icons)', version: 'npm', license: 'CC0-1.0 data; the logos are trademarks of their owners', cls: 'permissive', source: 'asset', note: 'Brand logos in videos: nominative use only; never imply endorsement.' },
	];
	// sound effects: one row per pack
	try {
		const c = JSON.parse(readFileSync(`${STUDIO}/library/sfx/catalog.json`, 'utf8')) as unknown;
		const items = (Array.isArray(c) ? c : (c as { items?: unknown[] }).items ?? Object.values(c as object)[0]) as { source?: { pack?: string; author?: string; url?: string; licence?: string; license?: string } }[];
		const packs = new Map<string, { n: number; s: NonNullable<(typeof items)[0]['source']> }>();
		for (const it of items) { const s = it.source ?? {}; const k = s.pack ?? '?'; const p = packs.get(k) ?? { n: 0, s }; p.n++; packs.set(k, p); }
		for (const [pack, { n, s }] of packs) { const lic = s.licence ?? s.license ?? 'UNKNOWN'; e.push({ name: `SFX pack: ${pack}${s.author ? ` (${s.author})` : ''}`, version: `${n} files`, license: lic, cls: classify(lic), source: 'asset', note: s.url }); }
	} catch { e.push({ name: 'SFX library', version: '?', license: 'UNKNOWN', cls: 'unknown', source: 'asset', note: 'catalog.json not found' }); }
	// reaction stickers (memes): grouped by licence
	try {
		const c = JSON.parse(readFileSync(`${STUDIO}/library/memes/catalog.json`, 'utf8')) as { memes?: { license?: string; licence?: string }[] };
		const by = new Map<string, number>();
		for (const m of c.memes ?? []) { const l = m.license ?? m.licence ?? 'UNKNOWN'; by.set(l, (by.get(l) ?? 0) + 1); }
		for (const [l, n] of by) e.push({ name: 'Reaction stickers (memes library)', version: `${n} items`, license: l, cls: classify(l), source: 'asset', note: 'Per-item credits: library/memes/CREDITS.md (must appear in the video description or credits).' });
	} catch { /* no meme library */ }
	return e;
}

// ------------------------------------------------------------------ report
const CLASS_LABEL: Record<LicClass, string> = {
	permissive: 'Permissive (keep the notice)', attribution: 'Attribution (credit required)', 'weak-copyleft': 'Weak copyleft (notice; source of *modified* files)',
	custom: 'Custom licence (read it)', unknown: 'Unknown (check by hand)', 'strong-copyleft': 'Strong copyleft (cannot ship in closed software)',
};
function table(rows: Entry[]): string {
	return ['| Name | Version | Licence | Class | Note |', '|---|---|---|---|---|', ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.license.replace(/\|/g, '/')} | ${r.cls} | ${(r.note ?? '').replace(/\|/g, '/')} |`)].join('\n');
}
export function audit(python = `${STUDIO}/envs/sidecar/Scripts/python.exe`) {
	const npm = npmEntries(), py = pythonEntries(python), extra = staticEntries();
	const all = [...npm, ...py, ...extra];
	const count = (rows: Entry[]) => Object.fromEntries((Object.keys(RANK) as LicClass[]).map((k) => [k, rows.filter((r) => r.cls === k).length]));
	return { npm, py, extra, all, counts: { npm: count(npm), python: count(py), other: count(extra) } };
}

function render(a: ReturnType<typeof audit>): string {
	const flagged = a.all.filter((r) => r.cls !== 'permissive');
	const sumRow = (k: LicClass) => `| ${CLASS_LABEL[k]} | ${a.counts.npm[k]} | ${a.counts.python[k]} | ${a.counts.other[k]} |`;
	return `# Third-party notices

Generated by \`app/scripts/license-audit.mts\` on ${new Date().toISOString().slice(0, 10)}. Re-run it after changing dependencies:
\`cd app && node ../node_modules/tsx/dist/cli.mjs scripts/license-audit.mts\`. What the risks mean and what to do: [docs/legal/licensing.md](docs/legal/licensing.md).

Chumps Lab Studio itself has **no licence file yet**, so all rights are reserved by its author (see board task T-0034).

## Summary

| Class | npm (production) | Python (sidecar) | Runtimes, models, assets |
|---|---:|---:|---:|
${(Object.keys(RANK) as LicClass[]).sort((x, y) => RANK[y] - RANK[x]).map(sumRow).join('\n')}

## Needs attention (everything that isn't plain permissive)

${flagged.length ? table(flagged) : 'Nothing.'}

## Runtimes, models and asset packs

${table(a.extra)}

## npm production packages (${a.npm.length})

${table(a.npm)}

## Python packages in the sidecar environment (${a.py.length})

These are installed for development; the installer will ship only what the sidecar imports.

${table(a.py)}
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const i = process.argv.indexOf('--python');
	const a = audit(i > 0 ? process.argv[i + 1] : undefined);
	console.log(JSON.stringify(a.counts));
	const blocking = a.all.filter((r) => (r.cls === 'strong-copyleft' || r.cls === 'unknown') && r.source !== 'python');
	for (const b of blocking) console.log(`  ${b.cls}: ${b.name}@${b.version} (${b.license})`);
	if (!process.argv.includes('--check')) { writeFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), render(a)); console.log('wrote THIRD_PARTY_NOTICES.md'); }
}
