// Photographs and records the real app for the film. Each shot is a real action on the demo projects.
//   node node_modules/tsx/dist/cli.mjs promo/scripts/capture.mts zoom [assistant element inspect text rapid color sound combo cli …]
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import type { Page } from 'puppeteer-core';
import { api, box, click, close, open, ops, PROJECTS, px, record, saveRegions, seek, sleep, still, UI, VIEW, workspace, type Box } from './lib.mts';

const DEMO = `${PROJECTS}/rocket-countdown`, LEAK = `${PROJECTS}/launch-site`, CUT = `${PROJECTS}/launch-video`;
const park = (page: Page) => page.mouse.move(262, 44); // empty stretch of the header
/** The picture inside the Program monitor (16:9, letterboxed in its panel). */
const picture = (page: Page, min = 300) => page.evaluate((least) => {
	const v = (Array.from(document.querySelectorAll('.program-view, .pm-stage, .monitor-stage, .__remotion-player, [class*="player"]')) as HTMLElement[]).map((e) => e.getBoundingClientRect()).filter((r) => r.width > least && Math.abs(r.width / r.height - 16 / 9) < 0.02).sort((a, b) => a.width - b.width)[0];
	return v ? { x: v.left / innerWidth, y: v.top / innerHeight, w: v.width / innerWidth, h: v.height / innerHeight } : null;
}, min);
const panelOf = (page: Page, sel: string): Promise<Box | null> => page.evaluate((s) => {
	const el = (document.querySelector(s) as HTMLElement | null)?.closest('.dv-groupview, .dv-view') as HTMLElement | null;
	if (!el) return null;
	const r = el.getBoundingClientRect();
	return { x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight };
}, sel);
const boxes = (page: Page, sel: string): Promise<Box[]> => page.evaluate((s) => (Array.from(document.querySelectorAll(s)) as HTMLElement[]).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight }; }), sel);
const timeline = async (page: Page) => box(page, '[data-panel="timeline"]');
const union = (...b: (Box | null | undefined)[]): Box => { const l = b.filter(Boolean) as Box[], x = Math.min(...l.map((q) => q.x)), y = Math.min(...l.map((q) => q.y)); return { x, y, w: Math.max(...l.map((q) => q.x + q.w)) - x, h: Math.max(...l.map((q) => q.y + q.h)) - y }; };
/** Back to the plain recording, so every shot starts from the same edit. */
async function reset(dir: string) {
	const { project } = await api('/api/v2/open', { dir, reload: true });
	const seq = project.sequences.find((s: any) => s.id === project.activeSequence), ids = [...seq.videoTracks, ...seq.audioTracks].flatMap((t: any) => t.clips.map((c: any) => c.id));
	if (ids.length) await ops(dir, [{ op: 'delete', ids }], 'Start over');
	await ops(dir, [{ op: 'place', itemId: 'i1', at: 0, video: 'V1', audio: 'A1' }], 'Place the recording');
	return seq.id as string;
}
/** A small colourful cut with music: five clips on V1 with room to trim, their sound on A1, music on A2. */
async function cutProject() {
	const { copyFileSync, mkdirSync } = await import('node:fs'), D = 'D:/ChumpsLabStudio/promo/demo', names = ['intro', 'step-one', 'launch', 'step-two', 'liftoff'];
	if (!existsSync(`${CUT}/studio.json`)) {
		spawnSync('node', ['app/cli/cls.mts', 'new', 'launch-video', '--preset', 'yt1080', '--media', `${D}/intro.mp4`], { encoding: 'utf8' });
		mkdirSync(`${CUT}/media`, { recursive: true });
		for (const n of names.slice(1)) copyFileSync(`${D}/${n}.mp4`, `${CUT}/media/${n}.mp4`);
		copyFileSync(`${D}/music.wav`, `${CUT}/media/music.wav`);
		await api('/api/v2/import', { dir: CUT, paths: [...names.slice(1).map((n) => `media/${n}.mp4`), 'media/music.wav'] });
	}
	const { project } = await api('/api/v2/open', { dir: CUT, reload: true }), seq = project.sequences[0], ids = [...seq.videoTracks, ...seq.audioTracks].flatMap((t: any) => t.clips.map((c: any) => c.id));
	const item = (n: string) => project.items.find((i: any) => i.name.startsWith(n)).id, spans: [string, number, number, number][] = [['intro', 0, 1, 3.2], ['step-one', 3.2, 1.2, 3.6], ['launch', 6.8, 0.8, 4.4], ['step-two', 11.2, 1, 3.2], ['liftoff', 14.4, 1, 3.4]];
	if (ids.length) await ops(CUT, [{ op: 'delete', ids }], 'Start over');
	await ops(CUT, [...spans.map(([n, at, srcIn, d]) => ({ op: 'place', itemId: item(n), at, srcIn, srcOut: srcIn + d, video: 'V1', audio: 'A1' })), { op: 'place', itemId: item('music'), at: 0, srcIn: 0, srcOut: 17.8, video: null, audio: 'A2' }, { op: 'set_sequence', seq: seq.id, name: 'Launch video' }], 'A small cut');
	return seq.id as string;
}
const fit = async (page: Page) => { await page.evaluate(() => { (document.querySelector('.tl-clip') as HTMLElement | null)?.closest('[class*="timeline"]')?.dispatchEvent(new Event('focus')); }); };

const shots: Record<string, () => Promise<void>> = {
	async zoom() {
		await reset(DEMO);
		const page = await open(DEMO);
		await workspace(page, 'Effects');
		await seek(page, 9.6);
		await page.evaluate(() => document.querySelector('[data-testid="smartzoom-btn"]')?.scrollIntoView({ block: 'center' }));
		await sleep(700); await park(page); await sleep(300);
		await still(page, 'zoom-1', { button: await box(page, '[data-testid="smartzoom-btn"]'), picture: await picture(page), effects: await panelOf(page, '[data-testid="smartzoom-btn"]'), timeline: await timeline(page) });
		await click(page, '[data-testid="smartzoom-btn"]');
		await page.waitForSelector('[data-testid="smartzoom-preview"]', { timeout: 60000 });
		await page.evaluate(() => document.querySelector('[data-testid="smartzoom-preview"]')?.scrollIntoView({ block: 'end' }));
		await sleep(900); await park(page); await sleep(300);
		const list = async () => ({ list: await box(page, '[data-testid="smartzoom-preview"]'), apply: await box(page, '[data-testid="smartzoom-apply-btn"]'), picture: await picture(page), effects: await panelOf(page, '[data-testid="smartzoom-btn"]'), timeline: await timeline(page), ...Object.fromEntries((await boxes(page, '[data-testid="smartzoom-preview"] input[type="checkbox"]')).map((b, i) => [`tick${i}`, b])) });
		await still(page, 'zoom-2', await list());
		const ticks = await boxes(page, '[data-testid="smartzoom-preview"] input[type="checkbox"]');
		await page.mouse.click(...px(ticks[3])); await park(page); await sleep(400);
		await still(page, 'zoom-3', await list());
		await click(page, '[data-testid="smartzoom-apply-btn"]');
		await sleep(1800); await seek(page, 8.4); await park(page); await sleep(900);
		await still(page, 'zoom-4', { picture: await picture(page), timeline: await timeline(page), ...Object.fromEntries((await boxes(page, '.tl-clip')).map((b, i) => [`clip${i}`, b])) });
		await record(page, 'zoom-play', 132, (i) => seek(page, 8.3 + i / 30), { settle: 40 });
	},
	// ---- the assistant: a real request to the local model, previewed, applied, undone
	async assistant() {
		await reset(DEMO);
		const page = await open(DEMO), ASK = 'Zoom in on the while loop, put a title that says Countdown at the start, and speed up 20 to 23 seconds';
		await workspace(page, 'AI'); await seek(page, 9.9); await park(page); await sleep(800);
		const R = async () => ({ panel: await box(page, '[data-panel="assistant"]'), input: await box(page, '.as-input'), picture: await picture(page), timeline: await timeline(page), apply: await box(page, '.as-actions button.primary'), msgs: await box(page, '.as-msgs') });
		await still(page, 'ai-1', await R());
		await page.focus('.assistant-panel textarea');
		await record(page, 'ai-type', Math.ceil(ASK.length / 2) + 6, async (i) => { const at = i * 2; if (at < ASK.length) await page.keyboard.type(ASK.slice(at, at + 2)); });
		await still(page, 'ai-2', await R());
		await click(page, '.as-input button.primary'); await sleep(500); await park(page);
		await still(page, 'ai-3', await R());
		await page.waitForSelector('.as-actions button.primary', { timeout: 120000 }); await sleep(1500); await seek(page, 10.6); await sleep(900);
		await still(page, 'ai-4', await R());
		await click(page, '.as-actions button.primary'); await park(page); await sleep(1800);
		await still(page, 'ai-5', { ...(await R()), ...Object.fromEntries((await boxes(page, '.tl-clip')).map((b, i) => [`clip${i}`, b])) });
		await record(page, 'ai-play', 96, (i) => seek(page, 9.2 + i / 30), { settle: 30 });
		await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(1200);
		await still(page, 'ai-6', await R());
	},
	// ---- the transcript: select a sentence, extract it, the timeline closes
	async text() {
		await reset(DEMO);
		const page = await open(DEMO), T = '[data-panel="text"]';
		await workspace(page, 'Captions and Graphics'); await page.waitForSelector(`${T} .txt-word`, { timeout: 15000 }); await seek(page, 16.9); await park(page); await sleep(900);
		const picked = async () => { const b = await boxes(page, `${T} .txt-word.sel`); return b.length ? union(...b) : null; };
		const R = async () => ({ panel: await box(page, T), scroll: await box(page, `${T} .txt-scroll`), extract: await box(page, `${T} button`, 'Extract Selection'), confirm: await box(page, `${T} .txt-confirm button.primary`), sel: await picked(), timeline: await timeline(page), picture: await picture(page) });
		await still(page, 'text-1', await R());
		const words = await page.evaluate((s) => (Array.from(document.querySelectorAll(s)) as HTMLElement[]).map((e) => e.innerText.trim()), `${T} .txt-word`);
		const a = words.findIndex((w) => /^sorry/i.test(w)), all = await boxes(page, `${T} .txt-word`);
		await page.mouse.click(...px(all[a])); await page.keyboard.down('Shift'); await page.mouse.click(...px(all[a + 5])); await page.keyboard.up('Shift'); await sleep(500); await park(page); await sleep(250);
		await still(page, 'text-2', await R());
		await click(page, `${T} button`, 'Extract Selection'); await sleep(500); await park(page); await sleep(250);
		await still(page, 'text-3', await R());
		await click(page, `${T} .txt-confirm button.primary`); await sleep(1500); await park(page); await sleep(400);
		await still(page, 'text-4', await R());
	},
	// ---- the edit tools on a colourful cut: ripple, roll, slip, slide, razor (each a real drag, then undone)
	async tools() {
		const seq = await cutProject();
		const page = await open(CUT);
		await workspace(page, 'Editing'); await seek(page, 6.2); await sleep(500);
		const lanes = await box(page, '.tl-lanes'); await page.mouse.move((lanes!.x + lanes!.w * 0.5) * VIEW.width, (lanes!.y + lanes!.h * 0.95) * VIEW.height); await page.evaluate(() => (window as any).__ed.setState({ focus: 'timeline' }));
		await page.keyboard.press('Backslash'); await sleep(900); await park(page); await sleep(300);
		const clipBox = async (name: string) => (await box(page, '.tl-clip', name))!;
		await still(page, 'cut-1', { timeline: await timeline(page), picture: await picture(page), lanes: await box(page, '.tl-lanes'), tools: await box(page, '[data-panel="tools"]') });
		const drag = async (name: string, key: string, from: [number, number], dx: number, frames = 34) => {
			await page.evaluate(() => (window as any).__ed.setState({ focus: 'timeline' })); await page.keyboard.press(key); await sleep(200);
			await page.mouse.move(from[0], from[1]); await sleep(150); await page.mouse.down();
			await record(page, name, frames, async (i) => { const u = Math.min(1, Math.max(0, (i - 4) / 22)), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; await page.mouse.move(from[0] + dx * e, from[1]); if (i === 29) { await page.mouse.up(); await sleep(250); } }, { settle: 14 });
			await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(600);
		};
		const step1 = await clipBox('step-one'), step2 = await clipBox('launch');
		const edge = (b: Box, side: 'l' | 'r'): [number, number] => [(side === 'l' ? b.x : b.x + b.w) * VIEW.width + (side === 'l' ? 3 : -3), (b.y + b.h * 0.62) * VIEW.height];
		await drag('cut-ripple', 'b', edge(step1, 'r'), -95);
		await drag('cut-roll', 'n', edge(step1, 'r'), 85);
		await drag('cut-slip', 'y', px(step2, 0.5, 0.62), -110);
		await drag('cut-slide', 'u', px(step2, 0.5, 0.62), 90);
		await page.evaluate(() => (window as any).__ed.setState({ focus: 'timeline' })); await page.keyboard.press('c'); await sleep(200);
		const spots = [0.25, 0.5, 0.75].map((f) => px(step2, f, 0.62));
		await record(page, 'cut-razor', 34, async (i) => { const k = [5, 13, 21].indexOf(i); if (k >= 0) { await page.mouse.click(spots[k][0], spots[k][1]); await sleep(260); } else { const n = [5, 13, 21].findIndex((q) => i < q); if (n >= 0) { const a = n ? spots[n - 1] : [spots[0][0] - 90, spots[0][1] + 26], b = spots[n], u = (i - (n ? [5, 13][n - 1] : 0)) / 8; await page.mouse.move(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u); } } }, { settle: 14 });
		void seq;
	},
	// ---- colour wheels with the scopes reacting
	async color() {
		await cutProject();
		const page = await open(CUT);
		await click(page, '.hd-mode', 'Color'); await page.waitForSelector('[data-panel="scopes"] canvas', { timeout: 15000 }); await sleep(900);
		const { project } = await api('/api/v2/open', { dir: CUT }), clip = project.sequences[0].videoTracks[0].clips.find((c: any) => c.name.includes('launch'));
		await page.evaluate((id) => (window as any).__ed.getState().select([id], false, true), clip.id); await seek(page, clip.start + 2); await sleep(500);
		await ops(CUT, [{ op: 'add_effect', ids: [clip.id], type: 'lumetri', params: {} }], 'Lumetri Color'); await sleep(900); await park(page);
		const fx = (await api('/api/v2/open', { dir: CUT })).project.sequences[0].videoTracks[0].clips.find((c: any) => c.id === clip.id).effects.find((e: any) => e.type === 'lumetri').id;
		const wheel = await page.evaluate(() => { const l = (Array.from(document.querySelectorAll('[data-panel="effectControls"] *')) as HTMLElement[]).find((e) => e.children.length === 0 && /^Color Wheels/.test(e.innerText?.trim() ?? '')); l?.scrollIntoView({ block: 'start' }); return !!l; });
		await sleep(400);
		await still(page, 'color-1', { scopes: await box(page, '[data-panel="scopes"]'), picture: await picture(page), controls: await box(page, '[data-panel="effectControls"]') });
		const at = (i: number) => { const u = Math.min(1, i / 52), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2, a = -2.6 + e * 3.6; return { wheelHighlights: [Math.cos(a) * 0.62 * Math.min(1, u * 3), Math.sin(a) * 0.62 * Math.min(1, u * 3)], wheelShadows: [-Math.cos(a) * 0.5 * Math.min(1, u * 3), -Math.sin(a) * 0.5 * Math.min(1, u * 3)], saturation: 100 + 30 * e, contrast: 22 * e }; };
		await record(page, 'color-play', 56, async (i) => { await page.evaluate((id, e, p) => (window as any).__ed.getState().run(Object.entries(p).map(([param, value]) => ({ op: 'set_param', id, effect: e, param, value })), 'Grade'), clip.id, fx, at(i)); }, { settle: 150 });
		console.log('wheels found', wheel);
	},
	// ---- music that ducks under speech
	async sound() {
		await cutProject();
		const page = await open(CUT);
		const { project } = await api('/api/v2/open', { dir: CUT }), music = project.sequences[0].audioTracks.flatMap((t: any) => t.clips).find((c: any) => c.name.includes('music'));
		await ops(CUT, [{ op: 'set_track', id: 'A2', height: 118 }], 'Taller music track');
		await workspace(page, 'Audio'); await page.waitForSelector('[data-panel="essentialSound"]', { timeout: 15000 });
		await page.evaluate((id) => (window as any).__ed.getState().select([id], false, true), music.id); await seek(page, 5); await sleep(900);
		await page.evaluate(() => (window as any).__ed.setState({ focus: 'timeline' })); await page.keyboard.press('Backslash'); await sleep(700); await park(page); await sleep(300);
		await click(page, '[data-panel="essentialSound"] button', 'Music'); await sleep(900); await park(page); await sleep(300);
		const R = async () => ({ timeline: await timeline(page), lanes: await box(page, '.tl-lanes'), sound: await box(page, '[data-panel="essentialSound"]'), generate: await box(page, '[data-panel="essentialSound"] button', 'Generate Keyframes'), mixer: await box(page, '[data-panel="mixer"]'), music: await box(page, '.tl-clip', 'music') });
		await still(page, 'duck-1', await R());
		await click(page, '[data-panel="essentialSound"] button', 'Generate Keyframes'); await page.waitForFunction(() => /Generated/.test(document.querySelector('[data-panel="essentialSound"] .es-msg')?.textContent ?? ''), { timeout: 20000 }).catch(() => undefined); await sleep(900); await park(page);
		await still(page, 'duck-2', await R());
	},
	// ---- a one-click effect: drag a box on the picture, get zoom + spotlight + sound
	async combo() {
		await reset(DEMO);
		const page = await open(DEMO);
		await workspace(page, 'Effects'); await seek(page, 12.6); await sleep(600);
		await click(page, '[data-panel="effects"] .qe-tile', 'Zoom + Spotlight + SFX'); await page.waitForSelector('[data-panel="program"] .mon-overlay.drawing.picking', { timeout: 8000 });
		const p = (await picture(page))!, a: [number, number] = [(p.x + p.w * 0.185) * VIEW.width, (p.y + p.h * 0.2) * VIEW.height], b: [number, number] = [(p.x + p.w * 0.5) * VIEW.width, (p.y + p.h * 0.33) * VIEW.height];
		await page.mouse.move(a[0], a[1]); await sleep(250);
		const R = async () => ({ picture: await picture(page), effects: await box(page, '[data-panel="effects"]'), timeline: await timeline(page) });
		saveRegions('fx-drag', await R());
		await page.mouse.down();
		await record(page, 'fx-drag', 40, async (i) => { const u = Math.min(1, Math.max(0, (i - 3) / 22)), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; await page.mouse.move(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e); if (i === 32) { await page.mouse.up(); await sleep(700); } }, { settle: 25 });
		await park(page); await sleep(700);
		await still(page, 'fx-1', { ...(await R()), ...Object.fromEntries((await boxes(page, '.tl-clip')).map((q, i) => [`clip${i}`, q])) });
		await record(page, 'fx-play', 60, (i) => seek(page, 12.3 + i / 30), { settle: 30 });
	},
	// ---- the command line driving the open editor: one still after every real command
	async cli() {
		await reset(DEMO);
		const page = await open(DEMO), { spawnSync } = await import('node:child_process');
		await workspace(page, 'Editing'); await seek(page, 10.2); await page.evaluate(() => (window as any).__ed.setState({ focus: 'timeline' })); await page.keyboard.press('Backslash'); await park(page); await sleep(900);
		const R = async () => ({ timeline: await timeline(page), picture: await picture(page), lanes: await box(page, '.tl-lanes'), program: await box(page, '[data-panel="program"]') });
		const cls = (...args: string[]) => { const r = spawnSync('node', ['app/cli/cls.mts', ...args, '--project', DEMO], { encoding: 'utf8' }); console.log('$ cls', args.join(' '), '→', (r.stdout || r.stderr).slice(0, 220).replace(/\s+/g, ' ')); return JSON.parse(r.stdout || '{}'); };
		await still(page, 'cli-0', await R());
		const screen = cls('screen', '--at', '10'), id = JSON.stringify(screen).match(/\{"id":"(o\d+)","text":"while count > 0:/)?.[1] ?? 'o8';
		cls('intent', 'cut', '--at', '9'); await sleep(900); await still(page, 'cli-1', await R());
		cls('intent', 'zoom_on', '--target', id, '--from', '9.4', '--duration', '3'); await sleep(1200); await still(page, 'cli-2', await R());
		cls('intent', 'title', '--text', 'Countdown', '--at', '0', '--duration', '3'); await sleep(900); await still(page, 'cli-3', await R());
		cls('intent', 'captions', '--from', '0', '--until', '30'); await sleep(900); await still(page, 'cli-4', await R());
	},
	// ---- a graphic from one sentence, drawn by the local model and placed on the timeline
	async element() {
		await reset(DEMO);
		const page = await open(DEMO), ASK = 'A rocket with a big flickering flame';
		await workspace(page, 'Captions and Graphics'); await seek(page, 33.4);
		await click(page, '.dv-tab', 'Graphics Templates'); // dockview tabs listen to the real mouse
		await page.waitForSelector('.gt-design textarea', { timeout: 15000 }); await sleep(900); await park(page);
		const R = async () => ({ graphics: await box(page, '[data-panel="graphics"]'), design: await box(page, '.gt-design'), picture: await picture(page), timeline: await timeline(page), controls: await box(page, '[data-panel="effectControls"]'), properties: await box(page, '[data-panel="properties"]') });
		await page.click('.gt-design textarea'); await page.keyboard.type(ASK, { delay: 8 }); await sleep(300);
		await still(page, 'gfx-1', await R());
		const clipCount = () => page.evaluate(() => (window as any).__ed.getState().project.sequences[0].videoTracks.flatMap((t: any) => t.clips).length as number), before = await clipCount();
		await click(page, '.gt-design button.primary'); await sleep(700); await park(page); await still(page, 'gfx-2', await R());
		for (let i = 0; i < 170 && (await clipCount()) <= before; i++) await sleep(1000); // the timeline only draws visible clips, so watch the project
		await sleep(1200);
		const { project } = await api('/api/v2/open', { dir: DEMO }), clips = project.sequences[0].videoTracks.flatMap((t: any) => t.clips), made = clips.find((c: any) => c.component?.component === 'Generated');
		writeFileSync(`${UI}/rocket.json`, JSON.stringify(made.component.props, null, 1));
		await workspace(page, 'Effects'); await seek(page, made.start + 1.4);
		await page.evaluate((id) => (window as any).__ed.setState({ selection: [id], focus: 'timeline' }), made.id); await page.keyboard.press('Backslash'); await sleep(1200); await park(page); await sleep(400);
		await still(page, 'gfx-3', { ...(await R()), ...Object.fromEntries((await boxes(page, '.tl-clip')).map((b, i) => [`clip${i}`, b])) });
	},
	// ---- this film, open in the editor: the timeline panel pulled up so every track shows, the whole length fitted
	async self() {
		const dir = `${PROJECTS}/ai-edited-this`, { project } = await api('/api/v2/open', { dir, reload: true }), seq = project.sequences.find((q: any) => q.id === project.activeSequence);
		const clips = [...seq.videoTracks, ...seq.audioTracks].flatMap((t: any) => t.clips), end = Math.max(...clips.map((c: any) => c.start + c.duration));
		// The editor is parked on the frame before this shot, so the film can pull back from its own picture into the editor.
		const cut = clips.find((c: any) => c.component?.component === 'FilmLiveTimeline')?.start ?? end * 0.86, at = cut - 1 / seq.fps;
		const shot = spawnSync('node', ['../node_modules/tsx/dist/cli.mjs', 'scripts/film-sheet.ts', dir, '--at', String(at), '--single', '--scale', '1', '--out', `${UI}/self-still.jpg`], { cwd: 'engine', encoding: 'utf8' });
		if (existsSync(`${UI}/self-still-${at.toFixed(2)}.jpg`)) renameSync(`${UI}/self-still-${at.toFixed(2)}.jpg`, `${UI}/self-still.jpg`);
		console.log(shot.status === 0 ? `still self-still at ${at.toFixed(2)}` : shot.stderr.slice(-400));
		const page = await open(dir);
		await seek(page, at); await sleep(1500);
		// Pull the divider above the timeline up, the way a person would.
		const top = (await timeline(page))!, line = await page.evaluate((x, y) => { const s = (Array.from(document.querySelectorAll('.dv-sash')) as HTMLElement[]).map((e) => e.getBoundingClientRect()).filter((r) => r.width > r.height && r.left <= x && r.right >= x && r.top < y && y - r.top < 70).sort((a, b) => b.top - a.top)[0]; return s ? s.top + s.height / 2 : null; }, (top.x + top.w / 2) * VIEW.width, top.y * VIEW.height);
		if (line) { const x0 = (top.x + top.w / 2) * VIEW.width; await page.mouse.move(x0, line); await page.mouse.down(); await page.mouse.move(x0, line - 40, { steps: 4 }); await page.mouse.move(x0, line - 214, { steps: 8 }); await page.mouse.up(); await sleep(600); } else console.log('no divider found');
		await page.evaluate(() => (window as any).__ed.setState({ selection: [], focus: 'timeline' })); await page.keyboard.press('Backslash'); await sleep(1200);
		await page.evaluate(() => { let e = document.querySelector('.tl-clip') as HTMLElement | null; for (; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop = 0; });
		await sleep(1300); await park(page); await sleep(500);
		// Seconds → pixels from two clips that are on screen, so the marker lands on the exact moment.
		const seen = await page.evaluate(() => (Array.from(document.querySelectorAll('.tl-clip')) as HTMLElement[]).map((e) => { const r = e.getBoundingClientRect(); return { tc: /(\d\d):(\d\d):(\d\d):(\d\d) – /.exec(e.title)?.slice(1).map(Number) ?? null, x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight }; }));
		const known = seen.filter((b) => b.tc).map((b) => ({ b, c: { start: b.tc![0] * 3600 + b.tc![1] * 60 + b.tc![2] + b.tc![3] / seq.fps } })).sort((a, b) => a.c.start - b.c.start), A = known[0], B = known[known.length - 1];
		console.log(`${clips.length} clips, ${seen.length} drawn, ${known.length} matched, ends ${end}`);
		if (!A || !B || A === B) { await still(page, 'self', { timeline: await timeline(page), picture: await picture(page, 120) }); return; }
		const scale = (B.b.x - A.b.x) / (B.c.start - A.c.start), x = A.b.x - A.c.start * scale, y = Math.min(...known.map((k) => k.b.y)), bottom = Math.max(...known.map((k) => k.b.y + k.b.h));
		const track = { x, y, w: end * scale, h: bottom - y };
		await still(page, 'self', { timeline: await timeline(page), picture: await picture(page, 120), track, tracks: union(await timeline(page)) });
		writeFileSync(`${UI}/self.json`, JSON.stringify({ seconds: end, clips: clips.length, at }, null, 1));
	},
	// ---- the inspector: a real scan of the leak recording, a fake put in its place
	async inspect() {
		await reset(LEAK);
		const page = await open(LEAK), I = (n: string) => `[data-testid="inspector-${n}"]`;
		await seek(page, 1.2); await sleep(500);
		await click(page, '.hd-btn.primary', 'Export'); await page.waitForSelector('[data-testid="export-inspector-tab"]', { timeout: 15000 }); await sleep(600);
		await click(page, '[data-testid="export-inspector-tab"]'); await page.waitForSelector(I('scan-btn'), { timeout: 15000 }); await sleep(700); await park(page);
		const each = async (n: string) => Object.fromEntries((await boxes(page, I(n))).map((b, i) => [`${n}${i}`, b]));
		const R = async () => ({ panel: await box(page, I('panel')), scan: await box(page, I('scan-btn')), picture: await picture(page), ...(await each('item')), ...(await each('style')), ...(await each('accept')), apply: await box(page, I('apply-btn')) });
		await still(page, 'spy-1', await R());
		await click(page, I('scan-btn')); await page.waitForSelector(I('item'), { timeout: 60000 }); await sleep(1200); await park(page); await sleep(300);
		await still(page, 'spy-2', await R());
		for (const el of await page.$$(I('style'))) await el.evaluate((n) => { const s = n as HTMLSelectElement, o = Array.from(s.options ?? []).find((q) => /look/i.test(`${q.textContent} ${q.value}`)); if (o) { s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); } });
		for (let i = 0; i < 6; i++) { const el = (await page.$$(I('accept')))[i]; if (el) await el.click().catch(() => undefined); }
		await sleep(700); await park(page); await still(page, 'spy-3', await R());
		if (await box(page, I('apply-btn'))) { await click(page, I('apply-btn')); await sleep(2200); await park(page); await still(page, 'spy-4', await R()); }
	},
};

const want = process.argv.slice(2);
for (const s of want) { console.log(`— ${s}`); try { await shots[s](); } catch (e) { console.log(`!! ${s}: ${e instanceof Error ? e.message.split('\n')[0] : e} ${(e instanceof Error ? e.stack ?? '' : '').split('\n').find((l) => l.includes('capture.mts')) ?? ''}`); } }
await close();
void [existsSync, rmSync, writeFileSync, saveRegions, UI, union, fit, LEAK];
