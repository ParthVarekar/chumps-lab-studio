/** Work that takes a while, run in the background of the editor: started, asked about and stopped over the API. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export interface Job<R> {
	jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled';
	/** What is happening now, and everything that happened. */
	step: string; log: string[]; startedAt: number;
	/** 0 to 1, when the work can tell. */
	progress?: number;
	message?: string; code?: string; packId?: string; report?: R;
}
export interface JobContext { log: (line: string) => void; progress: (share: number, step?: string) => void; signal: AbortSignal }
/** An error a person can do something about: `code` and `packId` let the editor offer the way out. */
export class JobProblem extends Error { constructor(message: string, readonly code?: string, readonly packId?: string) { super(message); } }

export class Jobs<R> {
	private readonly all = new Map<string, { job: Job<R>; stop: AbortController }>();
	/** `kind` names the events sent to open editors; `busy` is what a second start is told. */
	constructor(private readonly kind: string, private readonly emit: (e: unknown) => void, private readonly busy = 'This is already running. Wait for it, or stop it first.') {}

	start(dir: string, work: (c: JobContext) => Promise<R>, done: (r: R) => string = () => 'Done'): { jobId: string } {
		if ([...this.all.values()].some((j) => j.job.state === 'running' && j.job.dir === dir)) throw new Error(this.busy);
		const job: Job<R> = { jobId: randomUUID(), dir, state: 'running', step: 'Starting', log: [], startedAt: Date.now() }, stop = new AbortController();
		this.all.set(job.jobId, { job, stop });
		if (this.all.size > 24) for (const [id, j] of this.all) if (j.job.state !== 'running') { this.all.delete(id); break; }
		const tell = () => this.emit({ type: this.kind, jobId: job.jobId, dir, state: job.state, step: job.step, progress: job.progress });
		const check = () => { if (stop.signal.aborted) throw new Error('cancelled'); };
		let told = 0;
		void (async () => work({
			signal: stop.signal,
			log: (line) => { check(); job.step = line; job.log.push(line); if (job.log.length > 300) job.log.shift(); tell(); },
			progress: (share, step) => { check(); job.progress = Math.min(1, Math.max(0, share)); if (step) job.step = step; if (Date.now() - told > 250) { told = Date.now(); tell(); } },
		}))().then((report) => { job.report = report; job.state = stop.signal.aborted ? 'cancelled' : 'done'; job.step = job.state === 'done' ? done(report) : 'Stopped'; }, (e: unknown) => {
			job.state = stop.signal.aborted ? 'cancelled' : 'failed';
			job.message = job.step = stop.signal.aborted ? 'Stopped' : e instanceof z.ZodError ? e.issues.map((i) => i.message).join(' ') : e instanceof Error ? e.message : String(e);
			if (e instanceof JobProblem) { job.code = e.code; job.packId = e.packId; }
		}).finally(tell);
		return { jobId: job.jobId };
	}
	private find(b: unknown) { const j = this.all.get(z.object({ jobId: z.string() }).parse(b).jobId); if (!j) throw new Error('That job is not known any more.'); return j; }
	status = (b: unknown): Job<R> => this.find(b).job;
	cancel = (b: unknown): { ok: boolean } => { const j = this.find(b); if (j.job.state === 'running') { j.stop.abort(); j.job.step = 'Stopping'; } return { ok: true }; };
	/** Resolves when a job has ended, for callers that want to wait. */
	async wait(jobId: string): Promise<Job<R>> { for (;;) { const j = this.find({ jobId }).job; if (j.state !== 'running') return j; await new Promise((r) => setTimeout(r, 60)); } }
}
