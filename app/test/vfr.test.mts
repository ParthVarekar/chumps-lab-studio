/**
 * Two-tier VFR ingest gate, modern CFR conform (`-fps_mode cfr`), and audio resync (`aresample=async=1000`) tests.
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/vfr.test.mts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { ensureWebPlayable, probe } from '../server/media';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';

let checks = 0;
function check(cond: unknown, msg: string) {
	checks++;
	assert(cond, msg);
}

function runFfmpeg(args: string[]) {
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
		encoding: 'utf8',
		maxBuffer: 16e6,
		windowsHide: true,
	});
	if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${r.stderr}\nargs: ${args.join(' ')}`);
}

/** Find first frame >= seekStart where mean luminance exceeds minY (default 180 on 0..255 white flash). */
function detectFlashTime(file: string, seekStart: number, windowSec: number, minY = 180): number {
	const probeFrames = spawnSync(
		ffmpegPath(),
		[
			'-hide_banner', '-loglevel', 'error',
			'-ss', String(Math.max(0, seekStart - 1)), '-copyts', '-i', file, '-to', String(seekStart + windowSec),
			'-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-',
			'-f', 'null', '-',
		],
		{ encoding: 'utf8', maxBuffer: 16e6, windowsHide: true },
	);
	if (probeFrames.status !== 0) throw new Error(`signalstats failed: ${probeFrames.stderr}`);
	let curPts: number | null = null;
	for (const line of probeFrames.stdout.split(/\r?\n/)) {
		const mPts = line.match(/pts_time:([0-9.]+)/);
		if (mPts) curPts = Number(mPts[1]);
		const mVal = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/);
		if (mVal && curPts !== null && curPts >= seekStart && Number(mVal[1]) >= minY) {
			return curPts;
		}
	}
	throw new Error(`No white flash (>= ${minY} YAVG) found in ${file} between ${seekStart}s and ${seekStart + windowSec}s`);
}

/** Find first audio timestamp >= seekStart where RMS exceeds threshold dB using ffmpeg astats. */
function detectBeepTime(file: string, seekStart: number, windowSec: number, minDb = -25): number {
	const r = spawnSync(
		ffmpegPath(),
		[
			'-hide_banner', '-loglevel', 'error',
			'-ss', String(Math.max(0, seekStart - 1)), '-copyts', '-i', file, '-to', String(seekStart + windowSec),
			'-af', 'asetnsamples=n=480,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
			'-f', 'null', '-',
		],
		{ encoding: 'utf8', maxBuffer: 16e6, windowsHide: true },
	);
	if (r.status !== 0) throw new Error(`astats failed: ${r.stderr}`);
	let curPts: number | null = null;
	for (const line of r.stdout.split(/\r?\n/)) {
		const mPts = line.match(/pts_time:([0-9.]+)/);
		if (mPts) curPts = Number(mPts[1]);
		const mDb = line.match(/lavfi\.astats\.Overall\.RMS_level=(-?[0-9.]+)/);
		if (mDb && curPts !== null && curPts >= seekStart && Number(mDb[1]) >= minDb) {
			return curPts;
		}
	}
	throw new Error(`No audio beep (>= ${minDb} dB) found in ${file} between ${seekStart}s and ${seekStart + windowSec}s`);
}

const cacheRoot = 'D:\\ChumpsLabStudio\\cache';
mkdirSync(cacheRoot, { recursive: true });
const tmpDir = mkdtempSync(path.join(cacheRoot, 'vfr-test-'));

try {
	const projDir = path.join(tmpDir, 'proj');
	mkdirSync(path.join(projDir, 'media'), { recursive: true });

	// 1. Existing QA VFR screen recording
	const qaVfr = 'D:\\ChumpsLabStudio\\qa-media\\vfr-screen.mp4';
	if (existsSync(qaVfr)) {
		const pQa = probe(qaVfr, 'video');
		check(pQa.isVfr === true, `Expected qa-media/vfr-screen.mp4 isVfr=true, got ${JSON.stringify(pQa)}`);
		check(pQa.vfrTier === 'tier2', `Expected vfrTier=tier2 for qa-media/vfr-screen.mp4, got ${pQa.vfrTier}`);

		// Probe cache hit check
		const t0 = performance.now();
		const pQaCached = probe(qaVfr, 'video');
		const dt = performance.now() - t0;
		check(pQaCached === pQa && dt < 25, `Expected probeCache hit (<25ms, got ${dt.toFixed(2)}ms)`);

		const dest = path.join(projDir, 'media', 'vfr-screen.mp4');
		copyFileSync(qaVfr, dest);
		const origStat = statSync(dest);
		const res = await ensureWebPlayable(projDir, 'vfr-screen.mp4', pQa);
		const afterStat = statSync(dest);
		check(res.relPath === 'media/_proxies/vfr-screen.mp4.mp4', `Expected proxy path, got ${res.relPath}`);
		check(res.probed.isVfr === false, `Expected conformed proxy isVfr=false, got ${JSON.stringify(res.probed)}`);
		check(origStat.size === afterStat.size && origStat.mtimeMs === afterStat.mtimeMs, 'Expected original file untouched');
		console.log(`[1/5] qa-media VFR ok -> ${res.probed.fps} fps CFR (cache ${dt.toFixed(2)}ms)`);
	}

	// 2. Generated stutter-pattern VFR (non-uniform micro-deltas without long pause)
	const stutterPath = path.join(projDir, 'media', 'stutter.mp4');
	runFfmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=8',
		'-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=8',
		'-vf', "select='not(eq(mod(n,4),1)+eq(mod(n,7),3))'",
		'-fps_mode', 'vfr', '-video_track_timescale', '1000',
		'-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
		'-c:a', 'aac', '-ar', '48000',
		stutterPath,
	]);
	const pStutter = probe(stutterPath, 'video');
	check(pStutter.isVfr === true, `Expected stutter.mp4 isVfr=true, got ${JSON.stringify(pStutter)}`);
	const resStutter = await ensureWebPlayable(projDir, 'stutter.mp4', pStutter);
	check(resStutter.relPath === 'media/_proxies/stutter.mp4.mp4', `Expected proxy for stutter.mp4, got ${resStutter.relPath}`);
	check(resStutter.probed.isVfr === false, `Expected stutter proxy isVfr=false, got ${JSON.stringify(resStutter.probed)}`);
	console.log(`[2/5] Stutter VFR ok -> detected=${pStutter.vfrTier}, conformed=${resStutter.probed.fps} fps`);

	// 3. Generated pause-gap VFR with audio gap (OBS-style capture freeze + dropped audio)
	const pausePath = path.join(projDir, 'media', 'pause-gap.mkv');
	runFfmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=8',
		'-f', 'lavfi', '-i', 'sine=f=520:r=48000:d=8',
		'-vf', "select='lt(t,2.5)+gt(t,4.5)'",
		'-af', "aselect='lt(t,2.5)+gt(t,4.5)'",
		'-fps_mode', 'vfr',
		'-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
		'-c:a', 'aac', '-ar', '48000',
		pausePath,
	]);
	const pPause = probe(pausePath, 'video');
	check(pPause.isVfr === true, `Expected pause-gap.mkv isVfr=true, got ${JSON.stringify(pPause)}`);
	const resPause = await ensureWebPlayable(projDir, 'pause-gap.mkv', pPause);
	check(resPause.probed.isVfr === false, `Expected pause-gap proxy isVfr=false, got ${JSON.stringify(resPause.probed)}`);
	check((resPause.probed.duration ?? 0) >= 7.5, `Expected filled proxy duration >= 7.5s, got ${resPause.probed.duration}`);
	console.log(`[3/5] Pause-gap VFR ok -> detected=${pPause.vfrTier}, conformed duration=${resPause.probed.duration}s`);

	// 4. True-negative CFR checks (standard QA clips + odd-header CFR exercising Tier 2)
	const qaCfr30 = 'D:\\ChumpsLabStudio\\qa-media\\1080p30.mp4';
	if (existsSync(qaCfr30)) {
		const p30 = probe(qaCfr30, 'video');
		check(p30.isVfr === false && p30.vfrTier === 'tier1', `Expected 1080p30.mp4 tier1 isVfr=false, got ${JSON.stringify(p30)}`);
	}
	const qa23976 = 'D:\\ChumpsLabStudio\\qa-media\\23976fps.mp4';
	if (existsSync(qa23976)) {
		const p239 = probe(qa23976, 'video');
		check(p239.isVfr === false && p239.vfrTier === 'tier1', `Expected 23976fps.mp4 tier1 isVfr=false, got ${JSON.stringify(p239)}`);
	}
	const oddHeaderCfr = path.join(projDir, 'media', 'odd-header-cfr.mkv');
	runFfmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=6',
		'-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=6',
		'-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
		'-c:a', 'aac', '-ar', '48000',
		oddHeaderCfr,
	]);
	const pOdd = probe(oddHeaderCfr, 'video');
	check(pOdd.vfrTier === 'tier2' && pOdd.isVfr === false, `Expected MKV CFR odd-header-cfr.mkv tier2 isVfr=false, got ${JSON.stringify(pOdd)}`);
	const resOdd = await ensureWebPlayable(projDir, 'odd-header-cfr.mkv', pOdd);
	check(resOdd.probed.isVfr === false && Math.abs((resOdd.probed.fps ?? 0) - 30) < 0.2, `Expected CFR proxy @ 30fps, got ${JSON.stringify(resOdd.probed)}`);

	const fragMp4Cfr = path.join(projDir, 'media', 'frag-cfr.mp4');
	runFfmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=6',
		'-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=6',
		'-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
		'-movflags', 'frag_keyframe+empty_moov+default_base_moof',
		'-c:a', 'aac', '-ar', '48000',
		fragMp4Cfr,
	]);
	const pFrag = probe(fragMp4Cfr, 'video');
	check(pFrag.isVfr === false, `Expected fragmented CFR MP4 isVfr=false, got ${JSON.stringify(pFrag)}`);
	console.log(`[4/5] True-negative CFR checks ok (mkv tier=${pOdd.vfrTier}, frag=${pFrag.vfrTier}, isVfr=false)`);

	// 5. 10-minute (600s) VFR A/V sync conform check (< 1 frame drift at end)
	const tenMinVfr = path.join(projDir, 'media', 'ten-min-vfr.mkv');
	runFfmpeg([
		'-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=600',
		'-f', 'lavfi', '-i', "aevalsrc='0.6*sin(2*PI*1000*t)*(between(t,5.0,5.25)+between(t,595.0,595.25))':s=48000:d=600",
		'-vf', "drawbox=x=0:y=0:w=320:h=180:color=white:t=fill:enable='between(t,5.0,5.25)+between(t,595.0,595.25)',select='lt(t,6)+gt(t,594)+between(t,6,594)*not(eq(mod(n,5),2)+between(mod(n,900),400,445))'",
		'-af', "aselect='not(between(t,120,124)+between(t,360,363))'",
		'-fps_mode', 'vfr',
		'-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p',
		'-c:a', 'aac', '-b:a', '96k', '-ar', '48000',
		tenMinVfr,
	]);
	const pLong = probe(tenMinVfr, 'video');
	check(pLong.isVfr === true, `Expected ten-min-vfr.mkv isVfr=true, got ${JSON.stringify(pLong)}`);
	const resLong = await ensureWebPlayable(projDir, 'ten-min-vfr.mkv', pLong);
	check(resLong.probed.isVfr === false, `Expected 10-min proxy isVfr=false, got ${JSON.stringify(resLong.probed)}`);

	const proxyLongAbs = path.join(projDir, resLong.relPath);
	const startFlash = detectFlashTime(proxyLongAbs, 4.0, 3.0);
	const startBeep = detectBeepTime(proxyLongAbs, 4.0, 3.0);
	const endFlash = detectFlashTime(proxyLongAbs, 593.5, 4.0);
	const endBeep = detectBeepTime(proxyLongAbs, 593.5, 4.0);

	const fps = resLong.probed.fps ?? resLong.probed.targetFps ?? 30;
	const frameSec = 1 / fps;
	const startDrift = Math.abs(startFlash - startBeep);
	const endDrift = Math.abs(endFlash - endBeep);
	const endAbsDrift = Math.abs(endFlash - 595.0);
	check(startDrift < frameSec, `Start A/V drift ${startDrift.toFixed(4)}s >= 1 frame (${frameSec.toFixed(4)}s)`);
	check(endDrift < frameSec, `End A/V drift at 595s ${endDrift.toFixed(4)}s >= 1 frame (${frameSec.toFixed(4)}s) (flash=${endFlash.toFixed(4)}s beep=${endBeep.toFixed(4)}s)`);
	check(endAbsDrift < 0.15, `End wall-clock position drifted too far: flash=${endFlash.toFixed(4)}s vs expected 595.0s`);
	console.log(
		`[5/5] 10-min VFR conform A/V sync ok @ ${fps}fps (1 frame = ${(frameSec * 1000).toFixed(1)}ms): ` +
		`start drift ${(startDrift * 1000).toFixed(1)}ms, 595s flash=${endFlash.toFixed(3)}s beep=${endBeep.toFixed(3)}s, end drift ${(endDrift * 1000).toFixed(1)}ms`,
	);

	console.log(`VFR tests: ${checks} checks passed`);
} finally {
	rmSync(tmpDir, { recursive: true, force: true });
}
