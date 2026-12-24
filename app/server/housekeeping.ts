/**
 * Runtime storage & temp housekeeping for Chumps Lab Studio (T-0068):
 *   - Isolates TEMP/TMP under `<studioRoot>/cache/tmp`.
 *   - Cleans leftover `remotion-*`, `puppeteer_dev_chrome_profile-*` and `cls-fast-*` folders older than 1 hour.
 *   - Enforces the LRU chunk cache cap (`8 GB` default, `CLS_CHUNK_CACHE_MAX_GB` override).
 *   - Rotates oversized log files under `<studioRoot>/logs/`.
 *   - Checks studio & temp drives for `< 5 GB` free disk space warnings.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateDiskWarnings, freeDiskSpaceGb, LOW_DISK_WARNING_GB } from '@cls/engine/scripts/lib/hw';
import {
	DEFAULT_CHUNK_CACHE_MAX_BYTES,
	pruneChunkCache,
	resolveChunkCacheMaxBytes,
	type ChunkCachePruneReport,
} from '@cls/engine/scripts/lib/pipeline2';
import { resolveAppPaths, type PathResolveOptions } from '../shared/app-paths';
import { createRotatingLogger, rotateLogsInDir } from './logger';

export {
	DEFAULT_CHUNK_CACHE_MAX_BYTES,
	LOW_DISK_WARNING_GB,
	evaluateDiskWarnings,
	pruneChunkCache,
	resolveChunkCacheMaxBytes,
	type ChunkCachePruneReport,
};

export const STALE_TEMP_MAX_AGE_MS = 60 * 60 * 1000;
export const STALE_TEMP_DIR_PATTERN = /^(?:remotion-[\w.-]+|puppeteer_dev_chrome_profile-[\w.-]+|cls-fast-[\w.-]+)$/i;

export interface TempCleanupReport {
	scannedDirs: string[];
	removed: string[];
	keptRecent: string[];
	skipped: string[];
}

export interface DiskWarningReport {
	studioDrive: string;
	studioFreeGb: number | null;
	tempDrive: string;
	tempFreeGb: number | null;
	warnings: string[];
}

export interface StartupHousekeepingReport {
	tmpDir: string;
	tempCleanup: TempCleanupReport;
	chunkCache: ChunkCachePruneReport;
	rotatedLogs: string[];
	disk: DiskWarningReport;
}

/**
 * Ensure `<studioRoot>/cache/tmp` exists and set process TEMP/TMP to it so child processes,
 * FFmpeg, and Chromium never leak render temps onto C:\Users\...\AppData\Local\Temp.
 */
export function ensureIsolatedTempDir(opts?: PathResolveOptions): string {
	const tmpDir = resolveAppPaths(opts).tmpDir;
	mkdirSync(tmpDir, { recursive: true });
	const env = opts?.env ?? process.env;
	if (!/^(1|true|yes)$/i.test((env.CLS_KEEP_SYSTEM_TEMP ?? '').trim())) {
		process.env.TEMP = tmpDir;
		process.env.TMP = tmpDir;
	}
	return tmpDir;
}

/**
 * Remove stale `remotion-*` and `puppeteer_dev_chrome_profile-*` folders older than `maxAgeMs` (default 1 hour)
 * inside `dirs`. Never touches files or unrelated folders.
 */
export function cleanupStaleTempDirs(
	dirs: string[],
	opts: { maxAgeMs?: number; nowMs?: number } = {},
): TempCleanupReport {
	const maxAgeMs = opts.maxAgeMs ?? STALE_TEMP_MAX_AGE_MS;
	const nowMs = opts.nowMs ?? Date.now();
	const seen = new Set<string>();
	const scannedDirs: string[] = [];
	const removed: string[] = [];
	const keptRecent: string[] = [];
	const skipped: string[] = [];

	for (const rawDir of dirs) {
		if (!rawDir?.trim()) continue;
		const dir = path.resolve(rawDir);
		const norm = process.platform === 'win32' ? dir.toLowerCase() : dir;
		if (seen.has(norm) || !existsSync(dir)) continue;
		seen.add(norm);
		scannedDirs.push(dir);

		try {
			for (const ent of readdirSync(dir, { withFileTypes: true })) {
				if (!ent.isDirectory() || !STALE_TEMP_DIR_PATTERN.test(ent.name)) continue;
				const full = path.join(dir, ent.name);
				try {
					const st = statSync(full);
					if (nowMs - st.mtimeMs >= maxAgeMs) {
						rmSync(full, { recursive: true, force: true });
						removed.push(full);
					} else {
						keptRecent.push(full);
					}
				} catch {
					skipped.push(full);
				}
			}
		} catch {
			skipped.push(dir);
		}
	}

	return { scannedDirs, removed, keptRecent, skipped };
}

/** Gather `<studioRoot>/cache/seq-chunks` and all per-project `projects/<p>/cache/seq-chunks` dirs. */
export function collectChunkCacheDirs(studioRoot: string): string[] {
	const dirs = [path.join(studioRoot, 'cache', 'seq-chunks')];
	const projectsDir = path.join(studioRoot, 'projects');
	if (existsSync(projectsDir)) {
		try {
			for (const ent of readdirSync(projectsDir, { withFileTypes: true })) {
				if (!ent.isDirectory()) continue;
				const pCache = path.join(projectsDir, ent.name, 'cache', 'seq-chunks');
				if (existsSync(pCache)) dirs.push(pCache);
			}
		} catch {
			// Ignore unreadable project folders during cache enumeration.
		}
	}
	return dirs;
}

/** Probe studio and temp drives and return low-disk warnings (< 5 GB free by default). */
export function checkDiskSpaceWarnings(
	opts?: PathResolveOptions & { thresholdGb?: number },
): DiskWarningReport {
	const paths = resolveAppPaths(opts);
	const studioDisk = freeDiskSpaceGb(paths.studioRoot);
	const tempDisk = freeDiskSpaceGb(paths.tmpDir);
	const warnings = evaluateDiskWarnings(studioDisk, tempDisk, opts?.thresholdGb ?? LOW_DISK_WARNING_GB);
	return {
		studioDrive: studioDisk.mount,
		studioFreeGb: studioDisk.freeGb,
		tempDrive: tempDisk.mount,
		tempFreeGb: tempDisk.freeGb,
		warnings,
	};
}

/**
 * Run startup storage housekeeping: isolate TEMP/TMP, prune old remotion-* / puppeteer profile
 * folders (>1h), enforce the LRU chunk cache cap, rotate logs, and log any low-disk warnings.
 */
export function runStartupHousekeeping(
	opts?: PathResolveOptions & { includeOsTmp?: boolean },
): StartupHousekeepingReport {
	const paths = resolveAppPaths(opts);
	const tmpDir = ensureIsolatedTempDir(opts);
	const env = opts?.env ?? process.env;
	const cleanupDisabled = /^(1|true|yes)$/i.test((env.CLS_DISABLE_TEMP_CLEANUP ?? '').trim());

	const tempCleanup = cleanupDisabled
		? { scannedDirs: [], removed: [], keptRecent: [], skipped: [] }
		: cleanupStaleTempDirs([
			paths.tmpDir,
			paths.cacheDir,
			...(opts?.includeOsTmp === false ? [] : [os.tmpdir()]),
		]);

	const chunkCache = pruneChunkCache(collectChunkCacheDirs(paths.studioRoot));
	const rotatedLogs = rotateLogsInDir(paths.logsDir);
	const disk = checkDiskSpaceWarnings(opts);

	const logger = createRotatingLogger('server.log', { logsDir: paths.logsDir });
	logger.info(
		`startup studioRoot=${paths.studioRoot} (${paths.studioRootSource}) tmp=${tmpDir} removedTemp=${tempCleanup.removed.length} prunedChunks=${chunkCache.removedCount} rotatedLogs=${rotatedLogs.length}`,
	);
	for (const warning of disk.warnings) {
		logger.warn(warning);
		console.warn(`[disk] ${warning}`);
	}

	return { tmpDir, tempCleanup, chunkCache, rotatedLogs, disk };
}
