/** The export screen (Ctrl+M): what the video file will be like on the left, the video on the right, the button below. */
import React, { useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { SequenceVideo } from '@cls/engine/src/seq/render';
import { CHAPTER_RULE, chaptersOf, chapterText } from '@cls/engine/src/seq/chapters';
import { allTracks } from '@cls/engine/src/seq/schema';
import { GIFS, KINDS, PRESETS } from '../../shared/export-presets';
import { seqDuration } from '../../shared/seqops';
import { isExporting, left, ready, share, startExport, stopExport, type ExportKind } from './exporting';
import { Icon } from './icons';
import { LicenceLine } from './Licence';
import { InspectorPanel, runInspectorScan, useInspectorSummary } from './panels/InspectorPanel';
import { reveal } from './reveal';
import { post2, reason, tc, useEd, useProject, useSeq } from './store';
import { Strip } from './ui';

const shut = () => useEd.setState({ exportOpen: false });
export const ExportMode: React.FC = () => (useEd((s) => s.exportOpen && !!s.project && !!s.dir) ? <Screen /> : null);

const Screen: React.FC = () => {
	const project = useProject()!, seq = useSeq()!, dir = useEd((s) => s.dir)!, assetBase = useEd((s) => s.assetBase), exporting = useEd((s) => s.exporting), system = useEd((s) => s.system), gone = useEd((s) => s.offlineItems), found = useInspectorSummary(dir, seq);
	const [name, setName] = useState(seq.name), [presetId, setPreset] = useState('match-high'), [encoder, setEncoder] = useState<'auto' | 'gpu' | 'cpu'>('auto'), [range, setRange] = useState<'entire' | 'inout'>('entire'), [captions, setCaptions] = useState<'burn' | 'srt' | 'none'>('burn'), [loud, setLoud] = useState('seq'), [useCache, setUseCache] = useState(true), [overlays, setOverlays] = useState(false), [said, setSaid] = useState<string | null>(null), [handing, setHanding] = useState(false), [tab, setTab] = useState<'video' | 'check'>('video'), [asked, setAsked] = useState(false), [kind, setKind] = useState<ExportKind>('mp4'), [gifId, setGif] = useState('medium'), [copied, setCopied] = useState(false);
	const risk = found.unreviewedLikelySecret > 0 || found.acceptedUnapplied > 0, busy = isExporting(exporting), props = useMemo(() => ({ project, assetBase, muteAll: false }), [project, assetBase]);
	useEffect(() => { if (!risk) setAsked(false); }, [risk]);
	// The sound of the editor behind this screen must not play along.
	useEffect(() => { useEd.getState().playPause(false); }, []);
	const missing = useMemo(() => (gone.length ? allTracks(seq).flatMap((t) => t.clips).filter((c) => c.enabled && c.itemId && gone.includes(c.itemId)).length : 0), [seq, gone]);
	const dur = seqDuration(seq), marked = seq.inPoint !== null || seq.outPoint !== null, long = range === 'inout' ? (seq.outPoint ?? dur) - (seq.inPoint ?? 0) : dur, p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0], scale = 'height' in p ? Math.min(1, p.height / seq.height) : p.scale, W = Math.round((seq.width * scale) / 2) * 2, H = Math.round((seq.height * scale) / 2) * 2, gpu = !!system && !system.forceCpu && (system.encoders.h264_nvenc || system.encoders.h264_qsv || system.encoders.h264_amf);
	const g = GIFS.find((x) => x.id === gifId) ?? GIFS[1], isSound = kind === 'mp3' || kind === 'wav', isVideo = kind === 'mp4' || kind === 'hevc';
	const go = () => { if (risk && !asked) { setAsked(true); return; } setAsked(false); void startExport(dir, seq.id, { name: name.trim() || seq.name, kind, gif: { width: g.width, fps: g.fps }, presetId, range, captions: seq.captionTracks.length ? captions : 'none', loudness: loud === 'seq' ? seq.loudness : loud === 'off' ? null : Number(loud), height: seq.height, encoder, useCache }); };
	const chapters = useMemo(() => chaptersOf(seq, range === 'inout' ? seq.inPoint ?? 0 : 0, range === 'inout' ? seq.outPoint ?? dur : dur), [seq, range, dur]), short = chapters.length > 0 && chapters.length < CHAPTER_RULE.least;
	const copy = () => void navigator.clipboard.writeText(chapterText(chapters)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined);
	const check = () => { setTab('check'); if (!found.scanned) void runInspectorScan(dir, seq.id).catch(() => undefined); };
	/** The edit as a file for another editor (server/otio.ts). */
	const handOver = async () => {
		setHanding(true); setSaid(null);
		try { const r = await post2<{ files: { otio: string; srt?: string }; exported: { mediaClips: number; transitions: number }; notPortable: unknown[]; overlays?: string }>('/api/v2/export/otio', { dir, seq: seq.id, name: name.trim() || seq.name, overlays }), n = /pre-rendered/.test(String(r.overlays)) ? Number(String(r.overlays).match(/\d+/)?.[0] ?? 0) : 0; setSaid(`Saved: ${r.exported.mediaClips} clips and ${r.exported.transitions} transitions${r.files.srt ? ', and the captions' : ''}. ${n ? `Graphics are transparent videos on the track “CL Overlays” (${n}).` : r.notPortable.length ? `${r.notPortable.length} graphics and effects became markers.` : ''}`); void reveal(r.files.otio); } catch (e) { setSaid(reason(e)); }
		setHanding(false);
	};
	return (
		<div className="export-mode" role="dialog" aria-label="Export">
			<div className="ex-head"><b>Export</b><span className="dim">{seq.name}</span><span className="grow" /><button type="button" className="btn" title="Back to the edit (Esc)" onClick={shut}>Back to the edit</button></div>
			<div className="ex-body">
				<div className="ex-settings">
					<div className="ex-label">The file</div>
					<label>Name<input type="text" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} /></label>
					<label>What<select value={kind} data-testid="export-kind" onChange={(e) => setKind(e.target.value as ExportKind)}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
					{isVideo ? <><label>Quality<select value={presetId} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
					<div className="ex-small">{p.note}. {W} × {H}, {seq.fps} pictures a second, MP4.{kind === 'hevc' ? ` ${KINDS.find((k) => k.id === 'hevc')!.note}.` : ''}</div></>
						: kind === 'gif' ? <><label>Size<select value={gifId} data-testid="export-gif" onChange={(e) => setGif(e.target.value)}>{GIFS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><div className="ex-small">{Math.min(g.width, seq.width)} pixels wide, {g.fps} pictures a second, no sound. A GIF is about ten times as large as a video{long > 20 ? ', so this one gets very large. Set In and Out around a few seconds first' : ''}.</div></>
							: <div className="ex-small">{KINDS.find((k) => k.id === kind)!.note}.</div>}
					{marked ? <label>Part<select value={range} onChange={(e) => setRange(e.target.value as 'entire')}><option value="entire">All of it</option><option value="inout">From In to Out</option></select></label> : null}
					<label>Length<span className="num">{tc(long, seq.fps)}</span></label>
					{kind === 'gif' && !seq.captionTracks.length ? null : <div className="ex-label">{kind === 'gif' ? 'Words' : isSound ? 'Sound' : 'Sound and words'}</div>}
					{kind === 'gif' ? null : <label>Loudness<select value={loud} onChange={(e) => setLoud(e.target.value)}><option value="seq">As in the sequence ({seq.loudness === null ? 'left alone' : `${seq.loudness} LUFS`})</option><option value="-14">−14 LUFS, for YouTube</option><option value="-16">−16 LUFS, for podcasts</option><option value="-23">−23 LUFS, for television</option><option value="off">Left alone</option></select></label>}
					{seq.captionTracks.length && !isSound ? <label>Captions<select value={captions} onChange={(e) => setCaptions(e.target.value as 'burn')}><option value="burn">In the picture</option>{isVideo ? <option value="srt">As a file beside it (.srt)</option> : null}<option value="none">None</option></select></label> : null}
					{isVideo || isSound ? <details data-testid="export-chapters">
						<summary>Chapters for YouTube{chapters.length > 1 ? ` (${chapters.length})` : ''}</summary>
						{chapters.length > 1 ? <><pre className="ex-chapters">{chapterText(chapters)}</pre><button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy them'}</button><div className="ex-small">{short ? `YouTube wants at least ${CHAPTER_RULE.least}, so it will not show these yet.` : 'Paste them into the text below your video.'}{isVideo ? ' Players that know chapters find them in the file as well.' : ''}</div></>
							: <div className="ex-small">Add a marker where each part begins (M) and give it a name (double-click it), or use chapter scenes. The list for the text below your video is made from them.</div>}
					</details> : null}
					<details style={isSound ? { display: 'none' } : undefined}>
						<summary>How it is made</summary>
						<div className="ex-hw-box">
							<label>With<select value={encoder} onChange={(e) => setEncoder(e.target.value as 'auto')}><option value="auto">Whatever is fastest ({system?.preferredEncoder ?? '…'})</option><option value="gpu" disabled={!gpu}>The graphics card{gpu ? '' : ' (not possible here)'}</option><option value="cpu" disabled={!!system && !system.cpuEncoder}>The processor{system?.cpuEncoder ? ` (${system.cpuEncoder})` : ''}</option></select></label>
							<label className="check"><input type="checkbox" checked={useCache} onChange={(e) => setUseCache(e.target.checked)} />Use parts that were made before and have not changed</label>
							{system ? <div className="ex-small">Drive {system.outputDrive} has {system.freeDiskGb ?? '?'} GB free.</div> : null}
						</div>
					</details>
					<details>
						<summary>For another editor</summary>
						<div className="ex-small">The cuts, tracks, transitions, speeds and markers as an .otio file, which Premiere Pro and DaVinci Resolve open.</div>
						<label className="check"><input type="checkbox" checked={overlays} onChange={(e) => setOverlays(e.target.checked)} />Graphics too, as transparent videos (takes longer)</label>
						<div style={{ marginTop: 8 }}><button type="button" className="btn" disabled={handing} onClick={() => void handOver()}>{handing ? 'Writing…' : 'Save the .otio file'}</button></div>
						{said ? <div className="ex-small" role="status">{said}</div> : null}
					</details>
					{missing ? <div className="ex-warn bad"><span>{missing === 1 ? 'One clip has' : `${missing} clips have`} no file. Find it in the Project panel first, or there will be a gap.</span></div> : null}
					{system?.diskWarnings?.length ? <div className="ex-warn bad" data-testid="export-low-disk-warning"><span>{system.diskWarnings.join(' ')}</span></div> : null}
					{system && !system.ffmpegOk ? <div className="ex-warn bad"><span>FFmpeg is missing, so no video can be written.</span></div> : null}
					{found.unreviewedLikelySecret ? <div className="ex-warn" data-testid="export-secret-warning"><span>{found.unreviewedLikelySecret === 1 ? 'A password or key may be' : `${found.unreviewedLikelySecret} passwords or keys may be`} readable in the picture.</span><button type="button" className="btn mini" onClick={check}>Look</button></div>
						: found.acceptedUnapplied ? <div className="ex-warn" data-testid="export-unapplied-warning"><span>{found.acceptedUnapplied === 1 ? 'One place is' : `${found.acceptedUnapplied} places are`} chosen but not covered yet.</span><button type="button" className="btn mini" onClick={check}>Cover them</button></div>
						: !found.scanned ? <div className="ex-warn" data-testid="export-scan-hint"><span>Is there a password or an address on the screen somewhere?</span><button type="button" className="btn mini" onClick={check}>Check</button></div> : null}
				</div>
				<div className="ex-preview">
					<div className="ex-tabs"><div className="pc-seg" role="tablist"><button type="button" role="tab" aria-selected={tab === 'video'} className={`ex-tab${tab === 'video' ? ' on' : ''}`} onClick={() => setTab('video')}>Video</button><button type="button" role="tab" aria-selected={tab === 'check'} className={`ex-tab${tab === 'check' ? ' on' : ''}`} data-testid="export-inspector-tab" onClick={() => setTab('check')}>Safety check{found.unreviewedLikelySecret || found.acceptedUnapplied ? <> <span className={`ex-tab-badge${found.unreviewedLikelySecret ? ' warn' : ''}`}>{found.unreviewedLikelySecret || found.acceptedUnapplied}</span></> : null}</button></div></div>
					{tab === 'video' ? <div className="ex-stage"><div className="ex-player" style={{ width: `min(100cqw, calc(100cqh * ${(seq.width / seq.height).toFixed(4)}))`, aspectRatio: `${seq.width} / ${seq.height}` }}><Player component={SequenceVideo} inputProps={props} durationInFrames={Math.max(1, Math.round(dur * seq.fps) + 1)} fps={seq.fps} compositionWidth={seq.width} compositionHeight={seq.height} style={{ width: '100%', height: '100%', background: '#000' }} controls acknowledgeRemotionLicense /></div></div> : <div className="ex-inspector-wrap"><InspectorPanel embeddedInExport /></div>}
				</div>
			</div>
			<div className="ex-foot">
				{busy ? <div className="ex-progress" role="status"><span>{share(exporting) === undefined ? 'Getting ready' : `${Math.round(share(exporting)! * 100)} %`}{left(exporting) ? `, ${left(exporting)}` : ''}. You can go on editing.</span><Strip value={share(exporting)} label="Exporting" /></div>
					: exporting?.output ? <div className="ex-done" data-testid="export-done"><Icon name="check" size={20} /><div><b>{ready(exporting.output)[0]}</b><code title={exporting.output}>{exporting.output}</code>{exporting.notice ? <span className="dim">{exporting.notice}</span> : null}</div><button type="button" className="btn" onClick={() => void reveal(exporting.output!, 'play')}>{ready(exporting.output)[1]}</button><button type="button" className="btn" onClick={() => void reveal(exporting.output!)}>Show it in its folder</button></div>
					: exporting?.failed ? <div className="ex-done"><div className="err" role="alert">{exporting.failed}</div></div> : <span className="grow" />}
				{asked && risk ? <div className="ex-confirm-bar" data-testid="export-confirm-warning"><span>{found.unreviewedLikelySecret ? 'A password or key may still be readable.' : 'What you chose is not covered yet.'}</span><button type="button" className="btn mini" onClick={() => { setAsked(false); check(); }}>Look first</button><button type="button" className="btn mini" data-testid="export-anyway-btn" onClick={go}>Export anyway</button></div> : null}
				<LicenceLine />
				{busy ? <button type="button" className="btn big" onClick={stopExport}>Stop</button> : <button type="button" className="btn primary big" onClick={go}>Export</button>}
			</div>
		</div>
	);
};
