/**
 * Standalone CJS-bundleable entrypoint for the `cls` CLI (T-0064).
 * Development invocations continue using `app/cli/cls.mts` via tsx/Node; packaged builds invoke
 * `dist-server/cls.cjs` directly via `ELECTRON_RUN_AS_NODE=1`.
 */
import '../server/offline';
import { main } from './commands';
import { startMcp } from '../mcp/server';

async function runCli() {
	console.log = (...values) => console.error(...values);
	try {
		const result = await main(process.argv.slice(2));
		process.stdout.write(
			result.human && typeof result.data.text === 'string'
				? `${result.data.text}\n`
				: `${JSON.stringify({ ok: true, ...result.data }, null, result.human ? 2 : 0)}\n`,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const hint = error && typeof error === 'object' && 'hint' in error
			? String((error as { hint?: unknown }).hint)
			: 'Run cls --help or cls guide for examples.';
		process.stdout.write(`${JSON.stringify({ ok: false, error: message, hint })}\n`);
		process.exitCode = 1;
	}
}

// `cls mcp` stays open and answers an agent.
if (process.argv[2] === 'mcp') startMcp({ localAgent: process.argv.includes('--local-agent') });
else void runCli();
