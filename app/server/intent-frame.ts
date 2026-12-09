import { makeCancelSignal, openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { findRemotionBrowser } from '@cls/engine/scripts/lib/hw';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { assistantSignal } from './llm';

/** Compose the same program picture as export, including layers and captions. */
export async function intentFrame(dir: string, project: Project, time: number, width = 640): Promise<string> {
	const signal = assistantSignal();
	signal?.throwIfAborted();
	const { serveUrl } = await getBundle(true);
	signal?.throwIfAborted();
	const media = await startMediaServer(dir);
	const { cancelSignal, cancel } = makeCancelSignal();
	signal?.addEventListener('abort', cancel, { once: true });
	let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;
	try {
		signal?.throwIfAborted();
		const browserExecutable = findRemotionBrowser();
		browser = await openBrowser('chrome', { ...(browserExecutable ? { browserExecutable } : {}), chromiumOptions: { gl: 'swangle' } });
		signal?.throwIfAborted();
		const sequence = activeSequence(project);
		const inputProps = { project, sequenceId: sequence.id, assetBase: media.url, noAudio: true };
		const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
		signal?.throwIfAborted();
		const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round(time * composition.fps)));
		const { buffer } = await renderStill({ composition, serveUrl, frame, inputProps, scale: Math.min(1, width / composition.width), imageFormat: 'jpeg', jpegQuality: 75, puppeteerInstance: browser, logLevel: 'error', cancelSignal });
		if (!buffer) throw new Error('The renderer did not return a frame.');
		return `data:image/jpeg;base64,${buffer.toString('base64')}`;
	} finally {
		signal?.removeEventListener('abort', cancel);
		try { await browser?.close({ silent: true }); } finally { await media.close(); }
	}
}
