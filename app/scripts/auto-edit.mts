// JSON bridge for the heavy Python planner. All timeline mutations stay inside the shared v2 compiler.
import { readFileSync } from 'node:fs';
import path from 'node:path';

console.log = (...values) => console.error(...values);

try {
	await import('../server/offline');
	const { autoEditSnapshot, compileAutoEdit } = await import('../server/auto-edit');
	const [action, target] = process.argv.slice(2);
	if (!target || !['snapshot', 'preview', 'commit'].includes(action)) throw new Error('Use auto-edit.mts snapshot|preview|commit <project-dir>.');
	const dir = path.resolve(target);
	const result = action === 'snapshot' ? autoEditSnapshot(dir)
		: await compileAutoEdit(dir, JSON.parse(readFileSync(0, 'utf8')), action === 'commit');
	process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
	process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
	process.exitCode = 1;
}
