#!/usr/bin/env node
// The task board for the AI agents working on this repo (Claude, Codex, Antigravity) and the user. One file per task in
// board/tasks/, written only through this tool (or its web board), with a lock per task so agents on different
// platforms can work at the same time without clobbering each other.
//   node board/board.mjs help            commands
//   node board/board.mjs guide --agent X  the protocol + your queue (start here)
//   node board/board.mjs serve           Kanban web board at http://127.0.0.1:4190
// No dependencies. Set BOARD_AGENT=codex (etc.) to skip --agent on every command.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TASKS = path.join(HERE, 'tasks');
const LOCKS = path.join(HERE, '.locks');
const CONFIG = JSON.parse(readFileSync(path.join(HERE, 'agents.json'), 'utf8'));
const AGENTS = Object.keys(CONFIG.agents);
const STATUSES = CONFIG.statuses;
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
mkdirSync(TASKS, { recursive: true });

const HANDOFF_FIELDS = {
	completed: 'Completed',
	next: 'Next steps',
	verification: 'Verification',
	blockers: 'Blockers',
};

// ------------------------------------------------------------------ small helpers
const now = () => new Date().toISOString();
const newer = (iso) => new Date(Math.max(Date.now(), (Date.parse(iso) || 0) + 1)).toISOString();
const short = (iso) => { if (!iso) return ''; const d = new Date(iso), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }; // local time
const ageH = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 3600000 : Infinity);
class BoardError extends Error { constructor(msg, code = 1) { super(msg); this.code = code; } }
const fail = (msg, code = 1) => { throw new BoardError(msg, code); };
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean));
const normId = (id) => { const m = /^T?-?(\d+)$/i.exec(String(id ?? '').trim()); if (!m) fail(`not a task id: ${id} (use T-12)`); return `T-${m[1].padStart(4, '0')}`; };
const fileOf = (id) => path.join(TASKS, `${id}.md`);

/** Per-task lock: mkdir is atomic on every OS. Stale locks (a crashed agent) are broken after 30 s. */
function withLock(id, fn) {
	mkdirSync(LOCKS, { recursive: true });
	const lock = path.join(LOCKS, `${id}.lock`);
	const t0 = Date.now();
	for (;;) {
		try { mkdirSync(lock); break; } catch {
			try { if (Date.now() - statSync(lock).mtimeMs > 30000) { rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
			if (Date.now() - t0 > 10000) fail(`task ${id} is locked by another agent right now; try again`, 2);
			const until = Date.now() + 50; while (Date.now() < until) { /* brief spin: sync, no deps */ }
		}
	}
	try { return fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
}

// ------------------------------------------------------------------ task files: ---json front matter, the brief, then ## Log
function parse(text, file) {
	const m = /^---json\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
	if (!m) fail(`${path.basename(file)}: not a board task (missing ---json front matter)`);
	const meta = JSON.parse(m[1]);
	const body = m[2];
	const at = body.lastIndexOf('\n## Log');
	const brief = (at >= 0 ? body.slice(0, at) : body).trim();
	const log = at >= 0 ? body.slice(at + 7).split(/\r?\n/).filter((l) => l.startsWith('- ')).map((l) => l.slice(2)) : [];
	return { ...meta, brief, log };
}
function serialize(t) {
	const { brief, log, ...meta } = t;
	return `---json\n${JSON.stringify(meta, null, 2)}\n---\n${brief ? `${brief.trim()}\n` : ''}\n## Log\n${log.map((l) => `- ${l}`).join('\n')}\n`;
}
const read = (id) => { const f = fileOf(id); if (!existsSync(f)) fail(`no task ${id}`); return parse(readFileSync(f, 'utf8'), f); };
function write(t) {
	// Adjacent edits can land in one millisecond. Each saved version needs a distinct revision for compare-and-save.
	t.updated_at = newer(t.updated_at);
	const f = fileOf(t.id), tmp = `${f}.${process.pid}.tmp`;
	writeFileSync(tmp, serialize(t));
	renameSync(tmp, f); // atomic replace: readers never see half a file
}
const all = () => readdirSync(TASKS).filter((f) => /^T-\d+\.md$/.test(f)).map((f) => { try { return parse(readFileSync(path.join(TASKS, f), 'utf8'), f); } catch { return null; } }).filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
const logLine = (agent, text) => `${short(now())} · ${agent} · ${text}`;

// ------------------------------------------------------------------ rules
function agentOf(opts, required = true) {
	const a = String(opts.agent ?? process.env.BOARD_AGENT ?? '').toLowerCase();
	if (!a) { if (required) fail(`say who you are: --agent ${AGENTS.join('|')} (or set BOARD_AGENT)`); return null; }
	if (!AGENTS.includes(a)) fail(`unknown agent "${a}" (known: ${AGENTS.join(', ')})`);
	return a;
}
const leaseExpired = (t) => ageH(t.heartbeat_at ?? t.claimed_at) > (CONFIG.lease_hours ?? 6);
const prefix = (g) => g.replace(/\\/g, '/').split(/[*?[{]/)[0];
/** Two file claims overlap when one's fixed part (before any wildcard) starts with the other's. */
const overlaps = (a, b) => { const pa = prefix(a), pb = prefix(b); return pa.startsWith(pb) || pb.startsWith(pa); };
function conflictsFor(t, tasks = all()) {
	const out = [];
	for (const o of tasks) {
		if (o.id === t.id || o.status !== 'in_progress') continue;
		for (const a of t.files ?? []) for (const b of o.files ?? []) if (overlaps(a, b)) out.push({ task: o.id, agent: o.claimed_by ?? o.assignee, mine: a, theirs: b });
	}
	return out;
}
const depsDone = (t, byId) => (t.depends_on ?? []).every((d) => byId.get(d)?.status === 'done');

function contextPatch(t, agent, changes) {
	const patch = changes.handoff;
	if (patch === undefined && changes.addRef === undefined && changes.removeRef === undefined) return false;
	if (patch !== undefined && (!patch || typeof patch !== 'object' || Array.isArray(patch))) fail('handoff must be an object');
	const previous = t.handoff ?? {};
	const next = { ...previous };
	for (const [key, value] of Object.entries(patch ?? {})) {
		if (Object.hasOwn(HANDOFF_FIELDS, key)) {
			if (typeof value !== 'string') fail(`${HANDOFF_FIELDS[key]} must be text`);
			if (value.trim()) next[key] = value.trim();
			else delete next[key];
		} else if (key === 'references') {
			if (!Array.isArray(value)) fail('references must be an array');
			next.references = value.map(reference);
		} else fail(`unknown handoff field: ${key}`);
	}
	if (changes.removeRef !== undefined) {
		const target = reference({ target: changes.removeRef }).target;
		next.references = (next.references ?? []).filter((ref) => ref.target !== target);
	}
	if (changes.addRef !== undefined) {
		const ref = reference(changes.addRef);
		next.references = [...(next.references ?? []).filter((r) => r.target !== ref.target), ref];
	}
	if (next.references) next.references = [...new Map(next.references.map((ref) => [ref.target, ref])).values()];
	if (!next.references?.length) delete next.references;
	const changed = [...Object.keys(HANDOFF_FIELDS), 'references'].filter((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]));
	if (!changed.length) return false;
	t.handoff = { ...next, updated_at: newer(previous.updated_at), updated_by: agent };
	t.log.push(logLine(agent, `handoff updated (${changed.map((key) => HANDOFF_FIELDS[key] ?? 'References').join(', ')})`));
	return true;
}

function reference(value) {
	if (!value || typeof value.target !== 'string' || (value.label !== undefined && typeof value.label !== 'string')) fail('each reference needs a path or URL and an optional label');
	const target = value.target.trim();
	const label = value.label?.trim();
	if (!target || /[\r\n]/.test(target) || /[\r\n]/.test(label ?? '')) fail('reference labels and targets must fit on one line');
	return { ...(label && { label }), target };
}

function handoffArgs(o) {
	const from = o['handoff-file'] === undefined ? {} : JSON.parse(readFileSync(o['handoff-file'], 'utf8'));
	if (!from || typeof from !== 'object' || Array.isArray(from)) fail('handoff file must contain a JSON object');
	const handoff = { ...from };
	for (const key of Object.keys(HANDOFF_FIELDS)) if (o[key] !== undefined) handoff[key] = o[key];
	return {
		...(Object.keys(handoff).length && { handoff }),
		...(o.ref !== undefined && { addRef: { target: o.ref, label: o.label } }),
		...(o['remove-ref'] !== undefined && { removeRef: o['remove-ref'] }),
	};
}

// ------------------------------------------------------------------ operations (shared by the CLI and the web board)
export const ops = {
	list: (o = {}) => all().filter((t) => (!o.status || list(o.status).includes(t.status)) && (!o.agent || t.assignee === o.agent || t.claimed_by === o.agent) && (o.all || o.status || t.status !== 'done')),
	show: (id) => read(normId(id)),
	create(o, by) {
		if (!o.title) fail('a task needs --title');
		const kind = o.kind ?? 'build';
		if (!CONFIG.kinds[kind]) fail(`unknown kind "${kind}" (${Object.keys(CONFIG.kinds).join(', ')})`);
		const assignee = String(o.assignee ?? CONFIG.kinds[kind].agent).toLowerCase();
		if (assignee !== 'any' && !AGENTS.includes(assignee)) fail(`unknown assignee "${assignee}"`);
		const priority = String(o.priority ?? 'P2').toUpperCase();
		if (!PRIORITIES.includes(priority)) fail(`priority must be ${PRIORITIES.join('|')}`);
		const status = o.status ?? 'ready';
		if (!STATUSES.includes(status)) fail(`status must be ${STATUSES.join('|')}`);
		const brief = o['brief-file'] ? readFileSync(o['brief-file'], 'utf8') : String(o.brief ?? '');
		const reviewer = o.review === 'none' ? null : String(o.review ?? (assignee === 'claude' || assignee === 'user' ? '' : 'claude')) || null;
		// exclusive create: two agents creating at once get different ids
		let n = Math.max(0, ...readdirSync(TASKS).map((f) => Number(/^T-(\d+)\.md$/.exec(f)?.[1] ?? 0))) + 1;
		for (;; n++) {
			const id = `T-${String(n).padStart(4, '0')}`;
			const t = {
				id, title: String(o.title), kind, status, assignee, priority,
				epic: o.epic ? normId(o.epic) : null, depends_on: list(o.depends).map(normId), files: list(o.files),
				reviewer, created_by: by, created_at: now(), updated_at: now(),
				claimed_by: null, claimed_at: null, heartbeat_at: null, commits: [], summary: '',
				brief, log: [logLine(by, `created (${status}, for ${assignee})`)],
			};
			contextPatch(t, by, o);
			try { writeFileSync(fileOf(id), serialize(t), { flag: 'wx' }); return t; } catch (e) { if (e.code !== 'EEXIST') throw e; }
		}
	},
	claim(id, agent, { force = false, start = true } = {}) {
		id = normId(id);
		return withLock(id, () => {
			const t = read(id);
			if (t.status === 'done') fail(`${id} is already done`, 2);
			if (t.claimed_by && t.claimed_by !== agent && !leaseExpired(t) && !force) fail(`${id} is claimed by ${t.claimed_by} (last seen ${short(t.heartbeat_at ?? t.claimed_at)}); pick another task, or ask them`, 2);
			if (t.assignee !== 'any' && t.assignee !== agent && !force) fail(`${id} is for ${t.assignee}; use --force only if the lead reassigned it to you`, 2);
			const byId = new Map(all().map((x) => [x.id, x]));
			const open = (t.depends_on ?? []).filter((d) => byId.get(d)?.status !== 'done');
			if (open.length && !force) fail(`${id} waits for ${open.join(', ')}`, 2);
			const prev = t.claimed_by;
			Object.assign(t, { claimed_by: agent, claimed_at: now(), heartbeat_at: now() });
			if (start && (t.status === 'ready' || t.status === 'backlog' || t.status === 'blocked')) t.status = 'in_progress';
			t.log.push(logLine(agent, prev && prev !== agent ? `took over from ${prev} (lease expired or forced)` : 'claimed, in progress'));
			write(t);
			return { task: t, conflicts: conflictsFor(t) };
		});
	},
	next(agent, { claim = false } = {}) {
		const tasks = all(), byId = new Map(tasks.map((t) => [t.id, t]));
		const mine = tasks.filter((t) => t.claimed_by === agent && (t.status === 'in_progress' || t.status === 'blocked'));
		const pr = (t) => PRIORITIES.indexOf(t.priority);
		const ready = tasks.filter((t) => t.status === 'ready' && (t.assignee === agent || t.assignee === 'any') && (!t.claimed_by || leaseExpired(t)) && depsDone(t, byId)).sort((a, b) => pr(a) - pr(b) || a.created_at.localeCompare(b.created_at));
		const reviews = tasks.filter((t) => t.status === 'review' && t.reviewer === agent);
		if (claim && ready[0]) return { mine, reviews, picked: ops.claim(ready[0].id, agent).task, queue: ready.slice(1) };
		return { mine, reviews, picked: null, queue: ready };
	},
	update(id, agent, changes) {
		id = normId(id);
		return withLock(id, () => {
			const t = read(id);
			const notes = [];
			if (changes.expectedHandoff !== undefined && changes.expectedHandoff !== (t.handoff?.updated_at ?? null)) fail('This handoff changed while you were editing. Cancel and reopen to see the latest version.', 2);
			contextPatch(t, agent, changes);
			if (changes.status) {
				if (!STATUSES.includes(changes.status)) fail(`status must be ${STATUSES.join('|')}`);
				if (changes.status === 'done' && t.reviewer && t.status !== 'review' && agent !== t.reviewer && agent !== 'user' && !changes.force) fail(`${id} needs review by ${t.reviewer}: move it to review (board review ${id} --summary "...") instead`, 2);
				if (changes.status !== t.status) notes.push(`${t.status} → ${changes.status}`);
				t.status = changes.status;
				if (changes.status === 'ready' || changes.status === 'backlog') Object.assign(t, { claimed_by: null, claimed_at: null, heartbeat_at: null });
			}
			for (const k of ['title', 'priority', 'assignee', 'kind', 'reviewer']) if (changes[k] !== undefined && changes[k] !== t[k]) { notes.push(`${k}: ${t[k]} → ${changes[k]}`); t[k] = changes[k] === 'none' ? null : changes[k]; }
			if (changes.files !== undefined) { t.files = list(changes.files); notes.push(`files: ${t.files.join(', ') || '(none)'}`); }
			if (changes.depends !== undefined) { t.depends_on = list(changes.depends).map(normId); notes.push(`depends on: ${t.depends_on.join(', ') || '(none)'}`); }
			if (changes.summary) t.summary = String(changes.summary);
			if (changes.commits) t.commits = [...new Set([...(t.commits ?? []), ...list(changes.commits)])];
			if (changes.brief !== undefined) { t.brief = String(changes.brief); notes.push('brief updated'); }
			if (t.claimed_by === agent) t.heartbeat_at = now();
			if (notes.length) t.log.push(logLine(agent, notes.join('; ')));
			if (changes.note) t.log.push(logLine(agent, String(changes.note).replace(/\r?\n/g, ' ')));
			if (changes.summary) t.log.push(logLine(agent, `summary: ${String(changes.summary).replace(/\r?\n/g, ' ')}`));
			write(t);
			return t;
		});
	},
	conflicts: () => {
		const tasks = all(), seen = new Set(), out = [];
		for (const t of tasks.filter((x) => x.status === 'in_progress')) for (const c of conflictsFor(t, tasks)) { const k = [t.id, c.task].sort().join('|'); if (!seen.has(k)) { seen.add(k); out.push({ a: t.id, b: c.task, files: `${c.mine} ↔ ${c.theirs}` }); } }
		return out;
	},
};

// ------------------------------------------------------------------ printing
const pad = (s, n) => String(s).padEnd(n).slice(0, n);
const row = (t) => `${pad(t.id, 7)} ${pad(t.priority, 3)} ${pad(t.status, 11)} ${pad(t.assignee, 11)} ${pad(t.claimed_by ? `@${t.claimed_by}` : '', 12)} ${t.title}`;
const nextLine = (t) => t.handoff?.next?.split(/\r?\n/).find((line) => line.trim())?.trim();
function printTask(t, handoffOnly = false) {
	const lines = [
		`${t.id}  ${t.title}`,
		`${t.priority} · ${CONFIG.kinds[t.kind]?.label ?? t.kind} · ${t.status} · for ${t.assignee}${t.claimed_by ? ` · claimed by ${t.claimed_by} (seen ${short(t.heartbeat_at ?? t.claimed_at)})` : ''}${t.reviewer ? ` · reviewed by ${t.reviewer}` : ''}`,
	];
	if (t.epic) lines.push(`epic: ${t.epic}`);
	if (t.depends_on?.length) lines.push(`depends on: ${t.depends_on.join(', ')}`);
	if (t.files?.length) lines.push(`files: ${t.files.join(', ')}`);
	if (t.commits?.length) lines.push(`commits: ${t.commits.join(', ')}`);
	if (t.summary) lines.push(`summary: ${t.summary}`);
	if (t.handoff?.updated_at) lines.push(`handoff updated by ${t.handoff.updated_by} (${short(t.handoff.updated_at)})`);
	for (const [key, label] of Object.entries(HANDOFF_FIELDS)) if (t.handoff?.[key]) lines.push('', `## ${label}`, t.handoff[key]);
	if (t.handoff?.references?.length) lines.push('', '## References', ...t.handoff.references.map((ref) => `- ${ref.label ? `${ref.label} — ` : ''}${ref.target}`));
	if (!handoffOnly) lines.push('', '## Brief', t.brief || '(no brief)', '', 'Log:', ...t.log.map((l) => `  ${l}`));
	return lines.join('\n');
}
function guide(agent) {
	const proto = readFileSync(path.join(HERE, 'PROTOCOL.md'), 'utf8');
	if (!agent) return proto;
	const a = CONFIG.agents[agent];
	const { mine, reviews, queue } = ops.next(agent);
	const waiting = all().filter((t) => (t.assignee === 'user' && ['ready', 'in_progress'].includes(t.status)) || (t.status === 'blocked' && agent !== 'user'));
	return [
		proto, '', `## You: ${a.name} (${a.platform})`, `Role: ${a.role}`, a.best_for.length ? `Best for: ${a.best_for.join('; ')}` : '', a.avoid.length ? `Leave alone: ${a.avoid.join('; ')}` : '', '',
		'## Your queue right now',
		mine.length ? `In progress (yours): ${mine.map((t) => `${t.id} ${t.title}`).join(' | ')}` : 'Nothing in progress.',
		...mine.filter(nextLine).map((t) => `Continue ${t.id}: ${nextLine(t)}`),
		reviews.length ? `Waiting for your review: ${reviews.map((t) => `${t.id} ${t.title}`).join(' | ')}` : '',
		queue.length ? `Ready for you: ${queue.map((t) => `${t.id} [${t.priority}] ${t.title}`).join(' | ')}` : 'Nothing ready for you.',
		waiting.length ? `Waiting for the user: ${waiting.map((t) => `${t.id} [${t.priority}] ${t.title}`).join(' | ')}` : '',
	].filter((l) => l !== '').join('\n');
}

// ------------------------------------------------------------------ the web board
function serve(port) {
	const assets = { '/': ['ui.html', 'text/html'], '/index.html': ['ui.html', 'text/html'], '/ui.css': ['ui.css', 'text/css'], '/ui.mjs': ['ui.mjs', 'text/javascript'] };
	const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
	async function body(req) {
		const chunks = [];
		let length = 0;
		for await (const chunk of req) {
			length += chunk.length;
			if (length <= 1024 * 1024) chunks.push(chunk);
		}
		if (length > 1024 * 1024) fail('task update exceeds 1 MiB');
		let data;
		try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('request body must be valid JSON'); }
		if (!data || typeof data !== 'object' || Array.isArray(data)) fail('request body must be a JSON object');
		return data;
	}
	const server = createServer(async (req, res) => {
		const url = new URL(req.url, 'http://x');
		try {
			if (req.method === 'GET' && Object.hasOwn(assets, url.pathname)) {
				const [file, type] = assets[url.pathname];
				res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
				res.end(readFileSync(path.join(HERE, file))); return;
			}
			if (req.method === 'GET' && url.pathname === '/api/board') return json(res, 200, { agents: CONFIG.agents, kinds: CONFIG.kinds, statuses: STATUSES, tasks: all(), conflicts: ops.conflicts(), leaseHours: CONFIG.lease_hours ?? 6, now: now() });
			const m = /^\/api\/tasks(?:\/(T-\d+))?$/.exec(url.pathname);
			if (req.method === 'POST' && m && (!/^application\/json\b/i.test(req.headers['content-type'] ?? '') || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`))) {
				return json(res, 403, { error: 'task updates require a same-origin JSON request' });
			}
			if (req.method === 'POST' && m && !m[1]) { const b = await body(req); return json(res, 200, ops.create(b, agentOf(b, false) ?? 'user')); }
			if (req.method === 'POST' && m?.[1]) {
				const b = await body(req); const agent = agentOf(b, false) ?? 'user';
				if (b.claim) return json(res, 200, ops.claim(m[1], agent, { force: true }).task);
				return json(res, 200, ops.update(m[1], agent, { ...b, force: agent === 'user' }));
			}
			json(res, 404, { error: 'not found' });
		} catch (e) { json(res, e instanceof BoardError ? 409 : 500, { error: e.message }); }
	});
	server.listen(port, '127.0.0.1', () => console.log(`Task board: http://127.0.0.1:${server.address().port}  (Ctrl+C to stop)`));
}

// ------------------------------------------------------------------ CLI
const HELP = `Task board for the agents on this repo. Start with: node board/board.mjs guide --agent <you>

  guide [--agent A]                     the protocol, your role and your queue
  list [--status s,s] [--agent A] [--all] [--json]
  show <id> [--handoff | --json]        full task, short handoff, or machine-readable context
  next --agent A [--claim]              your highest-priority ready task (deps done); --claim takes it
  claim <id> --agent A [--force]        take a task (in progress)
  note <id> "text" --agent A            add to its log (progress, decisions, questions)
  handoff <id> --agent A [--completed "..."] [--next "..."] [--verification "..."] [--blockers "..."]
      [--ref path-or-url [--label "..."]] [--remove-ref path-or-url] [--handoff-file context.json] [--json]
  heartbeat <id> --agent A              "still on it" (claims expire after ${CONFIG.lease_hours} h of silence)
  review <id> --agent A --summary "..." [--commits h1,h2] [handoff options]    hand it to its reviewer
  done <id> --agent A [--note "..."]    reviewer (or a task without review) closes it
  block <id> --agent A --reason "..."   stuck: say why and what you need
  release <id> --agent A                give it back (ready)
  set <id> --agent A [--status s] [--priority P1] [--assignee A] [--files g,g] [--depends T-1,T-2] [--title t] [--reviewer A|none]
  new --title "..." --agent A [--kind ${Object.keys(CONFIG.kinds).join('|')}] [--assignee A] [--priority P0-P3]
      [--epic T-1] [--depends T-2,T-3] [--files "app/x/**,docs/y.md"] [--brief "..." | --brief-file f.md] [--status ready|backlog] [--review A|none]
  conflicts                             in-progress tasks whose file claims overlap
  snapshot                              write board/BOARD.md (a readable summary for GitHub)
  serve [--port 4190]                   the Kanban web board
  watch --agent A [--interval 30] [--timeout min] [--quiet]   wait until someone else changes the board (--quiet: only hand-offs, blocks, messages for A), print it, exit

Agents: ${AGENTS.join(', ')}. Kinds route to an agent by default (see board/agents.json).`;

function parseArgs(argv) {
	const pos = [], o = {};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) o[k] = true; else { o[k] = v; i++; } } else pos.push(a);
	}
	return { pos, o };
}
function snapshot() {
	const tasks = all();
	const sec = (s) => { const ts = tasks.filter((t) => t.status === s); return ts.length ? [`## ${s} (${ts.length})`, '', '| Id | P | Title | For | Claimed | Updated |', '|---|---|---|---|---|---|', ...ts.map((t) => `| ${t.id} | ${t.priority} | ${t.title.replace(/\|/g, '\\|')} | ${t.assignee} | ${t.claimed_by ?? ''} | ${short(t.updated_at)} |`), ''] : []; };
	const md = ['# Task board snapshot', '', `> Generated by \`node board/board.mjs snapshot\` at ${short(now())}. The live board: \`node board/board.mjs serve\`. Don't edit by hand.`, '', ...['in_progress', 'review', 'blocked', 'ready', 'backlog', 'done'].flatMap(sec)].join('\n');
	writeFileSync(path.join(HERE, 'BOARD.md'), `${md}\n`);
	return path.join(HERE, 'BOARD.md');
}

/**
 * Wait until someone other than `me` changes the board, then print what changed and exit.
 * Changes = new log lines (claims, notes, status moves, summaries) and new tasks; heartbeats don't log, so they don't wake it.
 * Made for running in the background: `node board/board.mjs watch --agent claude` exits as soon as there is news.
 */
function watch(me, intervalSec = 30, timeoutMin = 0, quiet = false) {
	const authorOf = (line) => (/^\S+ \S+ · ([^·]+) · /.exec(line) ?? [])[1]?.trim();
	// --quiet: only hand-offs, blocks and messages for `me` (not progress notes or claim updates)
	const matters = (line, task) => !quiet || /→ (review|blocked|done)|blocked:|summary:|\?/i.test(line)
		|| (line.includes(' · handoff updated') && (!me || [task.assignee, task.claimed_by, task.reviewer].includes(me)))
		|| (me && new RegExp(`\\b${me}\\b`, 'i').test(line.replace(/^\S+ \S+ · [^·]+ · /, '')));
	const snap = () => new Map(all().map((t) => [t.id, t.log.length]));
	let base = snap();
	const until = timeoutMin > 0 ? Date.now() + timeoutMin * 60000 : Infinity;
	console.log(`watching the board for changes by anyone but ${me ?? 'nobody'} (every ${intervalSec} s${timeoutMin > 0 ? `, up to ${timeoutMin} min` : ''})…`);
	const tick = () => {
		const events = [];
		for (const t of all()) {
			const seen = base.get(t.id);
			const fresh = t.log.slice(seen ?? 0).filter((l) => (!me || authorOf(l) !== me) && matters(l, t));
			if (seen === undefined && t.created_by !== me) events.push(`NEW ${t.id} [${t.status}, ${t.priority}, for ${t.assignee}] ${t.title}`);
			else for (const l of fresh) events.push(`${t.id} [${t.status}] ${t.title.slice(0, 70)}\n    ${l}`);
		}
		if (events.length) { console.log(events.join('\n')); process.exit(0); }
		if (Date.now() > until) { console.log('no changes'); process.exit(0); }
		base = snap(); // absorb our own changes
	};
	setInterval(() => { try { tick(); } catch (e) { console.error(`board watch: ${e.message ?? e}`); } }, Math.max(5, intervalSec) * 1000);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	const { pos, o } = parseArgs(process.argv.slice(2));
	const [cmd, ...rest] = pos;
	const out = (v) => console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
	try {
		switch (cmd) {
			case undefined: case 'help': case '--help': out(HELP); break;
			case 'guide': out(guide(agentOf(o, false))); break;
			case 'list': { const ts = ops.list({ ...o, agent: o.agent ? agentOf(o) : undefined }); out(o.json ? ts.map(({ brief, log, ...m }) => m) : ts.length ? ts.map(row).join('\n') : '(no tasks)'); break; }
			case 'show': { const t = ops.show(rest[0]); out(o.json ? t : printTask(t, !!o.handoff)); break; }
			case 'next': {
				const agent = agentOf(o); const r = ops.next(agent, { claim: !!o.claim });
				if (o.json) { out(r); break; }
				const lines = [];
				if (r.mine.length) lines.push(`You already have: ${r.mine.map((t) => `${t.id} ${t.title} (${t.status})`).join(' | ')}`);
				for (const t of r.mine.filter(nextLine)) lines.push(`Continue ${t.id}: ${nextLine(t)}`);
				if (r.reviews.length) lines.push(`Waiting for your review: ${r.reviews.map((t) => `${t.id} ${t.title}`).join(' | ')}`);
				if (r.picked) { lines.push(`Claimed ${r.picked.id}. Work on it now:`, '', printTask(r.picked)); const c = conflictsFor(r.picked); if (c.length) lines.push('', `Careful, file overlap with: ${c.map((x) => `${x.task} (${x.agent}: ${x.theirs})`).join(', ')}`); }
				else if (r.queue.length) lines.push(`Next for you: ${r.queue[0].id} [${r.queue[0].priority}] ${r.queue[0].title}`, ...(nextLine(r.queue[0]) ? [`Start with: ${nextLine(r.queue[0])}`] : []), `(run "next --agent ${agent} --claim" or "claim ${r.queue[0].id} --agent ${agent}")`, ...(r.queue.length > 1 ? [`Then: ${r.queue.slice(1, 6).map((t) => t.id).join(', ')}`] : []));
				else lines.push('Nothing ready for you. Ask the lead (claude) or the user for work, or check "list".');
				out(lines.join('\n')); break;
			}
			case 'claim': { const r = ops.claim(rest[0], agentOf(o), { force: !!o.force }); out(o.json ? r : `${r.task.id} is yours (in progress).${r.conflicts.length ? `\nCareful, file overlap with: ${r.conflicts.map((x) => `${x.task} (${x.agent}: ${x.theirs})`).join(', ')}` : ''}`); break; }
			case 'note': { const t = ops.update(rest[0], agentOf(o), { note: rest.slice(1).join(' ') || o.text }); out(`noted on ${t.id}`); break; }
			case 'handoff': { const changes = handoffArgs(o); const t = Object.keys(changes).length ? ops.update(rest[0], agentOf(o), changes) : ops.show(rest[0]); out(o.json ? t : printTask(t, true)); break; }
			case 'heartbeat': { const t = ops.update(rest[0], agentOf(o), {}); out(`${t.id}: still yours (${short(t.heartbeat_at)})`); break; }
			case 'review': { const a = agentOf(o); if (!o.summary) fail('say what you did: --summary "..."'); const t = ops.update(rest[0], a, { ...handoffArgs(o), status: 'review', summary: o.summary, commits: o.commits }); out(`${t.id} → review${t.reviewer ? ` (for ${t.reviewer})` : ''}`); break; }
			case 'done': { const t = ops.update(rest[0], agentOf(o), { status: 'done', note: o.note, force: !!o.force }); out(`${t.id} → done`); break; }
			case 'block': { if (!o.reason) fail('say why: --reason "..."'); const t = ops.update(rest[0], agentOf(o), { status: 'blocked', handoff: { blockers: o.reason }, note: `blocked: ${o.reason}` }); out(`${t.id} → blocked`); break; }
			case 'release': { const t = ops.update(rest[0], agentOf(o), { status: 'ready', note: o.note ?? 'released' }); out(`${t.id} → ready (released)`); break; }
			case 'set': { const t = ops.update(rest[0], agentOf(o), o); out(o.json ? t : printTask(t)); break; }
			case 'new': { const t = ops.create({ ...o, ...handoffArgs(o) }, agentOf(o)); out(o.json ? t : `created ${t.id} for ${t.assignee}: ${t.title}`); break; }
			case 'conflicts': { const c = ops.conflicts(); out(o.json ? c : c.length ? c.map((x) => `${x.a} ↔ ${x.b}: ${x.files}`).join('\n') : 'no overlapping file claims'); break; }
			case 'snapshot': out(`wrote ${snapshot()}`); break;
			case 'serve': serve(Number(o.port ?? 4190)); break;
			case 'watch': watch(o.agent ? agentOf(o) : null, Number(o.interval ?? 30), Number(o.timeout ?? 0), !!o.quiet); break;
			default: fail(`unknown command "${cmd}"\n\n${HELP}`);
		}
	} catch (e) {
		console.error(e instanceof BoardError ? `board: ${e.message}` : e);
		process.exit(e instanceof BoardError ? e.code : 1);
	}
}
