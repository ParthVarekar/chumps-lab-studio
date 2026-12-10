/**
 * AI Packs preflight, opt-in downloader, Kokoro core exclusion, clean-root CLS_OFFLINE=1
 * behaviour, traceback sanitization, and headless Chrome UI verification (T-0067).
 *
 * Run: cd app && node ../node_modules/tsx/dist/cli.mjs test/packs.test.mts
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';
import { findRemotionBrowser } from '@cls/engine/scripts/lib/hw';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import {
	AI_PACKS,
	cancelPackInstall,
	extractZipSafe,
	formatSidecarError,
	preflightPack,
	signPackManifest,
	startPackInstall,
} from '../server/packs';
import { writeStudio } from '../server/studio';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');
const TSX_CLI = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');

let checks = 0;
function check(cond: unknown, msg: string): void {
	if (!cond) throw new Error(`FAILED: ${msg}`);
	checks++;
	console.log(`ok  ${msg}`);
}

/** Minimal pure-Node ZIP builder (deflate method 8) for local test archives and zip-slip tests. */
function crc32(buf: Buffer): number {
	let c = 0xffffffff;
	for (let i = 0; i < buf.length; i++) {
		c ^= buf[i];
		for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
	}
	return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; content: Buffer }>): Buffer {
	const localChunks: Buffer[] = [];
	const centralChunks: Buffer[] = [];
	let offset = 0;

	for (const ent of entries) {
		const nameBuf = Buffer.from(ent.name, 'utf8');
		const comp = deflateRawSync(ent.content);
		const crc = crc32(ent.content);

		const lf = Buffer.alloc(30);
		lf.writeUInt32LE(0x04034b50, 0);
		lf.writeUInt16LE(20, 4);
		lf.writeUInt16LE(0x0800, 6); // UTF-8
		lf.writeUInt16LE(8, 8); // Deflate
		lf.writeUInt32LE(crc, 14);
		lf.writeUInt32LE(comp.length, 18);
		lf.writeUInt32LE(ent.content.length, 22);
		lf.writeUInt16LE(nameBuf.length, 26);
		lf.writeUInt16LE(0, 28);
		localChunks.push(lf, nameBuf, comp);

		const cd = Buffer.alloc(46);
		cd.writeUInt32LE(0x02014b50, 0);
		cd.writeUInt16LE(20, 4);
		cd.writeUInt16LE(20, 6);
		cd.writeUInt16LE(0x0800, 8);
		cd.writeUInt16LE(8, 10);
		cd.writeUInt32LE(crc, 16);
		cd.writeUInt32LE(comp.length, 20);
		cd.writeUInt32LE(ent.content.length, 24);
		cd.writeUInt16LE(nameBuf.length, 28);
		cd.writeUInt32LE(offset, 42);
		centralChunks.push(cd, nameBuf);

		offset += lf.length + nameBuf.length + comp.length;
	}

	const cdBuf = Buffer.concat(centralChunks);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(cdBuf.length, 12);
	eocd.writeUInt32LE(offset, 16);

	return Buffer.concat([...localChunks, cdBuf, eocd]);
}

function makeSilentWav(seconds = 1, sampleRate = 16000): Buffer {
	const samples = seconds * sampleRate;
	const dataBytes = samples * 2;
	const buf = Buffer.alloc(44 + dataBytes);
	buf.write('RIFF', 0);
	buf.writeUInt32LE(36 + dataBytes, 4);
	buf.write('WAVEfmt ', 8);
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20);
	buf.writeUInt16LE(1, 22);
	buf.writeUInt32LE(sampleRate, 24);
	buf.writeUInt32LE(sampleRate * 2, 28);
	buf.writeUInt16LE(2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write('data', 36);
	buf.writeUInt32LE(dataBytes, 40);
	return buf;
}

const tag = Date.now().toString(36);
const cleanRoot = `D:\\ChumpsLabStudio\\_qa-packs-root-${tag}`;
const cleanCfg = `D:\\ChumpsLabStudio\\_qa-packs-cfg-${tag}`;
const zipTmp = `D:\\ChumpsLabStudio\\_qa-packs-zip-${tag}`;
let archiveServer: http.Server | null = null;
let serverProc: ReturnType<typeof spawn> | null = null;
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

try {
	mkdirSync(cleanRoot, { recursive: true });
	mkdirSync(cleanCfg, { recursive: true });
	mkdirSync(zipTmp, { recursive: true });

	// 1. Kokoro exclusion guard
	const pyproject = readFileSync(path.join(ROOT_DIR, 'sidecar', 'pyproject.toml'), 'utf8');
	const uvLock = readFileSync(path.join(ROOT_DIR, 'sidecar', 'uv.lock'), 'utf8');
	const appPkg = readFileSync(path.join(APP_DIR, 'package.json'), 'utf8');
	check(!/kokoro|phonemizer|espeakng/i.test(pyproject), 'sidecar/pyproject.toml does not depend on Kokoro/phonemizer/espeak');
	check(!/kokoro|phonemizer|espeakng/i.test(uvLock), 'sidecar/uv.lock excludes Kokoro/phonemizer/espeak');
	check(!/kokoro|phonemizer|espeakng/i.test(appPkg), 'app/package.json excludes Kokoro/phonemizer/espeak');
	check(
		AI_PACKS['kokoro-creator'].includedInCore === false && AI_PACKS['kokoro-creator'].commercialAllowed === false,
		'AI_PACKS marks kokoro-creator non-core and non-commercial',
	);

	// 2. Dev PC auto-adoption remains ready
	const devEnv = { ...process.env };
	delete devEnv.CLS_STUDIO_ROOT;
	delete devEnv.CLS_IGNORE_DEV_SIDECAR;
	delete devEnv.CLS_PACKAGED;
	const devSpeech = preflightPack('speech', { env: devEnv, configDir: cleanCfg } as never);
	const devOcr = preflightPack('ocr', { env: devEnv });
	check(devSpeech.ready && devOcr.ready, 'dev PC D:\\ChumpsLabStudio keeps speech and ocr packs ready');

	// 3. Packaged kokoro preflight returns excluded
	const cleanPackagedEnv = {
		...process.env,
		CLS_STUDIO_ROOT: cleanRoot,
		CLS_CONFIG_DIR: cleanCfg,
		CLS_PACKAGED: '1',
		CLS_IGNORE_DEV_SIDECAR: '1',
		CLS_OFFLINE: '1',
	};
	const kokoroPkg = preflightPack('kokoro-creator', { env: cleanPackagedEnv });
	check(kokoroPkg.status === 'excluded' && !kokoroPkg.ready, 'kokoro-creator preflight reports excluded when packaged');

	// 4. Error sanitizer logs full traceback and returns clean message
	const fakeTrace = [
		'Traceback (most recent call last):',
		'  File "C:\\secret\\sidecar\\asr.py", line 140, in ensure_model',
		'    snapshot_download(...)',
		'huggingface_hub.errors.LocalEntryNotFoundError: An error happened while trying to locate files on the Hub.',
	].join('\n');
	const mappedErr = formatSidecarError(fakeTrace, 'Transcription', { env: cleanPackagedEnv });
	check(
		!mappedErr.error.includes('Traceback') && !mappedErr.error.includes('line 140'),
		'formatSidecarError strips raw Python traceback and file/line frames',
	);
	check(mappedErr.code === 'PACK_MISSING' && mappedErr.packId === 'speech', 'formatSidecarError maps LocalEntryNotFoundError to PACK_MISSING/speech');
	check(existsSync(mappedErr.logPath) && readFileSync(mappedErr.logPath, 'utf8').includes('Traceback'), 'raw traceback preserved in sidecar.log');

	// 5. ZIP slip protection (.. traversal, absolute path, and Windows drive-letter path)
	const outExtractDir = path.join(zipTmp, 'out');
	for (const [label, badEntry] of [
		['relative traversal (../)', '../escaped.txt'],
		['nested traversal (sub/../../)', 'sub/../../escaped.txt'],
		['POSIX absolute path (/etc/...)', '/etc/evil.txt'],
		['UNC/backslash root path (\\\\evil.txt)', '\\evil.txt'],
		['Windows drive-letter path (C:/...)', 'C:/Windows/evil.txt'],
		['Windows drive-letter backslash path (D:\\\\...)', 'D:\\evil.txt'],
	] as const) {
		const evilZip = path.join(zipTmp, `${label.replace(/[^a-z0-9]+/gi, '_')}.zip`);
		writeFileSync(evilZip, buildZip([{ name: badEntry, content: Buffer.from('bad') }]));
		assert.throws(
			() => extractZipSafe(evilZip, outExtractDir),
			/path traversal|absolute entry path|escaped/i,
			`extractZipSafe must block ${label}`,
		);
		check(true, `extractZipSafe blocks ${label}`);
	}

	// 6. Local HTTP fixture archive server for opt-in pack install + HTTPS/redirect/signature security checks
	const goodArchive = buildZip([
		{ name: 'parakeet-tdt-0.6b-v3-onnx/config.json', content: Buffer.from('{"model_type":"nemo-conformer-tdt"}\n') },
		{ name: 'parakeet-tdt-0.6b-v3-onnx/vocab.txt', content: Buffer.from('<blk> 0\na 1\n') },
		{ name: 'parakeet-tdt-0.6b-v3-onnx/encoder-model.int8.onnx', content: Buffer.from('mock-int8-encoder') },
		{ name: 'parakeet-tdt-0.6b-v3-onnx/decoder_joint-model.int8.onnx', content: Buffer.from('mock-int8-decoder') },
	]);
	const goodSha = createHash('sha256').update(goodArchive).digest('hex');

	// Ephemeral Ed25519 test keypairs kept strictly in memory (never written/committed)
	const trustedKeys = generateKeyPairSync('ed25519');
	const untrustedKeys = generateKeyPairSync('ed25519');
	const trustedPubPem = trustedKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();

	let archiveBase = '';
	let callerTrapHit = false;
	archiveServer = http.createServer((req, res) => {
		if (req.url === '/caller-trap') {
			callerTrapHit = true;
			res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(goodArchive.length) });
			res.end(goodArchive);
			return;
		}
		if (req.url === '/manifest.json') {
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({
				packs: {
					speech: { url: `${archiveBase}/speech-int8.zip`, sha256: goodSha, version: 'test-1', sizeBytes: goodArchive.length },
				},
			}));
			return;
		}
		if (req.url === '/manifest-http-archive.json') {
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({
				packs: {
					speech: { url: 'http://cdn.example.com/speech-int8.zip', sha256: goodSha, version: 'test-1', sizeBytes: goodArchive.length },
				},
			}));
			return;
		}
		if (req.url === '/manifest-redirect-archive.json') {
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({
				packs: {
					speech: { url: `${archiveBase}/redirect-to-http`, sha256: goodSha, version: 'test-1', sizeBytes: goodArchive.length },
				},
			}));
			return;
		}
		if (req.url === '/manifest-signed.json') {
			const signed = signPackManifest(
				{
					version: '2026.12-test',
					packs: {
						speech: { url: `${archiveBase}/speech-int8.zip`, sha256: goodSha, version: 'signed-1', sizeBytes: goodArchive.length },
					},
				},
				trustedKeys.privateKey,
			);
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(signed));
			return;
		}
		if (req.url === '/manifest-tampered.json') {
			const signed = signPackManifest(
				{
					version: '2026.12-test',
					packs: {
						speech: { url: `${archiveBase}/speech-int8.zip`, sha256: goodSha, version: 'signed-1', sizeBytes: goodArchive.length },
					},
				},
				trustedKeys.privateKey,
			);
			signed.manifest.packs.speech!.sha256 = 'f'.repeat(64);
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(signed));
			return;
		}
		if (req.url === '/manifest-wrong-key.json') {
			const signed = signPackManifest(
				{
					version: '2026.12-test',
					packs: {
						speech: { url: `${archiveBase}/speech-int8.zip`, sha256: goodSha, version: 'signed-1', sizeBytes: goodArchive.length },
					},
				},
				untrustedKeys.privateKey,
			);
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(signed));
			return;
		}
		if (req.url === '/redirect-to-http') {
			res.writeHead(302, { Location: 'http://cdn.example.com/evil-pack.zip' });
			res.end();
			return;
		}
		if (req.url === '/speech-int8.zip') {
			res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(goodArchive.length) });
			res.end(goodArchive);
			return;
		}
		if (req.url === '/slow.zip') {
			res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': '65536' });
			res.write(Buffer.alloc(64));
			return;
		}
		res.writeHead(404).end();
	});
	await new Promise<void>((r) => archiveServer!.listen(0, '127.0.0.1', r));
	const aPort = (archiveServer.address() as { port: number }).port;
	archiveBase = `http://127.0.0.1:${aPort}`;

	const installRoot = `D:\\ChumpsLabStudio\\_qa-packs-install-${tag}`;
	mkdirSync(path.join(installRoot, 'packs', 'sidecar'), { recursive: true });
	writeFileSync(path.join(installRoot, 'packs', 'sidecar', 'python.exe'), 'stub');
	const devInstallEnv = {
		...process.env,
		CLS_STUDIO_ROOT: installRoot,
		CLS_CONFIG_DIR: cleanCfg,
		CLS_PACKAGED: '1',
		CLS_PACK_DEV_OVERRIDES: '1',
		CLS_OFFLINE: '1',
	};

	const noConsent = await startPackInstall(
		{ packId: 'speech', acceptedLicense: false, manifestUrl: `${archiveBase}/manifest.json` },
		{ env: devInstallEnv },
	);
	check(!noConsent.ok && /licence/i.test(noConsent.error ?? ''), 'startPackInstall refuses without explicit licence consent');

	const badSha = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, downloadUrl: `${archiveBase}/speech-int8.zip`, sha256: '0'.repeat(64) },
		{ env: devInstallEnv },
	);
	check(!badSha.ok && /Checksum mismatch/i.test(badSha.error ?? ''), 'startPackInstall rejects bad SHA-256 without leaving weights');
	check(!existsSync(path.join(installRoot, 'models', 'parakeet-tdt-0.6b-v3-onnx', 'config.json')), 'failed checksum cleans staging without writing target models');

	// HTTPS-only & redirect checks (offlineMode=0 so HTTP rejection is verified directly)
	const onlineDevEnv = { ...devInstallEnv, CLS_OFFLINE: '0' };
	const httpManifest = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, manifestUrl: 'http://packs.example.com/manifest.json' },
		{ env: onlineDevEnv },
	);
	check(!httpManifest.ok && /must use HTTPS/i.test(httpManifest.error ?? ''), 'http:// pack manifest URL is refused');

	const httpDirect = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, downloadUrl: 'http://cdn.example.com/speech.zip', sha256: goodSha },
		{ env: onlineDevEnv },
	);
	check(!httpDirect.ok && /must use HTTPS/i.test(httpDirect.error ?? ''), 'http:// direct pack downloadUrl is refused');

	const httpManifestEntry = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, manifestUrl: `${archiveBase}/manifest-http-archive.json` },
		{ env: onlineDevEnv },
	);
	check(!httpManifestEntry.ok && /must use HTTPS/i.test(httpManifestEntry.error ?? ''), 'http:// archive entry inside manifest is refused');

	const redirectHttpManifest = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, manifestUrl: `${archiveBase}/redirect-to-http` },
		{ env: onlineDevEnv },
	);
	check(!redirectHttpManifest.ok && /must use HTTPS/i.test(redirectHttpManifest.error ?? ''), 'manifest redirect to non-HTTPS URL is refused before following');

	const redirectHttpArchive = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, manifestUrl: `${archiveBase}/manifest-redirect-archive.json` },
		{ env: onlineDevEnv },
	);
	check(!redirectHttpArchive.ok && /must use HTTPS/i.test(redirectHttpArchive.error ?? ''), 'archive redirect to non-HTTPS URL is refused before following');

	const goodInstall = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true, manifestUrl: `${archiveBase}/manifest.json` },
		{ env: devInstallEnv },
	);
	check(goodInstall.ok && goodInstall.job.state === 'ready' && goodInstall.job.pct === 100, 'opt-in installer streams, verifies SHA-256, and extracts cleanly');
	check(preflightPack('speech', { env: devInstallEnv }).ready, 'preflightPack returns ready immediately after opt-in install');

	// Test download cancellation cleans up .part
	const cancelPromise = startPackInstall(
		{ packId: 'ocr', acceptedLicense: true, downloadUrl: `${archiveBase}/slow.zip`, sha256: goodSha },
		{ env: devInstallEnv },
	);
	await new Promise((r) => setTimeout(r, 80));
	cancelPackInstall('ocr');
	const cancelRes = await cancelPromise;
	check(!cancelRes.ok && cancelRes.job.state === 'cancelled', 'cancelPackInstall aborts active download cleanly');
	check(!existsSync(path.join(installRoot, 'packs', '.downloads', 'ocr.part')), 'cancelled download removes partial .part file');

	// 6b. Packaged lockdown & Ed25519 signature checks (CLS_PACKAGED=1 WITHOUT CLS_PACK_DEV_OVERRIDES)
	const pkgRoot = `D:\\ChumpsLabStudio\\_qa-packs-pkg-${tag}`;
	mkdirSync(path.join(pkgRoot, 'packs', 'sidecar'), { recursive: true });
	writeFileSync(path.join(pkgRoot, 'packs', 'sidecar', 'python.exe'), 'stub');
	const pkgEnv: Record<string, string | undefined> = {
		...process.env,
		CLS_STUDIO_ROOT: pkgRoot,
		CLS_CONFIG_DIR: cleanCfg,
		CLS_PACKAGED: '1',
		CLS_OFFLINE: '1',
	};
	delete pkgEnv.CLS_PACK_DEV_OVERRIDES;
	delete pkgEnv.CLS_PACK_MANIFEST_URL;

	const pkgIgnoreCallerNoBuiltin = await startPackInstall(
		{
			packId: 'speech',
			acceptedLicense: true,
			downloadUrl: `${archiveBase}/caller-trap`,
			sha256: goodSha,
			manifestUrl: `${archiveBase}/caller-trap`,
		},
		{ env: pkgEnv },
	);
	check(
		!pkgIgnoreCallerNoBuiltin.ok && !callerTrapHit && /No signed pack manifest is configured/i.test(pkgIgnoreCallerNoBuiltin.error ?? ''),
		'packaged build ignores caller downloadUrl/manifestUrl when no built-in manifest is set',
	);

	const pkgUnsigned = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true },
		{ env: pkgEnv, builtinManifestUrl: `${archiveBase}/manifest.json`, manifestPublicKeyPem: trustedPubPem },
	);
	check(!pkgUnsigned.ok && /unsigned|Ed25519 signature/i.test(pkgUnsigned.error ?? ''), 'packaged build refuses unsigned manifest');

	const pkgTampered = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true },
		{ env: pkgEnv, builtinManifestUrl: `${archiveBase}/manifest-tampered.json`, manifestPublicKeyPem: trustedPubPem },
	);
	check(!pkgTampered.ok && /signature verification failed/i.test(pkgTampered.error ?? ''), 'tampered manifest fails Ed25519 signature verification');

	const pkgWrongKey = await startPackInstall(
		{ packId: 'speech', acceptedLicense: true },
		{ env: pkgEnv, builtinManifestUrl: `${archiveBase}/manifest-wrong-key.json`, manifestPublicKeyPem: trustedPubPem },
	);
	check(!pkgWrongKey.ok && /signature verification failed/i.test(pkgWrongKey.error ?? ''), 'manifest signed by untrusted key fails Ed25519 verification');

	const pkgSignedOk = await startPackInstall(
		{
			packId: 'speech',
			acceptedLicense: true,
			downloadUrl: `${archiveBase}/caller-trap`,
			sha256: '0'.repeat(64),
			manifestUrl: `${archiveBase}/caller-trap`,
		},
		{ env: pkgEnv, builtinManifestUrl: `${archiveBase}/manifest-signed.json`, manifestPublicKeyPem: trustedPubPem },
	);
	check(
		pkgSignedOk.ok && !callerTrapHit && preflightPack('speech', { env: pkgEnv }).ready,
		'packaged build installs from valid Ed25519 signed built-in manifest while ignoring caller trap URLs',
	);

	rmSync(pkgRoot, { recursive: true, force: true });
	rmSync(installRoot, { recursive: true, force: true });

	// 7. Live server with clean CLS_STUDIO_ROOT + CLS_OFFLINE=1 + CLS_IGNORE_DEV_SIDECAR=1
	const projDir = path.join(cleanRoot, 'projects', `_qa-packs-proj-${tag}`);
	mkdirSync(path.join(projDir, 'media'), { recursive: true });
	writeFileSync(path.join(projDir, 'media', 'narration_16k.wav'), makeSilentWav(1, 16000));
	writeStudio(projDir, emptyProject('QA Packs Clean Root', 1920, 1080, 30));

	const srvPort = 4390 + Math.floor(Math.random() * 150);
	const serverBase = `http://127.0.0.1:${srvPort}`;
	serverProc = spawn(process.execPath, [TSX_CLI, 'server/main.ts'], {
		cwd: APP_DIR,
		env: {
			...process.env,
			CLS_WEB_PORT: String(srvPort),
			CLS_STUDIO_ROOT: cleanRoot,
			CLS_CONFIG_DIR: cleanCfg,
			CLS_OFFLINE: '1',
			CLS_IGNORE_DEV_SIDECAR: '1',
			CLS_DISABLE_FIRST_RUN: '1',
			TEMP: 'D:\\ChumpsLabStudio\\tmp',
			TMP: 'D:\\ChumpsLabStudio\\tmp',
		},
		windowsHide: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});

	let ready = false;
	for (let i = 0; i < 60; i++) {
		try {
			const r = await fetch(`${serverBase}/api/v2/system`, { headers: { 'X-Studio': '1' } });
			if (r.ok) { ready = true; break; }
		} catch { /* wait */ }
		await new Promise((r) => setTimeout(r, 250));
	}
	check(ready, 'clean-root server booted in CLS_OFFLINE=1 mode');

	const sysJson = (await fetch(`${serverBase}/api/v2/system`, { headers: { 'X-Studio': '1' } }).then((r) => r.json())) as {
		packs: { speech: string; ocr: string };
	};
	check(sysJson.packs.speech === 'missing' && sysJson.packs.ocr === 'missing', 'GET /api/v2/system reports speech & ocr packs missing on clean root');

	const t0 = Date.now();
	const trRes = (await fetch(`${serverBase}/api/v2/transcribe`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({ dir: projDir }),
	}).then((r) => r.json())) as { code?: string; packId?: string; error?: string; pack?: { license?: { spdx?: string }; downloadBytes?: number } };
	const elapsed = Date.now() - t0;
	check(elapsed < 3000, `POST /api/v2/transcribe fails fast on clean root (${elapsed} ms < 3000 ms, no silent 2.5 GB download hang)`);
	check(trRes.code === 'PACK_MISSING' && trRes.packId === 'speech', 'transcribe returns structured PACK_MISSING / speech');
	check(trRes.pack?.license?.spdx === 'CC-BY-4.0' && (trRes.pack?.downloadBytes ?? 0) > 0, 'transcribe includes size and CC-BY-4.0 licence info');
	check(!/Traceback \(most recent call last\)/i.test(trRes.error ?? ''), 'transcribe response has zero Python tracebacks');

	const extBlock = (await fetch(`${serverBase}/api/v2/packs/install`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			packId: 'speech',
			acceptedLicense: true,
			downloadUrl: 'https://huggingface.co/example/speech.zip',
			sha256: goodSha,
		}),
	}).then((r) => r.json())) as { ok?: boolean; error?: string };
	check(!extBlock.ok && /Strict Offline Mode/i.test(extBlock.error ?? ''), 'external pack download blocked cleanly when Strict Offline Mode is active');

	// 8. Live headless Chrome UI check
	const chromePath = findRemotionBrowser() ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
	check(!!chromePath, 'Chromium binary available for UI verification');
	browser = await puppeteer.launch({
		executablePath: chromePath,
		headless: true,
		defaultViewport: { width: 1480, height: 900 },
		args: ['--no-sandbox', '--disable-gpu', `--user-data-dir=D:\\ChumpsLabStudio\\_qa-packs-chrome-${tag}`],
	});
	const page = await browser.newPage();
	await page.goto(`${serverBase}/index.html?project=${encodeURIComponent(projDir)}`, { waitUntil: 'load' });

	// Wait for the docked editor to finish opening the project
	await page.waitForSelector('.pro-app .tl-lanes', { timeout: 25000 });
	await page.waitForSelector('.dv-tab', { timeout: 10000 });
	const tabBox = await page.evaluate(() => {
		const tabs = Array.from(document.querySelectorAll('.dv-tab')) as HTMLElement[];
		const hit = tabs.find((el) => el.innerText.trim() === 'Text');
		if (!hit) return null;
		hit.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		const r = hit.getBoundingClientRect();
		return r.width > 2 && r.height > 2 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
	});
	if (tabBox) {
		await page.mouse.click(tabBox.x, tabBox.y);
	}
	await page.waitForSelector('[data-panel="text"] .txt-panel', { timeout: 10000 });
	await page.evaluate(() => {
		const btns = Array.from(document.querySelectorAll('[data-panel="text"] button'));
		const tr = btns.find((el) => /Transcribe/i.test(el.textContent ?? '')) as HTMLElement | undefined;
		tr?.click();
	});
	await page.waitForSelector('[data-testid="pack-prompt-speech"] .pack-meta', { timeout: 10000 });
	const promptText = await page.$eval('[data-testid="pack-prompt-speech"]', (el) => el.textContent ?? '');
	check(
		promptText.includes('CC-BY-4.0') && promptText.includes('SHA-256') && promptText.includes('Import SRT Manually') && !promptText.includes('Traceback'),
		'Text panel shows opt-in PackPrompt with CC-BY-4.0 licence, SHA-256 badge, Import SRT fallback, and zero traceback',
	);

	// Open Settings from PackPrompt button and inspect Optional AI Packs section
	await page.evaluate(() => {
		const btns = Array.from(document.querySelectorAll('[data-testid="pack-prompt-speech"] button'));
		const setBtn = btns.find((el) => /Settings/i.test(el.textContent ?? '')) as HTMLElement | undefined;
		setBtn?.click();
	});
	await page.waitForSelector('[data-testid="settings-packs-section"]', { timeout: 10000 });
	await page.waitForSelector('[data-testid="settings-pack-kokoro-creator"]', { timeout: 10000 });
	const kokoroText = await page.$eval('[data-testid="settings-pack-kokoro-creator"]', (el) => el.textContent ?? '');
	check(/Excluded from core|GPL/i.test(kokoroText), 'Settings AI Packs shows Kokoro TTS excluded from core due to GPL');
} finally {
	await browser?.close().catch(() => undefined);
	serverProc?.kill();
	archiveServer?.close();
	rmSync(cleanRoot, { recursive: true, force: true });
	rmSync(cleanCfg, { recursive: true, force: true });
	rmSync(zipTmp, { recursive: true, force: true });
	rmSync(`D:\\ChumpsLabStudio\\_qa-packs-chrome-${tag}`, { recursive: true, force: true });
}

console.log(`packs: ${checks} checks passed`);
