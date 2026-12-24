/**
 * The AI somebody already pays for, for Auto Edit: asked through the provider's own program, which they have installed and signed in to themselves. It gets one question on its
 * input and gives one answer; it may use no tools and sees no files. We never see a password, a key or a token.
 *
 * Only on the owner's PC. A product that is sold may not send its users' questions through their Claude plan (code.claude.com/docs/en/legal-and-compliance, "Authentication and
 * credential use"), so customers get the choice of a key of their own instead. A file switches it on: <studio root>/owner.json with {"subscriptions": true}.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { getTmpDir, resolveAppPaths } from '../shared/app-paths';
import { activeAiMode, type ChatMessage } from './llm';
import { offlineGuardInstalled } from './offline';
import { run } from './run';

export const SUBSCRIPTIONS = { 'claude-code': { name: 'Claude', plan: 'your Claude plan', login: 'claude auth login' }, codex: { name: 'ChatGPT', plan: 'your ChatGPT plan', login: 'codex login' } } as const;
export type SubscriptionId = keyof typeof SUBSCRIPTIONS;
export interface Subscription { id: SubscriptionId; name: string; ready: boolean; /** What is missing, in words. */ why?: string }

export function subscriptionsAllowed(): boolean {
	if (process.env.CLS_SUBSCRIPTIONS) return process.env.CLS_SUBSCRIPTIONS === '1';
	try { return (JSON.parse(readFileSync(path.join(resolveAppPaths().studioRoot, 'owner.json'), 'utf8')) as { subscriptions?: boolean }).subscriptions === true; } catch { return false; }
}

/** The program itself, not the script around it: a script would need a shell, and a shell reads quotes in a question as its own. (Where it lies can be said: a path, or a list of a program and its first arguments.) */
function program(id: SubscriptionId): [string, ...string[]] | null {
	const set = process.env[id === 'codex' ? 'CLS_CODEX' : 'CLS_CLAUDE_CODE']; if (set) { const l = (set.startsWith('[') ? JSON.parse(set) : [set]) as [string, ...string[]]; return existsSync(l[0]) ? l : null; }
	const local = process.env.LOCALAPPDATA ?? '', roam = process.env.APPDATA ?? '', dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
	const places = id === 'codex' ? [...dirs.map((d) => path.join(d, 'codex.exe')), path.join(local, 'Programs/OpenAI/Codex/bin/codex.exe')]
		: [path.join(os.homedir(), '.local/bin/claude.exe'), ...dirs.map((d) => path.join(d, 'claude.exe')), ...[...dirs, path.join(roam, 'npm')].map((d) => path.join(d, 'node_modules/@anthropic-ai/claude-code/bin/claude.exe'))];
	const found = places.find((p) => existsSync(p)); return found ? [found] : null;
}
/** Their environment without ours: a key in it would be billed instead of the plan, and a session around us is not theirs. */
const clean = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|ELECTRON_RUN_AS_NODE|CLS_)/i.test(k)));
/** A place with nothing in it to read, for as long as the question takes. */
async function aside<T>(work: (dir: string) => Promise<T>): Promise<T> { const dir = path.join(getTmpDir(), `cls-ask-${randomUUID().slice(0, 8)}`); mkdirSync(dir, { recursive: true }); try { return await work(dir); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } }

/** What the settings say goes first: whoever allowed nothing but this PC did not mean "except my subscription". */
const forbidden = (): string | null => { const mode = activeAiMode(); return offlineGuardInstalled() ? 'Strict Offline Mode is on, so nothing may leave this PC' : mode === 'off' ? 'AI is turned off in Settings' : mode === 'local' || mode === 'qwen' ? 'the settings allow only the model on this PC' : null; };

let known: { at: number; list: Subscription[] } | null = null;
/**
 * Which are installed and signed in. Asking opens no window and no page. Claude Code is asked without the settings of its user, as the question is later: they can lead it to another
 * provider (the owner's lead to OpenRouter), and then it calls itself signed in although the plan is not, and another model would answer in Claude's name.
 */
export async function subscriptions(fresh = false): Promise<Subscription[]> {
	const no = forbidden(); if (no) return (Object.keys(SUBSCRIPTIONS) as SubscriptionId[]).map((id) => ({ id, name: SUBSCRIPTIONS[id].name, ready: false, why: no }));
	if (!fresh && known && Date.now() - known.at < 30_000) return known.list;
	const list = await Promise.all((Object.keys(SUBSCRIPTIONS) as SubscriptionId[]).map(async (id): Promise<Subscription> => {
		const { name, login } = SUBSCRIPTIONS[id], [file, ...first] = program(id) ?? []; if (!file) return { id, name, ready: false, why: `${id === 'codex' ? 'Codex' : 'Claude Code'} is not installed` };
		const r = await aside((cwd) => run(file, [...first, ...(id === 'codex' ? ['login', 'status'] : ['--setting-sources', 'local', 'auth', 'status'])], { env: clean(), cwd, timeout: 20_000 })), said = r.stdout.toString() + r.stderr, ready = r.status === 0 && (id === 'codex' ? /logged in/i.test(said) && !/not logged in/i.test(said) : /"loggedIn":\s*true/.test(said));
		return ready ? { id, name, ready } : { id, name, ready, why: `not signed in: run “${login}” in a terminal once` };
	}));
	known = { at: Date.now(), list }; return list;
}
export async function subscriptionReady(id: SubscriptionId): Promise<string> {
	if (!subscriptionsAllowed()) throw new Error('Subscriptions cannot be used here. Choose Qwen, a key of your own, or no model.');
	const s = (await subscriptions(true)).find((x) => x.id === id)!; if (!s.ready) throw new Error(`${s.name}: ${s.why}. Then try again, or choose another way.`); return s.name;
}

/** Only what every provider understands of a schema. What is left out is checked when the answer is there. */
export function simple(s: unknown): unknown {
	if (Array.isArray(s)) return s.map(simple); if (!s || typeof s !== 'object') return s;
	const o = s as Record<string, unknown>, out: Record<string, unknown> = {};
	for (const k of ['type', 'enum', 'description'] as const) if (o[k] !== undefined) out[k] = o[k];
	if (o.properties) { out.properties = Object.fromEntries(Object.entries(o.properties as object).map(([k, v]) => [k, simple(v)])); out.required = Object.keys(o.properties as object); out.additionalProperties = false; }
	if (o.items) out.items = simple(o.items); if (o.anyOf) out.anyOf = simple(o.anyOf);
	return out;
}
/** What went wrong, for somebody who only wants a video. */
export function plainFailure(id: SubscriptionId, said: string): string {
	const { name, plan, login } = SUBSCRIPTIONS[id];
	if (/limit/i.test(said) && /(usage|hit|reached|rate|exceed)/i.test(said)) { const when = /(?:try again at|resets?(?: at)?)\s+([^.\n]{3,40})/i.exec(said)?.[1]?.trim(); return `The limit of ${plan} is used up${when ? ` until ${when}` : ''}. Choose another way, or try again then.`; }
	if (/not logged in|log ?in|authenticat|unauthorized|\b401\b/i.test(said)) return `${name} is not signed in: run “${login}” in a terminal once, and try again.`;
	return `${name} did not answer: ${said.split('\n').map((l) => l.replace(/^ERROR:\s*/i, '').trim()).filter(Boolean).pop()?.slice(0, 160) ?? 'it gave no reason'}`;
}

/** One question, one answer in JSON. */
export async function askSubscription(id: SubscriptionId, messages: ChatMessage[], schema: unknown, signal?: AbortSignal): Promise<string> {
	const [file, ...first] = program(id) ?? []; if (!file) throw new Error(`${SUBSCRIPTIONS[id].name}: the program is not installed.`);
	const text = messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n'))).join('\n\n---\n\n') + '\n\nAnswer with the JSON only.', wanted = simple(schema);
	return aside(async (dir) => {
		const answer = path.join(dir, 'answer.json'), form = path.join(dir, 'form.json'); writeFileSync(form, JSON.stringify(wanted));
		const args = id === 'codex' ? ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '--color', 'never', '--output-schema', form, '-o', answer, '-']
			: ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(wanted), '--model', 'sonnet', '--tools', '', '--setting-sources', 'local', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', 'You choose sentences for a video editor. You answer with JSON only.'];
		const r = await run(file, [...first, ...args], { env: clean(), cwd: dir, input: text, timeout: 240_000, signal }); signal?.throwIfAborted(); const out = r.stdout.toString();
		if (id === 'codex') { if (existsSync(answer)) { const got = readFileSync(answer, 'utf8').trim(); if (got) return got; } throw new Error(plainFailure(id, `${out}\n${r.stderr}`.split('\n').filter((l) => /error|limit|log ?in/i.test(l)).join('\n') || r.stderr)); }
		let j: { is_error?: boolean; result?: string; structured_output?: unknown } = {}; try { j = JSON.parse(out.trim().split('\n').pop()!) as typeof j; } catch { /* it said something else */ }
		if (r.status !== 0 || j.is_error || (j.structured_output === undefined && !j.result)) throw new Error(plainFailure(id, j.result || out || r.stderr));
		return j.structured_output !== undefined ? JSON.stringify(j.structured_output) : j.result!.replace(/^```(?:json)?\s*|\s*```$/g, '');
	});
}
