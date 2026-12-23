/**
 * Which libraries does a Windows program need? Read from its import table, so that a build can be checked for what a fresh PC
 * does not have, although this one does: Windows brings its own libraries, but not Microsoft's C++ runtime.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function importsOf(file: string): string[] {
	const d = readFileSync(file);
	if (d.length < 0x100 || d.toString('latin1', 0, 2) !== 'MZ') return [];
	const pe = d.readUInt32LE(0x3c);
	if (pe + 24 > d.length || d.toString('latin1', pe, pe + 4) !== 'PE\0\0') return [];
	const sections = d.readUInt16LE(pe + 6), opt = d.readUInt16LE(pe + 20), o = pe + 24, dirs = o + (d.readUInt16LE(o) === 0x20b ? 112 : 96), out = new Set<string>();
	const at = (rva: number) => { for (let i = 0; i < sections; i++) { const s = o + opt + i * 40, va = d.readUInt32LE(s + 12); if (rva >= va && rva < va + Math.max(d.readUInt32LE(s + 8), d.readUInt32LE(s + 16))) return d.readUInt32LE(s + 20) + rva - va; } return -1; };
	// Libraries loaded with the program, and those loaded when they are first used.
	for (const [index, size, name] of [[1, 20, 12], [13, 32, 4]]) {
		const start = d.readUInt32LE(dirs + index * 8);
		for (let p = start ? at(start) : -1; p > 0 && p + size <= d.length; p += size) { const n = d.readUInt32LE(p + name), q = n ? at(n) : -1; if (q <= 0) break; out.add(d.toString('latin1', q, d.indexOf(0, q)).toLowerCase()); }
	}
	return [...out];
}
const RUNTIME = /^(msvcp|vcruntime|vcomp|concrt|mfc|msvcr\d)/;
/** Programs in a folder that need a library neither they nor the program that loads them have beside them. */
export function missingRuntime(root: string, loadedBy: (dir: string) => string[] = () => []): string[] {
	const out: string[] = [];
	(function walk(dir: string) {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			const file = path.join(dir, e.name);
			if (e.isDirectory()) walk(file);
			else if (/\.(exe|dll|pyd|node)$/i.test(e.name)) for (const n of importsOf(file)) if (RUNTIME.test(n) && ![dir, ...loadedBy(dir)].some((d) => existsSync(path.join(d, n)))) out.push(`${path.relative(root, file).replaceAll('\\', '/')} needs ${n}`);
		}
	})(root);
	return out;
}
