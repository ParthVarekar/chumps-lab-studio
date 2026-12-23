/**
 * Long work of the server (Auto Edit, a film, music, a vertical version). It is followed here and not in the window that
 * started it: windows can be closed, the bottom bar shows what goes on and what is finished, and a window that is opened
 * again finds its work where it is.
 */
import { create } from 'zustand';
import { reason, resync, useEd, type Dialog } from './store';

export interface JobState<R = unknown> { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; progress?: number; log?: string[]; message?: string; code?: string; packId?: string; report?: R }
export interface Work { route: string; name: string; dialog: Dialog; job: JobState | null; error: string | null; /** finished while its window was closed, and not looked at yet */ news: boolean }
export const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
	if (!r.ok || !d || d.error) throw new Error(d?.error ?? `HTTP ${r.status}`);
	return d;
};
const KINDS: Record<string, { name: string; dialog: Dialog }> = {
	'/api/v2/auto-edit': { name: 'Auto Edit', dialog: 'auto-edit' }, '/api/v2/film': { name: 'Film', dialog: 'film' },
	'/api/v2/score': { name: 'Music', dialog: 'music' }, '/api/v2/reframe': { name: 'New version', dialog: 'reframe' },
};
export const useWork = create<Record<string, Work>>(() => ({}));
const put = (route: string, by: Partial<Work>) => useWork.setState((s) => ({ [route]: { ...(s[route] ?? { route, ...KINDS[route], job: null, error: null, news: false }), ...by } }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function follow(route: string, jobId: string) {
	for (let missed = 0; ;) {
		await wait(400);
		if (useWork.getState()[route]?.job?.jobId !== jobId) return;
		try {
			const job = await post<JobState>(`${route}/status`, { jobId });
			if (useWork.getState()[route]?.job?.jobId !== jobId) return;
			missed = 0;
			const open = useEd.getState().dialog === KINDS[route]?.dialog;
			put(route, { job, news: job.state !== 'running' && job.state !== 'cancelled' && !open });
			if (job.state !== 'running') { if (job.state === 'done' && job.dir === useEd.getState().dir) void resync(); return; }
		} catch (e) {
			// Nobody answers for a moment: the work may still go on. An answer that says no is final.
			if (/failed to fetch|networkerror/i.test(String(e)) && ++missed < 30) continue;
			put(route, { job: null, error: reason(e), news: useEd.getState().dialog !== KINDS[route]?.dialog });
			return;
		}
	}
}
/** The window of a piece of work was opened: it is no news any more. */
export const seen = (route: string) => { if (useWork.getState()[route]?.news) put(route, { news: false }); };

/** `route`: where the work is started; its status and cancel routes are below it. */
export function useJob<R>(route: string) {
	const work = useWork((s) => s[route]), job = (work?.job ?? null) as JobState<R> | null, error = work?.error ?? null;
	return {
		job, error, busy: job?.state === 'running', bad: !!error || job?.state === 'failed',
		/** What to tell the person now, or nothing when nothing was started. */
		says: error ?? (job ? job.message ?? `${job.step}${job.state === 'running' ? '…' : '.'}` : null),
		start: async (body: { dir: string | null } & Record<string, unknown>) => {
			put(route, { error: null, news: false });
			try { const { jobId } = await post<{ jobId: string }>(route, body); put(route, { job: { jobId, dir: body.dir!, state: 'running', step: 'Starting', log: [] } }); void follow(route, jobId); } catch (e) { put(route, { job: null, error: reason(e) }); }
		},
		stop: () => { if (job) void post(`${route}/cancel`, { jobId: job.jobId }).catch(() => undefined); },
		/** Back to the settings. */
		clear: () => put(route, { job: null, error: null, news: false }),
	};
}
