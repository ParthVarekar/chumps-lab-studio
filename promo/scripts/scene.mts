// A drawn launch at dusk (our own picture, no rights to clear): used for the colour, caption and timeline demos.
//   → D:/ChumpsLabStudio/promo/demo/launch.mp4 (6 s) and launch.png
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const OUT = 'D:/ChumpsLabStudio/promo/demo', dir = `${OUT}/_scene`;
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const ridge = (y: number, amp: number, seed: number, step: number) => { let d = `M-20 1100 L-20 ${y}`; for (let x = -20, i = 0; x <= 1960; x += step, i++) d += ` L${x} ${(y - amp * (0.25 + 0.75 * rnd(seed + i)) * (i % 2 ? 1 : 0.35)).toFixed(1)}`; return `${d} L1960 1100 Z`; };
const svg = (t: number) => {
	const ry = 560 - 46 * t - 9 * t * t, rx = 800 + 3 * t * t, puffs: string[] = [];
	for (let i = 0; i < 64; i++) {
		const u = i / 64, y = ry + 176 + u * (930 - ry - 176), w = (20 + 118 * Math.pow(u, 1.5)) * (0.75 + 0.5 * rnd(i)), x = rx - 3 * t * t * u + (rnd(i * 3.7) - 0.5) * w * 1.1 + Math.sin(u * 7 + t * 0.7) * 10 * u;
		const warm = Math.max(0, 1 - u * 3.2);
		puffs.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${w.toFixed(1)}" fill="${warm > 0.02 ? `rgb(255,${Math.round(226 - 40 * u)},${Math.round(176 + 40 * u)})` : i % 3 ? '#F3C6B4' : '#D99BA8'}" opacity="${(0.92 - 0.42 * u).toFixed(2)}"/>`);
	}
	const f = 0.86 + 0.14 * Math.sin(t * 47) + 0.06 * Math.sin(t * 83);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><defs>
	<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#141844"/><stop offset=".34" stop-color="#4A3A86"/><stop offset=".6" stop-color="#C9577E"/><stop offset=".78" stop-color="#FF9A62"/><stop offset=".88" stop-color="#FFC27A"/></linearGradient>
	<radialGradient id="g"><stop offset="0" stop-color="#FFE9B8" stop-opacity=".95"/><stop offset=".28" stop-color="#FFC98A" stop-opacity=".55"/><stop offset="1" stop-color="#FF9A62" stop-opacity="0"/></radialGradient>
	<radialGradient id="fl"><stop offset="0" stop-color="#FFF6D8"/><stop offset=".35" stop-color="#FFC24A" stop-opacity=".8"/><stop offset="1" stop-color="#FF7A3C" stop-opacity="0"/></radialGradient>
	<linearGradient id="b" x1="0" x2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#F1EAF2"/><stop offset="1" stop-color="#B9A7C9"/></linearGradient></defs>
	<rect width="1920" height="1080" fill="url(#s)"/>
	${Array.from({ length: 90 }, (_, i) => `<circle cx="${(rnd(i) * 1920).toFixed(0)}" cy="${(rnd(i + 200) * 430).toFixed(0)}" r="${(0.8 + 1.7 * rnd(i + 400)).toFixed(1)}" fill="#fff" opacity="${(0.25 + 0.6 * rnd(i + 600)).toFixed(2)}"/>`).join('')}
	<circle cx="1390" cy="800" r="560" fill="url(#g)"/><circle cx="1390" cy="800" r="104" fill="#FFF0C9"/>
	<path d="${ridge(850, 190, 3, 118)}" fill="#8A4A86"/><path d="${ridge(900, 170, 31, 92)}" fill="#5A3677"/><path d="${ridge(960, 130, 57, 74)}" fill="#2F2458"/>
	<circle cx="${rx}" cy="${ry + 210}" r="${(250 * f).toFixed(0)}" fill="url(#fl)" opacity=".8"/>${puffs.reverse().join('')}
	<g transform="translate(${rx.toFixed(1)} ${ry.toFixed(1)}) rotate(${(0.5 * t).toFixed(2)})">
		<path d="M-20 158 Q0 ${(300 * f).toFixed(0)} 20 158 Z" fill="#FFD35A"/><path d="M-10 158 Q0 ${(236 * f).toFixed(0)} 10 158 Z" fill="#FFF7DC"/>
		<path d="M-42 84 L-86 160 L-40 146 Z" fill="#E5484D"/><path d="M42 84 L86 160 L40 146 Z" fill="#B4323F"/>
		<path d="M0 -168 C46 -122 50 -40 42 158 H-42 C-50 -40 -46 -122 0 -168 Z" fill="url(#b)"/><path d="M0 -168 C27 -141 41 -104 46 -64 H-46 C-41 -104 -27 -141 0 -168 Z" fill="#E5484D"/>
		<circle cx="0" cy="-14" r="25" fill="#2B3C7E"/><circle cx="0" cy="-14" r="18" fill="#8FD3FF"/><path d="M-12 -20 a14 14 0 0 1 12 -10" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/><rect x="-42" y="92" width="84" height="16" fill="#D6C8DD"/>
	</g>
	<path d="M0 1010 H1920 V1080 H0 Z" fill="#17142F"/><path d="M640 1010 h320 l26 26 h-372 z" fill="#241F45"/><path d="M596 1010 V640 h16 V1010 M596 700 h60 M596 790 h60 M596 880 h60" stroke="#241F45" stroke-width="14" fill="none"/></svg>`;
};
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
const p = await b.newPage(); await p.setViewport({ width: 1920, height: 1080 });
await p.setContent('<body style="margin:0;background:#000"></body>');
for (let i = 0; i < 180; i++) { await p.evaluate((h) => { document.body.innerHTML = h; }, svg(i / 30)); await p.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.jpg` as `${string}.jpg`, type: 'jpeg', quality: 95, optimizeForSpeed: true }); if (i === 60) await p.screenshot({ path: `${OUT}/launch.png` }); }
await b.close();
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', `${dir}/%04d.jpg`, '-ss', '3', '-t', '6', '-i', `${OUT}/narration.wav`, '-vf', 'noise=alls=5:allf=t,format=yuv420p', '-c:v', 'libx264', '-crf', '13', '-preset', 'fast', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', `${OUT}/launch.mp4`], { encoding: 'utf8' });
if (r.status !== 0) throw new Error(r.stderr);
rmSync(dir, { recursive: true, force: true });
console.log('launch.mp4');
