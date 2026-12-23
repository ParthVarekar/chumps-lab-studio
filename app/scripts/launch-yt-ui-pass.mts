/**
 * Interactive headless Chrome UI pass on `Launch YouTube 5m` inside `launch-youtube-5m` (port 4174):
 *  1. Activates `Launch YouTube 5m` and resets A2 volume to -16 dB / music clip level to 0 dB.
 *  2. Opens headless Chrome (1920x1080), clicks Quick Effects `Flash` at CTA transition (~326.0s).
 *  3. Switches to Audio workspace, selects the A2 5-movement music clip, and clicks Essential Sound
 *     -> Generate Keyframes for full speech-aware auto-ducking across the 5:39 video.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-ui-pass.mts
 */
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-youtube-5m';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
	const opened = await fetch(`${BASE}/api/v2/open`, { method: 'POST', headers: H, body: JSON.stringify({ dir: DIR, reload: true }) }).then((r) => r.json());
	const ytSeq = opened.project.sequences.find((s: any) => s.name === 'Launch YouTube 5m');
	if (!ytSeq) throw new Error('Sequence "Launch YouTube 5m" not found');
	const musicClip = ytSeq.audioTracks[1]?.clips[0];
	if (!musicClip) throw new Error('Music clip on A2 not found in Launch YouTube 5m');
	const ctaMatte = ytSeq.videoTracks[0]?.clips?.find((c: any) => c.name === 'CTA End Card Matte');
	const flashAt = ctaMatte ? ctaMatte.start : 326.2;

	await fetch(`${BASE}/api/v2/ops`, {
		method: 'POST',
		headers: H,
		body: JSON.stringify({
			dir: DIR,
			author: 'user',
			note: 'Activate Launch YouTube 5m and prepare A2 (-16 dB) for Essential Sound ducking',
			ops: [
				{ op: 'activate_sequence', id: ytSeq.id },
				{ op: 'set_track', seq: ytSeq.id, id: 'A2', volume: -16 },
				{ op: 'set_param', seq: ytSeq.id, id: musicClip.id, effect: 'volume', param: 'level', value: 0 },
			],
		}),
	});

	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
		defaultViewport: { width: 1920, height: 1080 },
	});

	try {
		const page = await browser.newPage();
		await page.goto(`${BASE}/index.html?project=${encodeURIComponent(DIR)}`, { waitUntil: 'load' });
		await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
		await sleep(800);

		const hasFlash = ytSeq.videoTracks.some((t: any) => t.clips.some((c: any) => c.name === 'Flash' && Math.abs(c.start - (flashAt - 0.15)) < 0.6));
		if (!hasFlash) {
			await page.evaluate(() => {
				const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
				tabs.find((t) => t.innerText.trim() === 'Effects')?.click();
			});
			await page.waitForSelector('[data-panel="effects"] .qe-tile', { timeout: 10000 });
			await page.evaluate((tSec) => (window as any).__ed.getState().seek(tSec), flashAt);
			await sleep(300);

			await page.evaluate(() => {
				const folders = Array.from(document.querySelectorAll('[data-panel="effects"] .qe-sub')) as HTMLElement[];
				const moments = folders.find((f) => f.innerText.includes('Transitions & Moments'));
				if (moments && !moments.nextElementSibling) moments.click();
			});
			await sleep(250);
			const flashClicked = await page.evaluate(() => {
				const tiles = Array.from(document.querySelectorAll('[data-panel="effects"] .qe-tile')) as HTMLElement[];
				const fl = tiles.find((t) => (t.querySelector('b')?.innerText ?? '').trim() === 'Flash');
				if (!fl) return false;
				fl.click();
				return true;
			});
			if (!flashClicked) throw new Error('Quick Effects Flash tile not found');
			await sleep(600);
			console.log(`UI Pass 1: Clicked Quick Effects Flash at t=${flashAt.toFixed(2)}s`);
		}

		// Switch to Audio workspace, select music clip on A2, click Generate Keyframes
		await page.evaluate(() => {
			const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
			tabs.find((t) => t.innerText.trim() === 'Audio')?.click();
		});
		await page.waitForSelector('[data-panel="essentialSound"]', { timeout: 10000 });
		await page.evaluate((id) => {
			(window as any).__ed.getState().select([id], false, true);
		}, musicClip.id);
		await page.waitForSelector('[data-panel="essentialSound"] .es-panel', { timeout: 10000 });
		await sleep(400);

		const genClicked = await page.evaluate(() => {
			const btns = Array.from(document.querySelectorAll('[data-panel="essentialSound"] button')) as HTMLElement[];
			const b = btns.find((x) => x.innerText.includes('Generate Keyframes'));
			if (!b) return false;
			b.click();
			return true;
		});
		if (!genClicked) throw new Error('Essential Sound Generate Keyframes button not found');
		await page.waitForFunction(
			() => {
				const msg = (document.querySelector('[data-panel="essentialSound"] .es-msg') as HTMLElement | null)?.innerText ?? '';
				return msg.includes('Generated ducking');
			},
			{ timeout: 25000 },
		);
		await sleep(400);

		const esMsg = await page.evaluate(() => (document.querySelector('[data-panel="essentialSound"] .es-msg') as HTMLElement | null)?.innerText ?? '');
		const status = await page.evaluate(() => (document.querySelector('.statusbar .sb-status') as HTMLElement | null)?.innerText ?? '');
		console.log(`UI Pass 2: Essential Sound -> "${esMsg}" | status="${status}"`);
	} finally {
		await browser.close();
	}
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
