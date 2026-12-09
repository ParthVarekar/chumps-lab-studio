/**
 * Interactive headless Chrome UI pass on `launch-chumps-lab-studio` (port 4174):
 *  1. Sets track A2 volume to -16 dB so Essential Sound ducking keyframes (0 dB / -12 dB) sit cleanly under voice.
 *  2. Opens the project in headless Chrome, switches to Effects workspace, and clicks the Quick Effects `Flash` moment tile at t=79.32s.
 *  3. Switches to Audio workspace, selects the music clip on A2, and clicks Essential Sound -> Generate Keyframes to auto-duck music under Dialogue.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-ui-pass.mts
 */
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-chumps-lab-studio';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
	const opened = await fetch(`${BASE}/api/v2/open`, { method: 'POST', headers: H, body: JSON.stringify({ dir: DIR, reload: true }) }).then((r) => r.json());
	const seq = opened.project.sequences[0];
	const musicClip = seq.audioTracks[1]?.clips[0];
	if (!musicClip) throw new Error('Music clip on A2 not found');

	// Set A2 track volume to -16 dB and reset clip level to 0 dB before Essential Sound auto-ducking
	await fetch(`${BASE}/api/v2/ops`, {
		method: 'POST',
		headers: H,
		body: JSON.stringify({
			dir: DIR,
			author: 'user',
			note: 'Set A2 track volume to -16 dB for Essential Sound auto-ducking',
			ops: [
				{ op: 'set_track', seq: seq.id, id: 'A2', volume: -16 },
				{ op: 'set_param', seq: seq.id, id: musicClip.id, effect: 'volume', param: 'level', value: 0 },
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

		// 1. Place a Quick Effect (Flash moment at t=79.32s) via the Effects panel UI if not already present
		const hasFlash = opened.project.sequences[0].videoTracks.some((t: any) => t.clips.some((c: any) => c.name === 'Flash' && Math.abs(c.start - 79.17) < 0.5));
		if (!hasFlash) {
			await page.evaluate(() => {
				const tabs = Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[];
				tabs.find((t) => t.innerText.trim() === 'Effects')?.click();
			});
			await page.waitForSelector('[data-panel="effects"] .qe-tile', { timeout: 10000 });
			await page.evaluate(() => {
				const ed = (window as any).__ed.getState();
				ed.seek(79.32);
			});
			await sleep(300);

			// Expand Transitions & Moments if collapsed and click Flash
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
			if (!flashClicked) throw new Error('Quick Effects Flash tile not found in UI');
			await sleep(600);
			console.log('UI Pass 1: Clicked Quick Effects Flash tile at t=79.32s');
		} else {
			console.log('UI Pass 1: Flash clip already placed at ~79.2s');
		}

		// 2. Switch to Audio workspace, select music clip on A2, and run Essential Sound Auto-Ducking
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
				const msg = document.querySelector('[data-panel="essentialSound"] .es-msg')?.textContent ?? '';
				return msg.includes('Generated ducking');
			},
			{ timeout: 20000 },
		);
		const esMsg = await page.$eval('[data-panel="essentialSound"] .es-msg', (el) => el.textContent?.trim() ?? '');
		console.log('UI Pass 2:', esMsg);
	} finally {
		await browser.close().catch(() => undefined);
	}
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
