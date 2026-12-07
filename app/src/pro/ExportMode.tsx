/**
 * Export mode (File > Export > Media, Ctrl+M): Premiere's full-window export screen. Settings on the left, the sequence
 * preview with the range on the right, Export at the bottom. Renders through the server's chunk-cached pipeline.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
import { SequenceVideo } from '@cls/engine/src/seq/render';
import { seqDuration } from '../../shared/seqops';
import { Icon } from './icons';
import { tc, useEd, useProject, useSeq } from './store';

export const PRESETS = [
	{ id: 'match-high', name: 'Match Source – High bitrate', scale: 1, crf: 16, preset: 'veryfast', note: 'Same size and frame rate as the sequence, best quality' },
	{ id: 'match-med', name: 'Match Source – Medium bitrate', scale: 1, crf: 21, preset: 'veryfast', note: 'Smaller file, still sharp' },
	{ id: 'yt1080', name: 'YouTube 1080p', height: 1080, crf: 18, preset: 'veryfast', note: 'Scaled to 1080 lines' },
	{ id: 'yt720', name: 'YouTube 720p', height: 720, crf: 20, preset: 'veryfast', note: 'Scaled to 720 lines' },
	{ id: 'draft', name: 'Draft (half size, fast)', scale: 0.5, crf: 26, preset: 'ultrafast', note: 'For checking the cut' },
] as const;

export function exportBody(dir: string, seqId: string, opts: { name: string; presetId: string; range: 'entire' | 'inout'; captions: 'burn' | 'srt' | 'none'; loudness: number | null; height: number }) {
	const p = PRESETS.find((x) => x.id === opts.presetId) ?? PRESETS[0];
	const scale = 'height' in p ? Math.min(1, p.height / opts.height) : p.scale;
	return { dir, seq: seqId, name: opts.name, range: opts.range, scale, crf: p.crf, preset: p.preset, captions: opts.captions, loudness: opts.loudness };
}

export const ExportMode: React.FC = () => {
	const open = useEd((s) => s.exportOpen);
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const assetBase = useEd((s) => s.assetBase);
	const exporting = useEd((s) => s.exporting);
	const [name, setName] = useState('');
	const [presetId, setPreset] = useState<string>('match-high');
	const [range, setRange] = useState<'entire' | 'inout'>('entire');
	const [captions, setCaptions] = useState<'burn' | 'srt' | 'none'>('burn');
	const [loud, setLoud] = useState<string>('seq');
	const [msg, setMsg] = useState<string | null>(null);
	const props = useMemo(() => (project ? { project, assetBase, muteAll: true } : null), [project, assetBase]);
	const started = useRef(false);
	if (!open || !project || !seq || !dir || !props) return null;
	const dur = seqDuration(seq);
	const fileName = name || seq.name;
	const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0];
	const scale = 'height' in p ? Math.min(1, p.height / seq.height) : p.scale;
	const outW = Math.round((seq.width * scale) / 2) * 2, outH = Math.round((seq.height * scale) / 2) * 2;
	const span = range === 'inout' ? (seq.outPoint ?? dur) - (seq.inPoint ?? 0) : dur;
	const loudness = loud === 'seq' ? seq.loudness : loud === 'off' ? null : Number(loud);
	const running = !!exporting && exporting.done < exporting.total && !exporting.failed && started.current;
	const go = async () => {
		setMsg(null);
		started.current = true;
		useEd.setState({ exporting: { done: 0, total: 1 } });
		try {
			const r = await fetch('/api/v2/export', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(exportBody(dir, seq.id, { name: fileName, presetId, range, captions, loudness, height: seq.height })) }).then((x) => x.json());
			if (r.error) setMsg(r.error);
			else if (r.code !== 0) { setMsg(r.message ?? 'Export failed'); useEd.setState({ exporting: { done: 0, total: 1, failed: r.message } }); }
			else { setMsg(r.message); useEd.setState({ exporting: { done: 1, total: 1, output: r.output } }); }
		} catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
		started.current = false;
	};
	const out = exporting?.output;
	const rel = out ? out.replace(/\\/g, '/').split('/').slice(-2).join('/') : null; // renders/<file>.mp4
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
				</div>
				<div className="ex-settings">
					<div className="ex-label">Settings</div>
					<label>File Name<input value={fileName} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></label>
					<label>Location<span className="dim">{dir}\renders\</span></label>
					<label>Preset<select value={presetId} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
					<div className="dim ex-small">{p.note}</div>
					<label>Format<span>H.264 (MP4), AAC 192 kbps</span></label>
					<div className="ex-label">Video</div>
					<label>Frame Size<span>{outW} × {outH}</span></label>
					<label>Frame Rate<span>{seq.fps} fps</span></label>
					<div className="ex-label">Audio</div>
					<label>Loudness Normalization<select value={loud} onChange={(e) => setLoud(e.target.value)}><option value="seq">Sequence setting ({seq.loudness === null ? 'off' : `${seq.loudness} LUFS`})</option><option value="-14">-14 LUFS (YouTube, Spotify)</option><option value="-16">-16 LUFS (podcasts)</option><option value="-23">-23 LUFS (broadcast)</option><option value="off">Off</option></select></label>
					<div className="ex-label">Captions</div>
					<label>Export Options<select value={captions} onChange={(e) => setCaptions(e.target.value as 'burn')} disabled={!seq.captionTracks.length}><option value="burn">Burn Captions Into Video</option><option value="srt">Create Sidecar File (.srt)</option><option value="none">None</option></select></label>
					{!seq.captionTracks.length ? <div className="dim ex-small">This sequence has no caption tracks.</div> : null}
					<div className="ex-label">Summary</div>
					<div className="ex-summary">
						<div>Output: {outW}×{outH}, {seq.fps} fps, H.264 CRF {p.crf}, AAC 48 kHz stereo</div>
						<div>Duration: {tc(span, seq.fps)} ({range === 'inout' ? 'Source In/Out' : 'Entire sequence'})</div>
						<div>Audio effects (EQ, noise reduction, compression…) and loudness are applied in this export.</div>
					</div>
				</div>
				<div className="ex-preview">
					<div className="ex-player">
						<Player component={SequenceVideo} inputProps={props} durationInFrames={Math.max(1, Math.round(dur * seq.fps) + 1)} fps={seq.fps} compositionWidth={seq.width} compositionHeight={seq.height} style={{ width: '100%', aspectRatio: `${seq.width} / ${seq.height}`, background: '#000' }} controls acknowledgeRemotionLicense />
					</div>
					<label className="ex-range">Range<select value={range} onChange={(e) => setRange(e.target.value as 'entire')}><option value="entire">Entire Source</option><option value="inout" disabled={seq.inPoint === null && seq.outPoint === null}>Source In/Out</option></select></label>
					{exporting && (running || exporting.output || exporting.failed) ? (
						<div className="ex-progress">
							<div className="bar"><div style={{ width: `${Math.round((exporting.done / Math.max(1, exporting.total)) * 100)}%` }} /></div>
							<span>{exporting.failed ? exporting.failed : exporting.output ? 'Done' : `Rendering chunk ${exporting.done} of ${exporting.total}…`}</span>
						</div>
					) : null}
					{msg ? <div className="dim ex-small">{msg}</div> : null}
					{out && rel ? <div className="ex-done"><div>Saved to <code>{out}</code></div><video src={assetBase + rel.split('/').map(encodeURIComponent).join('/')} controls style={{ width: '100%', marginTop: 6 }} /></div> : null}
				</div>
			</div>
			<div className="ex-foot">
				<span className="dim">Est. render: the first export renders every 10-second chunk; later exports only re-render what changed.</span>
				<span className="grow" />
				<button className="btn primary big" disabled={running} onClick={() => void go()}>{running ? 'Exporting…' : 'Export'}</button>
			</div>
		</div>
	);
};
