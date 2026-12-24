import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { cachedHardware } from '@cls/engine/scripts/lib/hw';
import { getTmpDir } from '../shared/app-paths';
import { killTree } from './run';

export interface ExportJobStatus {
	jobId: string;
	state: 'running' | 'done' | 'failed' | 'cancelled';
	startedAt: number;
	done: number;
	total: number;
	code: number | null;
	output: string | null;
	message: string | null;
	notice: string | null;
	cancelled?: boolean;
}

interface Job {
	status: ExportJobStatus;
	completion: Promise<ExportJobStatus>;
	process: ChildProcess;
	cancelled: boolean;
}

type Emit = (event: unknown) => void;
const jobs = new Map<string, Job>();
let active: Job | undefined;

export function exportJobStatus(id: string): ExportJobStatus {
	const job = jobs.get(id);
	if (!job) throw new Error('Export job was not found.');
	return { ...job.status };
}

export function startExportJob(cwd: string, args: string[], emit: Emit) {
	if (active) throw new Error('An export is already running.');
	const jobId = randomUUID();
	const status: ExportJobStatus = {
		jobId, state: 'running', startedAt: Date.now(), done: 0, total: 0, output: null, code: null, message: null, notice: null,
	};
	const tmpDir = getTmpDir(), known = cachedHardware();
	mkdirSync(tmpDir, { recursive: true });
	const child = spawn(process.execPath, args, {
		cwd,
		windowsHide: true,
		detached: process.platform !== 'win32',
		env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TEMP: tmpDir, TMP: tmpDir, ...(known ? { CLS_HARDWARE: JSON.stringify(known) } : {}) },
	});
	let complete!: (status: ExportJobStatus) => void;
	const completion = new Promise<ExportJobStatus>((resolve) => { complete = resolve; });
	const job = { status, completion, process: child, cancelled: false };
	active = job;
	jobs.set(jobId, job);
	for (const [id, old] of jobs) { if (jobs.size <= 32) break; if (old.status.state !== 'running') jobs.delete(id); }
	emit({ type: 'export', state: 'start', startedAt: status.startedAt, jobId });

	const stdout: string[] = [];
	let lastError: string | undefined;
	const line = (text: string, error: boolean) => {
		const progress = /(?:progress:\s*|chunk )(\d+)\/(\d+)/.exec(text);
		if (progress && (text.startsWith('progress:') || !status.total)) {
			status.done = Number(progress[1]);
			status.total = Number(progress[2]);
			emit({ type: 'export', state: 'progress', jobId, done: status.done, total: status.total });
		}
		const notice = /^notice:\s*(.+)/.exec(text)?.[1];
		if (notice) {
			status.notice = notice;
			emit({ type: 'export', state: 'notice', jobId, notice });
		}
		if (error && /\b(fail\w*|error|not enough|missing)\b/i.test(text)) lastError = text;
		if (!error) {
			stdout.push(text);
			if (stdout.length > 4) stdout.shift();
		}
	};
	const forward = (stream: NodeJS.ReadableStream, error: boolean) => {
		let rest = '';
		stream.setEncoding('utf8');
		stream.on('data', (text: string) => {
			emit({ type: 'log', jobId, text });
			const lines = (rest + text).split(/\r?\n/);
			rest = lines.pop() ?? '';
			for (const value of lines) if (value.trim()) line(value.trim(), error);
		});
		stream.on('end', () => { if (rest.trim()) line(rest.trim(), error); });
	};
	forward(child.stdout!, false);
	forward(child.stderr!, true);
	const finish = (exitCode: number, failure?: string) => {
		if (status.state !== 'running') return;
		active = undefined;
		status.code = job.cancelled ? 130 : exitCode;
		status.state = job.cancelled ? 'cancelled' : exitCode === 0 ? 'done' : 'failed';
		status.cancelled = job.cancelled;
		status.output = status.state === 'done' ? stdout.at(-1) ?? null : null;
		status.message = job.cancelled ? 'Export cancelled' : exitCode === 0 ? stdout.at(-2) ?? null : failure ?? lastError ?? 'Export failed.';
		emit({ type: 'export', state: status.state, jobId, output: status.output });
		complete({ ...status });
	};
	child.on('error', (error) => finish(1, error.message));
	child.on('close', (code) => finish(code ?? 1));
	return job;
}

export function cancelExportJob(jobId?: string) {
	const job = active;
	if (!job || (jobId && job.status.jobId !== jobId)) return { ok: false };
	job.cancelled = true;
	const pid = job.process.pid;
	if (pid) {
		if (process.platform === 'win32') {
			// The encoder and Chrome can outlive the worker when only the parent is stopped.
			killTree(pid);
		} else {
			try { process.kill(-pid, 'SIGTERM'); }
			catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
		}
	}
	return { ok: true };
}
