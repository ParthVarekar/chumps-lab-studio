// Strict Offline Mode (CLS_OFFLINE=1) is a hard guarantee, not a setting the router may ignore:
//   Node server: every non-loopback connection, DNS lookup and fetch is refused before a packet leaves; local works.
//   Python sidecar: the same at the socket level, and the gateway is forced to the local model.
//   Wiring: server/main.ts imports the guard first; Electron filters non-local requests when offline.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/offline.test.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const ROOT = path.resolve(APP, '..');
const TSX = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const PY = process.env.CLS_SIDECAR_PYTHON ?? 'D:/ChumpsLabStudio/envs/sidecar/Scripts/python.exe';
const BLOCKED = 'CLS_OFFLINE_BLOCKED';
let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log(`ok  ${name}`); };

function node(env: Record<string, string>) {
	const base = { ...process.env };
	delete base.CLS_OFFLINE; delete base.CLS_AI; delete base.HF_HUB_OFFLINE;
	const r = spawnSync(process.execPath, [TSX, path.join(HERE, 'fixtures', 'offline-child.mts')], { cwd: APP, env: { ...base, ...env }, encoding: 'utf8', timeout: 60000 });
	const line = (r.stdout || '').trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
	assert.ok(line, `child printed nothing:\n${r.stderr}`);
	return JSON.parse(line) as Record<string, unknown>;
}

check('Node: guard is off unless CLS_OFFLINE is set (no probes)', () => {
	const o = node({});
	assert.equal(o.installed, false);
});

check('Node: CLS_OFFLINE=1 blocks remote fetch, http, raw sockets and DNS; local traffic works; local model forced', () => {
	const o = node({ CLS_OFFLINE: '1', PROBE: '1', CLS_AI: 'auto' });
	assert.equal(o.installed, true);
	assert.equal(o.clsAi, 'qwen');
	assert.equal(o.hfOffline, '1');
	for (const k of ['fetchRemote', 'httpRemote', 'netRemote', 'dnsRemote', 'dnsPromise']) assert.equal(o[k], BLOCKED, `${k} was ${o[k]}`);
	assert.equal(o.fetchLocal, 'ALLOWED');
	assert.equal(o.fetchLocalhost, 'ALLOWED');
});

check('Node: server/main.ts imports the guard before anything else', () => {
	const src = readFileSync(path.join(APP, 'server', 'main.ts'), 'utf8');
	const firstImport = src.split(/\r?\n/).find((l) => /^import\s/.test(l));
	assert.match(firstImport ?? '', /^import '\.\/offline';/);
});

check('Electron: cancels non-local requests when CLS_OFFLINE is set', () => {
	const src = readFileSync(path.join(APP, 'electron', 'main.cjs'), 'utf8');
	assert.match(src, /webRequest\.onBeforeRequest/);
	assert.match(src, /if \(OFFLINE\)/);
});

const PY_PROBE = String.raw`
import json, os, socket, sys, threading, socketserver
sys.path.insert(0, sys.argv[1])
import cls_sidecar
from cls_sidecar import offline, gateway
out = {"active": offline.active(), "clsAi": os.environ.get("CLS_AI"), "gatewayMode": gateway.AI_MODE}
def code(fn):
    try:
        fn(); return "ALLOWED"
    except offline.OfflineBlocked: return "BLOCKED"
    except Exception as e: return type(e).__name__ + ": " + str(e)[:80]
if offline.active():
    out["socket"] = code(lambda: socket.create_connection(("192.0.2.1", 443), timeout=2))
    out["dns"] = code(lambda: socket.getaddrinfo("example.com", 443))
    import httpx
    def h():
        try:
            httpx.get("https://example.com/", timeout=3)
        except httpx.ConnectError as e:
            if "Strict Offline Mode" in str(e) or isinstance(e.__cause__, offline.OfflineBlocked) or isinstance(e.__context__, offline.OfflineBlocked):
                raise offline.OfflineBlocked("httpx", "example.com")
            raise
    out["httpx"] = code(h)
    class H(socketserver.BaseRequestHandler):
        def handle(self): self.request.sendall(b"ok")
    srv = socketserver.TCPServer(("127.0.0.1", 0), H); t = threading.Thread(target=srv.handle_request, daemon=True); t.start()
    def local():
        s = socket.create_connection(("127.0.0.1", srv.server_address[1]), timeout=2); s.recv(2); s.close()
    out["local"] = code(local)
    srv.server_close()
print(json.dumps(out))
`;
function python(env: Record<string, string>) {
	const base = { ...process.env };
	delete base.CLS_OFFLINE; delete base.CLS_AI;
	const r = spawnSync(PY, ['-I', '-c', PY_PROBE, path.join(ROOT, 'sidecar', 'src')], { env: { ...base, ...env }, encoding: 'utf8', timeout: 90000 });
	const line = (r.stdout || '').trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
	assert.ok(line, `python printed nothing:\n${r.stderr}`);
	return JSON.parse(line) as Record<string, unknown>;
}

if (existsSync(PY)) {
	check('Python: guard is off unless CLS_OFFLINE is set', () => {
		assert.equal(python({}).active, false);
	});
	check('Python: CLS_OFFLINE=1 blocks sockets, DNS and httpx; local works; gateway forced to the local model', () => {
		const o = python({ CLS_OFFLINE: '1', CLS_AI: 'auto' });
		assert.equal(o.active, true);
		assert.equal(o.clsAi, 'qwen');
		assert.equal(o.gatewayMode, 'qwen');
		for (const k of ['socket', 'dns', 'httpx']) assert.equal(o[k], 'BLOCKED', `${k} was ${o[k]}`);
		assert.equal(o.local, 'ALLOWED');
	});
} else console.log(`skip Python checks: ${PY} not found`);

console.log(`offline: ${n} checks passed`);
