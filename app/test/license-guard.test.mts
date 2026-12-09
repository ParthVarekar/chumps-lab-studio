// Guards the licence perimeter (docs/legal/licensing.md):
//   1. every Remotion package is pinned to the same exact 4.x version (no ^/~, never 5.x without a licence decision);
//   2. the installed Remotion is 4.x;
//   3. no strong-copyleft or unknown licence in the npm production tree (what the desktop app ships);
//   4. the SPDX classifier handles OR / AND / WITH.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/license-guard.test.mts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, npmEntries } from '../scripts/license-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log(`ok  ${name}`); };

check('classifier: OR takes the most permissive, AND the most restrictive', () => {
	assert.equal(classify('MIT'), 'permissive');
	assert.equal(classify('(MIT OR GPL-3.0)'), 'permissive');
	assert.equal(classify('MPL-2.0 AND MIT'), 'weak-copyleft');
	assert.equal(classify('GPL-2.0-only'), 'strong-copyleft');
	assert.equal(classify('GPL-2.0 WITH Classpath-exception-2.0'), 'strong-copyleft');
	assert.equal(classify('LGPL-2.1-or-later'), 'weak-copyleft');
	assert.equal(classify('CC-BY-4.0'), 'attribution');
	assert.equal(classify('CC-BY-SA-4.0'), 'strong-copyleft');
	assert.equal(classify('Remotion-License'), 'custom');
	assert.equal(classify(''), 'unknown');
});

check('Remotion packages are exact-pinned to one 4.x version', () => {
	const versions = new Map<string, string>();
	for (const ws of ['app', 'engine', '.']) {
		const p = JSON.parse(readFileSync(path.join(ROOT, ws, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
		for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
			for (const [name, v] of Object.entries(p[field] ?? {})) {
				if (name !== 'remotion' && !name.startsWith('@remotion/')) continue;
				assert.match(v, /^4\.\d+\.\d+$/, `${ws}/package.json ${field}.${name} = "${v}": pin an exact 4.x version (see docs/legal/licensing.md before any 5.x upgrade)`);
				versions.set(`${ws}:${name}`, v);
			}
		}
	}
	assert.ok(versions.size >= 5, 'expected the Remotion packages to be declared');
	assert.equal(new Set(versions.values()).size, 1, `Remotion versions differ: ${JSON.stringify(Object.fromEntries(versions))}`);
});

check('installed Remotion is 4.x', () => {
	const v = (JSON.parse(readFileSync(path.join(ROOT, 'node_modules', 'remotion', 'package.json'), 'utf8')) as { version: string }).version;
	assert.match(v, /^4\./, `installed remotion is ${v}`);
});

check('npm production tree: no strong copyleft, no unknown licence', () => {
	const rows = npmEntries();
	assert.ok(rows.length > 100, `only ${rows.length} packages found; is npm ls working?`);
	const bad = rows.filter((r) => r.cls === 'strong-copyleft' || r.cls === 'unknown');
	assert.deepEqual(bad.map((r) => `${r.name}@${r.version} (${r.license})`), [], 'run scripts/license-audit.mts and resolve these before shipping');
});

console.log(`license guard: ${n} checks passed`);
