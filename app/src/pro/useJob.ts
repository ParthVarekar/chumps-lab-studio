/** Background work of the server (music, a vertical version): start it, follow it, stop it. It goes on when the panel is closed, and is picked up again when it opens. */
import { useEffect, useState } from 'react';

export interface JobState<R = unknown> { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; progress?: number; message?: string; code?: string; packId?: string; report?: R }
export const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json();
	if (!r.ok || d.error) throw new Error(d.error ?? `HTTP ${r.status}`);
	return d as T;
};
const running = new Map<string, string>();

/** `route`: where the job is started; its status and cancel routes are below it. */
export function useJob<R>(route: string) {
	const [job, setJob] = useState<JobState<R> | null>(null), [error, setError] = useState<string | null>(null);
	useEffect(() => {
		if (!running.has(route)) return;
		let live = true;
		const tick = async () => {
			const jobId = running.get(route);
			if (!live || !jobId) return;
			try { const j = await post<JobState<R>>(`${route}/status`, { jobId }); if (!live) return; setJob(j); if (j.state !== 'running') { running.delete(route); return; } } catch (e) { running.delete(route); setError(e instanceof Error ? e.message : String(e)); return; }
			setTimeout(() => void tick(), 500);
		};
		void tick();
		return () => { live = false; };
	}, [job?.jobId, route]);
	return {
		job, error, busy: job?.state === 'running', bad: !!error || job?.state === 'failed',
		/** What to tell the person now, or nothing when nothing was started. */
		says: error ?? (job ? job.message ?? `${job.step}${job.state === 'running' ? '…' : '.'}` : null),
		start: async (body: { dir: string | null } & Record<string, unknown>) => {
			setError(null);
			try { const { jobId } = await post<{ jobId: string }>(route, body); running.set(route, jobId); setJob({ jobId, dir: body.dir!, state: 'running', step: 'Starting' }); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
		},
		stop: () => { if (job) void post(`${route}/cancel`, { jobId: job.jobId }); },
	};
}
