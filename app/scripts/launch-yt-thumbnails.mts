/**
 * Generates 3 distinct, high-CTR 1280x720 YouTube Test & Compare thumbnails in "Obsidian Studio" aesthetic
 * from real extracted 1080p video frames + Chromium 2x oversampled typography/lighting, plus a 160x90
 * mobile squint-test & bottom-right timestamp safe-zone audit sheet.
 *
 * Outputs:
 *   D:\ChumpsLabStudio\renders\launch\thumbnails\launch-yt-thumb-{a,b,c}.png (lossless masters)
 *   docs\assets\launch-yt-thumb-{a,b,c}.jpg (< 2 MB YouTube-ready JPEG)
 *   D:\ChumpsLabStudio\cache\launch-yt\review\thumb-squint-test.jpg
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-thumbnails.mts
 */
import puppeteer, { type Page } from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ASSETS = path.resolve('..', 'docs', 'assets');
const OUT_PNG_DIR = 'D:/ChumpsLabStudio/renders/launch/thumbnails';
const REVIEW_DIR = 'D:/ChumpsLabStudio/cache/launch-yt/review';
const STILLS_DIR = 'D:/ChumpsLabStudio/cache/launch-yt/thumb-sources';
const FONT_DISPLAY = path.resolve('..', 'engine/public/fonts/archivo-black-latin-400-normal.woff2');
const FONT_BODY = path.resolve('..', 'engine/public/fonts/inter-latin-800-normal.woff2');

const RAW_MP4 = 'D:/ChumpsLabStudio/projects/launch-chumps-lab-studio/media/showcase-raw.mp4';
const GPU_MP4 = 'D:/ChumpsLabStudio/renders/launch/chumps-lab-studio-launch-youtube-1080p-gpu.mp4';

function fontUri(p: string): string {
	return `data:font/woff2;base64,${readFileSync(p).toString('base64')}`;
}

function imgUri(p: string): string {
	return `data:image/jpeg;base64,${readFileSync(p).toString('base64')}`;
}

function extractFrameFrom(src: string, tSec: number, outJpg: string) {
	mkdirSync(path.dirname(outJpg), { recursive: true });
	const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(tSec), '-i', src, '-frames:v', '1', '-q:v', '2', outJpg], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`ffmpeg extractFrame ${tSec}s failed: ${r.stderr}`);
}

function extractFrame(tSec: number, outJpg: string) {
	extractFrameFrom(GPU_MP4, tSec, outJpg);
}

const FONT_CSS = () => `
@font-face { font-family: 'DisplayFont'; src: url('${fontUri(FONT_DISPLAY)}') format('woff2'); font-weight: 400; font-style: normal; }
@font-face { font-family: 'BodyFont'; src: url('${fontUri(FONT_BODY)}') format('woff2'); font-weight: 800; font-style: normal; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 1280px; height: 720px; overflow: hidden; background: #090B10; font-family: 'BodyFont', sans-serif; color: #F5F7FA; }
`;

function htmlVariantA(rawFrameUri: string, editedFrameUri: string): string {
	// Dramatic 50/50 Before -> After Transformation split + crisp glowing center bar + giant "LOCAL AI" hook
	return `<!doctype html><html><head><style>${FONT_CSS()}
.wrap { position: relative; width: 1280px; height: 720px; overflow: hidden; }
.left { position: absolute; left: 0; top: 0; width: 51%; height: 100%; overflow: hidden; }
.left img { width: 1280px; height: 720px; object-fit: cover; filter: saturate(0.24) brightness(0.40) contrast(1.06); }
.right { position: absolute; right: 0; top: 0; width: 49%; height: 100%; overflow: hidden; }
.right img { position: absolute; right: 0; top: -10%; width: 1280px; height: 120%; object-fit: cover; filter: saturate(1.24) brightness(1.08) contrast(1.12); }
.shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(9,11,16,0.72) 0%, rgba(9,11,16,0.18) 45%, rgba(9,11,16,0.84) 100%); }
.divider { position: absolute; left: 51%; top: 0; bottom: 0; width: 10px; background: #F5B82E; transform: translateX(-50%); box-shadow: 0 0 38px rgba(245,184,46,0.95), 0 0 12px #F5B82E; z-index: 5; }
.knob { position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); width: 64px; height: 64px; border-radius: 50%; background: #F5B82E; border: 6px solid #090B10; display: flex; align-items: center; justify-content: center; font-size: 30px; font-weight: 900; color: #090B10; box-shadow: 0 8px 30px rgba(0,0,0,0.8); }
.tag-l { position: absolute; top: 34px; left: 38px; background: rgba(17,22,34,0.92); border: 2px solid #FB7185; color: #FDA4AF; padding: 10px 22px; border-radius: 12px; font-size: 26px; letter-spacing: 1.5px; z-index: 6; }
.tag-r { position: absolute; top: 34px; right: 38px; background: #34D399; color: #090B10; padding: 10px 22px; border-radius: 12px; font-size: 26px; font-weight: 900; letter-spacing: 1.2px; box-shadow: 0 8px 28px rgba(52,211,153,0.4); z-index: 6; }
.title { position: absolute; left: 42px; right: 200px; bottom: 42px; z-index: 8; }
.kicker { display: inline-block; background: #38BDF8; color: #090B10; padding: 8px 18px; border-radius: 10px; font-size: 26px; letter-spacing: 1.4px; margin-bottom: 14px; }
.hero { font-family: 'DisplayFont', sans-serif; font-size: 118px; line-height: 0.94; letter-spacing: -2px; text-shadow: 0 10px 32px rgba(0,0,0,0.95), 0 0 4px #090B10; }
.hero .hl { color: #F5B82E; }
</style></head><body><div class="wrap">
	<div class="left"><img src="${rawFrameUri}" /></div>
	<div class="right"><img src="${editedFrameUri}" /></div>
	<div class="shade"></div>
	<div class="divider"><div class="knob">↔</div></div>
	<div class="tag-l">RAW CAPTURE</div>
	<div class="tag-r">NO CLOUD AI</div>
	<div class="title">
		<div class="kicker">OPEN SOURCE WORKFLOW · 100% LOCAL</div>
		<div class="hero">RAW <span class="hl">→ PRO EDIT</span></div>
	</div>
</div></body></html>`;
}

function htmlVariantB(timelineScopeUri: string): string {
	// High-contrast Obsidian Studio workstation close-up + glowing amber headline top-left + angled UI card
	return `<!doctype html><html><head><style>${FONT_CSS()}
.wrap { position: relative; width: 1280px; height: 720px; background: radial-gradient(circle at 74% 48%, rgba(56,189,248,0.22), transparent 52%), radial-gradient(circle at 22% 72%, rgba(245,184,46,0.18), transparent 46%), #090B10; overflow: hidden; }
.grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(36,46,66,0.32) 1px, transparent 1px), linear-gradient(90deg, rgba(36,46,66,0.32) 1px, transparent 1px); background-size: 48px 48px; opacity: 0.5; }
.ui-card { position: absolute; right: -34px; top: 58px; width: 830px; height: 500px; border-radius: 22px; overflow: hidden; border: 3.5px solid #38BDF8; box-shadow: 0 28px 80px rgba(0,0,0,0.9), 0 0 44px rgba(56,189,248,0.38); transform: perspective(1200px) rotateY(-8deg) rotateZ(-1.5deg); }
.ui-card img { width: 100%; height: 116%; object-fit: cover; object-position: left top; filter: contrast(1.1) saturate(1.22) brightness(1.08); }
.left-glow { position: absolute; inset: 0; background: linear-gradient(95deg, #090B10 34%, rgba(9,11,16,0.82) 52%, transparent 74%); }
.copy { position: absolute; left: 48px; top: 56px; width: 610px; z-index: 6; }
.pill { display: inline-block; background: #111622; border: 2.5px solid #F5B82E; color: #F5B82E; padding: 9px 20px; border-radius: 999px; font-size: 24px; letter-spacing: 1.5px; margin-bottom: 24px; }
.hero { font-family: 'DisplayFont', sans-serif; font-size: 110px; line-height: 0.94; letter-spacing: -2px; text-shadow: 0 12px 30px rgba(0,0,0,0.95); }
.hero .hl { color: #F5B82E; }
.hero .cy { color: #38BDF8; }
.sub { margin-top: 26px; font-size: 32px; color: #E2E8F0; background: rgba(17,22,34,0.88); border-left: 6px solid #F5B82E; padding: 12px 20px; border-radius: 0 12px 12px 0; display: inline-block; }
</style></head><body><div class="wrap">
	<div class="grid"></div>
	<div class="ui-card"><img src="${timelineScopeUri}" /></div>
	<div class="left-glow"></div>
	<div class="copy">
		<div class="pill">CHUMPS LAB STUDIO</div>
		<div class="hero">EDIT IN <span class="hl">MINUTES</span></div>
		<div class="sub">Premiere Timeline · Local Qwen4</div>
	</div>
</div></body></html>`;
}

function htmlVariantC(qwenUiUri: string, redactUiUri: string): string {
	// Crisp curiosity-gap dual reveal showing real Qwen4-35B Assistant + Redaction / Smart Zoom with clean "ZERO CLOUD" punch
	return `<!doctype html><html><head><style>${FONT_CSS()}
.wrap { position: relative; width: 1280px; height: 720px; background: radial-gradient(circle at 65% 28%, rgba(245,184,46,0.22), transparent 50%), radial-gradient(circle at 30% 80%, rgba(56,189,248,0.2), transparent 50%), #090B10; overflow: hidden; }
.bg { position: absolute; inset: 0; opacity: 0.25; }
.bg img { width: 100%; height: 100%; object-fit: cover; filter: blur(6px) saturate(1.1); }
.card-main { position: absolute; right: 42px; top: 44px; width: 700px; height: 420px; border-radius: 20px; overflow: hidden; border: 3.5px solid #F5B82E; box-shadow: 0 24px 70px rgba(0,0,0,0.92), 0 0 36px rgba(245,184,46,0.34); z-index: 4; }
.card-main img { width: 100%; height: 114%; object-fit: cover; object-position: right top; filter: contrast(1.08) brightness(1.08); }
.card-sub { position: absolute; left: 48px; bottom: 48px; width: 520px; height: 280px; border-radius: 18px; overflow: hidden; border: 3px solid #34D399; box-shadow: 0 18px 50px rgba(0,0,0,0.92), 0 0 28px rgba(52,211,153,0.35); z-index: 5; }
.card-sub img { width: 100%; height: 124%; object-fit: cover; object-position: center 14%; filter: contrast(1.08) saturate(1.15); transform: translateY(-6%); }
.overlay-grad { position: absolute; inset: 0; background: linear-gradient(110deg, rgba(9,11,16,0.96) 28%, rgba(9,11,16,0.5) 60%, rgba(9,11,16,0.22) 100%); z-index: 3; }
.copy { position: absolute; left: 48px; top: 46px; width: 520px; z-index: 8; }
.badge { display: inline-block; background: #38BDF8; color: #090B10; font-size: 26px; font-weight: 900; padding: 8px 18px; border-radius: 10px; letter-spacing: 1px; margin-bottom: 18px; }
.hero { font-family: 'DisplayFont', sans-serif; font-size: 106px; line-height: 0.94; letter-spacing: -2px; text-shadow: 0 10px 28px rgba(0,0,0,0.95); }
.hero .hl { color: #F5B82E; }
.badge-sub { position: absolute; left: 66px; bottom: 298px; background: #34D399; color: #090B10; padding: 6px 14px; border-radius: 8px; font-size: 20px; font-weight: 900; z-index: 9; box-shadow: 0 6px 18px rgba(0,0,0,0.6); }
</style></head><body><div class="wrap">
	<div class="bg"><img src="${qwenUiUri}" /></div>
	<div class="overlay-grad"></div>
	<div class="card-main"><img src="${qwenUiUri}" /></div>
	<div class="card-sub"><img src="${redactUiUri}" /></div>
	<div class="badge-sub">AUTO-REDACTED &amp; ZOOMED</div>
	<div class="copy">
		<div class="badge">QWEN 4 · 35B LOCAL</div>
		<div class="hero">ZERO <span class="hl">CLOUD</span></div>
	</div>
</div></body></html>`;
}

async function renderThumb(page: Page, html: string, name: string) {
	await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
	await page.setContent(html, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	const png = path.join(OUT_PNG_DIR, `${name}.png`);
	const jpg = path.join(ASSETS, `${name}.jpg`);
	await page.screenshot({ path: png });
	const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', png, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '2', jpg], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`ffmpeg jpeg failed for ${name}: ${r.stderr}`);
	console.log(`Rendered thumbnail -> ${jpg} & ${png}`);
}

async function buildSquintTest(page: Page, names: string[]) {
	const items = names
		.map((n) => {
			const src = imgUri(path.join(ASSETS, `${n}.jpg`));
			return `<div class="cell">
				<div class="lbl">${n} (160×90 mobile squint + YouTube timecode safe zone)</div>
				<div class="row">
					<div class="mob"><img src="${src}" /><span class="dur">5:39</span></div>
					<div class="desk"><img src="${src}" /><span class="dur">5:39</span></div>
				</div>
			</div>`;
		})
		.join('');
	const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#0f172a;color:#f8fafc;font-family:Inter,sans-serif;width:1200px;">
		<h2 style="margin:0 0 16px;">YouTube Test &amp; Compare — Squint &amp; Safe-Zone Audit</h2>
		<style>
			.cell { margin-bottom: 20px; background: #1e293b; padding: 14px; border-radius: 12px; }
			.lbl { font-size: 15px; font-weight: 700; margin-bottom: 10px; color: #fbbf24; }
			.row { display: flex; gap: 24px; align-items: flex-end; }
			.mob { position: relative; width: 160px; height: 90px; border-radius: 8px; overflow: hidden; border: 1px solid #475569; }
			.desk { position: relative; width: 480px; height: 270px; border-radius: 10px; overflow: hidden; border: 1px solid #475569; }
			img { width: 100%; height: 100%; object-fit: cover; display: block; }
			.dur { position: absolute; right: 5px; bottom: 5px; background: rgba(0,0,0,0.85); color: #fff; font-size: 11px; font-weight: 700; padding: 2px 5px; border-radius: 4px; }
			.desk .dur { right: 8px; bottom: 8px; font-size: 14px; padding: 3px 7px; }
		</style>
		${items}
	</body></html>`;
	await page.setViewport({ width: 1200, height: 1050, deviceScaleFactor: 1 });
	await page.setContent(html, { waitUntil: 'load' });
	const out = path.join(REVIEW_DIR, 'thumb-squint-test.jpg');
	await page.screenshot({ path: out, type: 'jpeg', quality: 92 });
	console.log(`Rendered squint-test sheet -> ${out}`);
}

async function main() {
	mkdirSync(OUT_PNG_DIR, { recursive: true });
	mkdirSync(ASSETS, { recursive: true });
	mkdirSync(REVIEW_DIR, { recursive: true });
	mkdirSync(STILLS_DIR, { recursive: true });

	// Extract crisp 1080p frames directly from the final GPU video!
	const fRaw = path.join(STILLS_DIR, 'raw.jpg');
	const fEdited = path.join(STILLS_DIR, 'edited.jpg');
	const fScopes = path.join(STILLS_DIR, 'scopes.jpg');
	const fQwen = path.join(STILLS_DIR, 'qwen.jpg');
	const fRedact = path.join(STILLS_DIR, 'redact.jpg');

	extractFrameFrom(RAW_MP4, 2.0, fRaw); // clean raw capture with zero bottom captions
	extractFrame(108.0, fEdited); // crisp Smart Zoom highlight + Zoom & Focus panel
	extractFrame(244.5, fScopes); // Color workspace with 4 Lumetri scopes
	extractFrame(185.8, fQwen); // Qwen4-35B-A3B Assistant edit + Apply + FOR LOOP (pre-seek, no Buffering chip)
	extractFrame(140.5, fRedact); // Lookalike masked IDE Preview

	const browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox'],
	});
	try {
		const page = await browser.newPage();
		await renderThumb(page, htmlVariantA(imgUri(fRaw), imgUri(fEdited)), 'launch-yt-thumb-a');
		await renderThumb(page, htmlVariantB(imgUri(fScopes)), 'launch-yt-thumb-b');
		await renderThumb(page, htmlVariantC(imgUri(fQwen), imgUri(fRedact)), 'launch-yt-thumb-c');
		await buildSquintTest(page, ['launch-yt-thumb-a', 'launch-yt-thumb-b', 'launch-yt-thumb-c']);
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
