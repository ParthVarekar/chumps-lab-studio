/**
 * Request-level safety for the local server (main.ts). The request handler is async, so anything it throws outside a
 * route's own try/catch becomes an unhandled promise rejection, and Node ends the process on those: one malformed
 * Origin header or a bad %-escape in a URL used to take the whole editor down. Everything here turns such input into a
 * plain 4xx/5xx answer, and turns validation errors into sentences a person (or an agent) can act on.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

type Issue = { path?: PropertyKey[]; message?: string; code?: string };
/** A Zod error (v3 or v4) without importing zod here: both carry an `issues` array. */
const zodIssues = (e: unknown): Issue[] | null =>
	e && typeof e === 'object' && Array.isArray((e as { issues?: unknown }).issues) && (e as Error).name === 'ZodError'
		? (e as { issues: Issue[] }).issues : null;

/** `['ops', 2, 'at']` → `ops[2].at` */
export function issuePath(path: readonly PropertyKey[] = []): string {
	return path.reduce<string>((out, key) => typeof key === 'number' ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key), '');
}

/** The answer for a failed request: readable text in `error`, plus the structured `issues` for validation errors. */
export function errorBody(e: unknown): { error: string; issues?: { path: string; message: string }[] } {
	const issues = zodIssues(e);
	if (issues) {
		const list = issues.map((i) => ({ path: issuePath(i.path), message: i.message ?? 'invalid value' }));
		const shown = list.slice(0, 5).map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('; ');
		return { error: `Invalid request: ${shown}${list.length > 5 ? ` (and ${list.length - 5} more)` : ''}`, issues: list };
	}
	if (e instanceof Error) return { error: e.message };
	return { error: String(e) };
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
	if (res.headersSent) { res.destroy(); return; }
	res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body ?? null));
}

/** decodeURIComponent that answers null for malformed escapes (e.g. "%E0%A4%A") instead of throwing. */
export function safeDecode(s: string): string | null {
	try { return decodeURIComponent(s); } catch { return null; }
}

/** The host of an Origin header, or null when it isn't a URL ("null", garbage). */
export function originHost(origin: string): string | null {
	try { return new URL(origin).host; } catch { return null; }
}

/** The JSON body of a POST: rejects (and stops reading) past `limit` bytes; a broken connection rejects instead of hanging. */
export function readJson(req: IncomingMessage, limit = 50e6): Promise<any> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (c: Buffer) => {
			size += c.length;
			if (size > limit) { reject(Object.assign(new Error(`The request body is larger than ${Math.round(limit / 1e6)} MB.`), { status: 413 })); req.destroy(); return; }
			chunks.push(c);
		});
		req.on('error', reject);
		req.on('aborted', () => reject(new Error('The request was cancelled.')));
		req.on('end', () => {
			const body = Buffer.concat(chunks).toString('utf8');
			if (!body.trim()) { resolve({}); return; }
			try { resolve(JSON.parse(body)); }
			catch { reject(Object.assign(new Error('The request body is not valid JSON.'), { status: 400 })); }
		});
	});
}

/** Wrap the server's request handler: an unexpected throw becomes a 500 with a short message (details in the log). */
export function guardRequests(handler: (req: IncomingMessage, res: ServerResponse) => unknown) {
	return async (req: IncomingMessage, res: ServerResponse) => {
		try { await handler(req, res); }
		catch (e) {
			console.error(`[server] ${req.method} ${req.url} failed:`, e);
			sendJson(res, 500, { error: 'The server hit an unexpected error while handling this request. The details are in the server log.' });
		}
	};
}

let installed = false;
/**
 * A stray rejected promise (a fire-and-forget task inside a route) or an error thrown in an event handler is logged instead
 * of ending the server: every edit is on disk the moment it is made, so going on is safe, and stopping would take the
 * editor away from somebody in the middle of their work. Only a server that cannot listen at all has to end.
 */
export function installProcessGuards() {
	if (installed) return;
	installed = true;
	process.on('unhandledRejection', (reason) => console.error('[server] unhandled promise rejection (server kept running):', reason));
	process.on('uncaughtException', (error: NodeJS.ErrnoException) => {
		console.error('[server] uncaught error (server kept running):', error);
		if (error.syscall === 'listen') process.exit(1);
	});
}
