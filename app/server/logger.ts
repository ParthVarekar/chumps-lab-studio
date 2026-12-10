/**
 * Size-capped rotating file logger for Chumps Lab Studio (`logs/server.log`, `sidecar.log`,
 * `llm-requests.jsonl`, etc.) (T-0068).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { getLogsDir } from '../shared/app-paths';

export const DEFAULT_LOG_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_LOG_MAX_FILES = 5;

export interface RotateLogOptions {
	maxBytes?: number;
	maxFiles?: number;
	incomingBytes?: number;
}

/**
 * Rotate `filePath` to `filePath.1` .. `filePath.<maxFiles>` if its current size plus `incomingBytes`
 * exceeds `maxBytes`. Returns `true` when rotation happened, `false` otherwise.
 */
export function rotateLogFile(filePath: string, opts: RotateLogOptions = {}): boolean {
	const maxBytes = opts.maxBytes ?? DEFAULT_LOG_MAX_BYTES;
	const maxFiles = Math.max(1, opts.maxFiles ?? DEFAULT_LOG_MAX_FILES);
	const incomingBytes = Math.max(0, opts.incomingBytes ?? 0);
	if (maxBytes <= 0 || !existsSync(filePath)) return false;

	try {
		const size = statSync(filePath).size;
		if (size + incomingBytes <= maxBytes) return false;

		rmSync(`${filePath}.${maxFiles}`, { force: true });
		for (let i = maxFiles - 1; i >= 1; i--) {
			const src = `${filePath}.${i}`;
			const dst = `${filePath}.${i + 1}`;
			if (existsSync(src)) {
				rmSync(dst, { force: true });
				renameSync(src, dst);
			}
		}
		rmSync(`${filePath}.1`, { force: true });
		renameSync(filePath, `${filePath}.1`);
		return true;
	} catch {
		return false;
	}
}

/** Append `content` to `filePath`, rotating older backups before writing when the size limit is exceeded. */
export function appendRotatingLog(
	filePath: string,
	content: string,
	opts: Omit<RotateLogOptions, 'incomingBytes'> = {},
): void {
	mkdirSync(path.dirname(filePath), { recursive: true });
	rotateLogFile(filePath, { ...opts, incomingBytes: Buffer.byteLength(content, 'utf8') });
	appendFileSync(filePath, content, 'utf8');
}

/** Rotate any oversized `.log` or `.jsonl` files directly inside `logsDir` (skipping `.1`/`.2` backups). */
export function rotateLogsInDir(logsDir: string, opts: Omit<RotateLogOptions, 'incomingBytes'> = {}): string[] {
	if (!existsSync(logsDir)) return [];
	const rotated: string[] = [];
	try {
		for (const ent of readdirSync(logsDir, { withFileTypes: true })) {
			if (!ent.isFile()) continue;
			if (!/\.(?:log|jsonl)$/i.test(ent.name)) continue;
			const full = path.join(logsDir, ent.name);
			if (rotateLogFile(full, opts)) rotated.push(full);
		}
	} catch {
		// Best-effort rotation must never block startup.
	}
	return rotated;
}

export interface RotatingLogger {
	filePath: string;
	appendRaw: (text: string) => void;
	info: (message: string) => void;
	warn: (message: string) => void;
	error: (message: string) => void;
}

/** Create a lightweight rotating logger writing into `<logsDir>/<filename>`. */
export function createRotatingLogger(
	filename: string,
	opts: { logsDir?: string; maxBytes?: number; maxFiles?: number } = {},
): RotatingLogger {
	const filePath = path.join(opts.logsDir ?? getLogsDir(), filename);
	const rotateOpts = { maxBytes: opts.maxBytes, maxFiles: opts.maxFiles };
	const appendRaw = (text: string) => {
		try {
			appendRotatingLog(filePath, text, rotateOpts);
		} catch {
			// A read-only log directory should not disrupt editing or exports.
		}
	};
	const writeLevel = (level: 'INFO' | 'WARN' | 'ERROR', message: string) => {
		const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
		appendRaw(line);
	};
	return {
		filePath,
		appendRaw,
		info: (message) => writeLevel('INFO', message),
		warn: (message) => writeLevel('WARN', message),
		error: (message) => writeLevel('ERROR', message),
	};
}
