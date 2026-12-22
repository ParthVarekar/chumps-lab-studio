// The three thumbnails, drawn at 1920×1080 from the film's real pictures: `thumbs.mts [a b c]`
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { UI } from './lib.mts';

const OUT = 'D:/ChumpsLabStudio/promo/thumbnails', FONTS = 'engine/public/fonts', data = (p: string, t: string) => `data:${t};base64,${readFileSync(p).toString('base64')}`;
const regions = JSON.parse(readFileSync(`${UI}/regions.json`, 'utf8')), self = regions.self, clips = JSON.parse(readFileSync(`${UI}/self.json`, 'utf8')).clips as number;
const C = { ink: '#121316', paper: '#F6F6F2', lime: '#C9F24F', mango: '#FFB224', iris: '#9A8DFF', rose: '#FF8AB5', ember: '#FF6A4A', mint: '#3BD9A8', sky: '#56B4FF' };
const css = `@font-face{font-family:I;font-weight:700;src:url(${data(`${FONTS}/inter-latin-700-normal.woff2`, 'font/woff2')})}@font-face{font-family:M;src:url(${data(`${FONTS}/jetbrains-mono-latin-500-normal.woff2`, 'font/woff2')})}
*{box-sizing:border-box;margin:0}body{width:1920px;height:1080px;overflow:hidden;font-family:I;font-weight:700;letter-spacing:-.05em;position:relative}`;
const ARROW = 'M2 1.6 L2 21.4 L7.1 16.9 L10.4 24.2 L14 22.6 L10.8 15.5 L17.6 15.2 Z';
const cursor = (x: number, y: number, k: number, fill: string, label: string, o: { rot?: number; ink?: string; size?: number } = {}) => `<div style="position:absolute;left:${x}px;top:${y}px;transform:rotate(${o.rot ?? 0}deg);transform-origin:0 0"><svg width="${20 * k}" height="${27 * k}" viewBox="0 0 20 27" style="overflow:visible;filter:drop-shadow(0 ${k}px ${k * 1.6}px rgba(0,0,0,.5))"><path d="${ARROW}" fill="${fill}" stroke="${C.ink}" stroke-width="1.3" stroke-linejoin="round"/></svg><div style="position:absolute;left:${15.5 * k}px;top:${19 * k}px;background:${fill};color:${o.ink ?? C.ink};font-size:${o.size ?? 11 * k}px;line-height:1;padding:.2em .36em .26em;border-radius:.22em;white-space:nowrap;box-shadow:0 ${k}px ${k * 2}px rgba(0,0,0,.4)">${label}</div></div>`;

/** The real timeline of the film, cut out of the editor's screenshot (a window onto the picture, `width` px wide). */
const timeline = (width: number, style: string) => {
	const t = self.track, x = t.x - 0.004, y = t.y - 0.05, w = t.w + 0.008, h = t.h + 0.056, full = width / w;
	return `<div style="position:relative;width:${width}px;height:${(full * 9 / 16) * h}px;overflow:hidden;${style}"><img src="${data(`${UI}/self.png`, 'image/png')}" style="position:absolute;width:${full}px;left:${-x * full}px;top:${-y * full * 9 / 16}px"></div>`;
};
const pages: Record<string, string> = {
	// 1. Two pointers on the real timeline: one works, one sleeps.
	a: `<body style="background:${C.ink}">
		<div style="position:absolute;left:-60px;top:372px;width:2040px;perspective:1500px">${timeline(2040, 'transform:rotateX(24deg) rotateZ(-3deg) scale(1.1);transform-origin:50% 0;filter:saturate(1.6) brightness(1.36) contrast(1.05);border-radius:20px')}</div>
		<div style="position:absolute;inset:0;background:linear-gradient(180deg,${C.ink} 33%,rgba(18,19,22,0) 50%)"></div>
		<div style="position:absolute;left:76px;top:44px;font-size:278px;line-height:1;color:${C.paper};white-space:nowrap">I did <span style="color:${C.lime}">nothing.</span></div>
		${cursor(820, 500, 17, C.lime, 'AI')}
		${cursor(1560, 420, 6.6, '#A3A7B0', 'You', { rot: 12, ink: C.ink })}
		<div style="position:absolute;left:1700px;top:330px;font-size:104px;line-height:1;color:#A3A7B0;transform:rotate(-8deg);letter-spacing:-.02em">z<span style="font-size:76px">z</span><span style="font-size:52px">z</span></div></body>`,
	// 2. Two numbers.
	b: `<body style="background:${C.lime};color:${C.ink}">
		<div style="position:absolute;left:76px;top:10px;font-size:428px;line-height:1;letter-spacing:-.06em;white-space:nowrap">${clips} clips</div>
		<div style="position:absolute;left:84px;right:84px;top:508px;height:104px;display:flex;gap:12px">${[[3, C.mango], [2, C.iris], [4, C.ember], [1.6, C.sky], [3.2, C.rose], [2.4, C.mint], [1.4, C.mango], [3, C.iris], [2, C.ember], [2.6, C.sky]].map(([w, c]) => `<i style="flex:${w};background:${c};border-radius:16px;box-shadow:inset 0 0 0 7px ${C.ink}"></i>`).join('')}</div>
		<div style="position:absolute;left:84px;top:654px;height:352px;font-size:330px;line-height:326px;background:${C.ink};color:${C.lime};border-radius:44px;padding:0 60px 0 40px;letter-spacing:-.06em;white-space:nowrap">0 humans</div></body>`,
	// 3. What it does: say it, and the camera goes there.
	c: `<body style="background:${C.mango};color:${C.ink}">
		<div style="position:absolute;left:76px;top:44px;font-size:214px;line-height:250px;white-space:nowrap">Say it. <span style="display:inline-block;background:${C.ink};color:${C.mango};border-radius:36px;padding:0 42px 0 34px;height:256px">It zooms.</span></div>
		<div style="position:absolute;left:84px;top:372px;width:1836px;height:760px;background:#16182B;border-radius:44px 0 0 0;box-shadow:0 40px 90px rgba(18,19,22,.5);font-family:M;font-weight:500;letter-spacing:-.05em;font-size:166px;line-height:216px;white-space:pre;overflow:hidden">
			<div style="position:absolute;left:64px;top:14px;color:#4C5078">4</div><div style="position:absolute;left:64px;top:236px;color:#B9BDEB">5</div><div style="position:absolute;left:64px;top:470px;color:#4C5078">6</div>
			<div style="position:absolute;left:252px;top:236px"><span style="color:#FF7AA8">while</span> <span style="color:#F3F4FF">count</span> <span style="color:#C5C9F0">&gt;</span> <span style="color:#FFB224">0:</span></div>
			<div style="position:absolute;left:252px;top:470px;opacity:.5">    <span style="color:#56B4FF">print</span><span style="color:#C5C9F0">(count)</span></div>
			<div style="position:absolute;left:200px;top:220px;width:1560px;height:246px;border:18px solid ${C.mango};border-radius:44px"></div>
		</div></body>`,
};
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--force-color-profile=srgb'] }), page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080 });
const want = process.argv.slice(2);
for (const [id, html] of Object.entries(pages)) {
	if (want.length && !want.includes(id)) continue;
	await page.setContent(`<style>${css}</style>${html}`, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	const file = `${OUT}/thumb-${id}.jpg` as const;
	await page.screenshot({ path: file, type: 'jpeg', quality: 93 });
	console.log(`${file} ${(statSync(file).size / 1024).toFixed(0)} KB`);
}
await browser.close();
