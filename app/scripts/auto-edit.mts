// JSON bridge for the heavy Python planner. All timeline mutations stay inside the shared v2 compiler.
import { readFileSync } from 'node:fs';
import path from 'node:path';

console.log = (...values) => console.error(...values);

try {
	await import('../server/offline');
	const { autoEditSnapshot, compileAutoEdit } = await import('../server/auto-edit');
	const [action, target] = process.argv.slice(2);
	if (!target || !['snapshot', 'preview', 'commit', 'style-draft', 'style-plan'].includes(action)) {
		throw new Error('Use auto-edit.mts snapshot|preview|commit|style-draft|style-plan <project-dir>.');
	}
	const dir = path.resolve(target);
	const input = action === 'snapshot' ? undefined : JSON.parse(readFileSync(0, 'utf8'));
	let result: unknown;
	if (action === 'style-draft' || action === 'style-plan') {
		const { StyleDraftRequest, StylePicks, stylePlanDraft, resolveStylePlan } = await import('../server/style-plan');
		const { loadStudio } = await import('../server/studio');
		const { project, version } = loadStudio(dir);
		if (input.version !== version) throw new Error('The project style changed. Prepare the editing plan again.');
		const facts = StyleDraftRequest.parse(input.facts);
		result = action === 'style-draft' ? stylePlanDraft(project, facts)
			: resolveStylePlan(project, facts, input.picks ? StylePicks.parse(input.picks) : undefined);
	} else result = action === 'snapshot' ? autoEditSnapshot(dir) : await compileAutoEdit(dir, input, action === 'commit');
	process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
	process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
	process.exitCode = 1;
}
