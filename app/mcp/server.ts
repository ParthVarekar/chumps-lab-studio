/** `cls mcp`: the editor's tools for an agent, over standard input and output. The setup for each agent is in docs/ai/mcp.md. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { format } from 'node:util';
import { OFFLINE } from '../server/offline';
import { serve } from './protocol';
import { INSTRUCTIONS, progress, TOOLS } from './tools';

export function startMcp(options: { localAgent: boolean }): void {
	// Only messages may go to standard output. Everything else that anything prints goes to standard error.
	const out = process.stdout.write.bind(process.stdout);
	process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
	const log = (...values: unknown[]) => { const line = format(...values); progress.getStore()?.(line); process.stderr.write(`${line}\n`); };
	console.log = console.info = console.error = console.warn = log;
	// (The build writes the version in; there is no package.json next to a bundled server.)
	const version = process.env.CLS_VERSION ?? (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version;
	const receive = serve({
		info: { name: 'chumps-lab-studio', version }, instructions: INSTRUCTIONS, tools: TOOLS, send: (m) => { out(`${JSON.stringify(m)}\n`); },
		// Whatever an agent reads goes to the company that runs its model.
		closed: () => (OFFLINE && !options.localAgent ? 'Strict Offline Mode is on, so nothing of a project may leave this computer, and most agents send what they read to their provider. Switch it off in the settings of Chumps Lab Studio, or start this server with --local-agent if your agent runs on this computer.' : null),
	});
	createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => void receive(line)).on('close', () => process.exit(0));
}
