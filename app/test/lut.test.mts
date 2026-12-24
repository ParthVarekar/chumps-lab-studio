// Colour tables (.cube): are files read as they are meant, and does what we show come near what they say?
//   node ../node_modules/tsx/dist/cli.mjs test/lut.test.mts
import assert from 'node:assert/strict';
import { fitLut, packLut, readCube, throughFit, unpackLut } from '@cls/engine/src/seq/lut';

type Look = (r: number, g: number, b: number) => number[];
const c1 = (v: number) => Math.min(1, Math.max(0, v)), S = (x: number) => x * x * (3 - 2 * x), mix = (a: number, b: number, t: number) => a + (b - a) * t, lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const cube = (n: number, f: Look, head = '') => { let s = `# made here\r\nTITLE "Test"\r\n${head}LUT_3D_SIZE ${n}\r\n\r\n`; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) s += f(r / (n - 1), g / (n - 1), b / (n - 1)).map((v) => c1(v).toFixed(6)).join(' ') + '\r\n'; return s; };

// ---- reading
const plain = readCube(cube(5, (r, g, b) => [r, g, b]));
assert.equal(plain.title, 'Test'); assert.deepEqual(plain.at(0.3, 0.9, 0.55).map((v) => Math.round(v * 1e4) / 1e4), [0.3, 0.9, 0.55]);
assert.deepEqual(readCube(cube(2, (r, g, b) => [b, g, r])).at(1, 0.5, 0).map((v) => Math.round(v * 1e4) / 1e4), [0, 0.5, 1], 'red runs fastest');
assert.deepEqual(readCube('LUT_1D_SIZE 3\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0 0 1\n0.25 0.5 0.5\n1 1 0\n').at(0.5, 0.75, 1).map((v) => Math.round(v * 1e4) / 1e4), [0.25, 0.75, 0], 'a table of one dimension');
assert.deepEqual(readCube(cube(3, (r, g, b) => [r, g, b], 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n')).at(1, 0.5, 0).map((v) => Math.round(v * 1e4) / 1e4), [0.5, 0.25, 0], 'its own range');
for (const wrong of ['', 'hello', '{"a":1}', 'LUT_3D_SIZE 1\n0 0 0', 'LUT_3D_SIZE x']) assert.throws(() => readCube(wrong), /not a colour table/);
assert.throws(() => readCube(cube(4, (r, g, b) => [r, g, b]).split('\n').slice(0, 30).join('\n')), /not complete/);

// ---- taking apart, and putting together as the filters do
const looks: Record<string, [Look, number, number]> = {
	'unchanged': [(r, g, b) => [r, g, b], 0.01, 0.1],
	'black and white': [(r, g, b) => { const l = S(lum(r, g, b)); return [l, l, l]; }, 0.5, 2],
	'negative': [(r, g, b) => [1 - r, 1 - g, 1 - b], 0.1, 1],
	'teal and orange': [(r, g, b) => { const t = S(lum(r, g, b)); return [mix(r * 0.86, r * 1.08 + 0.05, t), mix(g * 1.02 + 0.02, g * 0.98, t), mix(b * 1.1 + 0.07, b * 0.8, t)].map((v) => S(c1(v)) * 0.55 + v * 0.45); }, 0.5, 5],
	'faded film': [(r, g, b) => { const l = lum(r, g, b); return [r, g, b].map((v, i) => (0.045 + 0.9 * S(c1((l + (v - l) * 0.82) * 0.96 + 0.02))) * [1.03, 1, 0.94][i]); }, 0.5, 3],
	'red and blue exchanged': [(r, g, b) => [b, g, r], 0.1, 1],
	'only warm colours stay': [(r, g, b) => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), h = d < 1e-6 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4, w = Math.max(0, 1 - Math.abs(h - 0.6) / 0.9) * d, l = lum(r, g, b); return [r, g, b].map((v, i) => mix(l + (v - l) * 0.25, v * [1.05, 1, 0.92][i], Math.min(1, w * 2.4))); }, 1.2, 9],
};
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const colours = Array.from({ length: 3000 }, () => { const v = rnd(), sat = rnd() ** 2, h = rnd() * 6; return [Math.abs(h - 3) - 1, 2 - Math.abs(h - 2), 2 - Math.abs(h - 4)].map((q) => v * (1 - sat * (1 - c1(q)))); });
for (const [name, [look, mean, most]] of Object.entries(looks)) {
	const lut = readCube(cube(17, look)), began = Date.now(), fit = fitLut(lut), kept = unpackLut(JSON.parse(JSON.stringify(packLut(fit))))!, off = colours.flatMap((c) => { const a = lut.at(c[0], c[1], c[2]); return throughFit(kept, c).map((v, i) => Math.abs(v - a[i]) * 255); });
	const m = off.reduce((a, b) => a + b, 0) / off.length, worst = off.sort((a, b) => a - b)[Math.floor(off.length * 0.995)];
	console.log(`${name.padEnd(24)} ${kept.parts.length} parts  off by ${m.toFixed(2)} of 255 on average, ${worst.toFixed(1)} at most (but for half a percent)  ${Date.now() - began} ms`);
	assert.ok(m <= mean && worst <= most, `${name}: ${m} ${worst}`); assert.ok(Date.now() - began < 6000);
}

// ---- what a project keeps
assert.equal(unpackLut([]), null); assert.equal(unpackLut([21, 0]), null); assert.equal(unpackLut([21, 0, 1, 2, 3]), null); assert.equal(unpackLut('x'), null);
console.log('Colour tables: all checks passed');
