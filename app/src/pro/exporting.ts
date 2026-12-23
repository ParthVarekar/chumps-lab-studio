/** The export that runs, whoever started it: the export screen and the small window under the button show the same one. */
import { exportPreset } from '../../shared/export-presets';
import { reason, useEd } from './store';

export interface ExportOptions { name: string; presetId: string; range: 'entire' | 'inout'; captions: 'burn' | 'srt' | 'none'; loudness: number | null; height: number; encoder?: 'auto' | 'gpu' | 'cpu'; useCache?: boolean }
type Exporting = ReturnType<typeof useEd.getState>['exporting'];
export const isExporting = (e: Exporting) => !!e && !e.output && !e.failed && !e.cancelled;
export const share = (e: Exporting) => (e && e.total > 1 ? e.done / e.total : undefined);
/** "about 4 minutes left", from how long the pictures so far have taken. */
export function left(e: Exporting): string {
	if (!e?.startedAt || e.total <= 1 || e.done < e.total * 0.02) return '';
	const s = ((Date.now() - e.startedAt) / 1000 / e.done) * (e.total - e.done);
	return s < 8 ? 'almost done' : s < 60 ? `about ${Math.round(s / 5) * 5} seconds left` : `about ${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'} left`;
}

const post = (path: string, body: unknown) => fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
export async function startExport(dir: string, seq: string, o: ExportOptions): Promise<void> {
	if (isExporting(useEd.getState().exporting)) return;
	const { name, range, captions, loudness, encoder = 'auto', useCache = true } = o, put = (exporting: Exporting, status: string) => useEd.setState({ exporting, status });
	put({ done: 0, total: 1, startedAt: Date.now() }, 'Exporting…');
	try {
		const r = (await post('/api/v2/export', { dir, seq, name, range, ...exportPreset(o.presetId, o.height), encoder, captions, loudness, useCache })) as { code?: number; output?: string; message?: string; notice?: string; error?: string; cancelled?: boolean };
		if (r.cancelled) put({ done: 0, total: 1, cancelled: true }, 'The export was stopped');
		else if (r.code === 0 && r.output) put({ done: 1, total: 1, output: r.output, notice: r.notice ?? undefined }, `Exported ${r.output.split(/[\\/]/).pop()}`);
		else { const why = r.error ?? r.message ?? 'The export did not finish.'; put({ done: 0, total: 1, failed: why }, `Not exported: ${why}`); }
	} catch (e) { put({ done: 0, total: 1, failed: reason(e) }, `Not exported: ${reason(e)}`); }
}
export const stopExport = () => void post('/api/v2/export/cancel', {}).catch(() => undefined);
