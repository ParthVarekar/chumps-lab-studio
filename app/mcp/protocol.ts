/**
 * The Model Context Protocol over standard input and output, one JSON message per line, written out by hand: it is small,
 * and a video editor should not need another package for it.
 *
 * Two generations are spoken. Since 2026-07-28 there is no handshake: every request says which version it uses, and
 * `server/discover` tells what there is. Clients from before that open with `initialize`.
 */
import { z } from 'zod';
import { progress, type Tool } from './tools';

export const MODERN = ['2026-07-28'], LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const KEY = 'io.modelcontextprotocol/';
type Id = string | number;
interface Message { jsonrpc?: string; id?: Id | null; method?: string; params?: { _meta?: Record<string, unknown>; name?: string; arguments?: unknown; protocolVersion?: string; requestId?: Id } }
class Refused extends Error { constructor(readonly code: number, message: string, readonly data?: unknown) { super(message); } }

export interface Served { info: { name: string; version: string }; instructions: string; tools: readonly Tool[]; send: (message: object) => void; /** a reason why no tool may run */ closed?: () => string | null }
export function serve({ info, instructions, tools, send, closed }: Served) {
	const running = new Map<Id, { cancelled: boolean }>();
	const list = tools.map((t) => {
		const { $schema: _, ...inputSchema } = z.toJSONSchema(t.input, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
		return { name: t.name, title: t.title, description: t.description, inputSchema, annotations: { title: t.title, readOnlyHint: !!t.reads, destructiveHint: !!t.replaces, openWorldHint: false } };
	});
	async function call(id: Id, params: NonNullable<Message['params']>) {
		const tool = tools.find((t) => t.name === params.name), token = params._meta?.progressToken as Id | undefined, me = running.get(id)!;
		if (!tool) throw new Refused(-32602, `Unknown tool: ${params.name}`);
		// What goes wrong inside a tool is an answer the model can work with, not an error of the protocol.
		try {
			const why = closed?.();
			if (why) throw new Error(why);
			const input = tool.input.safeParse(params.arguments ?? {});
			if (!input.success) throw new Error(input.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; '));
			let step = 0;
			const answer = await progress.run((line) => { if (token !== undefined && !me.cancelled) send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: ++step, message: line.slice(0, 300) } }); }, () => tool.run(input.data));
			return { content: [{ type: 'text', text: JSON.stringify(answer.data) }, ...(answer.pictures ?? []).map((p) => ({ type: 'image', ...p }))], isError: false };
		} catch (e) { return { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true }; }
	}
	async function answer(m: Message & { id: Id; method: string }): Promise<object> {
		const params = m.params ?? {}, wanted = params._meta?.[`${KEY}protocolVersion`] as string | undefined, modern = wanted !== undefined || m.method === 'server/discover';
		if (wanted !== undefined && ![...MODERN, ...LEGACY].includes(wanted)) throw new Refused(-32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: wanted });
		const full = (result: object, keep = false) => (modern ? { resultType: 'complete', ...result, ...(keep ? { ttlMs: 3_600_000, cacheScope: 'private' } : {}), _meta: { [`${KEY}serverInfo`]: info } } : result);
		switch (m.method) {
			case 'server/discover': return full({ supportedVersions: [...MODERN, ...LEGACY], capabilities: { tools: {} }, instructions }, true);
			case 'initialize': return { protocolVersion: LEGACY.includes(params.protocolVersion ?? '') ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: info, instructions };
			case 'ping': return full({});
			case 'tools/list': return full({ tools: list }, true);
			case 'tools/call': return full(await call(m.id, params));
			default: throw new Refused(-32601, `Unknown method: ${m.method}`);
		}
	}
	/** One line from the client. */
	return async function receive(line: string): Promise<void> {
		if (!line.trim()) return;
		let m: Message;
		try { m = JSON.parse(line) as Message; } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'This line is not JSON' } }); return; }
		if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.method !== 'string') { if (m && !Array.isArray(m) && ('result' in m || 'error' in m)) return; send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'One JSON-RPC request per line, please' } }); return; }
		if (m.id === undefined || m.id === null) { const q = m.method === 'notifications/cancelled' ? running.get(m.params?.requestId as Id) : undefined; if (q) q.cancelled = true; return; }
		const id = m.id, me = { cancelled: false };
		running.set(id, me);
		let reply: object;
		try { reply = { jsonrpc: '2.0', id, result: await answer(m as Message & { id: Id; method: string }) }; } catch (e) { reply = { jsonrpc: '2.0', id, error: e instanceof Refused ? { code: e.code, message: e.message, ...(e.data ? { data: e.data } : {}) } : { code: -32603, message: e instanceof Error ? e.message : String(e) } }; }
		running.delete(id);
		if (!me.cancelled) send(reply);
	};
}
