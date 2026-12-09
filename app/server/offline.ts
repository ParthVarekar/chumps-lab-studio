/**
 * Strict Offline Mode (CLS_OFFLINE=1): this process may talk only to this computer.
 *
 * It's enforced at the socket level, below every library: net.Socket#connect (which fetch/undici, http, https and
 * tls all use) and dns.lookup. A non-loopback destination fails with OfflineBlocked before any packet leaves, so a
 * forgotten code path can't phone home. It also forces the local model (CLS_AI=qwen) and tells model libraries in
 * child processes not to download (they inherit the environment; the Python sidecar installs its own guard,
 * cls_sidecar/offline.py).
 *
 * MUST be the first import of server/main.ts: llm.ts reads CLS_AI when it loads.
 * Extra hosts (for example a model server on your LAN): CLS_OFFLINE_ALLOW=host1,host2.
 */
import { existsSync, readFileSync } from 'node:fs';
import dns from 'node:dns';
import net from 'node:net';
import { resolveAppPaths } from '../shared/app-paths';

function readConfigOfflineMode(): boolean {
	if (process.env.CLS_OFFLINE !== undefined) return false;
	try {
		const cfgFile = resolveAppPaths().configFile;
		if (!existsSync(cfgFile)) return false;
		const parsed = JSON.parse(readFileSync(cfgFile, 'utf8')) as { offlineMode?: unknown };
		return parsed?.offlineMode === true;
	} catch {
		return false;
	}
}

export const OFFLINE =
	process.env.CLS_OFFLINE !== undefined
		? /^(1|true|yes|on)$/i.test(process.env.CLS_OFFLINE.trim())
		: readConfigOfflineMode();
const EXTRA = (process.env.CLS_OFFLINE_ALLOW ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export class OfflineBlocked extends Error {
	code = 'CLS_OFFLINE_BLOCKED';
	constructor(what: string, host: string) { super(`Strict Offline Mode: blocked ${what} to ${host} (CLS_OFFLINE=1 allows only this computer)`); this.name = 'OfflineBlocked'; }
}

/** Loopback names and addresses, plus CLS_OFFLINE_ALLOW. An empty host means the local default. */
export function isLocalHost(h: string | null | undefined): boolean {
	if (!h) return true;
	const host = String(h).trim().replace(/^\[|\]$/g, '').toLowerCase();
	if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '0.0.0.0' || host === '::') return true;
	if (/^127(\.\d{1,3}){3}$/.test(host) || /^::ffff:127(\.\d{1,3}){3}$/.test(host)) return true;
	return EXTRA.includes(host);
}

let installed = false;
export const offlineGuardInstalled = () => installed;

/** The destination host of a net.Socket#connect call, or null for a local pipe / Unix socket. */
function connectHost(args: unknown[]): string | null | undefined {
	let a0 = args[0] as unknown;
	if (Array.isArray(a0)) a0 = a0[0]; // Node's internal normalized [options, cb]
	if (typeof a0 === 'object' && a0 !== null) {
		const o = a0 as { path?: string; host?: string; hostname?: string };
		if (o.path) return null;
		return o.host ?? o.hostname ?? 'localhost';
	}
	if (typeof a0 === 'string' && !/^\d+$/.test(a0)) return null; // a pipe path
	return typeof args[1] === 'string' ? args[1] : 'localhost';
}

function install() {
	installed = true;
	process.env.CLS_AI = 'qwen'; // local model only; llm.ts and the sidecar gateway read this
	process.env.HF_HUB_OFFLINE = '1';
	process.env.TRANSFORMERS_OFFLINE = '1';
	process.env.HF_DATASETS_OFFLINE = '1';

	const origConnect = net.Socket.prototype.connect;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
		const host = connectHost(args);
		if (host !== null && !isLocalHost(host)) {
			const err = new OfflineBlocked('a connection', String(host));
			process.nextTick(() => this.destroy(err));
			return this;
		}
		return (origConnect as (...a: unknown[]) => net.Socket).apply(this, args);
	} as typeof net.Socket.prototype.connect;

	const origLookup = dns.lookup;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	(dns as any).lookup = function (hostname: string, ...rest: any[]) {
		if (!isLocalHost(hostname)) {
			const cb = rest.find((x) => typeof x === 'function') as ((e: Error) => void) | undefined;
			const err = new OfflineBlocked('a DNS lookup', hostname);
			if (cb) process.nextTick(() => cb(err));
			return {};
		}
		return (origLookup as (...a: unknown[]) => unknown)(hostname, ...rest);
	};
	const origPLookup = dns.promises.lookup;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	(dns.promises as any).lookup = (hostname: string, ...rest: unknown[]) =>
		isLocalHost(hostname) ? (origPLookup as (...a: unknown[]) => Promise<unknown>)(hostname, ...rest) : Promise.reject(new OfflineBlocked('a DNS lookup', hostname));

	// fetch: refuse up front with a readable error (the socket guard would stop it anyway)
	const origFetch = globalThis.fetch;
	if (origFetch) {
		globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
			let host = '';
			try { host = new URL(url).hostname; } catch { /* relative or odd URL: let fetch decide */ }
			if (host && !isLocalHost(host)) return Promise.reject(new OfflineBlocked('a request', host));
			return origFetch(input, init);
		}) as typeof fetch;
	}
	console.log(`Strict Offline Mode is on: only this computer is reachable${EXTRA.length ? ` (plus ${EXTRA.join(', ')})` : ''}; AI uses the local model.`);
}

/** Enable Strict Offline Mode immediately (idempotent). */
export function enableOfflineGuard(): void {
	if (!installed) install();
}

if (OFFLINE) install();
