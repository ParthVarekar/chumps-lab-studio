/**
 * Exports `launch-chumps-lab-studio` through `POST /api/v2/export` on port 4174
 * (GPU 1080p, CPU 1080p, and 9:16 Vertical) and copies outputs + reports to `D:\ChumpsLabStudio\renders\launch\`.
 * Uses node:http with timeout=0 so long exports never trip undici's 300s headersTimeout.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-export.mts [gpu|cpu|vertical|all]
 */
import http from 'node:http';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-chumps-lab-studio';
const OUT_DIR = 'D:\\ChumpsLabStudio\\renders\\launch';

function postJson(pathname: string, body: unknown): Promise<any> {
	return new Promise((resolve, reject) => {
		const payload = Buffer.from(JSON.stringify(body), 'utf8');
		const req = http.request(
			{
				hostname: '127.0.0.1',
				port: PORT,
				path: pathname,
				method: 'POST',
				headers: {
					'X-Studio': '1',
					'Content-Type': 'application/json',
					'Content-Length': payload.length,
				},
				timeout: 0,
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on('data', (c) => chunks.push(c));
				res.on('end', () => {
					const raw = Buffer.concat(chunks).toString('utf8');
					try {
						const parsed = JSON.parse(raw);
						if (res.statusCode && res.statusCode >= 400) reject(new Error(`${pathname} HTTP ${res.statusCode}: ${parsed.error ?? raw}`));
						else resolve(parsed);
					} catch {
						reject(new Error(`${pathname} invalid JSON (${res.statusCode}): ${raw.slice(0, 300)}`));
					}
				});
			},
		);
		req.setTimeout(0);
		req.on('error', reject);
		req.write(payload);
		req.end();
	});
}

async function runExport(label: string, seq: string, name: string, encoder: 'gpu' | 'cpu', useCache: boolean) {
	const t0 = Date.now();
	console.log(`\n--- Starting ${label} export (${name}, encoder=${encoder}, useCache=${useCache}) ---`);
	const res = await postJson('/api/v2/export', {
		dir: DIR,
		seq,
		name,
		range: 'entire',
		scale: 1,
		crf: 18,
		preset: 'veryfast',
		encoder,
		captions: 'burn',
		loudness: -14,
		useCache,
	});
	const sec = ((Date.now() - t0) / 1000).toFixed(1);
	if (res.code !== 0 || !res.output) {
		throw new Error(`${label} export failed (${sec}s): ${JSON.stringify(res)}`);
	}
	mkdirSync(OUT_DIR, { recursive: true });
	const dstMp4 = path.join(OUT_DIR, `${name}.mp4`);
	copyFileSync(res.output, dstMp4);
	const repSrc = `${res.output}.report.json`;
	if (existsSync(repSrc)) copyFileSync(repSrc, `${dstMp4}.report.json`);
	console.log(`Done ${label} in ${sec}s -> ${dstMp4}`);
	if (res.notice) console.log(`  Notice: ${res.notice}`);
	return res;
}

async function main() {
	const which = (process.argv[2] ?? 'all').toLowerCase();
	const opened = await postJson('/api/v2/open', { dir: DIR });
	const seqs = opened.project.sequences as { id: string; name: string }[];
	const mainSeq = seqs.find((s) => s.name === 'Launch 16x9')?.id ?? seqs[0].id;
	const vertSeq = seqs.find((s) => s.name === 'Launch Vertical 9x16')?.id;

	if (which === 'gpu' || which === 'all') {
		await runExport('GPU 16:9', mainSeq, 'chumps-lab-studio-launch-1080p-gpu', 'gpu', true);
	}
	if (which === 'cpu' || which === 'all') {
		await runExport('CPU 16:9', mainSeq, 'chumps-lab-studio-launch-1080p-cpu', 'cpu', false);
	}
	if ((which === 'vertical' || which === 'all') && vertSeq) {
		await runExport('Vertical 9:16', vertSeq, 'chumps-lab-studio-launch-vertical-9x16', 'gpu', true);
	}
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
