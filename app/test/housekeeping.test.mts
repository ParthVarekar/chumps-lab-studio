/**
 * Storage, temp isolation, stale folder cleanup, LRU chunk-cache cap, log rotation, and
 * low-disk warning verification suite (T-0068).
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/housekeeping.test.mts
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateDiskWarnings, LOW_DISK_WARNING_GB } from '@cls/engine/scripts/lib/hw';
import { pruneChunkCache, resolveChunkCacheMaxBytes } from '@cls/engine/scripts/lib/pipeline2';
import {
	cleanupStaleTempDirs,
	collectChunkCacheDirs,
	ensureIsolatedTempDir,
	runStartupHousekeeping,
} from '../server/housekeeping';
import { appendRotatingLog, rotateLogsInDir } from '../server/logger';
import { getTmpDir, resolveAppPaths } from '../shared/app-paths';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const TMP_BASE = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_BASE, { recursive: true });
const sandbox = mkdtempSync(path.join(TMP_BASE, 'qa-housekeeping-'));

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

const savedEnv = { ...process.env };

try {
	// 1. Temp isolation directs TEMP/TMP under <studioRoot>/cache/tmp
	const isolatedStudio = path.join(sandbox, 'studio-isolated');
	const cfgDir = path.join(sandbox, 'cfg');
	const isolatedTmp = ensureIsolatedTempDir({ env: { CLS_STUDIO_ROOT: isolatedStudio, CLS_CONFIG_DIR: cfgDir } });
	check(
		isolatedTmp === path.join(isolatedStudio, 'cache', 'tmp') && existsSync(isolatedTmp),
		`ensureIsolatedTempDir created ${isolatedTmp}`,
	);
	check(
		process.env.TEMP === isolatedTmp && process.env.TMP === isolatedTmp,
		'ensureIsolatedTempDir updated process.env.TEMP and TMP',
	);

	// Restore TEMP/TMP before remaining checks
	process.env.TEMP = savedEnv.TEMP;
	process.env.TMP = savedEnv.TMP;

	// 2. Startup cleanup removes ONLY matching remotion-*/puppeteer_dev_chrome_profile-* dirs older than threshold
	const scanDir = path.join(sandbox, 'temp-scan');
	mkdirSync(scanDir, { recursive: true });
	const nowMs = Date.now();
	const oldTime = new Date(nowMs - 2 * 60 * 60 * 1000);
	const freshTime = new Date(nowMs - 5 * 60 * 1000);
	const ancientTime = new Date(nowMs - 48 * 60 * 60 * 1000);

	const oldRemotion = path.join(scanDir, 'remotion-v4.0.541-assets-old111');
	const oldProfile = path.join(scanDir, 'puppeteer_dev_chrome_profile-old222');
	const freshRemotion = path.join(scanDir, 'remotion-v4.0.541-assets-fresh333');
	const freshProfile = path.join(scanDir, 'puppeteer_dev_chrome_profile-fresh444');
	const unrelatedOldDir = path.join(scanDir, 'unrelated-project-dir');
	const remotionFile = path.join(scanDir, 'remotion-not-a-folder.txt');

	for (const d of [oldRemotion, oldProfile, freshRemotion, freshProfile, unrelatedOldDir]) {
		mkdirSync(d, { recursive: true });
		writeFileSync(path.join(d, 'marker.tmp'), 'x');
	}
	writeFileSync(remotionFile, 'keep me');

	utimesSync(oldRemotion, oldTime, oldTime);
	utimesSync(oldProfile, oldTime, oldTime);
	utimesSync(freshRemotion, freshTime, freshTime);
	utimesSync(freshProfile, freshTime, freshTime);
	utimesSync(unrelatedOldDir, ancientTime, ancientTime);
	utimesSync(remotionFile, ancientTime, ancientTime);

	const cleanRes = cleanupStaleTempDirs([scanDir], { maxAgeMs: 60 * 60 * 1000, nowMs });
	check(
		cleanRes.removed.length === 2 && !existsSync(oldRemotion) && !existsSync(oldProfile),
		`cleanupStaleTempDirs removed 2 old matching folders (${cleanRes.removed.length})`,
	);
	check(
		existsSync(freshRemotion) && existsSync(freshProfile),
		'cleanupStaleTempDirs kept fresh (<1h) remotion-* and chrome profile folders',
	);
	check(
		existsSync(unrelatedOldDir) && existsSync(remotionFile),
		'cleanupStaleTempDirs preserved unrelated old directory and non-directory files',
	);

	// 3. LRU chunk cache eviction keeps recently used & newest chunks + active .part.mp4
	const chunkDir = path.join(sandbox, 'chunks');
	mkdirSync(chunkDir, { recursive: true });
	const payload = Buffer.alloc(40 * 1024, 0x41);
	const chunkA = path.join(chunkDir, 'chunk-a.mp4');
	const chunkB = path.join(chunkDir, 'chunk-b.mp4');
	const chunkC = path.join(chunkDir, 'chunk-c.mp4');
	const chunkD = path.join(chunkDir, 'chunk-d.mp4');
	const activePart = path.join(chunkDir, 'chunk-e.part.mp4');
	for (const f of [chunkA, chunkB, chunkC, chunkD, activePart]) writeFileSync(f, payload);

	const t1 = new Date(nowMs - 40_000);
	const t2 = new Date(nowMs - 30_000);
	const t3 = new Date(nowMs - 20_000);
	const t4 = new Date(nowMs - 10_000);
	const t5 = new Date(nowMs - 2_000);
	const tTouch = new Date(nowMs - 1_000);
	utimesSync(chunkA, t1, t1);
	utimesSync(chunkB, t2, t2);
	utimesSync(chunkC, t3, t3);
	utimesSync(chunkD, t4, t4);
	utimesSync(activePart, t5, t5);
	// Touch chunkA as a recent cache hit -> B and C are now oldest-unused
	utimesSync(chunkA, tTouch, tTouch);

	// Total = 5 * 40KB = 200KB; cap = 120KB -> must evict 2 oldest (chunkB, chunkC) and keep activePart + chunkA + chunkD
	const pruneRes = pruneChunkCache(chunkDir, { maxBytes: 125 * 1024, nowMs });
	check(pruneRes.removedCount === 2 && pruneRes.afterBytes <= 125 * 1024, `pruneChunkCache evicted 2 LRU chunks (after=${pruneRes.afterBytes})`);
	check(!existsSync(chunkB) && !existsSync(chunkC), 'LRU eviction removed oldest unused chunks B & C');
	check(existsSync(chunkA) && existsSync(chunkD) && existsSync(activePart), 'LRU eviction kept touched chunk A, newest D, and active .part.mp4');

	process.env.CLS_CHUNK_CACHE_MAX_GB = '1.5';
	check(resolveChunkCacheMaxBytes() === Math.floor(1.5 * 1024 ** 3), 'CLS_CHUNK_CACHE_MAX_GB overrides default chunk cache cap');
	delete process.env.CLS_CHUNK_CACHE_MAX_GB;

	// 4. Rotating logs enforce maxBytes + maxFiles across server.log & llm-requests.jsonl
	const logsDir = path.join(sandbox, 'logs');
	mkdirSync(logsDir, { recursive: true });
	const llmLog = path.join(logsDir, 'llm-requests.jsonl');
	const line = JSON.stringify({ ts: '2026-12-10T00:00:00Z', model: 'qwen', status: 200 }) + '\n';
	for (let i = 0; i < 12; i++) {
		appendRotatingLog(llmLog, line, { maxBytes: 140, maxFiles: 3 });
	}
	check(
		existsSync(llmLog) && statSync(llmLog).size <= 140,
		`active llm-requests.jsonl stayed capped <= 140 B (${statSync(llmLog).size} B)`,
	);
	check(
		existsSync(`${llmLog}.1`) && existsSync(`${llmLog}.2`) && existsSync(`${llmLog}.3`) && !existsSync(`${llmLog}.4`),
		'rotating logger kept .1/.2/.3 backups and capped at maxFiles=3',
	);

	const serverLog = path.join(logsDir, 'server.log');
	writeFileSync(serverLog, 'x'.repeat(300));
	writeFileSync(`${serverLog}.1`, 'y'.repeat(300));
	const rotated = rotateLogsInDir(logsDir, { maxBytes: 200, maxFiles: 3 });
	check(rotated.includes(serverLog) && !existsSync(serverLog) && existsSync(`${serverLog}.2`), 'rotateLogsInDir rotated oversized server.log without re-rotating .1');

	// 5. Low-disk warnings (< 5 GB threshold)
	check(LOW_DISK_WARNING_GB === 5, 'LOW_DISK_WARNING_GB defaults to 5 GB');
	const wStudioOnly = evaluateDiskWarnings({ mount: 'D:\\', freeGb: 3.2 }, { mount: 'C:\\', freeGb: 20.0 });
	check(wStudioOnly.length === 1 && /D:\\/.test(wStudioOnly[0]) && /3\.2 GB/.test(wStudioOnly[0]), 'low-disk warns when studio drive < 5 GB');
	const wBothDiff = evaluateDiskWarnings({ mount: 'D:\\', freeGb: 4.1 }, { mount: 'C:\\', freeGb: 2.5 });
	check(wBothDiff.length === 2, 'low-disk emits 2 distinct warnings when studio and temp drives are separate and both < 5 GB');
	const wSameMount = evaluateDiskWarnings({ mount: 'D:\\', freeGb: 3.5 }, { mount: 'D:\\', freeGb: 3.5 });
	check(wSameMount.length === 1 && /studio\/temp drive D:\\/i.test(wSameMount[0]), 'low-disk deduplicates same-mount studio & temp warnings');
	const wOk = evaluateDiskWarnings({ mount: 'D:\\', freeGb: 12.0 }, { mount: 'C:\\', freeGb: 15.0 });
	check(wOk.length === 0, 'low-disk emits 0 warnings when >= 5 GB free');

	// 6. Full runStartupHousekeeping integration + dev PC D:\ChumpsLabStudio preservation
	const intStudio = path.join(sandbox, 'int-studio');
	const intProjChunks = path.join(intStudio, 'projects', 'demo', 'cache', 'seq-chunks');
	const intTmpRemotion = path.join(intStudio, 'cache', 'tmp', 'remotion-v4.0.541-assets-int');
	mkdirSync(intProjChunks, { recursive: true });
	mkdirSync(intTmpRemotion, { recursive: true });
	utimesSync(intTmpRemotion, oldTime, oldTime);
	const intReport = runStartupHousekeeping({
		env: { CLS_STUDIO_ROOT: intStudio, CLS_CONFIG_DIR: cfgDir },
		includeOsTmp: false,
	});
	check(!existsSync(intTmpRemotion) && intReport.tempCleanup.removed.includes(intTmpRemotion), 'runStartupHousekeeping cleaned stale remotion-* dir inside isolated cache/tmp');
	check(collectChunkCacheDirs(intStudio).includes(intProjChunks), 'collectChunkCacheDirs discovered project seq-chunks dir');
	check(existsSync(path.join(intStudio, 'logs', 'server.log')) && readFileSync(path.join(intStudio, 'logs', 'server.log'), 'utf8').includes('startup '), 'runStartupHousekeeping wrote startup entry to logs/server.log');

	if (existsSync('D:\\ChumpsLabStudio\\projects')) {
		const devPaths = resolveAppPaths({
			platform: 'win32',
			env: { CLS_CONFIG_DIR: path.join(sandbox, 'clean-dev-cfg'), LOCALAPPDATA: path.join(sandbox, 'clean-local') },
		});
		check(devPaths.studioRoot === path.resolve('D:\\ChumpsLabStudio'), 'dev PC still resolves studioRoot = D:\\ChumpsLabStudio');
		check(getTmpDir({ env: { CLS_CONFIG_DIR: path.join(sandbox, 'clean-dev-cfg') } }) === path.resolve('D:\\ChumpsLabStudio\\cache\\tmp'), 'dev getTmpDir resolves D:\\ChumpsLabStudio\\cache\\tmp');
	}
} finally {
	for (const k of Object.keys(process.env)) {
		if (!(k in savedEnv)) delete process.env[k];
	}
	Object.assign(process.env, savedEnv);
	try { rmSync(sandbox, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(`housekeeping.test.mts: ${passed} checks passed`);
