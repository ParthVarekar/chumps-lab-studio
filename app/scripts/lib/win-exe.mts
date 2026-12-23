/**
 * Name, version and icon of a Windows program, as Explorer and the task bar show them. The icon and the version block are
 * put together here; exe-resources.ps1 writes them into the file with the functions Windows has for that.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const text = (s: string) => Buffer.from(`${s}\0`, 'utf16le'), even = (b: Buffer) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
/** One block of a version resource: length, length of the value, kind, name, value, blocks inside. */
function block(name: string, value: Buffer, isText: boolean, inside: Buffer[] = []): Buffer {
	let out = Buffer.concat([even(Buffer.concat([Buffer.alloc(6), text(name)])), value]);
	for (const b of inside) out = Buffer.concat([even(out), b]);
	out.writeUInt16LE(out.length, 0); out.writeUInt16LE(isText ? value.length / 2 : value.length, 2); out.writeUInt16LE(isText ? 1 : 0, 4);
	return out;
}
export function versionBlock(version: string, strings: Record<string, string>): Buffer {
	const [a = 0, b = 0, c = 0, d = 0] = version.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0), fixed = Buffer.alloc(52);
	[0xfeef04bd, 0x10000, (a << 16) | b, (c << 16) | d, (a << 16) | b, (c << 16) | d, 0x3f, 0, 0x40004, 1, 0, 0, 0].forEach((n, i) => fixed.writeUInt32LE(n >>> 0, i * 4));
	const table = block('040904b0', Buffer.alloc(0), true, Object.entries({ ...strings, FileVersion: version, ProductVersion: version }).map(([k, v]) => block(k, text(v), true)));
	return block('VS_VERSION_INFO', fixed, false, [block('StringFileInfo', Buffer.alloc(0), true, [table]), block('VarFileInfo', Buffer.alloc(0), true, [block('Translation', Buffer.from([0x09, 0x04, 0xb0, 0x04]), false)])]);
}
/** The pictures of an .ico file, and the list of them as a program holds it. */
export function iconParts(ico: Buffer): { group: Buffer; images: Buffer[] } {
	const n = ico.readUInt16LE(4), group = Buffer.alloc(6 + n * 14), images: Buffer[] = [];
	ico.copy(group, 0, 0, 6);
	for (let i = 0; i < n; i++) { const at = 6 + i * 16; ico.copy(group, 6 + i * 14, at, at + 12); group.writeUInt16LE(i + 1, 6 + i * 14 + 12); images.push(ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8))); }
	return { group, images };
}
export function brandExe(exe: string, o: { icon: string; version: string; strings: Record<string, string>; tmp: string }): void {
	mkdirSync(o.tmp, { recursive: true });
	const dir = mkdtempSync(path.join(o.tmp, 'exe-')), { group, images } = iconParts(readFileSync(o.icon));
	try {
		writeFileSync(path.join(dir, 'version.bin'), versionBlock(o.version, o.strings)); writeFileSync(path.join(dir, 'group.bin'), group);
		images.forEach((b, i) => writeFileSync(path.join(dir, `icon-${i + 1}.bin`), b));
		const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'exe-resources.ps1'), '-Exe', exe, '-Dir', dir], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
		if (r.status !== 0) throw new Error(`The name and icon could not be written into ${path.basename(exe)}: ${(r.stderr || r.stdout).trim().slice(-600)}`);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}
