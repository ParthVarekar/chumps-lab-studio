// End-to-end test of the Premiere-style editor in a real browser on a COPY of `showcase`.
//   node ../node_modules/tsx/dist/cli.mjs test/e2e-pro.mts
// Needs the studio server running (npm run serve). Exits non-zero if any check fails.
import puppeteer, { type Page } from 'puppeteer-core';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const DIR = 'D:/ChumpsLabStudio/projects/_e2e-pro';
const SHOTS = process.env.CLS_E2E_SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
	if (existsSync(`${SRC}/${f}`)) cpSync(`${SRC}/${f}`, `${DIR}/${f}`);
}
for (const d of ['media', 'analysis', 'voice']) {
	if (existsSync(`${SRC}/${d}`)) cpSync(`${SRC}/${d}`, `${DIR}/${d}`, { recursive: true });
}

let failed = 0;
const ok = (name: string, cond: unknown, extra = '') => {
	console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
	if (!cond) failed++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
try {
	browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
		defaultViewport: { width: 1600, height: 950 },
	});
	const page: Page = await browser.newPage();
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
	page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text().slice(0, 200)); });
	page.on('requestfailed', (r) => { if (!/aborted/i.test(r.failure()?.errorText ?? '')) errors.push(`request failed: ${r.url().slice(0, 90)} (${r.failure()?.errorText})`); });

	const loaded = await fetch('http://localhost:4173/api/v2/open', {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({ dir: DIR, reload: true }),
	});
	if (!loaded.ok) throw new Error(`Failed to open copy: ${loaded.status}`);

	const tNav = performance.now();
	await page.goto(`http://localhost:4173/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
	await page.waitForFunction(() => {
		const vids = Array.from(document.querySelectorAll('[data-panel="program"] video')) as HTMLVideoElement[];
		return vids.some((v) => v.readyState >= 2 && v.videoWidth > 0);
	}, { timeout: 15000 }).catch(() => undefined);
	const ttffMs = Math.round(performance.now() - tNav);
	console.log(`INFO  Time to first frame: ${ttffMs} ms`);
	await sleep(600);
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-editing.png` });

	const getState = () => page.evaluate(() => {
		const s = (window as unknown as { __ed: { getState: () => any } }).__ed.getState();
		const seq = s.project?.sequences.find((q: any) => q.id === s.project.activeSequence) ?? s.project?.sequences[0];
		return {
			tool: s.tool,
			time: s.time,
			selection: s.selection as string[],
			inPoint: seq?.inPoint ?? null,
			outPoint: seq?.outPoint ?? null,
			v1: (seq?.videoTracks[0]?.clips ?? []).map((c: any) => ({ id: c.id, start: c.start, duration: c.duration, effects: c.effects.map((e: any) => e.type) })),
			totalClips: seq ? [...seq.videoTracks, ...seq.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0) : 0,
			audioClipId: seq?.audioTracks.flatMap((t: any) => t.clips)[0]?.id ?? null,
		};
	});

	const clickDockTab = async (title: string, shortcutKey?: string) => {
		const box = await page.evaluate((t) => {
			const tabs = Array.from(document.querySelectorAll('.dv-tab')) as HTMLElement[];
			const hit = tabs.find((el) => el.innerText.trim() === t);
			if (!hit) return null;
			hit.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			const r = hit.getBoundingClientRect();
			return r.width > 2 && r.height > 2 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
		}, title);
		if (box) {
			await page.mouse.click(box.x, box.y);
		} else if (shortcutKey) {
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await page.keyboard.down('Shift');
			await page.keyboard.press(shortcutKey as 'a');
			await page.keyboard.up('Shift');
		}
		await sleep(350);
	};

	const blurAndPress = async (key: string, ctrl = false) => {
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		if (ctrl) await page.keyboard.down('Control');
		await page.keyboard.press(key as 'a');
		if (ctrl) await page.keyboard.up('Control');
		await sleep(450);
	};

	// 1. Editing workspace shows Project, Source, Program, Timeline, Tools
	const hasEditingPanels = await page.evaluate(() => Boolean(
		document.querySelector('[data-panel="project"] .project-panel')
		&& document.querySelector('[data-panel="source"] .monitor')
		&& document.querySelector('[data-panel="program"] .monitor')
		&& document.querySelector('[data-panel="timeline"] .timeline')
		&& document.querySelector('[data-panel="tools"] .tools-panel'),
	));
	ok('Editing workspace renders Project, Source, Program, Timeline, Tools', hasEditingPanels);

	// 2. All 13 Premiere timeline tool shortcuts switch cleanly
	const toolChecks: [string, string, boolean?][] = [
		['a', 'track-fwd'], ['a', 'track-back', true], ['b', 'ripple'], ['n', 'roll'], ['r', 'rate'],
		['c', 'razor'], ['y', 'slip'], ['u', 'slide'], ['p', 'pen'], ['h', 'hand'], ['z', 'zoom'], ['t', 'type'], ['v', 'select'],
	];
	const badTools: string[] = [];
	for (const [k, exp, shift] of toolChecks) {
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		if (shift) await page.keyboard.down('Shift');
		await page.keyboard.press(k as 'a');
		if (shift) await page.keyboard.up('Shift');
		await sleep(80);
		const got = (await getState()).tool;
		if (got !== exp) badTools.push(`${shift ? 'Shift+' : ''}${k}:${got}!=${exp}`);
	}
	ok('All 13 Premiere tool shortcuts switch cleanly', badTools.length === 0, badTools.join(', '));

	// 2b. Playback Resolution menu (Full -> 1/2 -> 1/4 -> Full) + Live Playback & Web Audio Preview
	const resRes = await page.evaluate(() => {
		const sel = document.querySelector('[data-panel="program"] .mon-res') as HTMLSelectElement | null;
		if (!sel) return { ok: false, reason: 'missing .mon-res' };
		const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
		const vals: number[] = [];
		for (const v of ['0.5', '0.25', '1']) {
			setter.call(sel, v);
			sel.dispatchEvent(new Event('change', { bubbles: true }));
			vals.push((window as any).__ed.getState().playbackRes);
		}
		return { ok: vals[0] === 0.5 && vals[1] === 0.25 && vals[2] === 1, vals };
	});
	ok('Program Monitor Playback Resolution menu switches Full/1/2/1/4', resRes.ok, JSON.stringify(resRes));

	// Live playback & Web Audio preview diagnostic
	await page.evaluate(() => (window as any).__ed.getState().seek(2));
	await sleep(200);
	const tBeforePlay = (await getState()).time;
	await blurAndPress('Space');
	await sleep(900);
	const duringPlay = await page.evaluate(() => ({
		playing: (window as any).__ed.getState().playing,
		time: (window as any).__ed.getState().time,
		audio: (window as any).__audioPreview ?? null,
	}));
	await blurAndPress('Space');
	await sleep(200);
	ok('Program Monitor plays smoothly with live Web Audio preview engine', duringPlay.time > tBeforePlay + 0.2 && Boolean(duringPlay.audio), `dt=${(duringPlay.time - tBeforePlay).toFixed(2)}s audio=${JSON.stringify(duringPlay.audio)}`);

	// 2c. Source Monitor: open clip, Mark I/O, J/K/L shuttle, Insert (,), Undo, Match Frame (F)
	await page.evaluate(() => {
		const ed = (window as any).__ed.getState();
		const vid = ed.project?.items.find((i: any) => i.kind === 'video');
		if (vid) ed.openSource(vid.id);
	});
	await sleep(450);
	const srcReady = await page.evaluate(() => Boolean(document.querySelector('[data-panel="source"] .mon-res')));
	await page.evaluate(() => (window as any).__ed.getState().set({ focus: 'source' }));
	await blurAndPress('l');
	const srcPlay = await page.evaluate(() => ({ playing: (window as any).__ed.getState().sourcePlaying, rate: (window as any).__ed.getState().sourceRate }));
	await blurAndPress('k');
	const srcStop = await page.evaluate(() => (window as any).__ed.getState().sourcePlaying);
	await page.evaluate(() => { (window as any).__ed.getState().seekSource(1); });
	await blurAndPress('i');
	await page.evaluate(() => { (window as any).__ed.getState().seekSource(2.5); });
	await blurAndPress('o');
	const beforeInsert = (await getState()).totalClips;
	await blurAndPress('Comma');
	await sleep(500);
	const afterInsert = (await getState()).totalClips;
	await blurAndPress('z', true);
	await sleep(450);
	const afterInsertUndo = (await getState()).totalClips;
	ok('Source Monitor opens, JKL shuttles, marks I/O, Inserts (,) and undoes cleanly', srcReady && srcPlay.playing && !srcStop && afterInsert > beforeInsert && afterInsertUndo === beforeInsert, `clips ${beforeInsert}->${afterInsert}->${afterInsertUndo}`);
	await page.evaluate(() => (window as any).__ed.getState().set({ focus: 'timeline' }));

	// 3. I, O then ';' lifts a range
	const stBeforeLift = await getState();
	const sampleV1 = stBeforeLift.v1.find((c: any) => c.duration >= 3) ?? stBeforeLift.v1[0];
	const liftIn = sampleV1.start + 0.5;
	const liftOut = sampleV1.start + Math.min(2.5, sampleV1.duration - 0.5);
	await page.evaluate((t) => (window as any).__ed.getState().seek(t), liftIn);
	await sleep(250);
	await blurAndPress('i');
	await page.evaluate((t) => (window as any).__ed.getState().seek(t), liftOut);
	await sleep(250);
	await blurAndPress('o');
	const marked = await getState();
	await blurAndPress('Semicolon');
	await sleep(500);
	const afterLift = await getState();
	const liftMid = (liftIn + liftOut) / 2;
	const midEmpty = afterLift.v1.every((c: any) => liftMid <= c.start + 0.05 || liftMid >= c.start + c.duration - 0.05);
	ok('I, O then ; lifts the marked range', marked.inPoint !== null && marked.outPoint !== null && afterLift.inPoint === null && midEmpty);

	// 4. Dragging a project item to the timeline creates a clip
	const clipsBeforeDrop = afterLift.totalClips;
	const dropped = await page.evaluate(() => {
		const row = Array.from(document.querySelectorAll('[data-panel="project"] .pp-item'))[0] as HTMLElement | undefined;
		const lanes = document.querySelector('.tl-lanes') as HTMLElement | null;
		if (!row || !lanes) return false;
		const dt = new DataTransfer();
		row.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
		const r = lanes.getBoundingClientRect();
		const opts = { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: true, clientX: r.left + 120, clientY: r.top + r.height * 0.45 };
		lanes.dispatchEvent(new DragEvent('dragover', opts));
		lanes.dispatchEvent(new DragEvent('drop', opts));
		return true;
	});
	await sleep(900);
	const clipsAfterDrop = (await getState()).totalClips;
	ok('Project item dragged to Timeline creates clip(s)', dropped && clipsAfterDrop > clipsBeforeDrop, `${clipsBeforeDrop} -> ${clipsAfterDrop}`);

	// 5. Ctrl+K cuts at the playhead
	const preCut = await getState();
	const targetClip = preCut.v1.find((c: any) => c.duration >= 1) ?? preCut.v1[0];
	const cutTime = targetClip.start + targetClip.duration / 2;
	await page.evaluate((id, t) => {
		const ed = (window as any).__ed.getState();
		ed.set({ focus: 'timeline' });
		ed.select([id], false, true);
		ed.seek(t);
	}, targetClip.id, cutTime);
	await sleep(300);
	await blurAndPress('k', true);
	await sleep(500);
	const postCut = await getState();
	ok('Ctrl+K cuts clip at playhead', postCut.v1.length === preCut.v1.length + 1, `${preCut.v1.length} -> ${postCut.v1.length}`);

	// 6. Ctrl+Z undoes
	await blurAndPress('z', true);
	await sleep(600);
	const postUndo = await getState();
	ok('Ctrl+Z undoes cut', postUndo.v1.length === preCut.v1.length, `${postCut.v1.length} -> ${postUndo.v1.length}`);

	// 7. Effect dragged from Effects panel shows up in Effect Controls
	await clickDockTab('Effects', '7');
	await page.waitForSelector('[data-panel="effects"] .fx-search input', { timeout: 5000 });
	await page.type('[data-panel="effects"] .fx-search input', 'Gaussian Blur');
	await sleep(250);
	const dropPt = await page.evaluate(() => {
		const body = document.querySelector('.tl-body') as HTMLElement | null;
		const lanes = document.querySelector('.tl-lanes') as HTMLElement | null;
		if (!body || !lanes) return null;
		body.scrollTop = 0;
		const br = body.getBoundingClientRect();
		const lr = lanes.getBoundingClientRect();
		const clips = Array.from(document.querySelectorAll('.tl-clip.video')) as HTMLElement[];
		for (const el of clips) {
			const r = el.getBoundingClientRect();
			const x0 = Math.max(lr.left + 8, r.left + 8);
			const x1 = Math.min(lr.right - 8, r.right - 8);
			const y0 = Math.max(br.top + 30, r.top + 4);
			const y1 = Math.min(br.bottom - 14, r.bottom - 4);
			if (x1 - x0 > 16 && y1 - y0 > 10) return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
		}
		return null;
	});
	if (dropPt) {
		await page.mouse.click(dropPt.x, dropPt.y);
		await sleep(250);
	}
	const droppedFx = await page.evaluate((pt) => {
		const fxRow = Array.from(document.querySelectorAll('[data-panel="effects"] .fx-row.item')).find((e) => (e as HTMLElement).innerText.includes('Gaussian Blur')) as HTMLElement | undefined;
		const lanes = document.querySelector('.tl-lanes') as HTMLElement | null;
		if (!fxRow || !lanes || !pt) return false;
		const dt = new DataTransfer();
		fxRow.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
		const opts = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y };
		lanes.dispatchEvent(new DragEvent('dragover', opts));
		lanes.dispatchEvent(new DragEvent('drop', opts));
		return true;
	}, dropPt);
	await sleep(700);
	await clickDockTab('Effect Controls', '5');
	const ecText = await page.$eval('[data-panel="effectControls"]', (el) => (el as HTMLElement).innerText).catch(() => '');
	ok('Dragged effect appears in Effect Controls', droppedFx && ecText.includes('Gaussian Blur'));

	// 8. Every Antigravity panel & Dialog renders
	const metersOk = await page.evaluate(() => Boolean(document.querySelector('[data-panel="meters"] .mtr-panel .mtr-track')));
	ok('AudioMeters panel renders', metersOk);

	await clickDockTab('Info');
	const infoOk = await page.evaluate(() => Boolean(document.querySelector('[data-panel="info"] .info-panel .info-trow')));
	ok('InfoPanel renders', infoOk);

	await clickDockTab('Markers');
	await page.click('[data-panel="markers"] button[title*="Add Marker"]').catch(() => undefined);
	await sleep(500);
	const markersOk = await page.evaluate(() => Boolean(document.querySelector('[data-panel="markers"] .mk-panel .mk-row')));
	ok('MarkersPanel renders and adds markers', markersOk);

	await clickDockTab('History');
	const histRows = await page.$$eval('[data-panel="history"] .hist-panel .hist-row', (els) => els.length).catch(() => 0);
	ok('HistoryPanel renders session history', histRows >= 2, `${histRows} rows`);

	await clickDockTab('Text');
	const wordsCount = await page.$$eval('[data-panel="text"] .txt-panel .txt-word', (els) => els.length).catch(() => 0);
	await page.evaluate(() => {
		const tabs = Array.from(document.querySelectorAll('[data-panel="text"] .txt-tab')) as HTMLElement[];
		tabs.find((t) => t.innerText.trim() === 'Captions')?.click();
	});
	await sleep(300);
	await page.evaluate(() => {
		const btns = Array.from(document.querySelectorAll('[data-panel="text"] button')) as HTMLElement[];
		btns.find((b) => b.innerText.includes('Create captions'))?.click();
	});
	await sleep(250);
	await page.evaluate(() => {
		const btns = Array.from(document.querySelectorAll('[data-panel="text"] button')) as HTMLElement[];
		btns.find((b) => b.innerText.startsWith('Generate'))?.click();
	});
	await sleep(700);
	const capSegs = await page.$$eval('[data-panel="text"] .txt-seg', (els) => els.length).catch(() => 0);
	await page.evaluate(() => {
		const tabs = Array.from(document.querySelectorAll('[data-panel="text"] .txt-tab')) as HTMLElement[];
		tabs.find((t) => t.innerText.trim() === 'Transcript')?.click();
	});
	await sleep(200);
	const hasTranscribeBtn = await page.evaluate(() => Array.from(document.querySelectorAll('[data-panel="text"] button')).some((b) => (b as HTMLElement).innerText.includes('Transcribe')));
	ok('TextPanel renders Transcript, Transcribe button, and generates Captions', wordsCount > 0 && capSegs > 0 && hasTranscribeBtn, `${wordsCount} words, ${capSegs} captions`);

	// 8b. Speed/Duration dialog (Ctrl+R): Reverse, Maintain Pitch, Time Interpolation
	const firstV1 = (await getState()).v1[0];
	if (firstV1) {
		await page.evaluate((id) => { (window as any).__ed.getState().select([id], false, true); }, firstV1.id);
		await sleep(200);
	}
	await blurAndPress('r', true);
	await sleep(300);
	const speedDlg = await page.evaluate(() => {
		const txt = (document.querySelector('.modal') as HTMLElement | null)?.innerText ?? '';
		return { open: txt.includes('Speed / Duration'), reverse: txt.includes('Reverse Speed'), pitch: txt.includes('Maintain Audio Pitch'), interp: txt.includes('Optical Flow') };
	});
	await page.keyboard.press('Escape');
	await sleep(250);
	ok('Speed/Duration dialog renders Reverse, Maintain Pitch, and Time Interpolation', speedDlg.open && speedDlg.reverse && speedDlg.pitch && speedDlg.interp, JSON.stringify(speedDlg));

	// 8c. Color workspace: Live Lumetri Scopes (non-blank canvas) & Color Clip Grid
	await page.evaluate(() => {
		const modes = Array.from(document.querySelectorAll('.hd-mode')) as HTMLElement[];
		modes.find((m) => m.innerText.trim() === 'Color')?.click();
	});
	await sleep(1100);
	const scopesCheck = await page.evaluate(() => {
		const canvas = document.querySelector('[data-panel="scopes"] canvas') as HTMLCanvasElement | null;
		let nonZero = 0;
		if (canvas) {
			const ctx = canvas.getContext('2d');
			if (ctx && canvas.width > 0 && canvas.height > 0) {
				const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
				for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 60) nonZero++;
			}
		}
		const cgRows = document.querySelectorAll('[data-panel="colorGrid"] .cg-card, [data-panel="colorGrid"] .cg-row, [data-panel="colorGrid"] tr').length;
		return { hasCanvas: Boolean(canvas), nonZero, hasGrid: Boolean(document.querySelector('[data-panel="colorGrid"]')), cgRows };
	});
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/02-color-scopes.png` });
	ok('Color workspace renders live Lumetri Scopes and Color Clip Grid', scopesCheck.hasCanvas && scopesCheck.nonZero > 20 && scopesCheck.hasGrid, JSON.stringify(scopesCheck));

	// Switch back to Edit mode (Editing workspace)
	await page.evaluate(() => {
		const modes = Array.from(document.querySelectorAll('.hd-mode')) as HTMLElement[];
		modes.find((m) => m.innerText.trim() === 'Edit')?.click();
	});
	await sleep(700);

	// 8d. Small-window Quick Effect auto-maximize (480x800) + 1-step Undo
	await page.setViewport({ width: 480, height: 800 });
	await sleep(450);
	const clipsBeforeQuick = (await getState()).totalClips;
	await page.evaluate(() => {
		(window as any).__ed.setState({ quickPick: { kind: 'focus', effect: 'spotlight' } });
	});
	await sleep(450);
	const pickStage = await page.evaluate(() => {
		const st = document.querySelector('[data-panel="program"] .mon-stage') as HTMLElement | null;
		const r = st?.getBoundingClientRect();
		return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
	});
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/03-small-window-pick.png` });
	if (pickStage && pickStage.w > 100) {
		await page.mouse.move(pickStage.x + pickStage.w * 0.25, pickStage.y + pickStage.h * 0.25);
		await page.mouse.down();
		await page.mouse.move(pickStage.x + pickStage.w * 0.65, pickStage.y + pickStage.h * 0.65, { steps: 6 });
		await page.mouse.up();
		await sleep(600);
	}
	const clipsAfterQuick = (await getState()).totalClips;
	const restoredAfterPick = await page.evaluate(() => {
		const st = document.querySelector('[data-panel="program"] .mon-stage') as HTMLElement | null;
		return Boolean(st) && (window as any).__ed.getState().quickPick === null;
	});
	await blurAndPress('z', true);
	await sleep(500);
	const clipsAfterQuickUndo = (await getState()).totalClips;
	await page.setViewport({ width: 1600, height: 950 });
	await sleep(450);
	ok('Small-window Quick Effect auto-maximizes Program Monitor, restores, and undoes in 1 step', Boolean(pickStage && pickStage.w >= 360) && clipsAfterQuick > clipsBeforeQuick && restoredAfterPick && clipsAfterQuickUndo === clipsBeforeQuick, `stageW=${Math.round(pickStage?.w ?? 0)} clips ${clipsBeforeQuick}->${clipsAfterQuick}->${clipsAfterQuickUndo}`);

	// 8e. Offline Media detection badge in Project panel
	await clickDockTab('Project', '1');
	await page.evaluate(async () => {
		const ed = (window as any).__ed.getState();
		await ed.run([{ op: 'add_item', item: { id: 'i_missing_qa', name: 'missing-test.mp4', kind: 'video', binId: null, path: 'media/does-not-exist.mp4', duration: 5, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true } }], 'Add offline test item');
	});
	await sleep(450);
	const offlineCheck = await page.evaluate(() => ({
		count: ((window as any).__ed.getState().offlineItems as string[]).length,
		hasOfflineId: ((window as any).__ed.getState().offlineItems as string[]).includes('i_missing_qa'),
		hasOfflineBadge: Boolean(document.querySelector('[data-panel="project"] .pp-offline')),
	}));
	await blurAndPress('z', true);
	await sleep(400);
	ok('Project panel detects Offline media and renders badge', offlineCheck.hasOfflineId && offlineCheck.hasOfflineBadge, JSON.stringify(offlineCheck));

	// 8f. Export Mode (Ctrl+M) & Hardware/Encoder display
	await blurAndPress('m', true);
	await sleep(450);
	const exportUi = await page.evaluate(() => {
		const el = document.querySelector('.export-mode') as HTMLElement | null;
		const txt = el?.innerText ?? '';
		const encSel = el?.querySelector('select option[value="auto"]')?.textContent ?? '';
		return { open: Boolean(el), hasHw: txt.includes('Hardware') && txt.includes('Encoder:'), encAuto: encSel };
	});
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/04-export-mode.png` });
	await page.keyboard.press('Escape');
	await sleep(300);
	ok('Export Mode displays Hardware probe and Auto/GPU/CPU encoder options', exportUi.open && exportUi.hasHw && Boolean(exportUi.encAuto), JSON.stringify(exportUi));

	// 8g. About & Hardware dialog
	await page.evaluate(() => (window as any).__ed.setState({ dialog: 'about' }));
	await sleep(350);
	const aboutUi = await page.evaluate(() => {
		const txt = (document.querySelector('.modal') as HTMLElement | null)?.innerText ?? '';
		return { open: txt.includes('Chumps Lab Studio'), hw: txt.includes('System & Hardware') && txt.includes('Encoders') };
	});
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/05-about-hardware.png` });
	await page.keyboard.press('Escape');
	await sleep(250);
	ok('About & Hardware dialog displays system probe details', aboutUi.open && aboutUi.hw, JSON.stringify(aboutUi));

	// 8h. 300+ clips timeline responsiveness test
	const stressRes = await page.evaluate(async () => {
		const ed = (window as any).__ed.getState();
		const vid = ed.project?.items.find((i: any) => i.kind === 'video');
		if (!vid) return { ok: false, count: 0, ms: 0 };
		await ed.run([{ op: 'new_sequence', name: 'Stress 320' }], 'New Stress Seq');
		const ops = Array.from({ length: 320 }, (_, i) => ({
			op: 'add_clip', track: i % 2 === 0 ? 'V1' : 'V2', at: Math.floor(i / 2) * 1.0, duration: 0.9, itemId: vid.id, name: `Clip ${i + 1}`,
		}));
		const t0 = performance.now();
		await ed.run(ops, 'Add 320 clips');
		await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		const ms = Math.round(performance.now() - t0);
		const fresh = (window as any).__ed.getState();
		const seq = fresh.project?.sequences.find((q: any) => q.id === fresh.project.activeSequence);
		const count = seq ? seq.videoTracks.reduce((n: number, t: any) => n + t.clips.length, 0) : 0;
		const origSeq = fresh.project?.sequences[0]?.id;
		if (origSeq) await fresh.run([{ op: 'activate_sequence', id: origSeq }], 'Restore main sequence');
		return { ok: count >= 320 && ms < 6000, count, ms };
	});
	ok('Timeline handles 320 clips smoothly', stressRes.ok, `${stressRes.count} clips in ${stressRes.ms} ms`);

	// Audio workspace: Mixer & Essential Sound
	await page.evaluate(() => {
		const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
		tabs.find((t) => t.innerText.trim() === 'Audio')?.click();
	});
	await sleep(600);
	const audioClipId = (await getState()).audioClipId;
	if (audioClipId) {
		await page.evaluate((id) => (window as any).__ed.getState().select([id], false, true), audioClipId);
		await sleep(350);
	}
	const mixerStrips = await page.$$eval('[data-panel="mixer"] .mix-panel .mix-strip', (els) => els.length).catch(() => 0);
	const esButtons = await page.$$eval('[data-panel="essentialSound"] .es-panel button', (els) => els.length).catch(() => 0);
	ok('AudioTrackMixer and EssentialSound render', mixerStrips >= 2 && esButtons >= 2, `${mixerStrips} mixer strips, ${esButtons} ES controls`);

	// Dialogs: open Keyboard Shortcuts via F1, verify drawn keyboard, Esc closes
	await blurAndPress('F1');
	const kbdOpen = await page.evaluate(() => Boolean(document.querySelector('.modal .dlg-kbd')));
	await page.keyboard.press('Escape');
	await sleep(300);
	const kbdClosed = await page.evaluate(() => !document.querySelector('.modal'));
	ok('Dialogs render and Escape closes', kbdOpen && kbdClosed);

	// 9. Zero browser errors
	ok('Zero browser/console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
	await browser?.close().catch(() => undefined);
	rmSync(DIR, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall pro e2e checks passed');
process.exit(failed ? 1 : 0);
