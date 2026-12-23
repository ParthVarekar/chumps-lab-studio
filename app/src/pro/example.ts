import { api } from '../api';
import { useEd } from './store';

/** Makes a project of the recording that comes with the app, and offers to edit it. */
export async function openExample(): Promise<void> {
	const r = await fetch('/api/v2/example', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: '{}' }), d = (await r.json().catch(() => null)) as { dir?: string; error?: string } | null;
	if (!d?.dir) throw new Error(d?.error ?? `HTTP ${r.status}`);
	useEd.setState({ projects: await api.projects(), dialog: null });
	await useEd.getState().open(d.dir);
	useEd.setState({ dialog: 'auto-edit' });
}
