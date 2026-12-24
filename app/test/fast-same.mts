// Does the fast export draw what Remotion's screenshots show? Compares frames of whole sequences: every component of a project
// a third and three quarters into its clip, and the middle of every cut.
//   node ../node_modules/tsx/dist/cli.mjs test/fast-same.mts <project-dir> [seq,seq|all] [--part 1/3] [--only Component] [--scale 0.5]
// Pictures that differ are kept in D:\ChumpsLabStudio\cache\fast-same. Exit code 1 if any does.
import '../scripts/lib/own-temp.mjs';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { isForceCpu, requireRemotionBrowser } from '@cls/engine/scripts/lib/hw';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { Project } from '@cls/engine/src/seq/schema';
import { fastStills, near, pngNv12, savePng } from './lib/fast-still.mjs';

const args = process.argv.slice(2), flag = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const dir = path.resolve(args[0]), project = Project.parse(JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8')));
const wanted = !args[1] || args[1].startsWith('--') || args[1] === 'all' ? null : args[1].split(','), [part, parts] = flag('--part', '1/1').split('/').map(Number), only = flag('--only', ''), scale = Number(flag('--scale', '0.5'));
const OUT = 'D:/ChumpsLabStudio/cache/fast-same', TMP = path.join(OUT, `tmp-${process.pid}`);
mkdirSync(TMP, { recursive: true });

const { serveUrl } = await getBundle(true), media = await startMediaServer(dir);
const browser = await openBrowser('chrome', { browserExecutable: requireRemotionBrowser(), chromiumOptions: { gl: isForceCpu() ? 'swangle' : 'angle' } });
let bad = 0, all = 0;
for (const seq of project.sequences.filter((s) => !wanted || wanted.some((w) => s.id.includes(w)))) {
	const moments: { frame: number; name: string }[] = [], at = (t: number, name: string) => { const frame = Math.round(t * seq.fps); if (!moments.some((m) => Math.abs(m.frame - frame) < 3)) moments.push({ frame, name }); };
	for (const track of seq.videoTracks) if (!track.hidden) for (const c of track.clips) {
		const name = c.component?.component ?? (c.graphic ? 'graphic' : 'clip');
		if (only && !name.includes(only)) continue;
		if (c.component || c.graphic) for (const f of [0.33, 0.75]) at(c.start + c.duration * f, name);
		if (c.tIn) at(c.start, `cut ${c.tIn.type}`);
	}
	const mine = moments.sort((a, b) => a.frame - b.frame).filter((_, i) => i % parts === part - 1);
	if (!mine.length) continue;
	const fast = await fastStills(dir, project, seq.id, mine.map((m) => m.frame), scale), props = { project, sequenceId: seq.id, assetBase: media.url, noAudio: true };
	const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps: props, puppeteerInstance: browser, logLevel: 'error' });
	let next = 0;
	await Promise.all([0, 1, 2].map(async () => {
		for (let i = next++; i < mine.length; i = next++) {
			const { frame, name } = mine[i], slug = `${seq.id}-${frame}-${name.replace(/\W+/g, '_')}`, png = path.join(TMP, `${slug}.png`);
			// (Remotion's local server drops a connection now and then when several tests run.)
			for (let tries = 1; ; tries++) try { await renderStill({ composition, serveUrl, frame, output: png, inputProps: props, scale, puppeteerInstance: browser, logLevel: 'error' }); break; } catch (e) { if (tries >= 4) throw e; }
			const n = near(fast[i].nv12, pngNv12(png, fast[i]), fast[i]), differs = n.worst < 20 || n.db < 32;
			all++;
			if (differs) { bad++; savePng(fast[i], path.join(OUT, `${slug}-fast.png`)); copyFileSync(png, path.join(OUT, `${slug}-shot.png`)); }
			console.log(`${differs ? 'DIFF' : 'same'} ${seq.id.padEnd(26)} ${String(frame).padStart(6)} ${name.padEnd(24)} ${n.db.toFixed(1).padStart(5)} dB, worst block ${n.worst.toFixed(1).padStart(5)} at ${n.at.join(',')}${fast[i].under ? ', under' : ''}`);
			rmSync(png, { force: true });
		}
	}));
}
await browser.close({ silent: true }); await media.close();
rmSync(TMP, { recursive: true, force: true });
console.log(`${all - bad} of ${all} the same`);
process.exit(bad ? 1 : 0);
