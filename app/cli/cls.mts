#!/usr/bin/env node
import 'tsx/cjs';
import { register } from 'tsx/esm/api';

register();
/** One command: its JSON goes to standard output, everything else to standard error. */
async function run() {
	// Renderers and progress messages must leave stdout available for the JSON result.
	console.log = (...values) => console.error(...values);
	try {
		const { main } = await import('./commands.js');
		const result = await main(process.argv.slice(2));
		process.stdout.write(result.human && typeof result.data.text === 'string'
			? result.data.text + '\n'
			: JSON.stringify({ ok: true, ...result.data }, null, result.human ? 2 : 0) + '\n');
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const hint = error && typeof error === 'object' && 'hint' in error ? String(error.hint) : 'Run cls --help or cls guide for examples.';
		process.stdout.write(JSON.stringify({ ok: false, error: message, hint }) + '\n');
		process.exitCode = 1;
	}
}
// `cls mcp` stays open and answers an agent.
if (process.argv[2] === 'mcp') (await import('../mcp/server.js')).startMcp({ localAgent: process.argv.includes('--local-agent') });
else await run();
