// Guards the licence perimeter (docs/legal/licensing.md):
//   1. every Remotion package is pinned to the same exact 4.x version (no ^/~, never 5.x without a licence decision);
//   2. the installed Remotion is 4.x;
//   3. no strong-copyleft or unknown licence in the npm production tree (what the desktop app ships);
//   4. the SPDX classifier handles OR / AND / WITH.
//   5. FFmpeg licence gate: refuses GPL, nonfree, unknown-config, and libx264 builds, refuses current system GPL FFmpeg, accepts LGPL stub;
//   6. media.ts proxy ladder & sidecar runtime modules never hardcode libx264 or bare ffmpeg/ffprobe calls.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/license-guard.test.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ffmpegPath, parseFfmpegBuild, probeFfmpeg } from '@cls/engine/scripts/lib/ffmpeg';
import { stageFfmpegBinaries, validateShippableFfmpeg } from '../scripts/build-dist.mjs';
import { classify, npmEntries } from '../scripts/license-audit.mjs';
import { selectProxyEncoderLadder } from '../server/media';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP_DIR = path.join(ROOT, 'app');
const TSX_CLI = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const TMP_BASE = path.join(process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio', 'tmp');
mkdirSync(TMP_BASE, { recursive: true });
const sandbox = mkdtempSync(path.join(TMP_BASE, 'qa-license-guard-'));
let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log(`ok  ${name}`); };

function compileExeStub(outExe: string, versionOut: string, encoderOut = ''): string {
	const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
	assert.ok(existsSync(csc), `Expected Windows C# compiler at ${csc}`);
	const csPath = `${outExe}.cs`;
	const src = [
		'using System;',
		'class FfmpegStub {',
		'  static int Main(string[] args) {',
		'    foreach (string a in args) {',
		`      if (a == "-encoders") { Console.WriteLine(${JSON.stringify(encoderOut)}); return 0; }`,
		'    }',
		`    Console.WriteLine(${JSON.stringify(versionOut)});`,
		'    return 0;',
		'  }',
		'}',
	].join('\n');
	writeFileSync(csPath, src, 'utf8');
	const res = spawnSync(csc, ['/nologo', `/out:${outExe}`, csPath], { encoding: 'utf8', windowsHide: true });
	assert.equal(res.status, 0, `csc.exe failed: ${res.stdout} ${res.stderr}`);
	return outExe;
}

try {
	check('classifier: OR takes the most permissive, AND the most restrictive', () => {
		assert.equal(classify('MIT'), 'permissive');
		assert.equal(classify('(MIT OR GPL-3.0)'), 'permissive');
		assert.equal(classify('MPL-2.0 AND MIT'), 'weak-copyleft');
		assert.equal(classify('GPL-2.0-only'), 'strong-copyleft');
		assert.equal(classify('GPL-2.0 WITH Classpath-exception-2.0'), 'strong-copyleft');
		assert.equal(classify('LGPL-2.1-or-later'), 'weak-copyleft');
		assert.equal(classify('CC-BY-4.0'), 'attribution');
		assert.equal(classify('CC-BY-SA-4.0'), 'strong-copyleft');
		assert.equal(classify('Remotion-License'), 'custom');
		assert.equal(classify(''), 'unknown');
	});

	check('Remotion packages are exact-pinned to one 4.x version', () => {
		const versions = new Map<string, string>();
		for (const ws of ['app', 'engine', '.']) {
			const p = JSON.parse(readFileSync(path.join(ROOT, ws, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
			for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
				for (const [name, v] of Object.entries(p[field] ?? {})) {
					if (name !== 'remotion' && !name.startsWith('@remotion/')) continue;
					assert.match(v, /^4\.\d+\.\d+$/, `${ws}/package.json ${field}.${name} = "${v}": pin an exact 4.x version (see docs/legal/licensing.md before any 5.x upgrade)`);
					versions.set(`${ws}:${name}`, v);
				}
			}
		}
		assert.ok(versions.size >= 5, 'expected the Remotion packages to be declared');
		assert.equal(new Set(versions.values()).size, 1, `Remotion versions differ: ${JSON.stringify(Object.fromEntries(versions))}`);
	});

	check('installed Remotion is 4.x', () => {
		const v = (JSON.parse(readFileSync(path.join(ROOT, 'node_modules', 'remotion', 'package.json'), 'utf8')) as { version: string }).version;
		assert.match(v, /^4\./, `installed remotion is ${v}`);
	});

	check('npm production tree: no strong copyleft, no unknown licence', () => {
		const rows = npmEntries();
		assert.ok(rows.length > 100, `only ${rows.length} packages found; is npm ls working?`);
		const bad = rows.filter((r) => r.cls === 'strong-copyleft' || r.cls === 'unknown');
		assert.deepEqual(bad.map((r) => `${r.name}@${r.version} (${r.license})`), [], 'run scripts/license-audit.mts and resolve these before shipping');
	});

	check('parseFfmpegBuild parses --enable-gpl, --enable-gplv3, --enable-nonfree, and LGPL cleanly', () => {
		const lgpl = parseFfmpegBuild('ffmpeg version 8.1-lgpl\nconfiguration: --disable-gpl --enable-ffnvcodec\n', ' V....D h264_mf\n V....D libopenh264\n');
		assert.equal(lgpl.gpl, false);
		assert.equal(lgpl.nonfree, false);
		assert.equal(lgpl.configurationKnown, true);
		assert.deepEqual(lgpl.encoders, ['h264_mf', 'libopenh264']);

		const gplv3 = parseFfmpegBuild('ffmpeg version 8.1\nconfiguration: --enable-gplv3 --enable-nonfree\n', '');
		assert.equal(gplv3.gpl, true);
		assert.equal(gplv3.nonfree, true);

		const unknownCfg = parseFfmpegBuild('ffmpeg version 8.1\n', '');
		assert.equal(unknownCfg.configurationKnown, false);
	});

	check('ship-time FFmpeg gate refuses the current system GPL FFmpeg build (function + build-dist CLI)', () => {
		const sysProbed = probeFfmpeg(ffmpegPath());
		assert.equal(sysProbed.ok, true, 'expected local FFmpeg on PATH for gate test');
		assert.equal(sysProbed.gpl, true, 'expected current local FFmpeg to report --enable-gpl');
		assert.throws(
			() => validateShippableFfmpeg(sysProbed.executable),
			/Refusing to package GPL FFmpeg.*--enable-gpl/i,
		);
		assert.throws(
			() => stageFfmpegBinaries(path.join(sandbox, 'gpl-stage'), { required: true, allowPathFallback: true }),
			/Refusing to package GPL FFmpeg.*--enable-gpl/i,
		);
		const cliFail = spawnSync(
			process.execPath,
			[TSX_CLI, 'scripts/build-dist.mts', '--only=server', '--require-ffmpeg', '--resources-dir', path.join(sandbox, 'cli-gpl-res')],
			{
				cwd: APP_DIR,
				env: { ...process.env, CLS_FFMPEG: '', CLS_FFPROBE: '', TEMP: TMP_BASE, TMP: TMP_BASE },
				encoding: 'utf8',
				windowsHide: true,
				timeout: 30000,
			},
		);
		assert.notEqual(cliFail.status, 0, 'build-dist --require-ffmpeg must fail non-zero on system GPL FFmpeg');
		assert.match(cliFail.stderr + cliFail.stdout, /Refusing to package GPL FFmpeg/i);
	});

	check('ship-time FFmpeg gate rejects nonfree/unknown/libx264 stubs and stages valid LGPL stub', () => {
		const stubDir = path.join(sandbox, 'stubs');
		mkdirSync(stubDir, { recursive: true });
		const lgplEncoders = [' V..... = Video', ' V....D h264_mf  H.264', ' V....D libopenh264', ' A....D aac'].join('\n');

		const nonfreeExe = compileExeStub(
			path.join(stubDir, 'ffmpeg-nonfree.exe'),
			'ffmpeg version 8.1-nonfree\nconfiguration: --disable-gpl --enable-nonfree',
			lgplEncoders,
		);
		assert.throws(() => validateShippableFfmpeg(nonfreeExe), /Refusing to package nonfree FFmpeg/i);

		const unknownExe = compileExeStub(
			path.join(stubDir, 'ffmpeg-unknown.exe'),
			'ffmpeg version 8.1-stripped',
			lgplEncoders,
		);
		assert.throws(() => validateShippableFfmpeg(unknownExe), /missing "configuration:" flags/i);

		const sneakyX264Exe = compileExeStub(
			path.join(stubDir, 'ffmpeg-x264.exe'),
			'ffmpeg version 8.1-sneaky\nconfiguration: --disable-gpl',
			' V....D libx264\n V....D h264_mf\n',
		);
		assert.throws(() => validateShippableFfmpeg(sneakyX264Exe), /GPL encoder \(libx264\/libx265\)/i);

		const lgplBinSrc = path.join(stubDir, 'lgpl-src');
		mkdirSync(lgplBinSrc, { recursive: true });
		const lgplFfmpeg = compileExeStub(
			path.join(lgplBinSrc, 'ffmpeg.exe'),
			'ffmpeg version 8.1-lgpl-stub\nconfiguration: --disable-gpl --enable-ffnvcodec',
			lgplEncoders,
		);
		const lgplFfprobe = compileExeStub(
			path.join(lgplBinSrc, 'ffprobe.exe'),
			'ffprobe version 8.1-lgpl-stub\nconfiguration: --disable-gpl',
		);

		const cliRes = path.join(sandbox, 'cli-lgpl-res');
		const cliOk = spawnSync(
			process.execPath,
			[TSX_CLI, 'scripts/build-dist.mts', '--only=server', '--require-ffmpeg', '--resources-dir', cliRes],
			{
				cwd: APP_DIR,
				env: { ...process.env, CLS_FFMPEG: lgplFfmpeg, CLS_FFPROBE: lgplFfprobe, TEMP: TMP_BASE, TMP: TMP_BASE },
				encoding: 'utf8',
				windowsHide: true,
				timeout: 30000,
			},
		);
		assert.equal(cliOk.status, 0, `build-dist with LGPL stub failed: ${cliOk.stderr}\n${cliOk.stdout}`);
		assert.ok(existsSync(path.join(cliRes, 'bin', 'ffmpeg.exe')), 'staged LGPL ffmpeg.exe exists');
		assert.ok(existsSync(path.join(cliRes, 'bin', 'ffprobe.exe')), 'staged LGPL ffprobe.exe exists');
		const meta = JSON.parse(readFileSync(path.join(cliRes, 'bin', '.stage-meta.json'), 'utf8')) as {
			gpl?: boolean;
			nonfree?: boolean;
			version?: string;
		};
		assert.equal(meta.gpl, false);
		assert.equal(meta.nonfree, false);
		assert.equal(meta.version, '8.1-lgpl-stub');

		const reused = stageFfmpegBinaries(path.join(cliRes, 'bin'), { ffmpegExe: lgplFfmpeg, ffprobeExe: lgplFfprobe });
		assert.ok(reused && reused.reused === true, 'unchanged staged FFmpeg binaries are reused');
	});

	check('media.ts selectProxyEncoderLadder never selects libx264 on LGPL builds', () => {
		const lgplBuild = { gpl: false, encoders: ['h264_nvenc', 'h264_mf', 'libopenh264', 'libx264'] };
		assert.deepEqual(selectProxyEncoderLadder(lgplBuild, false), ['h264_nvenc', 'h264_mf', 'libopenh264']);
		assert.deepEqual(selectProxyEncoderLadder(lgplBuild, true), ['h264_mf', 'libopenh264']);
		const gplBuild = { gpl: true, encoders: ['h264_mf', 'libx264'] };
		assert.deepEqual(selectProxyEncoderLadder(gplBuild, true), ['h264_mf', 'libx264']);
	});

	check('sidecar runtime modules avoid hardcoded libx264 and bare ffmpeg/ffprobe spawns', () => {
		const runtimeMods = ['ingest.py', 'memelib.py', 'sfxlib.py', 'tts.py', 'asr.py', 'ocr.py', 'redact.py', 'smartzoom.py'];
		for (const file of runtimeMods) {
			const src = readFileSync(path.join(ROOT, 'sidecar', 'src', 'cls_sidecar', file), 'utf8');
			assert.equal(/["']libx264["']/.test(src), false, `${file} must not hardcode libx264`);
			assert.equal(/subprocess\.run\(\s*\[\s*["']ff(?:mpeg|probe)["']/.test(src), false, `${file} must use resolve_ffmpeg_binary()`);
			assert.equal(/_run\(\s*\[\s*["']ff(?:mpeg|probe)["']/.test(src), false, `${file} _run must use resolve_ffmpeg_binary()`);
		}
	});
} finally {
	rmSync(sandbox, { recursive: true, force: true });
}

console.log(`license guard: ${n} checks passed`);
