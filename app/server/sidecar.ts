/** Runs a module of the Python sidecar without holding up the editor. Progress lines ("chunk: 3/9", "… -> file") go to `log`. */
import { spawn } from 'node:child_process';
import { resolveAppPaths } from '../shared/app-paths';
import { buildSidecarEnv, resolveSidecarRunner } from './packs';
import { killTree } from './run';

export async function sidecar(args: string[], log: (s: string) => void = () => undefined, o: { signal?: AbortSignal; /** every line it prints */ line?: (s: string) => void } = {}): Promise<string> {
	const runner = resolveSidecarRunner();
	if (!runner.available) throw new Error('The Python sidecar is not installed, so this step cannot run. Install it from Settings.');
	const env = buildSidecarEnv(runner, resolveAppPaths(), { PYTHONIOENCODING: 'utf-8' });
	return new Promise((resolve, reject) => {
		const child = spawn(runner.command, [...runner.baseArgs, '-m', ...args], { cwd: runner.cwd || undefined, env, windowsHide: true });
		let out = '';
		const stop = () => killTree(child.pid);
		if (o.signal?.aborted) stop(); else o.signal?.addEventListener('abort', stop, { once: true });
		const take = (b: Buffer) => { const s = b.toString(); out += s; for (const line of s.split(/\r?\n/)) { if (line) o.line?.(line); if (/^\w+: \d|->/.test(line)) log(line); } };
		child.stdout.on('data', take);
		child.stderr.on('data', take);
		child.on('error', reject);
		child.on('close', (code) => { o.signal?.removeEventListener('abort', stop); });
		child.on('close', (code) => (o.signal?.aborted ? reject(new Error('cancelled')) : code === 0 ? resolve(out) : reject(new Error(out.trim().split(/\r?\n/).slice(-6).join('\n') || `${args[0]} failed`))));
	});
}
