// Look at the app as the film sees it: node … scout.mts <project> <workspace> <seconds> <out.png>
import { open, close, seek, sleep, workspace, PROJECTS } from './lib.mts';
const [p, ws, at, out] = process.argv.slice(2);
const page = await open(`${PROJECTS}/${p}`);
if (ws) await workspace(page, ws);
await seek(page, Number(at || 0)); await sleep(900);
await page.screenshot({ path: out as `${string}.png` });
console.log(await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid]')).map((e) => (e as HTMLElement).dataset.testid).join(' ')));
await close();
