/**
 * Builds Chumps Lab Studio as a folder that runs on any Windows PC (x64) without Node, Python or FFmpeg: unpack and start.
 *
 *   cd app && node ../node_modules/tsx/dist/cli.mjs scripts/pack.mts [--out=D:/ChumpsLabStudio/dist] [--no-ai] [--zip]
 *     For trying it out here. It may take the FFmpeg of this PC and Remotion's own video libraries, which are GPL, and says
 *     so in its name, in README.txt and in build-info.json. It must not be given to anybody.
 *
 *   … scripts/pack.mts --distribution --ffmpeg=<folder of an LGPL shared build of FFmpeg 7.1>
 *     For customers. Refuses anything that is GPL or not free. Still to come before a sale: docs/product/packaged-qa.md.
 *
 *   … --msix [--msix-name=… --msix-publisher="CN=…"]
 *     Also as a package for the Microsoft Store, not signed (the Store signs it). Name and publisher come from Partner Center.
 *     Needs makeappx.exe of the Windows SDK.
 *
 * Nothing is downloaded, signed or published.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PAGES } from '../server/help';
import { findLocalFfmpegForStaging, buildDistBundles, buildRemotionBundle, stageRemotionBrowser, validateShippableFfmpeg } from './build-dist.mjs';
import { stageAiRuntime } from './lib/ai-runtime.mjs';
import { missingRuntime } from './lib/pe.mjs';
import { brandExe } from './lib/win-exe.mjs';

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n`;
const APP = path.resolve(import.meta.dirname, '..'), REPO = path.resolve(APP, '..'), STUDIO = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', NAME = 'Chumps Lab Studio';
const flag = (k: string) => process.argv.includes(`--${k}`), value = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const distribution = flag('distribution'), { version } = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8')) as { version: string };
const outRoot = path.resolve(value('out') ?? path.join(STUDIO, 'dist')), out = path.join(outRoot, `${NAME.replaceAll(' ', '-')}-${version}-win-x64${distribution ? '' : '-local-test'}`), res = path.join(out, 'resources');
const t0 = Date.now(), log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s] ${s}`);
const sizeOf = (p: string): number => { const s = statSync(p, { throwIfNoEntry: false }); return !s ? 0 : s.isDirectory() ? readdirSync(p).reduce((n, f) => n + sizeOf(path.join(p, f)), 0) : s.size; }, mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`;
const refuse = (why: string): never => { console.error(`\nNot built: ${why}`); process.exit(1); };

// ------------------------------------------------------------------ licences
/** What an FFmpeg library says about itself. */
const licenceIn = (dll: string) => /lib(?:av|sw)\w+ license: ([ -~]{4,60})/.exec(readFileSync(dll).toString('latin1'))?.[1]?.trim() ?? 'unknown';
const isGpl = (s: string) => /(^|[^L])GPL|nonfree|unredistributable|unknown/i.test(s);
const MEDIA = /^(avcodec|avdevice|avfilter|avformat|avutil|swresample|swscale)-\d+\.dll$/i;

const lgpl = value('ffmpeg') ?? process.env.CLS_LGPL_FFMPEG_DIR, lgplBin = lgpl ? [path.join(lgpl, 'bin'), lgpl].find((d) => existsSync(path.join(d, 'ffmpeg.exe'))) : undefined;
if (lgpl && !lgplBin) refuse(`there is no ffmpeg.exe in ${lgpl}.`);
if (distribution && !lgplBin) refuse('a build for customers needs an LGPL shared build of FFmpeg 7.1 (its DLLs replace the GPL ones that Remotion ships). Give its folder with --ffmpeg=…\nSource: github.com/BtbN/FFmpeg-Builds/releases, ffmpeg-n7.1-latest-win64-lgpl-shared-7.1.zip (T-0033).');
const ffmpeg = lgplBin ? { ffmpegExe: path.join(lgplBin, 'ffmpeg.exe'), ffprobeExe: path.join(lgplBin, 'ffprobe.exe') } : findLocalFfmpegForStaging({ allowPathFallback: true });
if (!ffmpeg.ffmpegExe || !ffmpeg.ffprobeExe) refuse('no FFmpeg was found on this PC.');
if (distribution || lgplBin) try { validateShippableFfmpeg(ffmpeg.ffmpegExe!); } catch (e) { refuse((e as Error).message); }

if (existsSync(out) && !existsSync(path.join(out, 'build-info.json'))) refuse(`${out} exists and is not an earlier build. Move it away first.`);
rmSync(out, { recursive: true, force: true });
mkdirSync(res, { recursive: true });

// ------------------------------------------------------------------ the editor, its server and what renders
log('Building the editor');
const vite = spawnSync(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: APP, encoding: 'utf8', windowsHide: true });
if (vite.status !== 0) refuse(`the editor did not build:\n${(vite.stderr || vite.stdout).slice(-1500)}`);
await buildDistBundles();
const bundle = await buildRemotionBundle(), browser = stageRemotionBrowser();
log(`Program parts ready (renderer ${bundle.reused ? 'unchanged' : 'built'})`);

cpSync(path.join(REPO, 'node_modules/electron/dist'), out, { recursive: true, filter: (s) => path.basename(s) !== 'default_app.asar' && (!/[\\/]locales[\\/]/.test(s) || /en-US\.pak$/.test(s)) });
renameSync(path.join(out, 'electron.exe'), path.join(out, `${NAME}.exe`));
brandExe(path.join(out, `${NAME}.exe`), { icon: path.join(APP, 'assets/icon.ico'), version, tmp: path.join(STUDIO, 'tmp'), strings: { CompanyName: 'Chumps Lab', FileDescription: NAME, InternalName: 'ChumpsLabStudio', LegalCopyright: 'Copyright 2026 Chumps Lab', OriginalFilename: `${NAME}.exe`, ProductName: NAME } });
log(`${NAME}.exe has its name, version and icon`);

const main = path.join(res, 'app');
mkdirSync(main, { recursive: true });
writeFileSync(path.join(main, 'package.json'), JSON.stringify({ name: 'chumps-lab-studio', productName: NAME, version, main: 'electron/main.cjs' }, null, '\t'));
for (const f of ['main.cjs', 'paths.cjs', 'preload.cjs', 'secrets.cjs', 'record.cjs', 'record-bar.cjs']) cpSync(path.join(APP, 'electron', f), path.join(main, 'electron', f));
cpSync(path.join(APP, 'assets/icon.png'), path.join(main, 'assets/icon.png'));
cpSync(path.join(APP, 'dist'), path.join(res, 'dist'), { recursive: true });
cpSync(path.join(APP, 'dist-server'), path.join(res, 'dist-server'), { recursive: true });
cpSync(bundle.outDir, path.join(res, 'remotion-bundle'), { recursive: true }); // with its source map: the renderer reads it to say where an error was
cpSync(browser.outDir, path.join(res, 'chrome-headless-shell'), { recursive: true });

// Packages the bundled server still loads by name, with all they need themselves, in the same places as here.
const modules = path.join(REPO, 'node_modules'), copied = new Set<string>();
const find = (name: string, from: string): string | null => { for (let d = from; ; d = path.dirname(d)) { const p = path.join(d, 'node_modules', name); if (existsSync(path.join(p, 'package.json'))) return p; if (d === path.dirname(d) || d === REPO) return null; } };
function take(name: string, from: string, needed = true) {
	const dir = find(name, from);
	if (!dir) { if (needed) throw new Error(`The package ${name} is missing.`); return; }
	if (copied.has(dir)) return;
	copied.add(dir);
	cpSync(dir, path.join(res, 'node_modules', path.relative(modules, dir)), { recursive: true, filter: (s) => !(path.dirname(s) === dir && path.basename(s) === 'node_modules') && !/\.(map|d\.ts|d\.mts|d\.cts|tsbuildinfo)$/.test(s) && !/[\\/](test|tests|__tests__|docs|example|examples)$/.test(s) });
	const p = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string> };
	for (const d of Object.keys(p.dependencies ?? {})) take(d, dir);
	for (const d of Object.keys(p.peerDependencies ?? {})) if (/^(react|react-dom|remotion)$/.test(d)) take(d, dir, false);
	for (const d of Object.keys(p.optionalDependencies ?? {})) if (/win32-x64-msvc/.test(d)) take(d, dir, false);
}
take('@remotion/renderer', APP);
const compositor = path.join(res, 'node_modules/@remotion/compositor-win32-x64-msvc');
if (!existsSync(path.join(compositor, 'remotion.exe'))) refuse('Remotion’s program for this kind of PC is missing (@remotion/compositor-win32-x64-msvc).');
if (lgplBin) {
	// The renderer loads these libraries and calls these two programs from its own folder.
	const mine = readdirSync(compositor).filter((f) => MEDIA.test(f) || /^ff(mpeg|probe)\.exe$/i.test(f));
	for (const f of mine) { if (!existsSync(path.join(lgplBin, f))) refuse(`${f} is not in ${lgplBin}. It has to be a shared build of FFmpeg 7.1.`); cpSync(path.join(lgplBin, f), path.join(compositor, f)); }
}
log(`${copied.size} packages copied`);

// FFmpeg: one file, or a small program with its libraries.
mkdirSync(path.join(res, 'bin'), { recursive: true });
if (lgplBin) {
	// What the LGPL asks for: its text, the GPL it builds on, and where the source is. The build says itself which source it was made from.
	const licence = ['LICENSE.txt', '../LICENSE.txt'].map((f) => path.join(lgplBin, f)).find((f) => existsSync(f)) ?? refuse(`There is no LICENSE.txt with the FFmpeg in ${lgplBin}, and it has to come along.`);
	const version = /ffmpeg version (\S+)/.exec(spawnSync(path.join(lgplBin, 'ffmpeg.exe'), ['-version'], { encoding: 'utf8' }).stdout)?.[1] ?? '', commit = /-g([0-9a-f]{7,})/.exec(version)?.[1] ?? refuse(`This FFmpeg does not say which source it was made from (${version}).`);
	writeFileSync(path.join(res, 'bin/FFMPEG-LICENSE.txt'), `This program uses FFmpeg ${version}, unchanged, under the GNU Lesser General Public License, version 3 or later.
Its files are avcodec, avdevice, avfilter, avformat, avutil, swresample, swscale, ffmpeg.exe and ffprobe.exe, in this folder and in
node_modules/@remotion/compositor-win32-x64-msvc. You may replace them with a changed version of your own that has the same interface.

Source code of FFmpeg: https://github.com/FFmpeg/FFmpeg/tree/${commit}
How it was built, and the sources of the libraries inside: https://github.com/BtbN/FFmpeg-Builds

${readFileSync(licence, 'utf8').replace(/\r/g, '')}
${'='.repeat(78)}

${readFileSync(path.join(APP, 'assets/licences/GPL-3.0.txt'), 'utf8')}`);
}
copyFileSync(realpathSync(ffmpeg.ffmpegExe!), path.join(res, 'bin/ffmpeg.exe')); copyFileSync(realpathSync(ffmpeg.ffprobeExe!), path.join(res, 'bin/ffprobe.exe'));
for (const f of readdirSync(path.dirname(ffmpeg.ffmpegExe!)).filter((x) => MEDIA.test(x) || /^(lib.+|zlib1)\.dll$/i.test(x))) cpSync(path.join(path.dirname(ffmpeg.ffmpegExe!), f), path.join(res, 'bin', f));

// Sounds (CC0) and brand icons (CC0). The stickers need credits in the video's description, so they stay out.
cpSync(path.join(STUDIO, 'library/sfx'), path.join(res, 'library/sfx'), { recursive: true });
cpSync(path.join(REPO, 'node_modules/@iconify-json/simple-icons/icons.json'), path.join(res, 'library/simple-icons.json'));
cpSync(path.join(APP, 'assets/example'), path.join(res, 'example'), { recursive: true });
let ai: string[] = [];
if (!flag('no-ai')) { log('Putting the Python part together'); ai = stageAiRuntime(path.join(res, 'sidecar'), { venv: path.join(REPO, 'sidecar/.venv'), source: path.join(REPO, 'sidecar/src/cls_sidecar') }).packages; log(`Python part ready: ${ai.length} packages, ${mb(sizeOf(path.join(res, 'sidecar')))}`); }

// Speech recognition that works without a download: whisper.cpp with OpenAI's small English model, both MIT (vendor/whisper/README.md).
const whisper = path.resolve(value('whisper') ?? path.join(STUDIO, 'vendor/whisper'));
if (!flag('no-ai')) {
	if (!existsSync(path.join(whisper, 'whisper-cli.exe')) || !readdirSync(whisper).some((f) => /^ggml-.*\.bin$/.test(f))) refuse(`there is no whisper-cli.exe with a model (ggml-*.bin) in ${whisper}. Name its folder with --whisper=…, or build with --no-ai.`);
	cpSync(whisper, path.join(res, 'whisper'), { recursive: true, filter: (s) => !/README\.md$/.test(s) });
	writeFileSync(path.join(res, 'whisper/LICENSE.txt'), `whisper.cpp (whisper-cli.exe, whisper.dll, ggml*.dll): Copyright (c) 2023-2026 The ggml authors\r\nWhisper (the model in ggml-*.bin): Copyright (c) 2022 OpenAI\r\n\r\nMIT License\r\n\r\n${MIT.replace(/\n/g, '\r\n')}`);
	log('Whisper is in, with its model');
}
// Microsoft's C++ runtime, which a fresh Windows does not have, beside the programs that need it. Every program here is asked.
const own: [string, string[]][] = [['sidecar', ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']], ['whisper', ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']]];
for (const [part, files] of own) if (existsSync(path.join(res, part))) for (const f of files) copyFileSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', f), path.join(res, part, f));
const python = path.join(res, 'sidecar'), alone = missingRuntime(out, (d) => (d.startsWith(python) ? [python, path.join(python, 'Lib/site-packages/numpy.libs'), path.join(python, 'Lib/site-packages/shapely.libs')] : []));
if (alone.length) refuse(`on a fresh PC these would not start:\n  ${alone.slice(0, 12).join('\n  ')}`);

// ------------------------------------------------------------------ last look at the licences, papers
for (const [page] of PAGES) cpSync(path.join(REPO, 'docs', `${page}.md`), path.join(res, 'docs', `${page}.md`)); // Help > User Guide
for (const f of ['pro-editing.jpg', 'pro-effects.jpg', 'review.jpg']) cpSync(path.join(REPO, 'docs/assets', f), path.join(res, 'docs/assets', f));
cpSync(path.join(REPO, 'THIRD_PARTY_NOTICES.md'), path.join(res, 'THIRD_PARTY_NOTICES.md'));
cpSync(path.join(out, 'LICENSES.chromium.html'), path.join(res, 'LICENSES.chromium.html'));
const libraries = [...readdirSync(compositor), ...readdirSync(path.join(res, 'bin'))].filter((f) => MEDIA.test(f)).map((f) => { const file = [path.join(compositor, f), path.join(res, 'bin', f)].find(existsSync)!; return { file: path.relative(out, file).replaceAll('\\', '/'), licence: licenceIn(file) }; });
const banned: string[] = [];
(function walk(d: string) { for (const e of readdirSync(d, { withFileTypes: true })) { if (/^((phonemizer|espeak|kokoro)[\w.-]*|(lib)?x26[45]\S*\.(dll|exe))$/i.test(e.name)) banned.push(path.relative(out, path.join(d, e.name))); else if (e.isDirectory()) walk(path.join(d, e.name)); } })(res);
const gpl = [...libraries.filter((l) => isGpl(l.licence)).map((l) => `${l.file} (${l.licence})`), ...banned, ...(!lgplBin ? [`resources/bin/ffmpeg.exe (${/--enable-gpl/.test(execFileSync(ffmpeg.ffmpegExe!, ['-version'], { encoding: 'utf8' })) ? 'GPL build' : 'not checked'})`] : [])];
if (distribution && gpl.length) { rmSync(out, { recursive: true, force: true }); refuse(`this may not be sold as it is:\n  ${gpl.join('\n  ')}`); }
const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
writeFileSync(path.join(out, 'build-info.json'), JSON.stringify({ name: NAME, version, commit, built: new Date().toISOString(), forDistribution: distribution, ...(gpl.length ? { mustNotBeDistributed: gpl } : {}), electron: readFileSync(path.join(REPO, 'node_modules/electron/dist/version'), 'utf8').trim(), renderer: bundle.engineHash, python: ai, mediaLibraries: libraries }, null, '\t'));
writeFileSync(path.join(out, 'cls.cmd'), ['@echo off', 'rem The command line of Chumps Lab Studio: cls --help', 'setlocal', 'set ELECTRON_RUN_AS_NODE=1', 'set CLS_PACKAGED=1', 'set "CLS_RESOURCES_DIR=%~dp0resources"', `"%~dp0${NAME}.exe" "%~dp0resources\\dist-server\\cls.cjs" %*`, ''].join('\r\n'));
writeFileSync(path.join(out, 'README.txt'), [`${NAME} ${version}`, '', `Start "${NAME}.exe". Nothing has to be installed.`, 'Your projects go into the folder you choose on the first start. Deleting this folder removes the program, not your projects.', '', 'Windows may warn about an unknown publisher: this build is not signed.', ...(distribution ? [] : ['', 'FOR TESTING ON THIS PC ONLY. It contains GPL parts (see build-info.json) and must not be passed on.']), ''].join('\r\n'));

const parts = [['Electron', sizeOf(out) - sizeOf(res)], ...readdirSync(res).map((f) => [f, sizeOf(path.join(res, f))] as [string, number])] as [string, number][];
log(`Done: ${out}`);
console.log(parts.filter(([, n]) => n > 2e6).sort((a, b) => b[1] - a[1]).map(([n, b]) => `  ${mb(b).padStart(8)}  ${n}`).join('\n'), `\n  ${mb(parts.reduce((n, [, b]) => n + b, 0)).padStart(8)}  all together`);
if (gpl.length) console.log(`\nFor testing on this PC only, because of:\n  ${gpl.join('\n  ')}`);
if (flag('msix')) {
	const kits = 'C:/Program Files (x86)/Windows Kits/10/bin', tool = existsSync(kits) ? readdirSync(kits).filter((v) => /^10\./.test(v)).sort().reverse().map((v) => path.join(kits, v, 'x64/makeappx.exe')).find(existsSync) : undefined;
	if (!tool) refuse('makeappx.exe of the Windows SDK is not here.');
	const extra = ['AppxManifest.xml', 'Store'].map((f) => path.join(out, f)), msix = `${out}.msix`;
	cpSync(path.join(APP, 'assets/store'), extra[1], { recursive: true });
	writeFileSync(extra[0], `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
	<Identity Name="${value('msix-name') ?? 'ChumpsLab.ChumpsLabStudio'}" Publisher="${value('msix-publisher') ?? 'CN=NOT-YET-FROM-PARTNER-CENTER'}" Version="${version.split('-')[0]}.0" ProcessorArchitecture="x64" />
	<Properties><DisplayName>${NAME}</DisplayName><PublisherDisplayName>Chumps Lab</PublisherDisplayName><Logo>Store\\StoreLogo.png</Logo></Properties>
	<Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
	<Resources><Resource Language="en-us" /></Resources>
	<Applications>
		<Application Id="ChumpsLabStudio" Executable="${NAME}.exe" EntryPoint="Windows.FullTrustApplication">
			<uap:VisualElements DisplayName="${NAME}" Description="Turns a screen recording into an edited video, on your own PC." BackgroundColor="transparent" Square150x150Logo="Store\\Square150x150Logo.png" Square44x44Logo="Store\\Square44x44Logo.png"><uap:DefaultTile Wide310x150Logo="Store\\Wide310x150Logo.png" /></uap:VisualElements>
		</Application>
	</Applications>
	<Capabilities><Capability Name="internetClient" /><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
`);
	rmSync(msix, { force: true });
	log('Making the Store package');
	try { execFileSync(tool!, ['pack', '/d', out, '/p', msix, '/o'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256e6 }); } catch (e) { rmSync(msix, { force: true }); refuse(`makeappx: ${String((e as { stdout?: Buffer }).stdout ?? e).slice(-700)}`); } finally { for (const f of extra) rmSync(f, { recursive: true, force: true }); }
	log(`${msix}: ${mb(statSync(msix).size)}, not signed`);
}
if (flag('zip')) { const zip = `${out}.zip`; rmSync(zip, { force: true }); log('Packing'); execFileSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-a', '-c', '-f', zip, '-C', outRoot, path.basename(out)], { windowsHide: true }); log(`${zip}: ${mb(statSync(zip).size)}`); }
