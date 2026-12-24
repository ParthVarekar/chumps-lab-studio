// Everything that is tried in the editor itself, with real mouse and keys: starts a server of its own and runs the page tests on it,
// a few at a time.   node ../node_modules/tsx/dist/cli.mjs test/ui-all.mts [--lanes 3] [--only playback,cuts-ui]   (from app/, after vite build)
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';

const value = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const TSX = path.resolve(import.meta.dirname, '../../node_modules/tsx/dist/cli.mjs'), lanes = Math.max(1, Number(value('lanes')) || 3), only = value('only')?.split(',');
/** `alone`: it measures how smooth something is, so nothing else may run meanwhile. */
const TESTS: { name: string; args?: string[]; alone?: boolean }[] = [
	{ name: 'playback', alone: true },
	{ name: 'e2e-pro' }, { name: 'ui-work', args: ['--half', '1'] }, { name: 'ui-work', args: ['--half', '2'] }, { name: 'style-ui' }, { name: 'review-ui' }, { name: 'jobs-ui' }, { name: 'record-ui' }, { name: 'auto-ui' }, { name: 'fx-ui' }, { name: 'sound-ui' }, { name: 'extras-ui' },
	{ name: 'cuts-ui' }, { name: 'scenes-ui' }, { name: 'pacing-ui' }, { name: 'licence-ui' },
].filter((t) => !only || only.includes(t.name));

const probe = createServer(); await new Promise<void>((ok) => probe.listen(0, '127.0.0.1', ok)); const port = (probe.address() as { port: number }).port; await new Promise<void>((ok) => probe.close(() => ok()));
const env = { ...process.env, CLS_WEB_PORT: String(port) }, server = spawn(process.execPath, [TSX, 'server/main.ts'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env }); let said = '';
for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { said = (said + String(d)).slice(-3000); });
const stop = () => { if (server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); };
const run = (t: (typeof TESTS)[number]) => new Promise<boolean>((done) => {
	const began = Date.now(), child = spawn(process.execPath, [TSX, `test/${t.name}.mts`, ...(t.args ?? []), ...(t.name === 'ui-work' ? ['--port', String(port)] : [])], { env, windowsHide: true }); let out = '';
	child.stdout.on('data', (d) => { out += String(d); }); child.stderr.on('data', (d) => { out += String(d); });
	const late = setTimeout(() => { out += '\nIt took longer than six minutes.'; spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }, 360_000);
	child.on('close', (code) => { clearTimeout(late); console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${[t.name, ...(t.args ?? [])].join(' ')}  ${Math.round((Date.now() - began) / 1000)} s`); if (code !== 0) console.log(out.split(/\r?\n/).filter((l) => l.trim() && !/node:internal|^\s+at /.test(l)).slice(-14).map((l) => `       ${l.slice(0, 260)}`).join('\n')); done(code === 0); });
});

let bad = 0;
try {
	for (let i = 0; ; i++) { if (await fetch(`http://127.0.0.1:${port}/api/v2/cli`, { headers: { 'X-Studio': '1' } }).then((r) => r.ok, () => false)) break; if (i > 100) throw new Error(`The server did not start.\n${said}`); await new Promise((r) => setTimeout(r, 300)); }
	for (const t of TESTS.filter((x) => x.alone)) if (!(await run(t))) bad++;
	const rest = TESTS.filter((x) => !x.alone); await Promise.all(Array.from({ length: Math.min(lanes, rest.length) }, async () => { for (let t; (t = rest.shift());) if (!(await run(t))) bad++; }));
} finally { stop(); }
console.log(bad ? `${bad} of ${TESTS.length} failed` : `The editor: all ${TESTS.length} page tests passed`);
process.exit(bad ? 1 : 0);
