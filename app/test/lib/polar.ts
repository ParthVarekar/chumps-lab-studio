/**
 * Stands in for Polar's shop in the tests: the three calls a desktop app makes, with the answers of Polar's own source code
 * (github.com/polarsource/polar, server/polar/license_key/service.py) and of its sandbox, compared on 23 December 2026. Runs only on this PC.
 */
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeKey { benefit: string; status: 'granted' | 'revoked' | 'disabled'; limit: number | null; expires: string | null; activations: Map<string, string> }
export async function fakePolar() {
	const organization = randomUUID(), keys = new Map<string, FakeKey>(), calls: { path: string; body: Record<string, unknown>; headers: http.IncomingHttpHeaders }[] = [];
	const shop = { mood: 'open' as 'open' | 'broken' | 'login page' | 'proxy error' | 'other version', keys, calls, organization, url: '', close: async () => undefined as void, key(name: string, k: Partial<FakeKey> = {}) { const full: FakeKey = { benefit: 'studio', status: 'granted', limit: 2, expires: null, activations: new Map(), ...k }; keys.set(name, full); return full; } };
	const server = http.createServer((req, res) => {
		let text = '';
		req.on('data', (d) => { text += d; });
		req.on('end', () => {
			const send = (status: number, body?: unknown, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : String(body)); };
			if (shop.mood === 'broken') return send(502, '<html>Bad gateway</html>', 'text/html');
			if (shop.mood === 'login page') return send(200, '<html>Welcome to the hotel. Please sign in.</html>', 'text/html');
			if (shop.mood === 'proxy error') return send(404, '<html>Not found</html>', 'text/html');
			if (shop.mood === 'other version') return send(404, { detail: 'Not Found' });
			const what = /^\/v1\/customer-portal\/license-keys\/(activate|validate|deactivate)$/.exec(req.url ?? '')?.[1], body = JSON.parse(text || '{}') as Record<string, unknown>;
			calls.push({ path: String(what), body, headers: req.headers });
			const gone = (detail = 'Not found') => send(404, { error: 'ResourceNotFound', detail }), no = (detail: string) => send(403, { error: 'NotPermitted', detail });
			const k = keys.get(String(body.key)), expired = !!k?.expires && Date.now() >= Date.parse(k.expires);
			if (!what || !k || body.organization_id !== organization) return gone();
			const shown = () => ({ id: 'lk_1', organization_id: organization, benefit_id: k.benefit, key: body.key, display_key: `****-${String(body.key).slice(-6)}`, status: k.status, limit_activations: k.limit, usage: 0, limit_usage: null, validations: 1, expires_at: k.expires });
			if (what === 'activate') {
				if (k.status !== 'granted') return no('License key is no longer active. This license key can not be activated.');
				if (expired) return no('License key has expired.');
				if (!k.limit) return no('This license key does not support activations. Use the /validate endpoint instead to check license validity.');
				if (k.activations.size >= k.limit) return no('License key activation limit already reached');
				const id = randomUUID();
				k.activations.set(id, String(body.label));
				return send(200, { id, license_key_id: 'lk_1', label: body.label, meta: {}, created_at: new Date().toISOString(), modified_at: null, license_key: shown() });
			}
			const activation = body.activation_id as string | undefined;
			if (what === 'deactivate') { if (!activation || !k.activations.delete(activation)) return gone(); return send(204); }
			if (k.status !== 'granted') return gone('License key is no longer active.');
			if (expired) return gone('License key has expired.');
			if (activation && !k.activations.has(activation)) return gone();
			return send(200, { ...shown(), activation: activation ? { id: activation, label: k.activations.get(activation) } : null });
		});
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	shop.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	shop.close = () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); });
	return shop;
}
/** Settings of a seller who has this shop. */
export const sellerConfig = (shop: { url: string; organization: string }, more: object = {}) => ({
	on: true, organizationId: shop.organization, api: shop.url, benefitIds: ['studio'], buyUrl: 'https://example.com/buy', accountUrl: 'https://example.com/account',
	trialExports: 3, sameVideoHours: 24, checkDays: 7, offlineDays: 30, mark: 'Made with Chumps Lab Studio', publicKey: '', withdrawn: [], ...more,
});
