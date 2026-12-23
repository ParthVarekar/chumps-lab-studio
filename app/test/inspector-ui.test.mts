/**
 * Pre-Export Inspector UI suite (T-0043):
 *   1. Unit checks: non-overlapping track packing across simultaneous masks (`buildApplyMaskOps`) and
 *      live review summary / undo state (`summarizeInspector`, `collectLiveAppliedIds`).
 *   2. Live browser E2E check in Puppeteer against an ephemeral Studio server and a `_qa-inspector-*`
 *      project containing the synthetic secrets clip from T-0027.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/inspector-ui.test.mts
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import puppeteer, { type Page } from 'puppeteer-core';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence } from '@cls/engine/src/seq/schema';
import { buildMaskOps, pickMaskTrack } from '../server/redact';
import { writeStudio } from '../server/studio';
import { applySeqOps } from '../shared/seqops';
import {
	buildApplyMaskOps,
	collectLiveAppliedIds,
	summarizeInspector,
	type RedactProposal,
	type RedactScanResult,
} from '../src/pro/panels/InspectorPanel';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const SIDECAR_DIR = path.join(REPO_ROOT, 'sidecar');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const TMP_DIR = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_DIR, { recursive: true });

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

// Assemble synthetic test tokens at runtime so static secret scanners never flag test source.
const TOK_AWS = 'AK' + 'IAIOSFODNN7EXAMPL9';
const TOK_OPENAI = 'sk-' + 'proj-' + 'AbCdEf1234567890ZyXwVu9876543210';
const TOK_STRIPE = 'sk_' + 'live_' + '51AbCdEf1234567890GhIjKl';
const TOK_EMAIL = 'founder' + '@acme-saas.io';
const BLOCKLIST_TERM = 'FalconInternalSecret42';

// ------------------------------------------------------------------ 1. Pure unit checks
{
	const p0 = emptyProject('InspectorUnit', 1920, 1080, 30);
	const setup = applySeqOps(p0, [
		{ op: 'add_item', item: { id: 'i1', name: 'clip.mp4', kind: 'video', path: 'media/clip.mp4', duration: 6, width: 1920, height: 1080, fps: 30, hasAudio: false, hasVideo: true } },
		{ op: 'place', itemId: 'i1', at: 0, srcIn: 0, srcOut: 6, video: 'V1', audio: null },
	]);
	const seq = activeSequence(setup.project);
	const initialTrack = pickMaskTrack(seq, 0, 3);
	const styles = ['blur', 'pixelate', 'solid', 'lookalike'] as const;
	const proposals: RedactProposal[] = [0, 1, 2].map((idx) => ({
		id: `red${idx + 1}`,
		clipId: 'c1',
		itemId: 'i1',
		detector: idx === 2 ? 'email' : 'aws_access_key',
		label: idx === 2 ? 'Email Address' : 'AWS Access Key',
		group: idx === 2 ? 'possible_pii' : 'likely_secret',
		groupLabel: idx === 2 ? 'Possible PII' : 'Likely secret',
		confidence: idx === 2 ? 0.65 : 0.96,
		preview: `mask***${idx}`,
		lookalike: idx === 2 ? 'dev@example.com' : 'AKIAEXAMPLE',
		start: 0.5,
		end: 2.5,
		srcStart: 0.5,
		srcEnd: 2.5,
		box: { x: 10, y: 20 + idx * 12, w: 30, h: 6 },
		thumb: null,
		defaultStyle: 'blur',
		opsByStyle: Object.fromEntries(
			styles.map((st) => [
				st,
				buildMaskOps(
					{
						seqId: seq.id,
						track: initialTrack,
						start: 0.5,
						duration: 2.0,
						label: `Item ${idx}`,
						lookalike: 'REDACT',
						box: { x: 10, y: 20 + idx * 12, w: 30, h: 6 },
						seqWidth: seq.width,
						seqHeight: seq.height,
					},
					st,
				),
			]),
		) as RedactProposal['opsByStyle'],
	}));

	const batch = buildApplyMaskOps(seq, proposals, { red1: 'solid', red2: 'pixelate', red3: 'lookalike' });
	check(batch.count === 3, `buildApplyMaskOps scheduled 3 simultaneous masks (got ${batch.count})`);
	const applied = applySeqOps(setup.project, batch.ops, 'user');
	check(applied.notes.every((n) => n.ok), `all batched ops succeeded: ${applied.notes.map((n) => n.message).join(' | ')}`);
	const seqAfter = activeSequence(applied.project);
	const overlayClips = seqAfter.videoTracks.slice(1).flatMap((t) => t.clips);
	check(overlayClips.length === 3, `no overlapping mask overwritten (3 overlay clips kept, got ${overlayClips.length})`);

	const scanMock: RedactScanResult = {
		seq: seq.id,
		scannedSeconds: 6,
		clipCount: 1,
		disclaimer: 'Assistive review aid only — not a guarantee.',
		summary: { total: 3, likelySecret: 2, possiblePii: 1 },
		proposals,
	};
	const sumPending = summarizeInspector(scanMock, { red1: 'pending', red2: 'pending', red3: 'pending' }, new Set());
	check(sumPending.unreviewedLikelySecret === 2 && sumPending.unreviewedPossiblePii === 1, 'summarizeInspector counts unreviewed items by group');

	const appliedMap: Record<string, string> = {};
	for (const { proposalId, opIndex } of batch.proposalClipOpIndices) {
		const id = applied.notes[opIndex]?.id;
		if (id) appliedMap[proposalId] = id;
	}
	const liveAfter = collectLiveAppliedIds(seqAfter, appliedMap);
	const liveBefore = collectLiveAppliedIds(seq, appliedMap);
	check(liveAfter.size === 3 && liveBefore.size === 0, 'collectLiveAppliedIds tracks presence and reverts when undone');
}

// ------------------------------------------------------------------ 2. Live Browser E2E on _qa-inspector-* copy
function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, '127.0.0.1', () => {
			const addr = srv.address();
			const p = typeof addr === 'object' && addr ? addr.port : 0;
			srv.close(() => resolve(p));
		});
		srv.on('error', reject);
	});
}

async function waitForServer(baseUrl: string, timeoutMs = 20000): Promise<void> {
	const t0 = Date.now();
	while (Date.now() - t0 < timeoutMs) {
		try {
			const r = await fetch(`${baseUrl}/api/v2/schema`, { headers: { 'X-Studio': '1' } });
			if (r.ok) return;
		} catch {
			// Wait for server startup
		}
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`Timed out waiting for Studio server at ${baseUrl}`);
}

const qaDir = path.join(PROJECTS_DIR, `_qa-inspector-${Date.now().toString(36)}`);
let serverProc: ChildProcess | null = null;
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

try {
	mkdirSync(path.join(qaDir, 'media'), { recursive: true });
	const rawMp4 = path.join(qaDir, 'media', 'secrets_raw.mp4');
	const videoAbs = path.join(qaDir, 'media', 'secrets.webm');

	// Generate synthetic 1080p clip matching T-0027 (AWS, OpenAI, Stripe, Email, Blocklist),
	// then transcode to VP8 WebM so Chrome <video> and Remotion Player decode frames with zero errors.
	const genPy = [
		'from pathlib import Path; import cv2, numpy as np; from PIL import Image, ImageDraw, ImageFont',
		`out = Path(${JSON.stringify(rawMp4)})`,
		'font = next((ImageFont.truetype(p, 38) for p in [r"C:\\Windows\\Fonts\\consola.ttf", r"C:\\Windows\\Fonts\\cour.ttf"] if Path(p).is_file()), ImageFont.load_default())',
		`s0 = ["AWS_ACCESS_KEY_ID=" + ${JSON.stringify(TOK_AWS)}, "OPENAI_API_KEY=" + ${JSON.stringify(TOK_OPENAI)}]`,
		`s1 = ["STRIPE_SECRET_KEY=" + ${JSON.stringify(TOK_STRIPE)}, "Owner: " + ${JSON.stringify(TOK_EMAIL)}, "Tag: " + ${JSON.stringify(BLOCKLIST_TERM)}]`,
		'w = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), 10, (1920, 1080))',
		'assert w.isOpened()',
		'for bg, lines in [((20,24,34), s0), ((24,30,24), s1)]:',
		'  img = Image.new("RGB", (1920, 1080), bg)',
		'  d = ImageDraw.Draw(img)',
		'  y = 260',
		'  for line in lines:',
		'    d.text((120, y), line, font=font, fill=(242, 246, 250))',
		'    y += 130',
		'  bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)',
		'  for _ in range(30): w.write(bgr)',
		'w.release()',
	].join('\n');
	const gen = spawnSync('uv', ['run', '--no-sync', 'python', '-c', genPy], {
		cwd: SIDECAR_DIR,
		env: { ...process.env, CLS_OFFLINE: '1', TEMP: TMP_DIR, TMP: TMP_DIR },
		encoding: 'utf8',
		windowsHide: true,
	});
	check(gen.status === 0 && existsSync(rawMp4), `generated raw clip: ${gen.stderr}`);
	const enc = spawnSync(
		ffmpegPath(),
		['-y', '-hide_banner', '-loglevel', 'error', '-i', rawMp4, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2M', '-pix_fmt', 'yuv420p', videoAbs],
		{ encoding: 'utf8', windowsHide: true },
	);
	rmSync(rawMp4, { force: true });
	check(enc.status === 0 && existsSync(videoAbs), `encoded Chrome-playable clip for live UI E2E: ${enc.stderr}`);

	const proj0 = emptyProject('InspectorLiveQA', 1920, 1080, 30);
	const setup = applySeqOps(proj0, [
		{ op: 'add_item', item: { id: 'i1', name: 'secrets.webm', kind: 'video', path: 'media/secrets.webm', duration: 6, width: 1920, height: 1080, fps: 10, hasAudio: false, hasVideo: true } },
		{ op: 'place', itemId: 'i1', at: 2.0, srcIn: 0, srcOut: 6, video: 'V1', audio: null },
	]);
	check(setup.notes.every((n) => n.ok), 'placed synthetic video at t=2.0 s');
	writeStudio(qaDir, setup.project);

	const port = await freePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	serverProc = spawn(process.execPath, [TSX_CLI, 'server/main.ts'], {
		cwd: APP_DIR,
		env: { ...process.env, CLS_WEB_PORT: String(port), CLS_OFFLINE: '1', HF_HUB_OFFLINE: '1', TEMP: TMP_DIR, TMP: TMP_DIR },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	});
	await waitForServer(baseUrl, 25000);

	browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
		defaultViewport: { width: 1520, height: 920 },
	});
	const page: Page = await browser.newPage();
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(String(e)));
	page.on('console', (m) => {
		if (m.type() === 'error' && !/404/.test(m.text())) pageErrors.push(m.text());
	});

	await page.goto(`${baseUrl}/index.html?project=${encodeURIComponent(qaDir)}`, { waitUntil: 'load' });
	await page.waitForSelector('.pro-app .tl-clip', { timeout: 25000 });
	await page.waitForSelector('[data-testid="header-inspector-btn"]', { timeout: 10000 });

	// Open Pre-Export Inspector panel from header
	await page.click('[data-testid="header-inspector-btn"]');
	await page.waitForSelector('[data-testid="inspector-panel"]', { timeout: 10000 });
	const disclaimerText = await page.$eval('[data-testid="inspector-disclaimer"]', (el) => el.textContent ?? '');
	check(/can miss things/i.test(disclaimerText) && /yourself/i.test(disclaimerText), `disclaimer shown: "${disclaimerText}"`);

	// Enter custom blocklist term and scan sequence
	await page.click('[data-testid="inspector-blocklist"]');
	await page.type('[data-testid="inspector-blocklist"]', BLOCKLIST_TERM);
	await page.click('[data-testid="inspector-scan-btn"]');
	await page.waitForSelector('[data-testid="inspector-item"]', { timeout: 90000 });

	const scanDom = await page.evaluate(() => {
		const items = Array.from(document.querySelectorAll('[data-testid="inspector-item"]')).map((el) => ({
			id: el.getAttribute('data-proposal-id'),
			group: el.getAttribute('data-group'),
			status: el.getAttribute('data-status'),
			thumb: (el.querySelector('img.insp-thumb') as HTMLImageElement | null)?.src ?? '',
			tc: el.querySelector('.insp-tc')?.textContent ?? '',
			text: el.textContent ?? '',
		}));
		return {
			bodyText: document.body.innerText,
			hasLikelyGroup: !!document.querySelector('[data-group="likely_secret"]'),
			hasPiiGroup: !!document.querySelector('[data-group="possible_pii"]'),
			items,
		};
	});

	check(scanDom.hasLikelyGroup && scanDom.hasPiiGroup, 'proposals grouped under Likely secret and Possible PII');
	check(scanDom.items.length >= 5, `rendered >= 5 proposals (got ${scanDom.items.length})`);
	check(scanDom.items.every((it) => it.thumb.startsWith('data:image/jpeg;base64,')), 'every proposal shows a JPEG thumbnail');
	check(scanDom.items.every((it) => /^\d\d:\d\d, \d/.test(it.tc)), 'every proposal says when, and for how long');
	for (const secret of [TOK_AWS, TOK_OPENAI, TOK_STRIPE, TOK_EMAIL, BLOCKLIST_TERM]) {
		check(!scanDom.bodyText.includes(secret), 'no unmasked secret/PII literal appears in rendered DOM text');
	}

	// Jump to playhead test
	const jumpButtons = await page.$$('[data-testid="inspector-jump"]');
	check(jumpButtons.length >= 5, 'jump-to-playhead button rendered per item');
	await jumpButtons[jumpButtons.length - 1].click();
	const timeAfterJump = await page.evaluate(() => (window as unknown as { __ed: { getState: () => { time: number } } }).__ed.getState().time);
	check(timeAfterJump >= 2.0, `jump button moved playhead into clip (time=${timeAfterJump})`);

	// Open Export Mode -> confirm unreviewed Likely secret warning blocks unconfirmed export
	await page.click('.header button.hd-btn.primary');
	await page.waitForSelector('[data-testid="export-secret-warning"]', { timeout: 10000 });
	await page.click('.ex-foot button.btn.primary.big');
	await page.waitForSelector('[data-testid="export-confirm-warning"]', { timeout: 5000 });
	const exportingStarted = await page.evaluate(() => !!(window as unknown as { __ed: { getState: () => { exporting: unknown } } }).__ed.getState().exporting);
	check(!exportingStarted, 'export confirmation guard prevents immediate export while Likely secrets remain unreviewed');

	// Switch to Inspector tab inside Export Mode
	await page.click('[data-testid="export-inspector-tab"]');
	await page.waitForSelector('.ex-inspector-wrap [data-testid="inspector-panel"]', { timeout: 10000 });

	// Change mask styles across items (blur, pixelate, solid, lookalike) and reject Possible PII item
	await page.evaluate(() => {
		const root = document.querySelector('.ex-inspector-wrap');
		if (!root) return;
		const selects = Array.from(root.querySelectorAll('[data-testid="inspector-style"]')) as HTMLSelectElement[];
		const choices = ['blur', 'pixelate', 'solid', 'lookalike'];
		selects.forEach((sel, i) => {
			const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
			setter?.call(sel, choices[i % choices.length]);
			sel.dispatchEvent(new Event('change', { bubbles: true }));
		});
	});
	const piiRejectBtn = await page.$('.ex-inspector-wrap [data-group="possible_pii"] [data-testid="inspector-reject"]');
	assert.ok(piiRejectBtn, 'found Reject button in Possible PII group');
	await piiRejectBtn.click();

	// Accept all in "Likely secret" group
	await page.click('.ex-inspector-wrap [data-testid="inspector-accept-group-likely_secret"]');
	const likelyCount = await page.$$eval('.ex-inspector-wrap [data-group="likely_secret"][data-testid="inspector-item"]', (els) => {
		return els.filter((e) => e.getAttribute('data-status') === 'accepted').length;
	});
	check(likelyCount >= 4, `Accept all in group marked ${likelyCount} Likely secret items accepted`);

	const beforeApply = await page.evaluate(() => {
		const s = (window as unknown as { __ed: { getState: () => any } }).__ed.getState();
		const seq = s.project.sequences[0];
		const clips = [...seq.videoTracks, ...seq.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0);
		return { rev: s.rev as number, clips };
	});

	await page.click('.ex-inspector-wrap [data-testid="inspector-apply-btn"]');
	await page.waitForFunction(
		(prevRev: number) => (window as unknown as { __ed: { getState: () => { rev: number } } }).__ed.getState().rev > prevRev,
		{ timeout: 10000 },
		beforeApply.rev,
	);
	await page.waitForFunction(() => !document.querySelector('[data-testid="export-secret-warning"]'), { timeout: 10000 });

	const afterApply = await page.evaluate(() => {
		const s = (window as unknown as { __ed: { getState: () => any } }).__ed.getState();
		const seq = s.project.sequences[0];
		const clips = [...seq.videoTracks, ...seq.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0);
		return { rev: s.rev as number, clips };
	});
	check(afterApply.rev === beforeApply.rev + 1, `applied ${likelyCount} masks in strictly 1 undo step (rev ${beforeApply.rev} -> ${afterApply.rev})`);
	check(afterApply.clips === beforeApply.clips + likelyCount, `all ${likelyCount} accepted masks survived without track collisions (${beforeApply.clips} -> ${afterApply.clips})`);

	// One undo removes all applied masks at once and restores the unapplied-masks export warning
	await page.evaluate(async () => {
		await (window as unknown as { __ed: { getState: () => { undo: () => Promise<void> } } }).__ed.getState().undo();
	});
	await page.waitForSelector('[data-testid="export-unapplied-warning"]', { timeout: 10000 });
	const afterUndoClips = await page.evaluate(() => {
		const s = (window as unknown as { __ed: { getState: () => any } }).__ed.getState();
		const seq = s.project.sequences[0];
		return [...seq.videoTracks, ...seq.audioTracks].reduce((n: number, t: any) => n + t.clips.length, 0) as number;
	});
	check(afterUndoClips === beforeApply.clips, `1 undo removed all applied masks cleanly (${afterUndoClips} === ${beforeApply.clips})`);
	check(pageErrors.length === 0, `zero page/console errors in live browser E2E (got ${pageErrors.length}: ${pageErrors.join(' | ')})`);
} finally {
	await browser?.close().catch(() => undefined);
	if (serverProc && serverProc.exitCode === null) {
		try {
			serverProc.kill();
		} catch {
			// Ignore kill errors on shutdown
		}
	}
	try {
		rmSync(qaDir, { recursive: true, force: true });
	} catch {
		// Best effort cleanup
	}
}

console.log(`inspector-ui.test.mts: ${passed} checks passed`);
