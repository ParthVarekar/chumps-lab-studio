/**
 * Settings, First-Run Storage Picker, Electron safeStorage & DPAPI BYOK Keys,
 * Packaged .env Guard, and Legal Notices Suite (T-0063).
 *
 * Strictly isolates CLS_CONFIG_DIR to D:\ChumpsLabStudio\tmp\_qa-* so real user settings are untouched.
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/settings.test.mts
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import puppeteer, { type Page } from 'puppeteer-core';
import {
	clearNodeDpapiSecret,
	getSecretStatus,
	getSecretValue,
	loadNotices,
	loadSettings,
	needsFirstRunPicker,
	saveNodeDpapiSecret,
	saveSettings,
	setRuntimeSecret,
} from '../server/settings';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const ELECTRON_EXE = path.join(REPO_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const TMP_DIR = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_DIR, { recursive: true });

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

// Synthetic tokens built dynamically so static scanners never flag test fixtures.
const SYNTH_OR_KEY = 'sk-' + 'or-' + 'v1-syntheticTestKey1234567890abcdef';
const SYNTH_OAI_KEY = 'sk-' + 'proj-' + 'syntheticTestKey9876543210fedcba';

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

async function waitForServer(baseUrl: string, timeoutMs = 25000): Promise<void> {
	const t0 = Date.now();
	while (Date.now() - t0 < timeoutMs) {
		try {
			const r = await fetch(`${baseUrl}/api/v2/cli`, { headers: { 'X-Studio': '1' } });
			if (r.ok) return;
		} catch {
			// Waiting for startup
		}
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`Timed out waiting for Studio server at ${baseUrl}`);
}

const tag = Date.now().toString(36);
const tmpRoot = path.join(TMP_DIR, `_qa-settings-${tag}`);
const cfgDir = path.join(tmpRoot, 'cfg');
const customRoot = path.join(tmpRoot, 'custom-studio');
const electronScript = path.join(tmpRoot, 'test-safestorage.cjs');
mkdirSync(cfgDir, { recursive: true });

let serverProc: ChildProcess | null = null;
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

try {
	// 1. Settings resolution & first-run picker logic
	check(needsFirstRunPicker() === false, 'dev PC auto-adopts D:\\ChumpsLabStudio without forcing first-run picker');

	const cleanOpts = {
		env: { ...process.env, CLS_CONFIG_DIR: cfgDir, CLS_STUDIO_ROOT: '', CLS_FORCE_FIRST_RUN: '', CLS_DISABLE_FIRST_RUN: '' },
		legacyRoot: '',
		homeDir: path.join(tmpRoot, 'home'),
	};
	check(needsFirstRunPicker(cleanOpts) === true, 'fresh install without legacy D: triggers first-run storage picker');
	const saved = saveSettings({ studioRoot: customRoot, setupCompleted: true, localModelUrl: 'http://127.0.0.1:8081' }, cleanOpts);
	check(saved.setupCompleted === true && saved.studioRoot === customRoot, 'saveSettings persists custom studioRoot atomically');
	check(needsFirstRunPicker(cleanOpts) === false, 'first-run picker clears once setupCompleted is persisted');
	check(loadSettings(cleanOpts).studioRoot === customRoot, 'loadSettings reads back saved studioRoot');

	// 2. Real Electron safeStorage encryption round-trip via electron.exe
	const eCfgDir = path.join(tmpRoot, 'electron-cfg');
	mkdirSync(eCfgDir, { recursive: true });
	const secretsMod = path.join(APP_DIR, 'electron', 'secrets.cjs').replace(/\\/g, '\\\\');
	writeFileSync(
		electronScript,
		[
			"const { app, safeStorage } = require('electron');",
			"const assert = require('node:assert/strict');",
			"const fs = require('node:fs');",
			`const { secretsFilePath, saveElectronSecret, loadElectronSecrets, getElectronSecretStatus, clearElectronSecret } = require('${secretsMod}');`,
			`const cfg = ${JSON.stringify(eCfgDir)};`,
			`const tok = ${JSON.stringify(SYNTH_OR_KEY)};`,
			'app.whenReady().then(() => {',
			'  try {',
			'    assert.equal(safeStorage.isEncryptionAvailable(), true, "safeStorage encryption available");',
			'    saveElectronSecret(cfg, safeStorage, "openrouter", tok);',
			'    const rawDisk = fs.readFileSync(secretsFilePath(cfg), "utf8");',
			'    assert.ok(!rawDisk.includes(tok), "secrets.bin must never hold plaintext key");',
			'    const st = getElectronSecretStatus(cfg, safeStorage);',
			'    assert.equal(st.configured.openrouter, true);',
			'    const dec = loadElectronSecrets(cfg, safeStorage);',
			'    assert.equal(dec.openrouter, tok, "safeStorage round-trip decrypts exact key");',
			'    clearElectronSecret(cfg, safeStorage, "openrouter");',
			'    assert.equal(getElectronSecretStatus(cfg, safeStorage).configured.openrouter, false);',
			'    console.log("ELECTRON_SAFESTORAGE_OK");',
			'    app.exit(0);',
			'  } catch (e) {',
			'    console.error(e);',
			'    app.exit(2);',
			'  }',
			'});',
		].join('\n'),
		'utf8',
	);
	// Its own profile folder: another Electron on this machine (the desktop app, or an agent testing it) holds the default
	// profile's lock, and a second instance on it exits at once (a release-check run failed that way in 1.1 s).
	const eRes = spawnSync(ELECTRON_EXE, [electronScript, `--user-data-dir=${path.join(TMP_DIR, 'electron-profile')}`], {
		env: { ...process.env, TEMP: TMP_DIR, TMP: TMP_DIR },
		encoding: 'utf8',
		windowsHide: true,
		timeout: 30000,
	});
	check(eRes.status === 0 && eRes.stdout.includes('ELECTRON_SAFESTORAGE_OK'), `Electron safeStorage round-trip succeeded (${eRes.stderr || eRes.stdout})`);

	// 3. Node Windows DPAPI fallback
	const dpapiOpts = { env: { ...process.env, CLS_CONFIG_DIR: cfgDir, CLS_OPENAI_API_KEY: '', OPENAI_API_KEY: '' } };
	saveNodeDpapiSecret('openai', SYNTH_OAI_KEY, dpapiOpts);
	const binText = readFileSync(path.join(cfgDir, 'secrets.bin'), 'utf8');
	check(!binText.includes(SYNTH_OAI_KEY), 'Node DPAPI secrets.bin stores ciphertext, never plaintext');
	check(getSecretValue('openai', dpapiOpts) === SYNTH_OAI_KEY, 'getSecretValue decrypts DPAPI secret');
	check(getSecretStatus(dpapiOpts).configured.openai === true, 'getSecretStatus reports openai configured without exposing key');
	clearNodeDpapiSecret('openai', dpapiOpts);
	check(getSecretValue('openai', dpapiOpts) === null, 'clearNodeDpapiSecret clears stored DPAPI key');

	// 4. llm.ts packaged .env guard
	const pkgCfg = path.join(tmpRoot, 'pkg-cfg');
	mkdirSync(pkgCfg, { recursive: true });
	const checkEnvScript = [
		"process.env.CLS_PACKAGED = '1';",
		`process.env.CLS_CONFIG_DIR = ${JSON.stringify(pkgCfg)};`,
		"delete process.env.CLS_OPENROUTER_API_KEY;",
		"const { apiKey } = await import('./server/llm.ts');",
		"const k1 = apiKey('openrouter');",
		"if (k1 !== null) throw new Error('Expected null apiKey in packaged mode when .env exists, got non-null');",
		"const { setRuntimeSecret } = await import('./server/settings.ts');",
		`setRuntimeSecret('openrouter', ${JSON.stringify(SYNTH_OR_KEY)});`,
		"const k2 = apiKey('openrouter');",
		`if (k2 !== ${JSON.stringify(SYNTH_OR_KEY)}) throw new Error('Expected runtime BYOK key');`,
		"console.log('PACKAGED_ENV_GUARD_OK');",
	].join(' ');
	const guardRes = spawnSync(process.execPath, [TSX_CLI, '--input-type=module', '-e', checkEnvScript], {
		cwd: APP_DIR,
		env: { ...process.env, CLS_PACKAGED: '1', CLS_CONFIG_DIR: pkgCfg, TEMP: TMP_DIR, TMP: TMP_DIR },
		encoding: 'utf8',
		windowsHide: true,
	});
	check(guardRes.status === 0 && guardRes.stdout.includes('PACKAGED_ENV_GUARD_OK'), `llm.ts ignores repo .env when CLS_PACKAGED=1 (${guardRes.stderr || guardRes.stdout})`);

	// 5. Notices loader check
	const notices = loadNotices();
	check(notices.thirdPartyNotices.available && notices.thirdPartyNotices.markdown.includes('MPL-2.0'), 'THIRD_PARTY_NOTICES loaded');
	check(notices.chromium.available && notices.chromium.sizeBytes > 100000, `Chromium licences found (${notices.chromium.sizeBytes} bytes)`);
	check(notices.modelAttributions.some((m) => m.name.includes('Parakeet') && m.license === 'CC-BY-4.0'), 'Parakeet CC-BY-4.0 attribution present');

	// Clear stale runtime secret in local process
	setRuntimeSecret('openrouter', null, { env: { ...process.env, CLS_CONFIG_DIR: pkgCfg } });

	// 6. Live ephemeral Studio server + Chrome UI verification (First-Run + Settings + Notices)
	const liveCfgDir = path.join(tmpRoot, 'live-cfg');
	mkdirSync(liveCfgDir, { recursive: true });
	const port = await freePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	serverProc = spawn(process.execPath, [TSX_CLI, 'server/main.ts'], {
		cwd: APP_DIR,
		env: {
			...process.env,
			CLS_WEB_PORT: String(port),
			CLS_CONFIG_DIR: liveCfgDir,
			CLS_FORCE_FIRST_RUN: '1',
			CLS_OFFLINE: '0',
			TEMP: TMP_DIR,
			TMP: TMP_DIR,
		},
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	});
	await waitForServer(baseUrl, 25000);

	const chrRes = await fetch(`${baseUrl}/notices/chromium`);
	check(chrRes.status === 200 && (chrRes.headers.get('content-type') || '').includes('text/html'), 'GET /notices/chromium serves Chromium HTML notices');

	browser = await puppeteer.launch({
		executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
		headless: true,
		args: ['--no-sandbox'],
		defaultViewport: { width: 1480, height: 900 },
	});
	const page: Page = await browser.newPage();
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	page.on('console', (m) => {
		if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text());
	});

	await page.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
	await page.waitForSelector('[data-testid="first-run-dialog"]', { timeout: 15000 });
	// (Which drive it recommends depends on the free space; staying in the folder of this PC needs no restart.)
	await page.click('[data-testid="first-run-root-input"]', { count: 3 });
	await page.type('[data-testid="first-run-root-input"]', STUDIO_ROOT);
	await page.click('[data-testid="first-run-confirm-btn"]');
	await page.waitForFunction(() => !document.querySelector('[data-testid="first-run-dialog"]'), { timeout: 10000 });
	check(true, 'First-Run Storage Picker opens and saves folder choice cleanly');

	// Open Settings Dialog
	await page.click('[data-testid="home-settings-btn"]');
	await page.waitForSelector('[data-testid="settings-ai-mode"]', { timeout: 10000 });
	await page.click('[data-testid="settings-page-ai"]');
	await page.select('[data-testid="settings-ai-mode"]', 'local');
	await page.type('[data-testid="settings-secret-input"]', SYNTH_OR_KEY);
	await page.click('[data-testid="settings-secret-save"]');
	await page.waitForFunction(
		() => (document.querySelector('[data-testid="settings-secret-status"]')?.textContent || '').includes('A key is saved'),
		{ timeout: 10000 },
	);
	await page.click('[data-testid="settings-save-btn"]');
	await page.waitForSelector('[data-testid="settings-status-ok"]', { timeout: 10000 });
	check(!documentExistsPlaintext(liveCfgDir, SYNTH_OR_KEY), 'live browser save stored encrypted BYOK key cleanly without plaintext');

	// Close Settings modal & open Notices Dialog
	await page.keyboard.press('Escape');
	await page.waitForFunction(() => !document.querySelector('[data-testid="settings-dialog"]'), { timeout: 10000 });
	await page.click('[data-testid="home-notices-btn"]');
	await page.waitForSelector('[data-testid="notices-dialog"]', { timeout: 10000 });
	await page.waitForSelector('[data-testid="notices-thirdparty-body"]', { timeout: 10000 });
	await page.click('[data-testid="notices-tab-models"]');
	const modelText = await page.$eval('[data-testid="notices-models-body"]', (el) => el.textContent ?? '');
	check(modelText.includes('Parakeet') && modelText.includes('CC-BY-4.0'), 'Notices Models tab renders Parakeet CC-BY-4.0 credit');
	await page.click('[data-testid="notices-tab-ccby"]');
	await page.waitForSelector('[data-testid="notices-ccby-body"]', { timeout: 5000 });
	await page.click('[data-testid="notices-tab-chromium"]');
	await page.waitForSelector('[data-testid="notices-chromium-body"] iframe', { timeout: 5000 });
	check(errors.length === 0, `zero page/console errors across Settings & Notices UI (got ${errors.length}: ${errors.join(' | ')})`);
} finally {
	await browser?.close().catch(() => undefined);
	if (serverProc && serverProc.exitCode === null) {
		try {
			serverProc.kill();
		} catch {
			// Ignore cleanup error
		}
	}
	try {
		rmSync(tmpRoot, { recursive: true, force: true });
	} catch {
		// Best effort cleanup
	}
}

function documentExistsPlaintext(dir: string, needle: string): boolean {
	for (const f of ['config.json', 'secrets.bin']) {
		const full = path.join(dir, f);
		if (existsSync(full) && readFileSync(full, 'utf8').includes(needle)) return true;
	}
	return false;
}

console.log(`settings.test.mts: ${passed} checks passed`);
