/** Runs other programs without holding up the editor: while one works, saving, playing and asking go on. */
import { spawn, spawnSync } from 'node:child_process';
import { constants, setPriority } from 'node:os';

export interface RunOptions {
	cwd?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal;
	/** Milliseconds; none by default, because long recordings take long. */
	timeout?: number;
	/** Bytes of output that are kept (64 MB). */
	maxBuffer?: number;
	/** Nobody waits for it in front of the screen: other programs, the editor first, go before it. */
	calm?: boolean;
	/** What it reads from its input. */
	input?: string;
	/** Every line of the error output as it comes: progress. */
	line?: (s: string) => void;
}
export interface Ran { /** null: it was stopped, or never started */ status: number | null; stdout: Buffer; stderr: string; error?: Error }

/** Stops a program and everything it started. On Windows a child outlives its parent: stopping `uv` alone leaves Python running. */
export function killTree(pid: number | undefined): void {
	if (!pid) return;
	// Waited for, a tenth of a second. While we wait, Windows keeps the number for this program. If we went on, it could end by
	// itself meanwhile and its number be given to another program, which would then be stopped in its place.
	if (process.platform === 'win32') { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; }
	try { process.kill(pid, 'SIGTERM'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
}

export function run(command: string, args: readonly string[], o: RunOptions = {}): Promise<Ran> {
	return new Promise((resolve) => {
		const child = spawn(command, [...args], { cwd: o.cwd, env: o.env, windowsHide: true, stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }), out: Buffer[] = [], most = o.maxBuffer ?? 64e6;
		let size = 0, err = '', rest = '', error: Error | undefined;
		const stop = (why: string | Error) => { if (error) return; error = why instanceof Error ? why : new Error(why); if (child.exitCode === null && child.signalCode === null) killTree(child.pid); }, cancelled = () => stop('cancelled');
		const timer = o.timeout ? setTimeout(() => stop(`It took longer than ${Math.round(o.timeout! / 1000)} seconds.`), o.timeout) : undefined;
		if (o.calm && child.pid) try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it has ended already, or we may not */ }
		if (o.signal?.aborted) cancelled(); else o.signal?.addEventListener('abort', cancelled, { once: true });
		child.stdin?.on('error', () => { /* it has ended before it read everything; what it said tells why */ }); child.stdin?.end(o.input);
		child.stdout!.on('data', (b: Buffer) => { size += b.length; if (size > most) stop('The program wrote too much output.'); else out.push(b); });
		child.stderr!.on('data', (b: Buffer) => {
			const s = b.toString();
			err = (err + s).slice(-200_000);
			if (!o.line) return;
			const lines = (rest + s).split(/\r?\n/);
			rest = lines.pop()!;
			// Whoever listens may say stop by throwing (a cancelled job does). Thrown from here it would end the whole server.
			for (const l of lines) if (l && !error) try { o.line(l); } catch (e) { stop(e instanceof Error ? e : new Error(String(e))); }
		});
		child.on('error', (e) => { error ??= e; });
		child.on('close', (status) => { clearTimeout(timer); o.signal?.removeEventListener('abort', cancelled); resolve({ status: error ? null : status, stdout: Buffer.concat(out), stderr: err, error }); });
	});
}
