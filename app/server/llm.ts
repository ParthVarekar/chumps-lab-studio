/** One place for talking to the language models: local Qwen4-35B-A3B first (when set up), the OpenRouter free tier, then other local models. The key comes from the git-ignored .env; it is never logged. */
import { spawn } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { probeHardware } from '@cls/engine/scripts/lib/hw';
import { getLogsDir, resolveAppPaths } from '../shared/app-paths';
import { LIB, ROOT } from './library';
import { appendRotatingLog } from './logger';
import { offlineGuardInstalled } from './offline';
import { getSecretValue, loadSettings, type CloudProvider } from './settings';

// Inkling 2 Small (free, 1M context, a reasoning model) is the primary model for everything: the assistant, the element designer, every attempt.
// Its FREE endpoint sometimes refuses ordinary API clients (HTTP 403 "only available on agentic harnesses"), and it has no response_format, so it may
// answer in prose or a code fence. Both are handled below: a refusal or an answer that is not valid JSON is retried on a backup model that does support
// response_format (Nemotron 3.5 Super VL; Nemotron 3 Ultra for the designer's last, hardest attempt), then the local models take over.
// Override with CLS_MODEL / CLS_FAST_MODEL / CLS_BIG_MODEL.
/** A chat message. `content` may mix text and pictures (OpenAI-style parts); the cloud models are multimodal, the local text models get the words only. */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage = { role: string; content: string | ContentPart[] };
const wordsOnly = (messages: ChatMessage[]) => messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : m.content.filter((p): p is Extract<ContentPart, { type: 'text' }> => p.type === 'text').map((p) => p.text).join('\n') }));

export const PRIMARY_MODEL = process.env.CLS_MODEL || 'thinkingmachines/inkling-2-small:free';
export const FAST_MODEL = process.env.CLS_FAST_MODEL || PRIMARY_MODEL;
export const BIG_MODEL = process.env.CLS_BIG_MODEL || PRIMARY_MODEL;
export const BACKUP_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
/** The element designer's own pick, chosen by test (app/test/model-bench.mts, 12 Nov 2026: 9 free models x 3 briefs): dots-3-note-preview was the only one valid
 *  on all 3 (about 10 s each); Nemotron 3.5 Super VL drew the best pictures but was valid 1 of 3; Nemotron 3 Ultra, Lightning, Nano Omni, North Mini Code and the
 *  Liquid / Flint models produced no valid element. Override with CLS_ELEMENT_MODEL. */
export const ELEMENT_MODEL = process.env.CLS_ELEMENT_MODEL || 'dots-studio/dots-3-note-preview:free';
export const BACKUP_BIG = BACKUP_MODEL; // Nemotron 3 Ultra was the old backup for hard jobs; it failed every element in the benchmark
/** Models OpenRouter refused (403), and until when we leave them alone. They are tried again after RESTRICTED_FOR_MS. */
const RESTRICTED_FOR_MS = 60_000; // a refusal costs ~0.1 s, so Inkling gets another chance every minute
const restricted = new Map<string, number>();
const isRestricted = (m: string) => (restricted.get(m) ?? 0) > Date.now();

export function apiKey(provider?: CloudProvider): string | null {
	const settings = loadSettings();
	const prov = provider ?? settings.cloudProvider;
	const stored = getSecretValue(prov);
	if (stored) return stored;
	if (resolveAppPaths().packaged) return null; // Never fall back to repo-root .env in packaged builds
	if (prov === 'openrouter') {
		const f = path.join(ROOT, '.env');
		if (!existsSync(f)) return null;
		const m = /^CLS_OPENROUTER_API_KEY\s*=\s*(.+)$/m.exec(readFileSync(f, 'utf8'));
		return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
	}
	return null;
}

export interface ChatOptions {
	/** Explicit provider for callers that need a single route. */
	route?: 'local' | 'cloud';
	onProvider?: (provider: string) => void;
	model?: string;
	schemaName: string;
	schema: unknown;
	/** 'json': just guarantee valid JSON (the caller validates). Use it when the answer is a big nested object a small model would fumble inside a schema. */
	mode?: 'schema' | 'json';
	maxTokens?: number;
	/** Local Qwen's answer budget when the cloud and local models need different limits. */
	localMaxTokens?: number;
	temperature?: number;
	reasoning?: { enabled?: boolean; effort?: 'low' | 'medium' | 'high'; max_tokens?: number };
	timeoutMs?: number;
	/** Model to retry on if the first refuses (403) or answers something that is not JSON. Default: Nemotron 3.5 Super VL. */
	backup?: string;
	/** Local Qwen only: a JSON schema the answer must match exactly (llama.cpp turns it into a grammar, so field names and enum values can't drift).
	 *  Pass it through `grammarSchema()`. Cloud models keep using `schema`/`mode`. */
	strictSchema?: unknown;
	/** Local Qwen only: reasoning effort for this call (default: from `reasoning`, else 'off'). Thinking costs time; use it where rules are subtle. */
	localEffort?: 'off' | 'low' | 'high';
}

const assistantBudget = new AsyncLocalStorage<AbortSignal>();
export const assistantSignal = () => assistantBudget.getStore();

export async function withAssistantBudget<T>(work: () => Promise<T>, onTimeout: (ms: number) => T): Promise<T> {
	if (assistantSignal()) return work();
	const configured = Number(process.env.CLS_ASSISTANT_TIMEOUT_MS);
	const ms = Number.isFinite(configured) && configured >= 1 ? Math.min(configured, 2_147_483_647) : 60_000;
	const abort = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<T>((resolve) => {
		timer = setTimeout(() => {
			resolve(onTimeout(ms));
			abort.abort(new Error('Assistant request timed out.'));
		}, ms);
	});
	try { return await Promise.race([assistantBudget.run(abort.signal, work), timeout]); }
	finally { clearTimeout(timer); }
}

/** Model calls made in `work` are given up after `ms`, the local model and the cloud together. For small questions where waiting is worse than doing without. */
export const inTime = <T>(ms: number, work: () => Promise<T>): Promise<T> => { const limit = AbortSignal.timeout(ms), outer = assistantSignal(); return assistantBudget.run(outer ? AbortSignal.any([outer, limit]) : limit, work); };

function modelSignal(timeoutMs: number) {
	const timeout = AbortSignal.timeout(timeoutMs);
	const current = assistantSignal();
	return current ? AbortSignal.any([current, timeout]) : timeout;
}

type ModelResponse = {
	message?: { content?: string };
	choices?: { message?: { content?: string }; finish_reason?: string }[];
	error?: { message?: string } | string;
	usage?: { prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
	prompt_eval_count?: number;
	eval_count?: number;
};

const providerError = (body: ModelResponse) => typeof body.error === 'string' ? body.error : body.error?.message;

async function modelPost(url: string, model: string, route: string, schema: string, init: RequestInit) {
	const start = performance.now();
	let status = 0;
	let body: ModelResponse | undefined;
	const logPath = path.join(getLogsDir(), 'llm-requests.jsonl');
	try {
		init.signal?.throwIfAborted();
		const response = await fetch(url, { ...init, method: 'POST' });
		status = response.status;
		body = await response.json() as ModelResponse;
		return { r: response, body };
	} finally {
		const usage = body?.usage;
		try {
			appendRotatingLog(
				logPath,
				JSON.stringify({
					ts: new Date().toISOString(), path: new URL(url).pathname, model, route, schema, status, source: 'node',
					latency_s: Number(((performance.now() - start) / 1000).toFixed(3)),
					prompt_tokens: usage?.prompt_tokens ?? body?.prompt_eval_count ?? null,
					completion_tokens: usage?.completion_tokens ?? body?.eval_count ?? null,
					reasoning_tokens: usage?.completion_tokens_details?.reasoning_tokens ?? null,
				}) + '\n',
			);
		} catch { /* A read-only log directory should not disrupt editing. */ }
	}
}

/** A zod-made JSON schema, cleaned for llama.cpp's schema→grammar converter (it rejects `items: false`, which zod writes for closed tuples). */
export function grammarSchema(schema: unknown): unknown {
	const clean = (x: unknown): unknown => {
		if (Array.isArray(x)) return x.map(clean);
		if (x && typeof x === 'object') {
			const o: Record<string, unknown> = {};
			for (const [k, v] of Object.entries(x)) if (k !== '$schema' && !(k === 'items' && v === false)) o[k] = clean(v);
			return o;
		}
		return x;
	};
	return clean(schema);
}

export const LOCAL_MODEL = process.env.CLS_LOCAL_MODEL || 'qwen3:8b';
let lastUsed = 'none';
/** Which model answered the most recent call (shown to the user: a local answer may be a bit rougher). */
export const lastProvider = () => lastUsed;

/** If Ollama is not answering, start it (hidden, detached) and wait for it. Returns whether it is up. */
let starting: Promise<boolean> | null = null;
async function ensureOllama(): Promise<boolean> {
	const up = async () => { try { return (await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };
	if (await up()) return true;
	starting ??= (async () => {
		let failed = false;
		try {
			const child = spawn('ollama', ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
			child.on('error', () => { failed = true; });
			child.on('exit', () => { failed = true; });
			child.unref();
		} catch { return false; }
		for (let i = 0; i < 30; i++) {
			if (failed) return false;
			await new Promise((r) => setTimeout(r, 1000));
			if (await up()) return true;
		}
		return false;
	})().finally(() => { starting = null; });
	return starting;
}

/** The local model (Ollama): free, offline, no daily limit. Used when the free cloud endpoint is out of quota or down. */
async function ollamaJson(messages: ChatMessage[], o: ChatOptions): Promise<string> {
	await ensureOllama();
	try {
		const { r, body } = await modelPost('http://127.0.0.1:11434/api/chat', `${LOCAL_MODEL} (local)`, 'local', o.schemaName, {
			signal: modelSignal(300000),
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model: LOCAL_MODEL, messages: wordsOnly(messages), stream: false, think: false, format: o.mode === 'json' ? 'json' : o.schema, options: { temperature: o.temperature ?? 0.3, num_ctx: 12288, num_predict: o.maxTokens ?? 4000 } }),
		});
		if (!r.ok || body.error) throw new Error(providerError(body) ?? `ollama returned ${r.status}`);
		if (!body.message?.content) throw new Error('empty answer from the local model');
		return body.message.content;
	} catch (e) {
		if (e instanceof TypeError) throw new Error('the local model is not running (start Ollama)');
		if (e instanceof Error && e.name === 'AbortError') throw new Error('the local model took too long');
		throw e;
	}
}

// ------------------------------------------------------------------ local model 0 (preferred): Qwen4-35B-A3B through llama.cpp (D:\llama\qwen4)
// A 35B mixture-of-experts model with 3B active parameters (Unsloth UD-IQ2_S), set up and tuned outside the studio (D:\llama\qwen4\docs\README.md):
// ~31 tok/s decode and 100-170 tok/s prefill at 64K context, vision (mmproj), JSON schema → grammar, reasoning effort per request (off/low/high).
// It holds ~7 GB of the 8 GB GPU, so Bonsai is never started next to it. The local server is started and configured outside Studio.
const normalizeLocalUrl = (raw: string) => raw.replace(/\/+$/, '').replace(/\/v1$/, '');
export const activeQwenUrl = () => {
	const s = loadSettings();
	return normalizeLocalUrl(process.env.CLS_QWEN_URL || s.localModelUrl || 'http://127.0.0.1:8081');
};
const QWEN_START = process.env.CLS_QWEN_START || 'D:/llama/qwen4/scripts/start.ps1';
export const QWEN_NAME = 'Qwen4-35B-A3B';
const configuredQwenModel = process.env.CLS_QWEN_MODEL;
let qwenModelId = configuredQwenModel || 'qwen4-35b-a3b';
const QWEN_PROBE_TIMEOUT_MS = 1500;
const QWEN_PROBE_TTL_MS = 30_000;
const QWEN_UNAVAILABLE = "The local model isn't running. Start it and try again.";
const QWEN_STARTING = 'The local model is starting (about 10-20 s). Try again in a moment.';
/** The address the start script serves; Studio only launches the script when that is the address it is configured for. */
const QWEN_START_URL = normalizeLocalUrl(process.env.CLS_QWEN_START_URL || 'http://127.0.0.1:8081');
const QWEN_STARTING_MS = 90_000; // a launched model needs ~10-20 s to load; report "starting" (and re-probe every 2 s) this long
const QWEN_RELAUNCH_MS = 10 * 60_000; // a launch that didn't bring the server up isn't repeated for 10 minutes
let qwenLaunchedAt = -Infinity;
let qwenHealth: { up: boolean; expires: number } | undefined;
let qwenProbe: Promise<boolean> | undefined;
export function resetQwenHealth(): void {
	qwenHealth = undefined;
}
const localModelStartingNow = () => Date.now() - qwenLaunchedAt < QWEN_STARTING_MS;

/**
 * On the owner's PC the local model has its own launcher (CLS_QWEN_START, the user's start.ps1). When the model is down
 * and that launcher serves the configured address, start it in the background, with no arguments (the user's rule: never
 * with other flags), and let the request answer at once; before T-0071 Studio waited up to ~60 s for it instead.
 * Customer PCs have no launcher, and a custom address (CLS_QWEN_URL elsewhere) is never launched. True while starting.
 */
export function startLocalModelInBackground(): boolean {
	if (localModelStartingNow()) return true;
	if (Date.now() - qwenLaunchedAt < QWEN_RELAUNCH_MS) return false;
	if (process.platform !== 'win32' || !existsSync(QWEN_START) || activeQwenUrl() !== QWEN_START_URL) return false;
	try {
		// Not `detached`: Windows PowerShell started detached (no console) exits 0 without running the script, as
		// measured for T-0076, so the pre-T-0071 auto-start never ran that way. An attached child is in Node's job object,
		// which allows silent breakaway, so llama-server (started by the script with Start-Process) outlives Studio.
		const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', QWEN_START], { stdio: 'ignore', windowsHide: true });
		child.on('error', () => { /* reported by the next probe */ });
		child.unref();
	} catch { return false; }
	qwenLaunchedAt = Date.now();
	qwenHealth = undefined;
	console.log(`[llm] the local model wasn't running; started ${QWEN_START} in the background`);
	return true;
}
/** What to tell the user when the local model doesn't answer (starting it in the background when Studio can). */
export const localModelDownMessage = () => (startLocalModelInBackground() ? QWEN_STARTING : QWEN_UNAVAILABLE);
/** auto (default): local Qwen first when it is set up and the GPU can hold it, then configured cloud tier. */
export const activeAiMode = () => {
	if (offlineGuardInstalled()) return 'qwen';
	const s = loadSettings();
	return (process.env.CLS_AI || s.aiMode || 'auto').toLowerCase();
};

export interface ModelProfile {
	provider: 'qwen' | 'cloud';
	strength: 'weak' | 'medium' | 'strong';
	structuredOutput: 'grammar' | 'json_schema';
	tools: boolean;
	vision: boolean;
	visionSeconds?: number;
	contextTokens: number;
	reasoning: readonly ('off' | 'low' | 'high')[];
	prefillTokensPerSecond?: number;
	decodeTokensPerSecond?: number;
	candidateLimit: number;
}

const qwenProfile: ModelProfile = {
	provider: 'qwen', strength: 'weak', structuredOutput: 'grammar', tools: true, vision: true, visionSeconds: 4,
	contextTokens: 131072, reasoning: ['off', 'low', 'high'], prefillTokensPerSecond: 200, decodeTokensPerSecond: 28, candidateLimit: 14,
};
const cloudProfile: ModelProfile = {
	provider: 'cloud', strength: 'medium', structuredOutput: 'json_schema', tools: true, vision: true,
	contextTokens: 131072, reasoning: ['off', 'low', 'high'], candidateLimit: 24,
};

export function modelProfile(route?: ChatOptions['route']): ModelProfile {
	const profile = usesQwen(route) ? qwenProfile : cloudProfile;
	return profile.provider === 'cloud' && process.env.CLS_AI_STRENGTH === 'strong' ? { ...profile, strength: 'strong' } : profile;
}

async function probeQwen(): Promise<boolean> {
	try {
		const url = activeQwenUrl();
		const s = loadSettings();
		const r = await fetch(`${url}/v1/models`, { redirect: 'error', signal: AbortSignal.timeout(QWEN_PROBE_TIMEOUT_MS) });
		if (!r.ok) return false;
		const j = (await r.json()) as { data?: { id: string }[] };
		const advertisedModel = j.data?.[0]?.id;
		if (!advertisedModel) return false;
		qwenModelId = configuredQwenModel || s.localModelName || advertisedModel;
		return true;
	} catch { return false; }
}
/** Is Qwen set up on this PC (its start script exists, or a server URL was configured)? */
export const qwenInstalled = () => !!process.env.CLS_QWEN_URL || loadSettings().localModelUrl !== 'http://127.0.0.1:8081' || existsSync(QWEN_START);
export const usesQwen = (route?: ChatOptions['route']) => {
	const mode = activeAiMode();
	return route === 'local' || (route !== 'cloud' && mode !== 'cloud' && (mode === 'qwen' || mode === 'local' || qwenInstalled()));
};
export function cloudRetryAvailable() {
	const mode = activeAiMode();
	if (mode === 'qwen' || mode === 'local' || mode === 'off') return false;
	try { return !!apiKey(); } catch { return false; }
}

/** Share one bounded health probe between callers and cache positive and negative results. */
export function qwenAvailable(): Promise<boolean> {
	if (qwenHealth && qwenHealth.expires > Date.now()) return Promise.resolve(qwenHealth.up);
	return qwenProbe ??= probeQwen().then((up) => {
		// While a background start is loading the model, "down" is only remembered for 2 s, so it's used as soon as it's up.
		qwenHealth = { up, expires: Date.now() + (up || !localModelStartingNow() ? QWEN_PROBE_TTL_MS : 2000) };
		return up;
	}).finally(() => { qwenProbe = undefined; });
}

/** Read a prompt into the local model's cache without generating an answer (1 token), so a request that starts the same way is fast.
 *  Does nothing unless Qwen is already running and local models are allowed: it never starts the server just to warm it. */
export async function warmLocal(messages: ChatMessage[]): Promise<void> {
	const mode = activeAiMode();
	if (mode === 'cloud' || mode === 'off' || !qwenInstalled() || !(await qwenAvailable()) || !(await probeHardware()).localLlmAllowed) return;
	try {
		await modelPost(`${activeQwenUrl()}/v1/chat/completions`, `${qwenModelId} (local)`, 'local', 'warm', {
			headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000),
			body: JSON.stringify({ model: qwenModelId, messages, max_tokens: 1, reasoning_effort: 'off', temperature: 0, cache_prompt: true }),
		});
	} catch { /* best effort */ }
}

async function qwenJson(messages: ChatMessage[], o: ChatOptions): Promise<string> {
	if (!(await qwenAvailable())) throw new Error(localModelDownMessage());
	const url = activeQwenUrl();
	const effort = o.localEffort ?? (!o.reasoning || o.reasoning.enabled === false ? 'off' : o.reasoning.effort === 'high' ? 'high' : 'low');
	const thinking = effort !== 'off';
	const call = async (strict: boolean) => {
		const { r, body } = await modelPost(`${url}/v1/chat/completions`, `${qwenModelId} (local)`, 'local', o.schemaName, {
			signal: modelSignal(Math.max(o.timeoutMs ?? 0, 300000)),
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model: qwenModelId,
				messages, // images included: Qwen4 reads them (mmproj)
				stream: false,
				cache_prompt: true, // the long, fixed system prompt stays in the KV cache between requests
				reasoning_effort: effort,
				// Qwen's recommended sampling (README), except presence_penalty: in JSON every key and brace repeats, and penalising that hurts.
				temperature: o.temperature ?? (thinking ? 0.6 : 0.3), top_p: thinking ? 0.95 : 0.8, top_k: 20, min_p: 0, presence_penalty: 0,
				max_tokens: (o.localMaxTokens ?? o.maxTokens ?? 4000) + (thinking ? (effort === 'high' ? 6000 : 2500) : 0),
				response_format: strict && o.strictSchema ? { type: 'json_schema', json_schema: { name: o.schemaName, strict: true, schema: o.strictSchema } } : { type: 'json_object' },
			}),
		});
		return { ok: r.ok && !body.error, text: body.choices?.[0]?.message?.content, finish: body.choices?.[0]?.finish_reason, error: providerError(body) ?? `Qwen returned ${r.status}` };
	};
	try {
		let res = await call(true);
		// A schema the grammar converter can't express: fall back to "any valid JSON"; callers validate the shape anyway.
		if (!res.ok && o.strictSchema && /schema|grammar/i.test(res.error)) res = await call(false);
		if (!res.ok) throw new Error(res.error);
		if (!res.text) throw new Error(`empty answer from Qwen (${res.finish ?? 'unknown'})`);
		return unfence(res.text);
	} catch (e) {
		if (e instanceof Error && ['AbortError', 'TimeoutError'].includes(e.name)) throw new Error('Qwen took too long');
		if (e instanceof TypeError) {
			qwenHealth = { up: false, expires: Date.now() + QWEN_PROBE_TTL_MS };
			throw new Error(localModelDownMessage());
		}
		throw e;
	}
}

// ------------------------------------------------------------------ local model 1: Bonsai 2 27B through PrismML's llama.cpp build
// Bonsai 2 is Qwen3.5-27B (a hybrid: 3 of 4 layers are linear-attention, so the KV cache is tiny) squeezed to ~1.4 bits per weight (5.9 GB), stored in a
// Hadamard-rotated basis. Only PrismML's llama.cpp build reads it correctly (stock llama.cpp and Ollama reject it or return gibberish). It fits wholly on the
// 8 GB GPU. The server is started on demand (hidden, detached) and left running; its log goes next to the other studio data on D:.
const LLAMA_DIR = process.env.CLS_LLAMA_DIR || 'D:/llama-prism/bin';
const LLAMA_FILE = process.env.CLS_LLAMA_MODEL || 'D:/Ollama/models/blobs/sha256-53107f530aa52eb00912263ab1ee29bd199261c87cd7b4ad4ca1318c1fe33ee3';
const LLAMA_PORT = Number(process.env.CLS_LLAMA_PORT || 8089); // 8080 is taken by other software on this PC
const LLAMA_URL = `http://127.0.0.1:${LLAMA_PORT}`;
export const LLAMA_NAME = 'bonsai2-27b';
const llamaArgs = () => ['--model', LLAMA_FILE, '--alias', LLAMA_NAME, '--host', '127.0.0.1', '--port', String(LLAMA_PORT), '-c', '16384', '-b', '1024', '-ub', '512', '-np', '1', '-t', '8', '-ngl', 'all', '--fit', 'off', '-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0', '-kvo', '--load-mode', 'none', '--cache-ram', '0', '--spec-type', 'none', '--jinja', '--reasoning', 'off', '--temp', '1.0', '--top-p', '0.95', '--top-k', '20', '--min-p', '0.05'];
let llamaStarting: Promise<boolean> | null = null;
let llamaBrokenUntil = 0;
const llamaUp = async () => { try { return (await fetch(`${LLAMA_URL}/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };

/** Is the Bonsai server answering? If not, start it (loading 6 GB onto the GPU takes about a minute) and wait. */
async function ensureLlama(): Promise<boolean> {
	if (await llamaUp()) return true;
	if (Date.now() < llamaBrokenUntil) return false;
	const exe = path.join(LLAMA_DIR, 'llama-server.exe');
	if (!existsSync(exe) || !existsSync(LLAMA_FILE)) { llamaBrokenUntil = Date.now() + 3600_000; return false; }
	llamaStarting ??= (async () => {
		try {
			// Free the GPU first: Ollama keeps its model resident for minutes and would leave Bonsai no room.
			await fetch('http://127.0.0.1:11434/api/generate', { method: 'POST', body: JSON.stringify({ model: LOCAL_MODEL, keep_alive: 0 }), signal: AbortSignal.timeout(1500) }).catch(() => undefined);
			const logDir = path.join(path.dirname(LIB), 'logs');
			mkdirSync(logDir, { recursive: true });
			const fd = openSync(path.join(logDir, 'llama-server.log'), 'a');
			const child = spawn(exe, llamaArgs(), { cwd: LLAMA_DIR, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
			let died = false;
			child.on('exit', () => { died = true; });
			child.on('error', () => { died = true; });
			child.unref();
			for (let i = 0; i < 150; i++) {
				await new Promise((r) => setTimeout(r, 2000));
				if (await llamaUp()) return true;
				if (died) break;
			}
		} catch { /* fall through */ }
		llamaBrokenUntil = Date.now() + 10 * 60_000; // don't make every request wait for a server that will not start
		return false;
	})().finally(() => { llamaStarting = null; });
	return llamaStarting;
}

async function llamaJson(messages: ChatMessage[], o: ChatOptions): Promise<string> {
	if (!(await ensureLlama())) throw new Error('the local Bonsai server is not running and could not be started (see D:\\ChumpsLabStudio\\logs\\llama-server.log)');
	const call = async (format: unknown) => {
		const { r, body } = await modelPost(`${LLAMA_URL}/v1/chat/completions`, `${LLAMA_NAME} (local)`, 'local', o.schemaName, {
			signal: modelSignal(o.timeoutMs && o.timeoutMs > 90000 ? o.timeoutMs : 300000),
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model: LLAMA_NAME, messages: wordsOnly(messages), stream: false, temperature: o.temperature ?? 0.3, max_tokens: o.maxTokens ?? 4000, response_format: format }),
		});
		return { ok: r.ok && !body.error, text: body.choices?.[0]?.message?.content, error: providerError(body) ?? `llama-server returned ${r.status}` };
	};
	try {
		let res = o.mode === 'json' ? await call({ type: 'json_object' }) : await call({ type: 'json_schema', json_schema: { name: o.schemaName, strict: true, schema: o.schema } });
		// A schema the grammar converter can't express: fall back to "any valid JSON"; callers validate the shape anyway.
		if (!res.ok && o.mode !== 'json') res = await call({ type: 'json_object' });
		if (!res.ok || !res.text) throw new Error(res.error || 'empty answer from the local model');
		return res.text;
	} catch (e) {
		if (e instanceof Error && e.name === 'AbortError') throw new Error('the local model took too long');
		throw e;
	}
}

/** Translate raw cloud fetch/HTTP errors into concise editor-facing messages. */
export function explainCloudError(err: unknown): string {
	const raw = err instanceof Error ? err.message : String(err);
	if (/no api key/i.test(raw)) return resolveAppPaths().packaged ? 'AI Assistant needs an API key in File > Settings.' : 'AI Assistant needs an API key in File > Settings (or CLS_OPENROUTER_API_KEY in .env).';
	if (/429|rate.?limit|quota|too many requests|free-models-per-day/i.test(raw)) return 'The free cloud AI daily quota has been reached (resets at 05:30 IST).';
	if (/fetch failed|enotfound|econnrefused|econnreset|etimedout|network|offline|getaddrinfo/i.test(raw)) return 'Cannot reach the cloud AI service — check your internet connection.';
	if (/took too long|abort/i.test(raw)) return 'The cloud AI request timed out.';
	return `Cloud AI error: ${raw}`;
}

/**
 * A schema-constrained chat call.
 *   auto (default): local Qwen4 first when it is set up and the GPU can hold it (unlimited, private, sees images), then the free cloud tier.
 *   cloud: cloud first, then the local models (Qwen if set up, else Bonsai / Ollama). qwen: Qwen only.
 * Local models only run when the hardware allows (≥ 6.5 GB VRAM, not CPU-only mode); Bonsai is never started next to Qwen (VRAM).
 */
export async function chatJson(messages: ChatMessage[], o: ChatOptions & { fallback?: boolean }): Promise<string> {
	assistantSignal()?.throwIfAborted();
	const answer = (text: string, provider: string) => {
		lastUsed = provider;
		o.onProvider?.(provider);
		return text;
	};
	const mode = activeAiMode();
	if (mode === 'off') throw new Error('AI Assistant is turned off in Settings.');
	if (o.route === 'cloud') {
		if (mode === 'qwen' || mode === 'local') throw new Error('Local-only AI mode is active (disable it in Settings to use cloud AI).');
		const { text, model } = await cloudJson(messages, o);
		return answer(text, model);
	}
	if (o.route === 'local' || mode === 'qwen' || mode === 'local') {
		if (!(await qwenAvailable())) throw new Error(localModelDownMessage());
		if ((await probeHardware()).forceCpu) throw new Error('CLS_AI=qwen is unavailable while CLS_FORCE_CPU is active.');
		return answer(await qwenJson(messages, o), `${QWEN_NAME} (local)`);
	}
	const hw = await probeHardware();
	const qwenOk = mode !== 'cloud' && qwenInstalled() && hw.localLlmAllowed;
	const why: string[] = [];
	if (qwenOk) {
		try {
			return answer(await qwenJson(messages, o), `${QWEN_NAME} (local)`);
		} catch (qwenError) {
			assistantSignal()?.throwIfAborted();
			why.push(`Qwen: ${qwenError instanceof Error ? qwenError.message : qwenError}.`);
		}
	}
	try {
		const { text, model } = await cloudJson(messages, o);
		return answer(text, model);
	} catch (cloudError) {
		assistantSignal()?.throwIfAborted();
		const cloudMsg = explainCloudError(cloudError);
		why.push(cloudMsg);
		if (o.fallback === false || qwenOk) throw new Error(why.join(' ')); // Qwen was already tried
		if (!hw.localLlmAllowed) {
			const whyLocal = hw.forceCpu
				? 'CPU-only mode is active'
				: hw.gpu
					? `${hw.gpu.name} has ${Math.round(hw.gpu.vramTotalMb / 102.4) / 10} GB VRAM (local fallback needs ≥6.5 GB)`
					: 'no CUDA GPU detected';
			throw new Error(`${cloudMsg} Local AI fallback skipped (${whyLocal}).`);
		}
		if (mode === 'cloud' && qwenInstalled()) {
			try {
				return answer(await qwenJson(messages, o), `${QWEN_NAME} (local)`);
			} catch (qwenError) {
				throw new Error(`${cloudMsg} Qwen: ${qwenError instanceof Error ? qwenError.message : qwenError}.`);
			}
		}
		try {
			return answer(await llamaJson(messages, o), `${LLAMA_NAME} (local)`);
		} catch (bonsaiError) {
			assistantSignal()?.throwIfAborted();
			why.push(`Bonsai: ${bonsaiError instanceof Error ? bonsaiError.message : bonsaiError}`);
		}
		try {
			return answer(await ollamaJson(messages, o), `${LOCAL_MODEL} (local)`);
		} catch (localError) {
			throw new Error(`${why.join(' ')} Local fallback unavailable (${localError instanceof Error ? localError.message : localError}).`);
		}
	}
}

/** Some models (no response_format support) answer ```json { ... } ```: hand back just the JSON. */
export const unfence = (s: string): string => { const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(s); return m ? m[1] : s; };

async function cloudJson(messages: ChatMessage[], o: ChatOptions): Promise<{ text: string; model: string }> {
	assistantSignal()?.throwIfAborted();
	const settings = loadSettings();
	const prov = settings.cloudProvider;
	const key = apiKey(prov);
	if (!key) throw new Error(`no API key for ${prov}`);

	if (prov === 'anthropic') {
		const model = settings.cloudModel?.trim() || 'claude-sonnet-4-20250514';
		const sysText = messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).filter(Boolean).join('\n\n');
		const nonSys = wordsOnly(messages.filter((m) => m.role !== 'system')).map((m) => ({
			role: m.role === 'assistant' ? 'assistant' : 'user',
			content: m.content,
		}));
		const res = await modelPost('https://api.anthropic.com/v1/messages', model, 'cloud', o.schemaName, {
			signal: modelSignal(o.timeoutMs ?? 90000),
			headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
			body: JSON.stringify({ model, max_tokens: o.maxTokens ?? 4000, ...(sysText ? { system: sysText } : {}), messages: nonSys }),
		});
		const rawBody = res.body as unknown as { content?: Array<{ type?: string; text?: string }>; error?: { message?: string } };
		if (!res.r.ok || rawBody.error) throw new Error(providerError(res.body) ?? `Anthropic returned ${res.r.status}`);
		const text = rawBody.content?.find((c) => typeof c.text === 'string')?.text ?? '';
		if (!text) throw new Error('empty answer from Anthropic');
		return { text: unfence(text), model };
	}

	if (prov === 'openai' || prov === 'custom') {
		const baseUrl = prov === 'openai' ? 'https://api.openai.com/v1' : (settings.cloudBaseUrl?.trim().replace(/\/+$/, '') || '');
		if (!baseUrl) throw new Error('Custom cloud provider requires a Cloud Base URL in Settings.');
		const model = settings.cloudModel?.trim() || (prov === 'openai' ? 'gpt-4.1-mini' : PRIMARY_MODEL);
		const res = await modelPost(`${baseUrl}/chat/completions`, model, 'cloud', o.schemaName, {
			signal: modelSignal(o.timeoutMs ?? 90000),
			headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				messages,
				temperature: o.temperature ?? 0.3,
				max_tokens: o.maxTokens ?? 4000,
				response_format: o.mode === 'json' ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: o.schemaName, strict: true, schema: o.schema } },
			}),
		});
		if (!res.r.ok || res.body.error) throw new Error(providerError(res.body) ?? `${prov} returned ${res.r.status}`);
		const content = res.body.choices?.[0]?.message?.content;
		if (!content) throw new Error(`empty answer (${res.body.choices?.[0]?.finish_reason ?? 'unknown'})`);
		return { text: unfence(content), model };
	}

	const wanted = o.model ?? (settings.cloudModel?.trim() || FAST_MODEL);
	const backup = o.backup ?? BACKUP_MODEL;
	const post = async (model: string) => {
		try {
			return await modelPost('https://openrouter.ai/api/v1/chat/completions', model, 'cloud', o.schemaName, {
				signal: modelSignal(o.timeoutMs ?? 90000),
				headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Chumps Lab Studio', 'HTTP-Referer': 'https://github.com/ParthVarekar/chumps-lab-studio' }, // OpenRouter's own app-attribution headers, with our real name and repo
				body: JSON.stringify({
					model,
					messages,
					temperature: o.temperature ?? 0.3,
					max_tokens: o.maxTokens ?? 4000,
					reasoning: o.reasoning ?? { enabled: false },
					response_format: o.mode === 'json' ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: o.schemaName, strict: true, schema: o.schema } },
				}),
			});
		} catch (e) {
			if (e instanceof Error && ['AbortError', 'TimeoutError'].includes(e.name)) throw new Error('the model took too long');
			throw e;
		}
	};
	const answer = (res: Awaited<ReturnType<typeof post>>): string => {
		if (!res.r.ok || res.body.error) throw new Error(providerError(res.body) ?? `model returned ${res.r.status}`);
		const content = res.body.choices?.[0]?.message?.content;
		if (!content) throw new Error(`empty answer (${res.body.choices?.[0]?.finish_reason ?? 'unknown'})`);
		return unfence(content);
	};
	const isJson = (t: string) => { try { JSON.parse(t); return true; } catch { return false; } };

	let model = isRestricted(wanted) ? backup : wanted;
	let res = await post(model);
	if (res.r.status === 403 && /agentic harness/i.test(providerError(res.body) ?? '') && model !== backup) {
		restricted.set(model, Date.now() + RESTRICTED_FOR_MS); // refused as a client: leave it alone for a while and use the backup
		model = backup;
		res = await post(model);
	}
	let text: string;
	try { text = answer(res); } catch (e) {
		// An empty answer / error from the primary (e.g. it spent its whole budget reasoning): try the backup once.
		if (model === backup) throw e;
		model = backup;
		text = answer(await post(model));
	}
	if (!isJson(text) && model !== backup) {
		// No response_format on this model: it answered in prose. Ask the backup, which can be held to JSON.
		const again = await post(backup);
		try { const t2 = answer(again); if (isJson(t2)) return { text: t2, model: backup }; } catch { /* keep the first answer */ }
	}
	return { text, model };
}
