// Three thumbnails for "Can AI Really Replace Faceless Editors?", one per kind of viewer, at 3840×2160:
//   a: who pays an editor   b: editors   c: who records tutorials.      node ../node_modules/tsx/dist/cli.mjs ../promo/scripts/thumbs-faceless.mts   (from app/)
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { UI } from './lib.mts';

const ROOT = path.resolve(import.meta.dirname, '../..'), OUT = 'D:/ChumpsLabStudio/promo/thumbnails';
const data = (p: string, t: string) => `data:${t};base64,${readFileSync(p).toString('base64')}`;
const font = (family: string, weight: number, file: string) => `@font-face{font-family:${family};font-weight:${weight};src:url(${data(`${ROOT}/engine/public/fonts/${file}.woff2`, 'font/woff2')})}`;
const self = JSON.parse(readFileSync(`${UI}/regions.json`, 'utf8')).self, clips = JSON.parse(readFileSync(`${UI}/self.json`, 'utf8')).clips as number;
const C = { ink: '#121316', paper: '#F6F6F2', lime: '#C9F24F', mango: '#FFB224', ember: '#FF6A4A', iris: '#9A8DFF', rose: '#FF8AB5', mint: '#3BD9A8', sky: '#56B4FF' };
const css = `${font('I', 700, 'inter-latin-700-normal')}${font('I', 800, 'inter-latin-800-normal')}${font('M', 500, 'jetbrains-mono-latin-500-normal')}${font('M', 800, 'jetbrains-mono-latin-800-normal')}
*{box-sizing:border-box;margin:0}body{width:1920px;height:1080px;overflow:hidden;font-family:I;font-weight:800;letter-spacing:-.05em;position:relative}
.h{position:absolute;white-space:nowrap;line-height:1}`;
const ARROW = 'M2 1.6 L2 21.4 L7.1 16.9 L10.4 24.2 L14 22.6 L10.8 15.5 L17.6 15.2 Z';
const cursor = (x: number, y: number, k: number, fill: string, label: string, rot = 0) => `<div style="position:absolute;left:${x}px;top:${y}px;transform:rotate(${rot}deg);transform-origin:0 0;z-index:5"><svg width="${20 * k}" height="${27 * k}" viewBox="0 0 20 27" style="overflow:visible;filter:drop-shadow(0 ${k}px ${k * 1.6}px rgba(0,0,0,.55))"><path d="${ARROW}" fill="${fill}" stroke="${C.ink}" stroke-width="1.3" stroke-linejoin="round"/></svg><div style="position:absolute;left:${15.5 * k}px;top:${19 * k}px;background:${fill};color:${C.ink};font-size:${11 * k}px;line-height:1;padding:.2em .36em .26em;border-radius:.22em;white-space:nowrap;box-shadow:0 ${k}px ${k * 2}px rgba(0,0,0,.4)">${label}</div></div>`;
const shot = data(`${UI}/self.png`, 'image/png');
/** A window onto the real timeline of the film: `part` of its tracks (fractions), drawn `width` px wide. */
const timeline = (width: number, part: [number, number, number, number], style = '') => {
	const t = self.track, x = t.x + t.w * part[0], y = t.y - 0.012 + t.h * part[1], w = t.w * part[2], h = t.h * part[3], full = width / w;
	return `<div style="position:relative;width:${width}px;height:${h * full * 9 / 16}px;overflow:hidden;${style}"><img src="${shot}" style="position:absolute;width:${full}px;left:${-x * full}px;top:${-y * full * 9 / 16}px"></div>`;
};
const kw = (s: string, c: string) => `<span style="color:${c}">${s}</span>`;
const pages: Record<string, string> = {
	a: `<body style="background:${C.ink}">
		<div style="position:absolute;left:-90px;top:612px;width:2100px;perspective:1600px">${timeline(2100, [0, 0, 1, 0.86], 'transform:rotateX(22deg) rotateZ(-3deg) scale(1.08);transform-origin:50% 0;filter:saturate(1.65) brightness(1.4) contrast(1.05);border-radius:22px')}</div>
		<div class="h" style="left:72px;top:42px;font-size:262px;color:${C.paper}">Still paying</div>
		<div class="h" style="left:72px;top:312px;font-size:262px;color:${C.lime}">an editor?</div>
		${cursor(1430, 640, 10.5, C.lime, 'AI')}
		<div class="h" style="left:72px;top:912px;font-size:100px;color:${C.ink};background:${C.lime};border-radius:24px;padding:14px 34px 20px;letter-spacing:-.04em;box-shadow:0 18px 50px rgba(0,0,0,.55)">${clips} clips. No human edits.</div>`,
	b: `<body style="background:${C.ember}">
		<div class="h" style="left:76px;top:56px;font-size:300px;color:${C.ink}">Editors,</div>
		<div class="h" style="left:76px;top:372px;font-size:214px;color:${C.ink}">are you <span style="background:${C.ink};color:${C.paper};border-radius:36px;padding:0 42px 26px 34px">next?</span></div>
		<div style="position:absolute;left:76px;top:690px;width:1900px;height:460px;background:${C.ink};border-radius:36px 0 0 0;padding:0;overflow:hidden;box-shadow:0 40px 90px rgba(60,10,0,.45)">
			<div style="position:absolute;left:30px;top:30px;filter:saturate(1.7) brightness(1.45)">${timeline(1900, [0.22, 0.13, 0.55, 0.6])}</div>
			<div style="position:absolute;left:1048px;top:0;width:12px;height:460px;background:${C.paper};box-shadow:0 0 34px rgba(246,246,242,.9)"></div>
		</div>
		${cursor(1066, 700, 11, C.lime, 'AI', -4)}`,
	c: `<body style="background:${C.mango}">
		<div class="h" style="left:76px;top:48px;font-size:226px;color:${C.ink}">Say it. <span style="background:${C.ink};color:${C.mango};border-radius:36px;padding:0 40px 28px 32px">It zooms.</span></div>
		<div class="h" style="left:76px;top:362px;font-size:118px;color:${C.ink};background:${C.paper};border-radius:44px;padding:26px 54px 36px;letter-spacing:-.04em;box-shadow:0 22px 50px rgba(120,70,0,.35)">“the while loop”</div>
		<div style="position:absolute;left:210px;top:512px;width:0;height:0;border-left:44px solid transparent;border-right:44px solid transparent;border-top:60px solid ${C.paper}"></div>
		<div style="position:absolute;left:84px;top:620px;width:1900px;height:520px;background:#16182B;border-radius:44px 0 0 0;box-shadow:0 40px 90px rgba(18,19,22,.5);font-family:M;font-weight:500;letter-spacing:-.02em;font-size:128px;color:${C.paper}">
			<div class="h" style="left:64px;top:26px;color:#565A7A">4</div>
			<div class="h" style="left:64px;top:170px;color:#C7C9F5">5</div>
			<div class="h" style="left:196px;top:136px;font-weight:800;border:12px solid ${C.mango};border-radius:30px;padding:24px 40px 30px">${kw('while', C.rose)} count &gt; ${kw('0', C.mango)}:</div>
			<div class="h" style="left:64px;top:316px;color:#565A7A">6<span style="margin-left:350px;opacity:.55">${kw('print', C.sky)}(count)</span></div>
		</div>`,
};
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 });
for (const [id, html] of Object.entries(pages)) {
	await page.setContent(`<style>${css}</style>${html}`, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	const file = `${OUT}/faceless-${id}.jpg` as const;
	await page.screenshot({ path: file, type: 'jpeg', quality: 93 });
	console.log(`${file} ${(statSync(file).size / 1024).toFixed(0)} KB`);
}
await browser.close();
