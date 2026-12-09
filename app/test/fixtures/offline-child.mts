// Child process for offline.test.mts: imports the guard exactly as server/main.ts does, then probes the network.
// Destinations are harmless if a guard ever failed: example.com (IANA reserved) and 192.0.2.1 (TEST-NET-1, never routed).
import '../../server/offline';
import dns from 'node:dns';
import http from 'node:http';
import net from 'node:net';
import { offlineGuardInstalled } from '../../server/offline';

const codeOf = (e: unknown): string => {
	const x = e as { code?: string; cause?: { code?: string } };
	return x?.code ?? x?.cause?.code ?? String(e);
};
const settle = <T,>(p: Promise<T>, ms = 4000) => Promise.race([p.then(() => 'ALLOWED', (e) => codeOf(e)), new Promise<string>((r) => setTimeout(() => r('TIMEOUT'), ms))]);

const out: Record<string, unknown> = { installed: offlineGuardInstalled(), clsAi: process.env.CLS_AI ?? null, hfOffline: process.env.HF_HUB_OFFLINE ?? null };
if (process.env.PROBE === '1') {
	out.fetchRemote = await settle(fetch('https://example.com/'));
	out.httpRemote = await settle(new Promise((res, rej) => { http.get('http://example.com/', (r) => { r.resume(); res(r.statusCode); }).on('error', rej); }));
	out.netRemote = await settle(new Promise((res, rej) => { const s = net.connect(443, '192.0.2.1'); s.on('connect', () => { s.destroy(); res(true); }); s.on('error', rej); }));
	out.dnsRemote = await settle(new Promise((res, rej) => dns.lookup('example.com', (e) => (e ? rej(e) : res(true)))));
	out.dnsPromise = await settle(dns.promises.lookup('example.com'));
	// local traffic must keep working
	const srv = http.createServer((_q, r) => r.end('ok'));
	await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
	const port = (srv.address() as net.AddressInfo).port;
	out.fetchLocal = await settle(fetch(`http://127.0.0.1:${port}/`).then((r) => r.text()));
	out.fetchLocalhost = await settle(fetch(`http://localhost:${port}/`).then((r) => r.text()));
	srv.close();
}
console.log(JSON.stringify(out));
