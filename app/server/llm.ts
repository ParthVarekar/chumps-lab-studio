/** One place for talking to the language models: the local one first (LM Studio, Ollama, llama.cpp), then an online one with a key. Keys are never logged. */
import { spawn } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { probeHardware } from '@cls/engine/scripts/lib/hw';
import { getLogsDir, resolveAppPaths } from '../shared/app-paths';
import { ROOT } from './library';
import { appendRotatingLog } from './logger';
import { offlineGuardInstalled } from './offline';
import { getSecretValue, loadSettings, type CloudProvider } from './settings';

// Inkling 2 Small (free, 1M context, a reasoning model) is the primary model for everything: the assistant, the element designer, every attempt.
// Its FREE endpoint sometimes refuses ordinary API clients (HTTP 403 "only available on agentic harnesses"), and it has no response_format, so it may
// answer in prose or a code fence. Both are handled below: a refusal or an answer that is not valid JSON is retried on a backup model that does support
// response_format (Nemotron 3.5 Super VL; Nemotron 3 Ultra for the designer's last, hardest attempt), then the local model takes over.
// Override with CLS_MODEL / CLS_FAST_MODEL / CLS_BIG_MODEL.
/** A chat message. `content` may mix text and pictures (OpenAI-style parts); the cloud models are multimodal, the local text models get the words only. */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage = { role: string; content: string | ContentPart[] };
/** For a model that cannot see: the same question without its pictures. */
const wordsOnly = (messages: ChatMessage[]): ChatMessage[] => messages.map((m) => (typeof m.content === 'string' ? m : { role: m.role, content: `${m.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n')}\n(You get no picture. Go by the words.)` }));

export const PRIMARY_MODEL = process.env.CLS_MODEL || 'thinkingmachines/inkling-2-small:free';
export const FAST_MODEL = process.env.CLS_FAST_MODEL || PRIMARY_MODEL;
export const BIG_MODEL = process.env.CLS_BIG_MODEL || PRIMARY_MODEL;
/** Used with a Claude key when no other model is entered in the settings. */
export const CLAUDE = 'claude-opus-5-6';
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

let lastUsed = 'none';
/** Which model answered the most recent call (shown to the user: a local answer may be a bit rougher). */
export const lastProvider = () => lastUsed;

// ------------------------------------------------------------------ one language, many accents
/**
 * Every program with an "OpenAI-compatible" address understands a little less than the others, and says so with a 400: Ollama knows no reasoning
 * effort "off", LM Studio no plain "json_object", newer OpenAI models no "max_tokens" and no temperature, and most models on a PC cannot see. So a request goes out the way that is
 * best, and what is turned down is said differently. It is remembered per address and model: only the first request pays for it.
 */
interface Accent { effort?: 'none' | 'leave out'; json?: 'schema' | 'text'; tokens?: true; sampling?: false; pictures?: false }
const accents = new Map<string, Accent>();
/** Schemas a program can't hold an answer to (some are too complicated): only these go without, the others stay strict. */
const loose = new Set<string>();
const ANY_OBJECT = { type: 'object', additionalProperties: true };
/** What to say differently after this refusal; null: nothing is left to try. */
function adapt(a: Accent, error: string, body: Record<string, unknown>): Accent | null {
	if (a.pictures !== false && hasPicture(body.messages as ChatMessage[]) && BLIND.test(error)) return { ...a, pictures: false };
	if (/reason|think/i.test(error) && body.reasoning_effort !== undefined) return { ...a, effort: a.effort || body.reasoning_effort === 'none' ? 'leave out' : 'none' };
	if (/max_completion_tokens/i.test(error) && !a.tokens) return { ...a, tokens: true };
	if (/temperature|top_p|top_k|min_p|presence_penalty|cache_prompt/i.test(error) && a.sampling !== false) return { ...a, sampling: false };
	if (/response_format|json_object|json_schema|schema|grammar/i.test(error) && body.response_format) {
		return { ...a, json: a.json ? 'text' : 'schema' };
	}
	return null;
}
const hasPicture = (messages: ChatMessage[]) => messages.some((m) => typeof m.content !== 'string' && m.content.some((p) => p.type === 'image_url'));
/** How programs say that a model cannot see: "image input is not supported" (llama.cpp), "Model does not support images" (LM Studio), "image_url is only supported by certain models" (OpenAI). */
const BLIND = /image|vision|multi-?modal|mmproj/i;
interface Ask { base: string; model: string; route: 'local' | 'cloud'; headers?: Record<string, string>; signal: AbortSignal; messages: ChatMessage[]; o: ChatOptions; schema?: unknown; effort?: string; maxTokens: number; sampling: Record<string, unknown> }
async function askCompatible(q: Ask): Promise<string> {
	const key = `${q.base} ${q.model}`, shape = `${key} ${q.o.schemaName}`;
	for (let tries = 0; ; tries++) {
		const a = accents.get(key) ?? {}, strict = q.schema && !loose.has(shape) && a.json !== 'text';
		const effort = a.effort === 'leave out' ? undefined : a.effort === 'none' && (q.effort === 'off' || tries) ? 'none' : q.effort;
		const body: Record<string, unknown> = {
			model: q.model, messages: a.pictures === false ? wordsOnly(q.messages) : q.messages, stream: false, [a.tokens ? 'max_completion_tokens' : 'max_tokens']: q.maxTokens, ...(a.sampling === false ? {} : q.sampling), ...(effort ? { reasoning_effort: effort } : {}),
			...(a.json === 'text' ? {} : { response_format: strict ? { type: 'json_schema', json_schema: { name: q.o.schemaName, strict: true, schema: q.schema } } : a.json === 'schema' ? { type: 'json_schema', json_schema: { name: 'answer', schema: ANY_OBJECT } } : { type: 'json_object' } }),
		};
		const { r, body: got } = await modelPost(`${q.base}/chat/completions`, q.route === 'local' ? `${q.model} (local)` : q.model, q.route, q.o.schemaName, { signal: q.signal, headers: { 'Content-Type': 'application/json', ...q.headers }, body: JSON.stringify(body) });
		const error = r.ok && !got.error ? null : providerError(got) ?? `${q.model} returned ${r.status}`;
		if (error) {
			if (/context (length|size|window)|longer than the context|exceeds? the (available )?context|tokens to keep/i.test(error)) throw new Error(tooSmall(q));
			if (strict && r.status >= 400 && r.status < 500 && /response_format|json_schema|schema|grammar/i.test(error)) { loose.add(shape); continue; }
			// (llama.cpp calls a picture it cannot use an error of its own: 500.)
			const next = ((r.status >= 400 && r.status < 500) || BLIND.test(error)) && tries < 7 ? adapt(a, error, body) : null;
			if (!next) throw new Error(error);
			accents.set(key, next);
			continue;
		}
		// Some programs cut a long prompt off without a word. The answer is then about half a question.
		const letters = q.messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : m.content.reduce((k, p) => k + (p.type === 'text' ? p.text.length : 0), 0)), 0), read = got.usage?.prompt_tokens;
		if (q.route === 'local' && read && letters > 12_000 && read < letters / 7) throw new Error(tooSmall(q));
		const text = got.choices?.[0]?.message?.content, why = got.choices?.[0]?.finish_reason;
		if (!text) throw new Error(why === 'length' ? `${q.model} spent all its words on thinking and gave no answer.` : `${q.model} gave an empty answer.`);
		return unfence(text);
	}
}
const tooSmall = (q: Ask) => q.route === 'local'
	? `The AI model has too little room for this request. In the program that runs it, set the context length to ${CONTEXT_WANTED.toLocaleString('en-US')} or more and load the model again.`
	: 'This request is too long for the AI model. Choose one with a larger context in Settings.';
/** Long requests of the assistant are about 12,000 tokens, plus the answer. */
export const CONTEXT_WANTED = 32768;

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
export const localModelDownMessage = () => (startLocalModelInBackground() ? QWEN_STARTING : qwenInstalled()
	? `The local model isn't running: nothing answers at ${activeQwenUrl()}. Start the program that runs it, load a model, and try again.`
	: 'No AI model is connected. Connect one in File > Settings: a program on this PC (LM Studio, Ollama, llama.cpp), or an online model with your own key.');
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
	const local = usesQwen(route), blind = local && accents.get(`${activeQwenUrl()}/v1 ${qwenModelId}`)?.pictures === false, profile = { ...(local ? qwenProfile : cloudProfile), ...(blind ? { vision: false } : {}) };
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
/** Is a local model set up on this PC: something answers, a server address was entered, or there is a start script? */
export const qwenInstalled = () => !!process.env.CLS_QWEN_URL || loadSettings().localModelUrl !== 'http://127.0.0.1:8081' || !!qwenHealth?.up || existsSync(QWEN_START);
/** What stands under an answer: the model that is really loaded. */
const localName = () => (/qwen4-35b-a3b/i.test(qwenModelId) ? QWEN_NAME : qwenModelId);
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

/** Is there a model that could answer now? Where a local one is set up, only that counts: nothing goes online because it happens to be off. */
export async function modelReady(route?: ChatOptions['route']): Promise<boolean> {
	if (activeAiMode() === 'off') return false;
	const up = route !== 'cloud' && activeAiMode() !== 'cloud' && (await qwenAvailable());
	return up || (!usesQwen(route) && cloudRetryAvailable());
}

/** For the choice in the Auto Edit window. on: it answers; starts: this PC can start it; other: another model is loaded; missing: there is none. */
export async function qwenState(): Promise<{ state: 'on' | 'starts' | 'other' | 'missing'; name?: string }> {
	if (activeAiMode() === 'off') return { state: 'missing' };
	const name = () => localName().split(/[\\/]/).pop()!.replace(/\.gguf$/i, '');
	if (await qwenAvailable()) return /qwen|qwq/i.test(qwenModelId) ? { state: 'on', name: name() } : { state: 'other', name: name() };
	return process.platform === 'win32' && existsSync(QWEN_START) && activeQwenUrl() === QWEN_START_URL ? { state: 'starts', name: QWEN_NAME } : { state: 'missing' };
}
/** The online model with a key of one's own, if one is set up and allowed. */
export const keyName = (): string | null => (cloudRetryAvailable() ? { openrouter: 'OpenRouter', openai: 'OpenAI', anthropic: 'Anthropic', custom: 'my own server' }[loadSettings().cloudProvider] : null);
/**
 * Where Qwen is chosen for Auto Edit, Qwen decides and no other model. Where this PC has Qwen's launcher it is started, and this waits until it answers.
 * Throws a sentence that can be shown.
 */
export async function qwenOnly(o: { waitMs?: number; signal?: AbortSignal } = {}): Promise<string> {
	if (activeAiMode() === 'off') throw new Error('AI is turned off in Settings. Turn it on, or choose “No model” in the Auto Edit window.');
	let up = await qwenAvailable();
	if (!up) {
		if (!startLocalModelInBackground()) throw new Error(`Qwen is not running: nothing answers at ${activeQwenUrl()}. Start the program that runs it, load a Qwen model, and try again. Or choose another way in the Auto Edit window.`);
		const began = Date.now();
		while (!up && Date.now() - began < (o.waitMs ?? 120_000)) { o.signal?.throwIfAborted(); await new Promise((r) => setTimeout(r, 1500)); resetQwenHealth(); up = await qwenAvailable(); }
		if (!up) throw new Error('Qwen was started, but it does not answer. Look at its window and try again, or choose another way in the Auto Edit window.');
	}
	if (!/qwen|qwq/i.test(qwenModelId)) throw new Error(`The model that is loaded is ${qwenModelId.split(/[\\/]/).pop()}. Load a Qwen model and try again, or choose another way in the Auto Edit window.`);
	return localName().split(/[\\/]/).pop()!.replace(/\.gguf$/i, '');
}

/** Read a prompt into the local model's cache without generating an answer (1 token), so a request that starts the same way is fast.
 *  Does nothing unless Qwen is already running and local models are allowed: it never starts the server just to warm it. */
export async function warmLocal(messages: ChatMessage[]): Promise<void> {
	const mode = activeAiMode();
	if (mode === 'cloud' || mode === 'off' || !qwenInstalled() || !(await qwenAvailable()) || !(await probeHardware()).localLlmAllowed) return;
	try {
		if (Object.keys(accents.get(`${activeQwenUrl()}/v1 ${qwenModelId}`) ?? {}).some((k) => k !== 'pictures')) return; // only llama.cpp keeps the prompt ready, and it takes everything as it is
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
	try {
		return await askCompatible({
			base: `${url}/v1`, model: qwenModelId, route: 'local', signal: modelSignal(Math.max(o.timeoutMs ?? 0, 300000)), messages, o, schema: o.strictSchema, effort,
			maxTokens: (o.localMaxTokens ?? o.maxTokens ?? 4000) + (thinking ? (effort === 'high' ? 6000 : 2500) : 0),
			// Qwen's recommended sampling (README), except presence_penalty: in JSON every key and brace repeats, and penalising that hurts.
			// cache_prompt: the long, fixed system prompt stays in the KV cache between requests.
			sampling: { cache_prompt: true, temperature: o.temperature ?? (thinking ? 0.6 : 0.3), top_p: thinking ? 0.95 : 0.8, top_k: 20, min_p: 0, presence_penalty: 0 },
		});
	} catch (e) {
		if (e instanceof Error && ['AbortError', 'TimeoutError'].includes(e.name)) throw new Error('The local model took too long.');
		if (e instanceof TypeError) {
			qwenHealth = { up: false, expires: Date.now() + QWEN_PROBE_TTL_MS };
			throw new Error(localModelDownMessage());
		}
		throw e;
	}
}

/** Translate raw cloud fetch/HTTP errors into concise editor-facing messages. */
export function explainCloudError(err: unknown): string {
	const raw = err instanceof Error ? err.message : String(err);
	if (/no api key/i.test(raw)) return 'No online AI model is connected: enter a key in File > Settings.';
	if (/429|rate.?limit|quota|too many requests|free-models-per-day/i.test(raw)) return 'The online AI model has reached its limit for now. Try again later, or look at your plan with the provider.';
	if (/fetch failed|enotfound|econnrefused|econnreset|etimedout|network|offline|getaddrinfo/i.test(raw)) return 'Cannot reach the cloud AI service — check your internet connection.';
	if (/invalid.*key|incorrect api key|unauthori[sz]ed|authentication|no auth credentials|user not found/i.test(raw)) return 'The provider does not accept the key. Check it in File > Settings.';
	if (/took too long|abort/i.test(raw)) return 'The cloud AI request timed out.';
	return `Cloud AI error: ${raw}`;
}

/**
 * A schema-constrained chat call.
 *   auto (default): the local model first when there is one (unlimited, private, sees pictures), then the online one with a key.
 *   cloud: the online one first, then the local one. qwen/local: only the local one.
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
		return answer(await qwenJson(messages, o), `${localName()} (local)`);
	}
	const { forceCpu } = await probeHardware(), local = async () => answer(await qwenJson(messages, o), `${localName()} (local)`), said = (e: unknown) => `The local model: ${e instanceof Error ? e.message : e}`;
	const here = !forceCpu && (qwenInstalled() || await qwenAvailable()); // a model that somebody runs is used, on any graphics card or none
	const why: string[] = [];
	if (here && mode !== 'cloud') try { return await local(); } catch (e) { assistantSignal()?.throwIfAborted(); why.push(said(e)); }
	if (!apiKey()) throw new Error(why[0] ?? (forceCpu ? explainCloudError(new Error('no api key')) : localModelDownMessage()));
	try {
		const { text, model } = await cloudJson(messages, o);
		return answer(text, model);
	} catch (cloudError) {
		assistantSignal()?.throwIfAborted();
		why.push(explainCloudError(cloudError));
		if (o.fallback === false || mode !== 'cloud' || !here) throw new Error(why.join(' '));
		try { return await local(); } catch (e) { throw new Error(`${why.join(' ')} ${said(e)}`); }
	}
}

/** Some models (no response_format support) answer ```json { ... } ```: hand back just the JSON. */
export const unfence = (s: string): string => { const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(s); return m ? m[1] : s; };

/** Only the model on this PC is held to the form of its answer, letter by letter. The others are told what it is. (Before, they had to guess, and what they guessed could not be used.) */
const toldForm = (messages: ChatMessage[], form: unknown): ChatMessage[] => {
	const text = `Your answer is one JSON object of exactly this form, given as a JSON schema:\n${JSON.stringify(form)}`, first = messages.findIndex((m) => m.role === 'system' && typeof m.content === 'string');
	return first < 0 ? [{ role: 'system', content: text }, ...messages] : messages.map((m, i) => (i === first ? { ...m, content: `${m.content as string}\n\n${text}` } : m));
};

async function cloudJson(asked: ChatMessage[], o: ChatOptions): Promise<{ text: string; model: string }> {
	const messages = o.mode === 'json' && o.strictSchema ? toldForm(asked, o.strictSchema) : asked;
	assistantSignal()?.throwIfAborted();
	const settings = loadSettings();
	const prov = settings.cloudProvider;
	const key = apiKey(prov);
	if (!key) throw new Error(`no API key for ${prov}`);

	if (prov === 'anthropic') {
		const model = settings.cloudModel?.trim() || CLAUDE;
		const system = messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).filter(Boolean).join('\n\n');
		const parts = (c: ChatMessage['content']) => (typeof c === 'string' ? c : c.map((p) => { const d = p.type === 'image_url' ? /^data:(image\/\w+);base64,(.+)$/s.exec(p.image_url.url) : null; return p.type === 'text' ? p : d ? { type: 'image', source: { type: 'base64', media_type: d[1], data: d[2] } } : { type: 'text', text: '(a picture that could not be read)' }; }));
		const res = await modelPost('https://api.anthropic.com/v1/messages', model, 'cloud', o.schemaName, {
			signal: modelSignal(Math.max(o.timeoutMs ?? 0, 120000)),
			headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
			// Claude thinks before it answers, and that counts: room for both. The callers check the shape of the answer.
			body: JSON.stringify({ model, max_tokens: Math.max(16000, o.maxTokens ?? 0), ...(system ? { system: `${system}\n\nAnswer with one JSON object and nothing else.${o.mode === 'json' ? '' : ` It follows this JSON schema: ${JSON.stringify(o.schema)}`}` } : {}), messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: parts(m.content) })) }),
		});
		const body = res.body as unknown as { content?: Array<{ type?: string; text?: string }>; stop_reason?: string; error?: { message?: string } };
		if (!res.r.ok || body.error) throw new Error(providerError(res.body) ?? `Anthropic returned ${res.r.status}`);
		if (body.stop_reason === 'refusal') throw new Error('Claude declined this request.');
		if (body.stop_reason === 'max_tokens') throw new Error('The answer was too long and was cut off. Ask for less at once.');
		const text = body.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
		if (!text) throw new Error('Claude gave an empty answer.');
		return { text: unfence(text), model };
	}

	if (prov === 'openai' || prov === 'custom') {
		const baseUrl = prov === 'openai' ? 'https://api.openai.com/v1' : (settings.cloudBaseUrl?.trim().replace(/\/+$/, '') || '');
		if (!baseUrl) throw new Error('Custom cloud provider requires a Cloud Base URL in Settings.');
		const model = settings.cloudModel?.trim() || (prov === 'openai' ? 'gpt-4.1-mini' : PRIMARY_MODEL);
		const text = await askCompatible({ base: baseUrl, model, route: 'cloud', headers: { Authorization: `Bearer ${key}` }, signal: modelSignal(o.timeoutMs ?? 90000), messages, o, schema: o.mode === 'json' ? undefined : o.schema, maxTokens: o.maxTokens ?? 4000, sampling: { temperature: o.temperature ?? 0.3 } });
		return { text, model };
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
