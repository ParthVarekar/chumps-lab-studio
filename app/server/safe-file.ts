/** Files that must not be lost: written so that they are whole or untouched, whatever happens to the PC meanwhile. */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

const rest = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
/** Puts a finished file in the place of another. A virus scanner or a backup that is just reading the old one makes Windows refuse
 *  that for a moment; it is tried again for up to a second and a half. */
export function replaceFile(from: string, to: string): void {
	for (let wait = 5; ; wait *= 2) {
		try { renameSync(from, to); return; } catch (e) {
			if (!['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '') || wait > 700) throw e;
			rest(wait);
		}
	}
}
/** `forced`: the text is on the disk itself before it takes its place. Without that, a power cut can leave a file of the right length with nothing in it. */
export function writeWhole(file: string, text: string, forced = true, mode?: number): void {
	const part = `${file}.${process.pid}.tmp`, fd = openSync(part, 'w', mode);
	try { writeFileSync(fd, text); if (forced) fsyncSync(fd); } finally { closeSync(fd); }
	try { replaceFile(part, file); } catch (e) { rmSync(part, { force: true }); throw e; }
}
/** What is in a JSON file; null when it is not there or cannot be read. For everything that can be made again. */
export function readWhole<T>(file: string): T | null {
	if (!existsSync(file)) return null;
	try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch (e) { console.warn(`[files] ${file} is damaged and is left out: ${(e as Error).message.slice(0, 120)}`); return null; }
}
