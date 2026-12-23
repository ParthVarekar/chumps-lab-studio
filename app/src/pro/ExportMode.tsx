/**
 * Export mode (File > Export > Media, Ctrl+M): Premiere's full-window export screen. Settings on the left, the sequence
 * preview with the range on the right, Export at the bottom. Renders through the server's chunk-cached pipeline.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
import { SequenceVideo } from '@cls/engine/src/seq/render';
import { allTracks } from '@cls/engine/src/seq/schema';
import { seqDuration } from '../../shared/seqops';
import { exportPreset, PRESETS } from '../../shared/export-presets';
import { Icon } from './icons';
import { LicenceLine } from './Licence';
import { InspectorPanel, runInspectorScan, useInspectorSummary } from './panels/InspectorPanel';
import { tc, useEd, useProject, useSeq } from './store';

export { PRESETS } from '../../shared/export-presets';

export function exportBody(dir: string, seqId: string, opts: { name: string; presetId: string; range: 'entire' | 'inout'; captions: 'burn' | 'srt' | 'none'; loudness: number | null; height: number; encoder?: 'auto' | 'gpu' | 'cpu'; useCache?: boolean }) {
	const p = PRESETS.find((x) => x.id === opts.presetId) ?? PRESETS[0];
	return { dir, seq: seqId, name: opts.name, range: opts.range, ...exportPreset(p.id, opts.height), encoder: opts.encoder ?? 'auto', captions: opts.captions, loudness: opts.loudness, useCache: opts.useCache ?? true };
}

function fmtEta(startedAt: number | undefined, done: number, total: number): string {
	if (!startedAt || done <= 0 || done >= total) return '';
	const elapsed = (Date.now() - startedAt) / 1000;
	const rem = Math.max(1, Math.round((elapsed / done) * (total - done)));
	return rem >= 60 ? ` · ~${Math.floor(rem / 60)}m ${rem % 60}s left` : ` · ~${rem}s left`;
}

export const ExportMode: React.FC = () => {
	const open = useEd((s) => s.exportOpen);
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const assetBase = useEd((s) => s.assetBase);
	const exporting = useEd((s) => s.exporting);
	const system = useEd((s) => s.system);
	const offlineItems = useEd((s) => s.offlineItems);
	const [name, setName] = useState('');
	const [presetId, setPreset] = useState<string>('match-high');
	const [encoder, setEncoder] = useState<'auto' | 'gpu' | 'cpu'>('auto');
	const [range, setRange] = useState<'entire' | 'inout'>('entire');
	const [captions, setCaptions] = useState<'burn' | 'srt' | 'none'>('burn');
	const [loud, setLoud] = useState<string>('seq');
	const [useCache, setUseCache] = useState(true);
	const [otioOverlays, setOtioOverlays] = useState(false);
	const [msg, setMsg] = useState<string | null>(null);
	const [rightTab, setRightTab] = useState<'preview' | 'inspector'>('preview');
	const [confirmUnreviewed, setConfirmUnreviewed] = useState(false);
	const inspector = useInspectorSummary(dir, seq ?? null);
	useEffect(() => {
		if (!open || (inspector.unreviewedLikelySecret === 0 && inspector.acceptedUnapplied === 0)) {
			setConfirmUnreviewed(false);
		}
	}, [open, inspector.unreviewedLikelySecret, inspector.acceptedUnapplied]);
	const props = useMemo(() => (project ? { project, assetBase, muteAll: true } : null), [project, assetBase]);
	const offlineClipCount = useMemo(() => {
		if (!seq || !offlineItems.length) return 0;
		const off = new Set(offlineItems);
		return allTracks(seq).flatMap((t) => t.clips).filter((c) => c.enabled && c.itemId && off.has(c.itemId)).length;
	}, [seq, offlineItems]);
	const started = useRef(false);
	if (!open || !project || !seq || !dir || !props) return null;
	const dur = seqDuration(seq);
	const fileName = name || seq.name;
	const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0];
	const scale = 'height' in p ? Math.min(1, p.height / seq.height) : p.scale;
	const outW = Math.round((seq.width * scale) / 2) * 2, outH = Math.round((seq.height * scale) / 2) * 2;
	const is4k = outW * outH > 1920 * 1080 * 1.25;
	const span = range === 'inout' ? (seq.outPoint ?? dur) - (seq.inPoint ?? 0) : dur;
	const loudness = loud === 'seq' ? seq.loudness : loud === 'off' ? null : Number(loud);
	const running = !!exporting && !exporting.output && !exporting.failed && !exporting.cancelled && started.current;
	const hasHwEnc = system ? (system.encoders.h264_nvenc || system.encoders.h264_qsv || system.encoders.h264_amf) : false;
	const cpuEncoder = system?.cpuEncoder;
	const selectedEncoder = encoder === 'cpu' ? cpuEncoder : system?.preferredEncoder;
	const resolvedEnc = !system ? 'Detecting…'
		: !selectedEncoder ? 'H.264 encoder unavailable'
		: `${selectedEncoder}, ${is4k ? system.recommendedConcurrency.uhd4k : system.recommendedConcurrency.hd} render threads${system.chromeGl === 'swangle' ? ', software GL' : ''}`;

	const go = async () => {
		setMsg(null);
		setConfirmUnreviewed(false);
		started.current = true;
		useEd.setState({ exporting: { done: 0, total: 1, startedAt: Date.now() } });
		try {
			const r = await fetch('/api/v2/export', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(exportBody(dir, seq.id, { name: fileName, presetId, range, captions, loudness, height: seq.height, encoder, useCache })) }).then((x) => x.json());
			if (r.cancelled) { setMsg('Export cancelled.'); useEd.setState({ exporting: { done: 0, total: 1, cancelled: true } }); }
			else if (r.error) { setMsg(r.error); useEd.setState({ exporting: { done: 0, total: 1, failed: r.error } }); }
			else if (r.code !== 0) { setMsg(r.message ?? 'Export failed'); useEd.setState({ exporting: { done: 0, total: 1, failed: r.message } }); }
			else { setMsg(r.notice ? `${r.message} — ${r.notice}` : r.message); useEd.setState({ exporting: { done: 1, total: 1, output: r.output, notice: r.notice ?? undefined } }); }
		} catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
		started.current = false;
	};
	const cancel = async () => {
		await fetch('/api/v2/export/cancel', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: '{}' }).catch(() => undefined);
	};
	// OpenTimelineIO hand-off (server/otio.ts): the edit opens in Premiere Pro or DaVinci Resolve
	const otio = async () => {
		setMsg(otioOverlays ? 'Rendering transparent overlays and writing the .otio… (this renders frames, so it takes a while)' : 'Writing the .otio…');
		try {
			const r = await fetch('/api/v2/export/otio', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir, seq: seq.id, name: fileName, overlays: otioOverlays }) }).then((x) => x.json());
			if (r.error || !r.files) { setMsg(r.error ?? 'The .otio export failed.'); return; }
			const file = String(r.files.otio).split(/[\\/]/).pop();
			const graphics = /pre-rendered/.test(String(r.overlays)) ? `Graphics are on the "CL Overlays" track (${String(r.overlays).match(/\d+/)?.[0]} transparent files in renders\\overlays).` : `${r.notPortable.length} graphics, zooms or effects became markers (listed in the manifest).`;
			setMsg(`Saved renders\\${file}: ${r.exported.mediaClips} clips, ${r.exported.transitions} transitions${r.files.srt ? ', captions as .srt' : ''}. ${graphics}`);
		} catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
	};
	const out = exporting?.output;
	const rel = out ? out.replace(/\\/g, '/').split('/').slice(-2).join('/') : null; // renders/<file>.mp4
	const hasExportRisk = inspector.unreviewedLikelySecret > 0 || inspector.acceptedUnapplied > 0;
	const requestExport = () => {
		if (hasExportRisk && !confirmUnreviewed) {
			setConfirmUnreviewed(true);
			return;
		}
		void go();
	};
	return (
		<div className="export-mode">
			<div className="ex-head">
				<b>Export</b><span className="dim">{seq.name}</span><span className="grow" />
				<button className="btn" onClick={() => useEd.setState({ exportOpen: false })}>Back to Edit (Esc)</button>
			</div>
			<div className="ex-body">
				<div className="ex-dest">
					<div className="ex-label">Destination</div>
					<div className="ex-destrow on"><Icon name="export" size={14} /> Media File</div>
					<div className="dim ex-small">Publishing straight to YouTube or TikTok isn't available. Export the file and upload it.</div>
					<div className="ex-label" style={{ marginTop: 14 }}>Hand off to another editor</div>
					<button className="btn" onClick={() => void otio()} title="Writes an OpenTimelineIO file Premiere Pro (26/27) and DaVinci Resolve can open">OpenTimelineIO (.otio)</button>
					<label className="dim ex-small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={otioOverlays} onChange={(e) => setOtioOverlays(e.target.checked)} /> Include graphics as transparent video (slower)</label>
					<div className="dim ex-small">For Premiere Pro or DaVinci Resolve. Carries cuts, tracks, media, transitions, speed and markers. Graphics become transparent ProRes 4444 clips on a top track when ticked, markers otherwise; zooms and effects are listed in the manifest.</div>
					{system ? (
						<div className="ex-hw-box">
							<div className="ex-label" style={{ marginTop: 14 }}>Hardware</div>
							<div className="dim ex-small"><b>Encoder:</b> {resolvedEnc}</div>
							<div className="dim ex-small"><b>Drive ({system.outputDrive}):</b> {system.freeDiskGb !== null ? `${system.freeDiskGb} GB free` : '—'}</div>
							{system.tempDrive && system.tempDrive.toLowerCase() !== system.outputDrive.toLowerCase() ? (
								<div className="dim ex-small"><b>Temp ({system.tempDrive}):</b> {system.tempFreeDiskGb !== null ? `${system.tempFreeDiskGb} GB free` : '—'}</div>
							) : null}
							{system.diskWarnings?.length ? (
								<div className="ex-secret-warn" data-testid="export-low-disk-warning" style={{ marginTop: 6 }}>
									<div><b>Low disk space:</b> {system.diskWarnings.join(' ')}</div>
								</div>
							) : null}
							{!system.ffmpegOk ? <div className="err ex-small">ffmpeg missing on PATH</div> : null}
						</div>
					) : null}
				</div>
				<div className="ex-settings">
					<div className="ex-label">Settings</div>
					<label>File Name<input value={fileName} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></label>
					<label>Location<span className="dim">{dir}\renders\</span></label>
					<label>Preset<select value={presetId} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
					<div className="dim ex-small">{p.note}</div>
					<label>Format<span>H.264 (MP4), AAC 192 kbps</span></label>
					<label>Encoder
						<select value={encoder} onChange={(e) => setEncoder(e.target.value as 'auto' | 'gpu' | 'cpu')}>
							<option value="auto">Auto ({system?.preferredEncoder ?? (system ? 'unavailable' : 'detecting…')})</option>
							<option value="gpu" disabled={!hasHwEnc || !!system?.forceCpu}>Hardware GPU ({hasHwEnc && !system?.forceCpu ? system?.preferredEncoder : 'unavailable'})</option>
							<option value="cpu" disabled={!!system && !cpuEncoder}>Software CPU ({cpuEncoder ?? (system ? 'unavailable' : 'detecting…')})</option>
						</select>
					</label>
					<div className="ex-label">Video</div>
					<label>Frame Size<span>{outW} × {outH}</span></label>
					<label>Frame Rate<span>{seq.fps} fps</span></label>
					<div className="ex-label">Audio</div>
					<label>Loudness Normalization<select value={loud} onChange={(e) => setLoud(e.target.value)}><option value="seq">Sequence setting ({seq.loudness === null ? 'off' : `${seq.loudness} LUFS`})</option><option value="-14">-14 LUFS (YouTube, Spotify)</option><option value="-16">-16 LUFS (podcasts)</option><option value="-23">-23 LUFS (broadcast)</option><option value="off">Off</option></select></label>
					<label>Render Cache<span className="dlg-check"><input type="checkbox" checked={useCache} onChange={(e) => setUseCache(e.target.checked)} /> Use chunk cache</span></label>
					<div className="ex-label">Captions</div>
					<label>Export Options<select value={captions} onChange={(e) => setCaptions(e.target.value as 'burn')} disabled={!seq.captionTracks.length}><option value="burn">Burn Captions Into Video</option><option value="srt">Create Sidecar File (.srt)</option><option value="none">None</option></select></label>
					{!seq.captionTracks.length ? <div className="dim ex-small">This sequence has no caption tracks.</div> : null}
					<div className="ex-label">Summary</div>
					<div className="ex-summary">
						<div>Output: {outW}×{outH}, {seq.fps} fps, {resolvedEnc}</div>
						<div>Duration: {tc(span, seq.fps)} ({range === 'inout' ? 'Source In/Out' : 'Entire sequence'})</div>
						<div>Audio effects, loudness normalization, and track mix are applied cleanly.</div>
						{offlineClipCount > 0 ? <div className="err" style={{ marginTop: 4 }}>Warning: {offlineClipCount} clip{offlineClipCount > 1 ? 's' : ''} in this sequence reference missing media files (Offline). Relink them in the Project panel before exporting.</div> : null}
					</div>
					{inspector.unreviewedLikelySecret > 0 ? (
						<div className="ex-secret-warn" data-testid="export-secret-warning">
							<div>
								<b>Warning:</b> {inspector.unreviewedLikelySecret} unreviewed &ldquo;Likely secret&rdquo; item{inspector.unreviewedLikelySecret > 1 ? 's' : ''} remain. Review or mask them before exporting (review aid only, not a guarantee).
							</div>
							<button type="button" className="btn" onClick={() => setRightTab('inspector')}>Review in Inspector</button>
						</div>
					) : inspector.acceptedUnapplied > 0 ? (
						<div className="ex-secret-warn" data-testid="export-unapplied-warning">
							<div>
								<b>Heads up:</b> {inspector.acceptedUnapplied} accepted redaction mask{inspector.acceptedUnapplied > 1 ? 's have' : ' has'} not been applied to the timeline yet.
							</div>
							<button type="button" className="btn" onClick={() => setRightTab('inspector')}>Open Inspector</button>
						</div>
					) : !inspector.scanned ? (
						<div className="ex-secret-hint" data-testid="export-scan-hint">
							<span>Optional privacy check (review aid only): scan frames locally for leaked keys or PII.</span>
							<button type="button" className="btn" onClick={() => { setRightTab('inspector'); void runInspectorScan(dir, seq.id).catch(() => undefined); }}>Scan for Secrets &amp; PII</button>
						</div>
					) : null}
				</div>
				<div className="ex-preview">
					<div className="ex-tabs">
						<button type="button" className={`ex-tab${rightTab === 'preview' ? ' on' : ''}`} onClick={() => setRightTab('preview')}>Preview</button>
						<button type="button" className={`ex-tab${rightTab === 'inspector' ? ' on' : ''}`} data-testid="export-inspector-tab" onClick={() => setRightTab('inspector')}>
							Pre-Export Inspector
							{inspector.unreviewedLikelySecret > 0 ? <span className="ex-tab-badge warn">{inspector.unreviewedLikelySecret}</span> : inspector.acceptedUnapplied > 0 ? <span className="ex-tab-badge">{inspector.acceptedUnapplied}</span> : null}
						</button>
					</div>
					{rightTab === 'preview' ? (
						<>
							<div className="ex-player">
								<Player component={SequenceVideo} inputProps={props} durationInFrames={Math.max(1, Math.round(dur * seq.fps) + 1)} fps={seq.fps} compositionWidth={seq.width} compositionHeight={seq.height} style={{ width: '100%', aspectRatio: `${seq.width} / ${seq.height}`, background: '#000' }} controls acknowledgeRemotionLicense />
							</div>
							<label className="ex-range">Range<select value={range} onChange={(e) => setRange(e.target.value as 'entire')}><option value="entire">Entire Source</option><option value="inout" disabled={seq.inPoint === null && seq.outPoint === null}>Source In/Out</option></select></label>
							{exporting && (running || exporting.output || exporting.failed || exporting.cancelled) ? (
								<div className="ex-progress">
									<div className="bar"><div style={{ width: `${Math.round((exporting.done / Math.max(1, exporting.total)) * 100)}%` }} /></div>
									<span>{exporting.cancelled ? 'Cancelled' : exporting.failed ? exporting.failed : exporting.output ? 'Done' : `Rendering ${Math.round((exporting.done / Math.max(1, exporting.total)) * 100)}% (${exporting.done}/${exporting.total} frames)${fmtEta(exporting.startedAt, exporting.done, exporting.total)}…`}</span>
								</div>
							) : null}
							{exporting?.notice ? <div className="ec-note-warn" style={{ margin: '8px 0 0' }}>{exporting.notice}</div> : null}
							{msg ? <div className="dim ex-small">{msg}</div> : null}
							{out && rel ? <div className="ex-done"><div>Saved to <code>{out}</code></div><video src={assetBase + rel.split('/').map(encodeURIComponent).join('/')} controls style={{ width: '100%', marginTop: 6 }} /></div> : null}
						</>
					) : (
						<div className="ex-inspector-wrap">
							<InspectorPanel embeddedInExport />
						</div>
					)}
				</div>
			</div>
			<div className="ex-foot">
				<span className="dim">Hardware path: {resolvedEnc}</span>
				<span className="grow" />
				{confirmUnreviewed && hasExportRisk ? (
					<div className="ex-confirm-bar" data-testid="export-confirm-warning">
						<span>
							{inspector.unreviewedLikelySecret > 0
								? `${inspector.unreviewedLikelySecret} unreviewed "Likely secret" item${inspector.unreviewedLikelySecret > 1 ? 's' : ''} still unmasked.`
								: `${inspector.acceptedUnapplied} accepted mask${inspector.acceptedUnapplied > 1 ? 's' : ''} not applied yet.`}
						</span>
						<button type="button" className="btn" onClick={() => { setConfirmUnreviewed(false); setRightTab('inspector'); }}>Review in Inspector</button>
						<button type="button" className="btn primary" data-testid="export-anyway-btn" onClick={() => void go()}>Export Anyway</button>
					</div>
				) : null}
				<LicenceLine />
				{running ? <button className="btn" style={{ marginRight: 8 }} onClick={() => void cancel()}>Cancel Export</button> : null}
				<button className="btn primary big" disabled={running} onClick={requestExport}>{running ? 'Exporting…' : 'Export'}</button>
			</div>
		</div>
	);
};
