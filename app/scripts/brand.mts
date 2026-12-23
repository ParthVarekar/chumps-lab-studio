// The app's icon in every size Windows and the Store want, all from the one drawing in src/pro/icons.tsx.
//   node ../node_modules/tsx/dist/cli.mjs scripts/brand.mts     (from app/; needs Chrome, writes assets/)
// Small sizes get a wider cut, so that it stays visible: 1 px at 16, 2 px at 32.
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARK_C, MARK_L } from '../src/pro/icons';

const ASSETS = path.resolve(import.meta.dirname, '..', 'assets');
/** The mark with a cut of `gap` units (of 64). */
export const mark = (gap = 3) => { const a = 32 - gap / 2, b = 32 + gap / 2; return `<path fill="#ffb224" d="M11 0H${a}v64H11A11 11 0 0 1 0 53V11A11 11 0 0 1 11 0zM${b} 0H53a11 11 0 0 1 11 11v42a11 11 0 0 1-11 11H${b}z"/><path fill="none" stroke="#121316" stroke-width="7.2" d="${MARK_C}"/><path fill="#121316" d="${MARK_L}"/>`; };
const svg = (size: number, w = size, h = size, ground = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${ground ? `<rect width="100%" height="100%" fill="${ground}"/>` : ''}<svg x="${(w - size) / 2}" y="${(h - size) / 2}" width="${size}" height="${size}" viewBox="0 0 64 64">${mark(size <= 16 ? 5 : size <= 24 ? 4.4 : size <= 48 ? 3.8 : 3)}</svg></svg>`;

const browser = await puppeteer.launch({ executablePath: process.env.CLS_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true }), page = await browser.newPage();
const draw = async (what: string, w: number, h = w): Promise<Buffer> => { await page.setViewport({ width: w, height: h }); await page.setContent(`<body style="margin:0;background:transparent">${what}</body>`); return Buffer.from(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } })); };

writeFileSync(path.join(ASSETS, 'mark.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${mark()}</svg>\n`);
writeFileSync(path.join(ASSETS, 'icon.png'), await draw(svg(1024), 1024));
// An .ico is a small table of contents followed by the pictures (PNG inside, which Windows reads since Vista).
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], shots = [];
for (const s of sizes) shots.push(await draw(svg(s), s));
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((s, i) => { const o = 6 + 16 * i; head.writeUInt8(s % 256, o); head.writeUInt8(s % 256, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(shots[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += shots[i].length; });
writeFileSync(path.join(ASSETS, 'icon.ico'), Buffer.concat([head, ...shots]));
const INK = '#121316';
for (const [name, size, w, h, ground] of [['Square150x150Logo', 132, 300, 300, INK], ['Square44x44Logo', 60, 88, 88, INK], ['Square44x44Logo.targetsize-44_altform-unplated', 44, 44, 44, ''], ['StoreLogo', 68, 100, 100, INK], ['Wide310x150Logo', 132, 620, 300, INK]] as const) writeFileSync(path.join(ASSETS, 'store', `${name}.png`), await draw(svg(size, w, h, ground), w, h));
await browser.close();
console.log('icon.png, icon.ico, mark.svg and the Store tiles are written.');
process.exit(0);
