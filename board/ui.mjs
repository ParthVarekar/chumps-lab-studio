const statuses = {
	backlog: 'Backlog', ready: 'Ready', in_progress: 'In progress', review: 'In review', blocked: 'Blocked', done: 'Done',
};
const fields = {
	next: ['Next steps', 'What should the next agent do first?'],
	completed: ['Completed', 'What changed and where is it saved?'],
	verification: ['Verification', 'Checks run, results, and anything still to verify'],
	blockers: ['Blockers', 'What is waiting on a decision or dependency?'],
};
const priorities = ['P0', 'P1', 'P2', 'P3'];
const $ = (selector) => document.querySelector(selector);
const drawer = $('#drawer');
const createDialog = $('#create-dialog');
const notification = $('#toast');
let state = { tasks: [], agents: {}, kinds: {}, conflicts: [], leaseHours: 6 };
let byId = new Map();
let signature;
let agent = '';
let activeId = '';
let activeTab = 'handoff';
let editing = false;
let dragging = false;
let requestInFlight = false;
let requestSequence = 0;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const options = (values, current) => values.map(([key, name]) => `<option value="${escapeHtml(key)}"${key === current ? ' selected' : ''}>${escapeHtml(name)}</option>`).join('');
const pairs = (values) => values.map((key) => [key, key]);
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const dateLabel = (date) => date ? new Date(date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
const agentName = (id) => state.agents[id]?.name ?? (id === 'any' ? 'Any agent' : id);

function avatar(id) {
	const color = state.agents[id]?.color;
	const style = /^#[\da-f]{6}$/i.test(color) ? ` style="--agent:${color}"` : '';
	return `<span class="avatar" aria-hidden="true"${style}>${escapeHtml(id === 'user' ? 'U' : agentName(id)?.[0] ?? '?')}</span>`;
}

function webLink(target) {
	try {
		const url = new URL(target);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch { return null; }
}

function toast(message) {
	(drawer.open ? drawer : createDialog.open ? createDialog : document.body).append(notification);
	notification.textContent = message;
	notification.hidden = false;
	clearTimeout(toast.timer);
	toast.timer = setTimeout(() => { notification.hidden = true; }, 3500);
}

async function api(url, data) {
	const response = await fetch(url, data === undefined ? {} : {
		method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.error ?? `Board returned ${response.status}`);
	return result;
}

async function copy(text, message) {
	try { await navigator.clipboard.writeText(text); }
	catch {
		const box = document.createElement('textarea');
		box.value = text;
		box.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
		(drawer.open ? drawer : document.body).append(box);
		box.select();
		const copied = document.execCommand('copy');
		box.remove();
		if (!copied) { toast('Clipboard unavailable'); return; }
	}
	toast(message);
}

/** Keep task Markdown readable without letting task files supply markup or script URLs. */
function inline(text) {
	const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
	let cursor = 0;
	let result = '';
	for (const match of text.matchAll(pattern)) {
		result += escapeHtml(text.slice(cursor, match.index));
		const [, code, title, link, bold, italic] = match;
		if (code) result += `<code>${escapeHtml(code)}</code>`;
		else if (bold) result += `<strong>${escapeHtml(bold)}</strong>`;
		else if (italic) result += `<em>${escapeHtml(italic)}</em>`;
		else {
			const href = webLink(link);
			result += href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a>` : `${escapeHtml(title)} <code>${escapeHtml(link)}</code>`;
		}
		cursor = match.index + match[0].length;
	}
	return result + escapeHtml(text.slice(cursor));
}

function markdown(source) {
	const result = [];
	let listType = '';
	let table = false;
	let fence = null;
	const closeList = () => { if (listType) result.push(`</${listType}>`); listType = ''; };
	const closeTable = () => { if (table) result.push('</tbody></table>'); table = false; };
	for (const line of source.split(/\r?\n/)) {
		if (line.startsWith('```')) {
			closeList(); closeTable();
			if (fence) { result.push(`<pre><code>${escapeHtml(fence.join('\n'))}</code></pre>`); fence = null; }
			else fence = [];
			continue;
		}
		if (fence) { fence.push(line); continue; }
		const item = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
		if (item) {
			closeTable();
			const type = item[2].endsWith('.') ? 'ol' : 'ul';
			if (type !== listType) { closeList(); result.push(`<${type}>`); listType = type; }
			result.push(`<li>${inline(item[3])}</li>`);
			continue;
		}
		closeList();
		if (/^\|.*\|\s*$/.test(line)) {
			if (/^\|[\s:|-]+\|\s*$/.test(line)) continue;
			const cell = table ? 'td' : 'th';
			if (!table) { result.push('<table><tbody>'); table = true; }
			result.push(`<tr>${line.trim().slice(1, -1).split('|').map((value) => `<${cell}>${inline(value.trim())}</${cell}>`).join('')}</tr>`);
			continue;
		}
		closeTable();
		const heading = /^(#{1,6})\s+(.*)$/.exec(line);
		if (heading) {
			const level = Math.min(5, heading[1].length + 2);
			result.push(`<h${level}>${inline(heading[2])}</h${level}>`);
		} else if (line.trim()) result.push(`<p>${inline(line)}</p>`);
	}
	if (fence) result.push(`<pre><code>${escapeHtml(fence.join('\n'))}</code></pre>`);
	closeList(); closeTable();
	return result.join('');
}

function filteredTasks() {
	const query = $('#search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const priority = $('#priority').value;
	return state.tasks.filter((task) => {
		const mine = !agent || task.assignee === agent || task.claimed_by === agent || (task.status === 'review' && task.reviewer === agent);
		if (!mine || (priority && task.priority !== priority)) return false;
		const content = [task.id, task.title, task.brief, task.summary, JSON.stringify(task.handoff ?? {})].join(' ').toLowerCase();
		return query.every((word) => content.includes(word));
	});
}

const waiting = (task) => (task.depends_on ?? []).filter((id) => byId.get(id)?.status !== 'done');

function card(task, conflicts) {
	const owner = task.claimed_by || task.assignee;
	const context = task.handoff ?? {};
	const outstanding = waiting(task);
	const isDone = task.status === 'done';
	const nextLine = (isDone ? context.completed || task.summary : context.next || (task.status === 'blocked' ? context.blockers : ''))?.trim();
	const priority = priorities.includes(task.priority) ? task.priority : '';
	const claimed = task.claimed_by && task.status === 'in_progress';
	const stale = claimed && Date.now() - Date.parse(task.heartbeat_at ?? task.claimed_at) > state.leaseHours * 3600000;
	return `<button class="card" data-id="${escapeHtml(task.id)}" draggable="true" type="button">
		<span class="card-top"><span>${escapeHtml(task.id)}</span><span class="priority ${priority}">${escapeHtml(task.priority)}</span><span class="spacer"></span>
		${claimed ? `<span class="signal${stale ? ' stale' : ''}" title="Last seen ${escapeHtml(dateLabel(task.heartbeat_at ?? task.claimed_at))}">${stale ? 'Stale' : 'Claimed'}</span>` : ''}
		${conflicts.has(task.id) ? '<span class="conflict" title="Overlapping file claim">Conflict</span>' : ''}</span>
		<span class="card-title">${escapeHtml(task.title)}</span>
		${nextLine ? `<span class="card-next"><b>${isDone ? 'Done' : context.next ? 'Next' : 'Blocked'}</b> ${escapeHtml(nextLine.replace(/^[-*]\s+/, ''))}</span>` : ''}
		<span class="card-foot">${avatar(owner)}<span>${escapeHtml(agentName(owner))}</span><span class="spacer"></span>
		${outstanding.length ? `<span class="chip waiting" title="Waiting on ${escapeHtml(outstanding.join(', '))}">${outstanding.length} ${outstanding.length === 1 ? 'dependency' : 'dependencies'}</span>` : ''}
		${context.references?.length ? `<span class="chip">${plural(context.references.length, 'ref')}</span>` : ''}</span>
	</button>`;
}

function renderBoard() {
	if (dragging) return;
	const shown = filteredTasks();
	const showDone = $('#show-done').checked;
	const lanes = $('#lanes');
	const top = new Map([...lanes.querySelectorAll('.lane')].map((lane) => [lane.dataset.status, lane.querySelector('.cards').scrollTop]));
	const focused = document.activeElement?.closest('.card')?.dataset.id;
	const conflicts = new Set(state.conflicts.flatMap((item) => [item.a, item.b]));
	$('#agents').innerHTML = [['', 'All agents'], ...Object.keys(state.agents).map((id) => [id, id === 'user' ? 'User' : agentName(id)])].map(([id, name]) =>
		`<button class="agent" data-agent="${escapeHtml(id)}" aria-pressed="${agent === id}">${id ? avatar(id) : ''}${escapeHtml(name)}</button>`).join('');
	$('#metrics').innerHTML = ['ready', 'in_progress', 'review', 'done'].map((status) => {
		const group = shown.filter((task) => task.status === status);
		const amounts = priorities.map((priority) => group.filter((task) => task.priority === priority).length);
		const max = Math.max(1, ...amounts);
		const detail = priorities.map((priority, index) => `${priority} ${amounts[index]}`).join(', ');
		return `<button class="metric" data-status="${status}" aria-label="${statuses[status]} ${group.length}. ${detail}" title="${detail}">
			<span class="metric-label">${statuses[status]}</span><span class="metric-value">${group.length}</span>
			<span class="bars" aria-hidden="true">${amounts.map((amount, index) => `<i class="bar" style="--height:${amount ? 20 + 80 * amount / max : 0}%;--opacity:${amount ? 1 - index * .14 : .19}"></i>`).join('')}</span></button>`;
	}).join('');
	lanes.innerHTML = Object.entries(statuses).filter(([status]) => showDone || status !== 'done').map(([status, title]) => {
		const tasks = shown.filter((task) => task.status === status).sort((a, b) => a.priority.localeCompare(b.priority) || b.updated_at.localeCompare(a.updated_at));
		return `<section class="lane" id="lane-${status}" aria-labelledby="title-${status}" data-status="${status}">
			<header><h2 id="title-${status}" tabindex="-1">${title}</h2><span class="count">${tasks.length}</span></header>
			<div class="cards">${tasks.map((task) => card(task, conflicts)).join('') || '<p class="empty">No matching tasks</p>'}</div></section>`;
	}).join('');
	for (const lane of lanes.querySelectorAll('.lane')) lane.querySelector('.cards').scrollTop = top.get(lane.dataset.status) ?? 0;
	if (focused) lanes.querySelector(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
	$('#counts').textContent = `${shown.filter((task) => task.status !== 'done').length} open · ${shown.filter((task) => showDone || task.status !== 'done').length} shown`;
	const warning = $('#conflicts');
	warning.hidden = !state.conflicts.length;
	warning.textContent = state.conflicts.length ? `Overlapping file claims · ${state.conflicts.map((item) => `${item.a} and ${item.b} (${item.files})`).join(' · ')}` : '';
}

function taskLink(id) {
	const task = byId.get(id);
	return task ? `<a href="#${escapeHtml(id)}" data-open="${escapeHtml(id)}">${escapeHtml(id)}</a> ${escapeHtml(task.title)}` : escapeHtml(id);
}

function details(task) {
	const dependents = state.tasks.filter((other) => other.depends_on?.includes(task.id));
	const children = state.tasks.filter((other) => other.epic === task.id);
	const row = (label, value) => value ? `<dt>${label}</dt><dd>${value}</dd>` : '';
	const codes = (values) => values?.map((value) => `<code>${escapeHtml(value)}</code>`).join(' ');
	return `<details class="details"><summary>Task details</summary><dl class="kv">
		${row('Claimed by', task.claimed_by ? `${escapeHtml(agentName(task.claimed_by))} · ${dateLabel(task.heartbeat_at ?? task.claimed_at)}` : 'Unclaimed')}
		${row('Epic', task.epic && taskLink(task.epic))}
		${row('Depends on', task.depends_on?.map((id) => `${taskLink(id)} <small>(${escapeHtml(statuses[byId.get(id)?.status] ?? 'Missing')})</small>`).join('<br>'))}
		${row('Unblocks', dependents.map((other) => taskLink(other.id)).join('<br>'))}
		${row('Files', codes(task.files))}${row('Commits', codes(task.commits))}
		${row('Subtasks', children.map((child) => taskLink(child.id)).join('<br>'))}
	</dl></details>`;
}

function referencesView(references) {
	if (!references.length) return '';
	return `<section class="info"><h3>References</h3><ul class="refs">${references.map((ref, index) => {
		const url = webLink(ref.target);
		const related = /^T-\d+$/.test(ref.target) && byId.has(ref.target);
		const title = escapeHtml(ref.label || ref.target);
		const label = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${title}</a>` : related ? `<a href="#${ref.target}" data-open="${ref.target}">${title}</a>` : title;
		return `<li><span>${label}${ref.label ? `<small>${escapeHtml(ref.target)}</small>` : ''}</span><span class="spacer"></span>
		<button type="button" data-copy-ref="${index}" aria-label="Copy ${escapeHtml(ref.label || ref.target)}">Copy</button></li>`;
	}).join('')}</ul></section>`;
}

function handoffView(task) {
	const context = task.handoff ?? {};
	const results = Object.entries(fields).flatMap(([key, [label]]) => context[key] ? [`<section class="info ${key}"><h3>${label}</h3><div class="md">${markdown(context[key])}</div></section>`] : []);
	if (!results.length && !context.references?.length && !task.summary) results.push('<p class="info hint">No handoff yet. Add completed work and the next step for whoever picks this up.</p>');
	return `<div class="handoff"><div class="handoff-bar"><span>${context.updated_at ? `Updated by ${escapeHtml(agentName(context.updated_by))} · ${escapeHtml(dateLabel(context.updated_at))}` : ''}</span><button type="button" id="edit-handoff">${context.updated_at ? 'Edit handoff' : 'Add handoff'}</button></div>
		${results.join('')}${task.summary ? `<section class="info"><h3>Review summary</h3><p class="text">${escapeHtml(task.summary)}</p></section>` : ''}${referencesView(context.references ?? [])}</div>${details(task)}`;
}

function referenceInputs(ref = {}) {
	return `<div class="reference-row"><label>Label<input name="ref-label" value="${escapeHtml(ref.label)}" placeholder="Test report"></label>
		<label>Path, link, or task ID<input name="ref-target" value="${escapeHtml(ref.target)}" placeholder="docs/report.md"></label><button type="button" data-remove-ref aria-label="Remove reference">×</button></div>`;
}

function handoffEditor(task) {
	const context = task.handoff ?? {};
	return `<form id="handoff-form" class="handoff-form">
		${Object.entries(fields).map(([key, [label, placeholder]]) => `<label>${label}<textarea name="${key}" placeholder="${placeholder}" rows="2">${escapeHtml(context[key])}</textarea></label>`).join('')}
		<section class="info"><div class="section-heading"><h3>References</h3><button type="button" id="add-reference">+ Add reference</button></div>
			<div id="reference-rows">${(context.references ?? []).map(referenceInputs).join('')}</div></section>
		<p id="handoff-error" class="error" role="alert" hidden></p>
		<div class="form-actions"><button type="button" id="cancel-handoff">Cancel</button><button class="primary">Save handoff</button></div>
	</form>`;
}

function agentBrief(task) {
	const context = task.handoff ?? {};
	return [
		`${task.id} · ${task.title} [${statuses[task.status]}]`,
		`Full card: node board/board.mjs show ${task.id}\nStructured card: node board/board.mjs show ${task.id} --json`,
		...Object.entries(fields).filter(([key]) => context[key]).map(([key, [label]]) => `## ${label}\n${context[key]}`),
		context.references?.length ? `## References\n${context.references.map((ref) => `- ${ref.label ? `${ref.label} — ` : ''}${ref.target}`).join('\n')}` : '',
		task.summary ? `## Review summary\n${task.summary}` : '',
		task.files?.length ? `## File claims\n${task.files.join('\n')}` : '',
		task.depends_on?.length ? `## Dependencies\n${task.depends_on.join(', ')}` : '',
		task.commits?.length ? `## Commits\n${task.commits.join(', ')}` : '',
		task.brief ? `## Brief\n${task.brief}` : '',
	].filter(Boolean).join('\n\n');
}

function renderDrawer(task, keepScroll = false) {
	const scroll = keepScroll ? (drawer.querySelector('.drawer-body')?.scrollTop ?? 0) : 0;
	const label = state.kinds[task.kind]?.label ?? task.kind;
	const agentOptions = Object.keys(state.agents).map((id) => [id, agentName(id)]);
	let content = editing ? handoffEditor(task) : handoffView(task);
	if (activeTab === 'brief') content = `<div class="md">${task.brief ? markdown(task.brief) : '<p class="hint">No brief added.</p>'}</div>${details(task)}`;
	if (activeTab === 'activity') content = `<ul class="activity">${[...task.log].reverse().map((event) => `<li>${escapeHtml(event)}</li>`).join('')}</ul>
		<form class="note-form"><input name="note" aria-label="Activity note" placeholder="Add an activity note" required><button>Add note</button></form>`;
	const select = (label, key, values, value) => `<label>${label}<select data-field="${key}"${editing ? ' disabled' : ''}>${options(values, value)}</select></label>`;
	drawer.innerHTML = `<div class="drawer-head"><div class="drawer-top"><code>${escapeHtml(task.id)}</code><span>${escapeHtml(label)}</span><span class="spacer"></span>
		<button type="button" class="close" id="close-drawer" aria-label="Close task">×</button></div><h2 id="task-title">${escapeHtml(task.title)}</h2>
		<div class="fields">${select('Status', 'status', Object.entries(statuses), task.status)}${select('Assignee', 'assignee', [...agentOptions, ['any', 'Any agent']], task.assignee)}
		${select('Priority', 'priority', pairs(priorities), task.priority)}${select('Reviewer', 'reviewer', [['none', 'None'], ...agentOptions], task.reviewer ?? 'none')}</div></div>
		<nav class="tabs" aria-label="Task card sections">${[['handoff', 'Handoff'], ['brief', 'Brief'], ['activity', 'Activity']].map(([key, name]) => `<button type="button" data-tab="${key}" aria-pressed="${key === activeTab}"${editing ? ' disabled' : ''}>${name}</button>`).join('')}
		<button type="button" id="copy-brief">Copy agent brief</button></nav><div class="drawer-body">${content}</div>`;
	drawer.querySelector('.drawer-body').scrollTop = scroll;
	const form = $('#handoff-form');
	if (form) form.dataset.revision = task.handoff?.updated_at ?? '';
}

function openTask(id) {
	const task = byId.get(id);
	if (!task) return;
	if (id !== activeId) { activeTab = 'handoff'; editing = false; }
	activeId = id;
	if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
	renderDrawer(task);
	if (!drawer.open) drawer.showModal();
}

async function load(force = false) {
	if (requestInFlight && !force) return;
	const sequence = ++requestSequence;
	requestInFlight = true;
	try {
		const next = await api('/api/board');
		if (sequence !== requestSequence) return;
		$('#connection').textContent = 'Live board';
		$('#connection').dataset.online = 'true';
		const check = JSON.stringify([next.tasks.map((task) => [task.id, task.updated_at]), next.conflicts]);
		if (!force && check === signature) return;
		const previous = byId.get(activeId);
		state = next;
		byId = new Map(state.tasks.map((task) => [task.id, task]));
		signature = check;
		renderBoard();
		if (!activeId) openTask(location.hash.slice(1));
		else if (!byId.has(activeId)) drawer.close();
		else if (!editing && !drawer.querySelector('input:focus, textarea:focus, select:focus') && (force || previous?.updated_at !== byId.get(activeId).updated_at)) renderDrawer(byId.get(activeId), true);
	} catch {
		if (sequence !== requestSequence) return;
		$('#connection').textContent = 'Board offline';
		$('#connection').dataset.online = 'false';
	} finally { if (sequence === requestSequence) requestInFlight = false; }
}

async function update(id, changes) {
	await api(`/api/tasks/${id}`, { agent: 'user', ...changes });
	await load(true);
}

function createTask() {
	createDialog.innerHTML = `<form class="create-form"><h2 id="create-title" class="wide">New task</h2>
		<label class="wide">Title<input name="title" required autofocus></label>
		<label>Kind<select name="kind">${options(Object.entries(state.kinds).map(([key, value]) => [key, `${value.label} · ${agentName(value.agent)}`]), 'build')}</select></label>
		<label>Assignee<select name="assignee">${options([['', 'From kind'], ...Object.keys(state.agents).map((id) => [id, agentName(id)]), ['any', 'Any agent']], '')}</select></label>
		<label>Priority<select name="priority">${options(pairs(priorities), 'P2')}</select></label>
		<label>Status<select name="status">${options([['ready', 'Ready'], ['backlog', 'Backlog']], 'ready')}</select></label>
		<label>Epic ID<input name="epic" placeholder="T-0001"></label><label>Dependency IDs<input name="depends" placeholder="T-0002, T-0003"></label>
		<label class="wide">File claims<input name="files" placeholder="app/server/**, docs/README.md"></label>
		<label class="wide">Brief<textarea name="brief" rows="4" placeholder="Goal, scope, and what done looks like"></textarea></label>
		<label class="wide">First next step<textarea name="next" rows="2" placeholder="Where should the agent start?"></textarea></label>
		<p class="error wide" role="alert" hidden></p><div class="form-actions wide"><button type="button" id="cancel-create">Cancel</button><button class="primary">Create task</button></div></form>`;
	createDialog.showModal();
	$('#cancel-create').onclick = () => createDialog.close();
	createDialog.querySelector('form').onsubmit = async (event) => {
		event.preventDefault();
		const form = event.currentTarget;
		const data = Object.fromEntries([...new FormData(form)].filter(([, value]) => value.trim()));
		const { next, ...task } = data;
		form.querySelector('.primary').disabled = true;
		try {
			const saved = await api('/api/tasks', { ...task, agent: 'user', ...(next && { handoff: { next } }) });
			createDialog.close();
			await load(true);
			openTask(saved.id);
		} catch (error) {
			const message = form.querySelector('.error');
			message.hidden = false;
			message.textContent = error.message;
		} finally { form.querySelector('.primary').disabled = false; }
	};
}

drawer.addEventListener('click', (event) => {
	const target = event.target.closest('button, [data-open]');
	if (!target) return;
	const task = byId.get(activeId);
	if (target.dataset.open) { event.preventDefault(); openTask(target.dataset.open); }
	else if (target.id === 'close-drawer') drawer.close();
	else if (target.dataset.tab) { activeTab = target.dataset.tab; renderDrawer(task); drawer.querySelector(`[data-tab="${activeTab}"]`).focus(); }
	else if (target.id === 'copy-brief') copy(agentBrief(task), 'Agent brief copied');
	else if (target.dataset.copyRef !== undefined) copy(task.handoff.references[Number(target.dataset.copyRef)].target, 'Reference copied');
	else if (target.id === 'edit-handoff') { editing = true; renderDrawer(task); drawer.querySelector('textarea').focus(); }
	else if (target.id === 'cancel-handoff') { editing = false; renderDrawer(task); $('#edit-handoff').focus(); }
	else if (target.id === 'add-reference') { $('#reference-rows').insertAdjacentHTML('beforeend', referenceInputs()); $('#reference-rows').lastElementChild.querySelector('input').focus(); }
	else if (target.hasAttribute('data-remove-ref')) { target.closest('.reference-row').remove(); $('#add-reference').focus(); }
});
drawer.addEventListener('change', async (event) => {
	const field = event.target.dataset.field;
	if (!field) return;
	const id = activeId;
	event.target.blur();
	try { await update(id, { [field]: event.target.value }); }
	catch (error) { toast(error.message); if (activeId === id) renderDrawer(byId.get(id)); }
});
drawer.addEventListener('submit', async (event) => {
	event.preventDefault();
	const form = event.target;
	const id = activeId;
	const data = new FormData(form);
	if (form.classList.contains('note-form')) {
		const note = data.get('note').trim();
		if (!note) return;
		try { await update(id, { note }); if (activeId === id) renderDrawer(byId.get(id), true); }
		catch (error) { toast(error.message); }
		return;
	}
	if (form.id !== 'handoff-form') return;
	const handoff = Object.fromEntries(Object.keys(fields).map((key) => [key, data.get(key)]));
	const labels = data.getAll('ref-label');
	handoff.references = data.getAll('ref-target').map((target, index) => ({ label: labels[index], target })).filter((ref) => ref.target.trim() || ref.label.trim());
	form.querySelector('.primary').disabled = true;
	try {
		await update(id, { handoff, expectedHandoff: form.dataset.revision || null });
		if (activeId === id) { editing = false; renderDrawer(byId.get(id)); $('#edit-handoff').focus(); }
		toast('Handoff saved');
	} catch (error) {
		const message = form.querySelector('#handoff-error');
		message.hidden = false;
		message.textContent = error.message;
	} finally { form.querySelector('.primary').disabled = false; }
});
drawer.addEventListener('close', () => {
	if (drawer.open) return;
	const id = activeId;
	activeId = '';
	editing = false;
	history.replaceState(null, '', location.pathname + location.search);
	if (document.activeElement === document.body || drawer.contains(document.activeElement)) $(`[data-id="${id}"]`)?.focus({ preventScroll: true });
});

$('#lanes').addEventListener('click', (event) => { const task = event.target.closest('.card'); if (task) openTask(task.dataset.id); });
$('#lanes').addEventListener('dragstart', (event) => {
	const task = event.target.closest('.card');
	if (task) { dragging = true; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.dataset.id); }
});
$('#lanes').addEventListener('dragover', (event) => {
	const lane = dragging && event.target.closest('.lane');
	if (!lane) return;
	event.preventDefault();
	document.querySelector('.lane.drop')?.classList.remove('drop');
	lane.classList.add('drop');
});
$('#lanes').addEventListener('drop', async (event) => {
	const lane = dragging && event.target.closest('.lane');
	if (!lane) return;
	event.preventDefault();
	const task = byId.get(event.dataTransfer.getData('text/plain'));
	if (task && task.status !== lane.dataset.status) {
		try { await update(task.id, { status: lane.dataset.status }); }
		catch (error) { toast(error.message); }
	}
});
$('#lanes').addEventListener('dragend', () => { dragging = false; renderBoard(); });
$('#metrics').addEventListener('click', (event) => {
	const metric = event.target.closest('.metric');
	if (!metric) return;
	const status = metric.dataset.status;
	if (status === 'done' && !$('#show-done').checked) { $('#show-done').checked = true; renderBoard(); }
	const lane = $(`#lane-${status}`);
	lane.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
	lane.querySelector('h2').focus({ preventScroll: true });
});
$('#agents').addEventListener('click', (event) => {
	const filter = event.target.closest('button');
	if (!filter) return;
	agent = filter.dataset.agent === agent ? '' : filter.dataset.agent;
	renderBoard();
	$(`[data-agent="${agent}"]`)?.focus({ preventScroll: true });
});
for (const selector of ['#search', '#priority', '#show-done']) $(selector).addEventListener('input', renderBoard);
$('#new-task').onclick = createTask;
window.addEventListener('hashchange', () => { if (location.hash) openTask(location.hash.slice(1)); else if (drawer.open) drawer.close(); });
document.addEventListener('keydown', (event) => {
	if (event.key === '/' && !drawer.open && !createDialog.open && !event.target.matches('input, textarea, select')) { event.preventDefault(); $('#search').focus(); }
});
load(true);
setInterval(load, 3000);
