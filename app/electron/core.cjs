// The part of the local server (server/main.ts) that opens projects and serves their files.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { resolveAppPaths } = require('./paths.cjs');

const _paths = resolveAppPaths();
const STUDIO_ROOT = _paths.studioRoot;
const PROJECTS = _paths.projectsDir;
const ENGINE = path.join(_paths.repoRoot, 'engine');
const SIDECAR = path.join(_paths.repoRoot, 'sidecar');

/** A project folder must be inside the studio's projects folder: the page is never allowed to name any other path. */
function safeDir(dir) {
	const resolved = path.resolve(String(dir));
	if (resolved !== PROJECTS && !resolved.startsWith(PROJECTS + path.sep)) throw new Error('not a studio project folder');
	return resolved;
}

/** `sendFile` and `fromHere` come from engine/scripts/lib/files.ts: the exporter serves its files the same way. */
function createCore({ onLog, sendFile, fromHere }) {
	const media = new Map(); // dir -> { server, url }: several open projects (or clients) must not close each other's media
	let job = null; // the running render / AI job

	/**
	 * The files of a project, for the players and pictures of the editor. The address is a guessable port on this PC, so only
	 * pages of this PC get an answer: another website must not be able to look for somebody's recordings here.
	 */
	async function serveProject(dir) {
		const have = media.get(dir);
		if (have) { media.delete(dir); media.set(dir, have); return have.url; } // used last, so given up last
		const server = http.createServer((req, res) => {
			if (!fromHere(req)) { res.writeHead(403).end(); return; }
			if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
			sendFile(req, res, dir).catch((e) => { onLog(`media: ${e.message}\n`); if (!res.headersSent) res.writeHead(500); res.end(); });
		});
		await new Promise((done, failed) => { server.once('error', failed); server.listen(0, '127.0.0.1', done); });
		const entry = { server, url: `http://127.0.0.1:${server.address().port}/` };
		media.set(dir, entry);
		// (Not waited for: a player that still holds a video open would keep the next project from opening.)
		while (media.size > 6) { const [oldDir, old] = media.entries().next().value; media.delete(oldDir); old.server.close(); old.server.closeAllConnections(); }
		return entry.url;
	}

	function run(cmd, args, opts, collect) {
		return new Promise((resolve) => {
			job = spawn(cmd, args, { windowsHide: true, ...opts });
			let out = '';
			const forward = (buf) => {
				const s = buf.toString();
				if (collect) out += s;
				onLog(s);
			};
			job.stdout.on('data', forward);
			job.stderr.on('data', forward);
			job.on('error', (error) => onLog(error.message + '\n'));
			job.on('close', (code) => {
				job = null;
				resolve({ code, out });
			});
		});
	}

	return {
		PROJECTS,
		safeDir,
		serveProject,

		listProjects() {
			if (!fs.existsSync(PROJECTS)) return [];
			return fs
				.readdirSync(PROJECTS, { withFileTypes: true })
				.filter((d) => d.isDirectory() && fs.existsSync(path.join(PROJECTS, d.name, 'edd.json')))
				.map((d) => {
					const p = path.join(PROJECTS, d.name, 'edd.json');
					return { name: d.name, dir: path.join(PROJECTS, d.name), modified: fs.statSync(p).mtimeMs };
				})
				.sort((a, b) => b.modified - a.modified);
		},

		async openProject(dirIn) {
			const dir = safeDir(dirIn);
			const edd = JSON.parse(fs.readFileSync(path.join(dir, 'edd.json'), 'utf8'));
			const reportPath = path.join(dir, 'prototype_report.json');
			const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
			const historyDir = path.join(dir, 'history');
			const history = fs.existsSync(historyDir) ? fs.readdirSync(historyDir).filter((f) => f.endsWith('.patch.json')).length : 0;
			return { dir, edd, report, history, assetBase: await serveProject(dir) };
		},

		// Every change is saved as the new document plus a JSON-Patch record of what changed and who changed it.
		saveEdd({ dir: dirIn, edd, patch, author, note }) {
			const dir = safeDir(dirIn);
			const historyDir = path.join(dir, 'history');
			fs.mkdirSync(historyDir, { recursive: true });
			const n = fs.readdirSync(historyDir).filter((f) => f.endsWith('.patch.json')).length + 1;
			const record = { n, ts: new Date().toISOString(), author, note, patch };
			fs.writeFileSync(path.join(historyDir, `${String(n).padStart(6, '0')}.patch.json`), JSON.stringify(record, null, 1));
			const tmp = path.join(dir, 'edd.json.tmp');
			fs.writeFileSync(tmp, JSON.stringify(edd, null, 1));
			fs.renameSync(tmp, path.join(dir, 'edd.json'));
			return { n };
		},

		async startRender(dirIn) {
			const dir = safeDir(dirIn);
			if (job) return { error: 'a job is already running' };
			// (Not through a shell: a folder name with an & in it would be read as a second command.)
			const { code, out } = await run(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/render.ts', path.join(dir, 'edd.json'), '--concurrency', '6'], { cwd: ENGINE }, true);
			const m = out.match(/^(.*\.mp4)\s*$/m);
			return { code, output: m ? m[1].trim() : null };
		},

		// The Premiere editor uses the v2 intent compiler. Preserve the classic editor's EDD pipeline.
		async startReplan(dirIn, legacy = false) {
			const dir = safeDir(dirIn);
			if (job) return { error: 'a job is already running' };
			const { code } = await run('uv', ['run', '--no-sync', '--no-env-file', 'python', '-m', 'cls_sidecar.prototype', dir, '--replan', '--no-vl',
				legacy ? '--legacy-v1' : '--edit-only'],
				{ cwd: SIDECAR, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, false);
			return { code };
		},
	};
}

module.exports = { createCore, safeDir, PROJECTS, STUDIO_ROOT };
