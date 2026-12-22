// Runs the element designer on one or more requests and draws what came back: `try-element.mts out.png "a rocket…" "a rocket…"`
import { writeFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import puppeteer from 'puppeteer-core';
import { StudioProvider } from '@cls/engine/src/context';
import { Generated } from '@cls/engine/src/element/Element';
import { designElement } from '../../app/server/elements';
import { PROJECTS } from './lib.mts';

const [out, ...briefs] = process.argv.slice(2);
const cells: string[] = [];
for (const [i, brief] of briefs.entries()) {
	const r = await designElement({ dir: `${PROJECTS}/rocket-countdown`, brief, region: { x: 38, y: 25, w: 24, h: 42.7 }, time: 30, duration: 4 } as never);
	console.log(`${i} ${(r.ms / 1000).toFixed(0)} s, ${r.attempts} attempt(s): ${r.say}${r.issues.length ? ` | ${r.issues.map((x) => x.message).join('; ').slice(0, 160)}` : ''}`);
	writeFileSync(out.replace(/\.png$/, `-${i}.json`), JSON.stringify({ brief, spec: r.spec, params: r.params }, null, 1));
	if (!r.spec) continue;
	for (const t of [0.9, 1.6, 2.2]) {
		const layer = { id: 'x', component: 'Generated', props: {}, box: { x: 0, y: 0, w: 20, h: 30, rotation: 0 }, space: 'screen', z: 1, enter: { at: 0, preset: 'cut', direction: 'center', durationFrames: 0 }, meta: { origin: 'ai', locked: false } };
		const motion = { visible: true, opacity: 1, tx: 0, ty: 0, scale: 1, rotate: 0, blurX: 0, blurY: 0, progress: 1 };
		cells.push(renderToStaticMarkup(React.createElement(StudioProvider, { look: 'footage-first', assetBase: '', children: React.createElement(Generated, { props: { spec: r.spec, params: r.params ?? {} }, layer, motion, frame: Math.round(t * 30), time: t, elapsed: t, length: 5 } as never) } as never)));
	}
}
const html = `<style>body{margin:0;display:grid;grid-template-columns:repeat(6,300px);background:#FF8AB5}div.c{width:300px;height:300px;position:relative}</style>${cells.map((c) => `<div class=c>${c}</div>`).join('')}`;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1800, height: Math.max(300, Math.ceil(cells.length / 6) * 300) });
await page.setContent(html);
await page.screenshot({ path: out });
await browser.close();
