// End-to-end test of the Premiere-style editor in a real browser on a COPY of `showcase`.
//   node ../node_modules/tsx/dist/cli.mjs test/e2e-pro.mts
// Needs the studio server running (npm run serve). Exits non-zero if any check fails.
import puppeteer, { type Page } from 'puppeteer-core';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const SRC = 'D:/ChumpsLabStudio/projects/showcase';
const DIR = 'D:/ChumpsLabStudio/projects/_e2e-pro';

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

	await page.goto(`http://localhost:4173/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
	await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
	await sleep(1200);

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

	// 2. Pressing V / C / B switches tools
	await blurAndPress('c');
	const toolC = (await getState()).tool;
	await blurAndPress('b');
	const toolB = (await getState()).tool;
	await blurAndPress('v');
	const toolV = (await getState()).tool;
	ok('V/C/B switch tools cleanly', toolC === 'razor' && toolB === 'ripple' && toolV === 'select', `C=${toolC} B=${toolB} V=${toolV}`);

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
	ok('TextPanel renders Transcript and generates Captions', wordsCount > 0 && capSegs > 0, `${wordsCount} words, ${capSegs} captions`);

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
