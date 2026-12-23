/** Settings in chapters, the question of the first start (where projects go), and the licences of what others made. */
import React, { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { Icon } from './icons';
import { fetchPacksSnapshot, fmtPackBytes, PackPrompt, type PackIdUi, type PacksSnapshotUi } from './PackPrompt';
import { get2, post2, reason, useEd } from './store';
import { Modal } from './ui';

type CloudProv = 'openrouter' | 'openai' | 'anthropic' | 'custom';
type AiMode = 'auto' | 'local' | 'cloud' | 'off';
type Keys = Record<CloudProv, boolean>;
interface SecretState { available: boolean; backend: string; configured: Keys }
/** What the desktop window offers beyond a browser (electron/preload.cjs). */
interface StudioBridge {
	pickDirectory?: (defaultPath?: string) => Promise<string | null>;
	secretsStatus?: () => Promise<SecretState>;
	setSecret?: (provider: CloudProv, apiKey: string) => Promise<SecretState>;
	clearSecret?: (provider: CloudProv) => Promise<SecretState>;
	restart?: () => Promise<void>;
}
const bridge = (): StudioBridge => (window as unknown as { studio?: StudioBridge }).studio ?? {};
interface Snapshot {
	settings: { setupCompleted: boolean; studioRoot?: string; localModelUrl: string; localModelName?: string; cloudProvider: CloudProv; cloudBaseUrl?: string; cloudModel?: string; aiMode: AiMode; offlineMode: boolean; speechEngine: 'auto' | 'parakeet' | 'whisper'; whisperProgram?: string; whisperModel?: string };
	paths: { studioRoot: string; studioRootSource: 'env' | 'settings' | 'adopted' | 'localappdata'; projectsDir: string };
	drives: { drive: string; targetPath: string; freeGb: number; totalGb: number; recommended: boolean }[];
	secrets: { backend: string; configured: Keys; envConfigured: Keys };
	restartRequired?: boolean;
}
const close = () => useEd.setState({ dialog: null });

type Page = 'storage' | 'ai' | 'speech' | 'packs' | 'privacy';
const PAGES: [Page, string][] = [['storage', 'Storage'], ['ai', 'AI models'], ['speech', 'Speech'], ['packs', 'Add-ons'], ['privacy', 'Privacy']];
const usePage = create<{ page: Page }>(() => ({ page: 'storage' }));
/** Opens the settings at a chapter. */
export const openSettings = (page: Page = 'storage') => { usePage.setState({ page }); useEd.setState({ dialog: 'settings' }); };

const Drives: React.FC<{ list: Snapshot['drives']; value: string; onPick: (path: string) => void; /** say which is best: only while nothing has been chosen yet */ advise?: boolean }> = ({ list, value, onPick, advise }) => (list.length ? <div className="set-drives">{list.map((d) => <button key={d.drive} type="button" className={`drive-chip${value === d.targetPath ? ' on' : ''}`} aria-pressed={value === d.targetPath} onClick={() => onPick(d.targetPath)}><b>Drive {d.drive}</b>{d.freeGb} GB free{advise && d.recommended ? ', the best place' : ''}</button>)}</div> : null);

export const SettingsDialog: React.FC = () => {
	const page = usePage((s) => s.page), [snap, setSnap] = useState<Snapshot | null>(null), [form, setForm] = useState<{ studioRoot: string; aiMode: AiMode; localModelUrl: string; localModelName: string; cloudProvider: CloudProv; cloudBaseUrl: string; cloudModel: string; offlineMode: boolean; speechEngine: 'auto' | 'parakeet' | 'whisper'; whisperProgram: string; whisperModel: string } | null>(null);
	const [models, setModels] = useState<string[]>([]), [answer, setAnswer] = useState<string | null>(null), [whisper, setWhisper] = useState<{ ready: boolean; message: string; models: { file: string; name: string; bytes: number }[] } | null>(null), [packs, setPacks] = useState<PacksSnapshotUi | null>(null), [open, setOpen] = useState<PackIdUi | null>(null);
	const [key, setKey] = useState(''), [own, setOwn] = useState<Keys | null>(null), [keySaid, setKeySaid] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), b = bridge();
	const take = (d: Snapshot) => { setSnap(d); const s = d.settings; setForm({ studioRoot: s.studioRoot || d.paths.studioRoot, aiMode: s.aiMode, localModelUrl: s.localModelUrl || 'http://127.0.0.1:8081', localModelName: s.localModelName ?? '', cloudProvider: s.cloudProvider, cloudBaseUrl: s.cloudBaseUrl ?? '', cloudModel: s.cloudModel ?? '', offlineMode: s.offlineMode, speechEngine: s.speechEngine, whisperProgram: s.whisperProgram ?? '', whisperModel: s.whisperModel ?? '' }); };
	useEffect(() => { void get2<Snapshot>('/api/v2/settings').then(take).catch((e) => setErr(reason(e))); void fetchPacksSnapshot().then(setPacks).catch(() => undefined); void b.secretsStatus?.().then((s) => setOwn(s.configured)).catch(() => undefined); }, []);
	// Says at once whether there is a Whisper in the folder that was typed.
	useEffect(() => { if (form?.speechEngine !== 'whisper') return; let here = true; const t = setTimeout(() => void post2<NonNullable<typeof whisper>>('/api/v2/settings/whisper', { cli: form.whisperProgram, model: form.whisperModel }).then((w) => { if (here) setWhisper(w); }, () => { if (here) setWhisper(null); }), 250); return () => { here = false; clearTimeout(t); }; }, [form?.speechEngine, form?.whisperProgram, form?.whisperModel]);
	const put = (by: Partial<NonNullable<typeof form>>) => { setForm((f) => (f ? { ...f, ...by } : f)); setSaid(null); };
	const look = async (url: string) => { setAnswer('Looking…'); try { const r = await post2<{ ok?: boolean; models?: string[]; error?: string | null }>('/api/v2/settings/test-local', { url }); setModels(r.models ?? []); setAnswer(r.ok ? `It answers, and offers ${r.models?.join(', ') || 'a model'}.` : `Nobody answers there: ${r.error ?? 'no reply'}`); } catch (e) { setAnswer(reason(e)); } };
	const setSecret = async (value: string | null) => {
		if (!form) return;
		const provider = form.cloudProvider;
		setErr(null); setKeySaid(null);
		try {
			if (value ? b.setSecret : b.clearSecret) setOwn((await (value ? b.setSecret!(provider, value) : b.clearSecret!(provider))).configured);
			else { const r = await post2<{ secrets?: Snapshot['secrets'] }>('/api/v2/settings/secret', { provider, apiKey: value }); if (r.secrets) setSnap((s) => (s ? { ...s, secrets: r.secrets! } : s)); }
			setKey(''); setKeySaid(value ? 'Saved.' : 'Removed.');
		} catch (e) { setErr(reason(e)); }
	};
	const save = async () => { if (!form || busy) return; setBusy(true); setErr(null); setSaid(null); try { const r = await post2<Snapshot>('/api/v2/settings', { setupCompleted: true, ...form }); take(r); setSaid(r.restartRequired ? 'Saved. The new folder and the offline setting count after a restart.' : 'Saved.'); } catch (e) { setErr(reason(e)); } setBusy(false); };
	const has = !!form && !!(own?.[form.cloudProvider] || snap?.secrets.configured[form.cloudProvider]), fromSystem = !!form && !!snap?.secrets.envConfigured[form.cloudProvider], text = (k: 'studioRoot' | 'localModelUrl' | 'localModelName' | 'cloudBaseUrl' | 'cloudModel' | 'whisperProgram', label: string, more: React.InputHTMLAttributes<HTMLInputElement> & { 'data-testid'?: string } = {}) => <input type="text" className="dlg-wfull" aria-label={label} spellCheck={false} value={form![k]} onChange={(e) => put({ [k]: e.target.value, ...(k === 'whisperProgram' ? { whisperModel: '' } : {}) })} {...more} />;
	const row = (label: string, el: React.ReactNode) => <React.Fragment key={label}><span className="dlg-lbl">{label}</span>{el}</React.Fragment>, chapter = (id: Page, el: React.ReactNode, tid?: string) => <div className="set-page" hidden={page !== id} data-testid={tid}>{el}</div>;
	return (
		<Modal title="Settings" onClose={close} width={760} footer={<div className="dlg-foot-split"><span className="grow">{said ? <span className="set-status-ok" data-testid="settings-status-ok">{said}{snap?.restartRequired && b.restart ? <button type="button" className="btn mini" onClick={() => void b.restart!()}>Restart now</button> : null}</span> : err ? <span className="err" role="alert">{err}</span> : null}</span><button type="button" className="btn" onClick={close}>Close</button><button type="button" className="btn primary" data-testid="settings-save-btn" disabled={busy || !form} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></div>}>
			<div className="set" data-testid="settings-dialog">
				<div className="set-nav" role="tablist" aria-orientation="vertical">{PAGES.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={page === id} className={page === id ? 'on' : ''} data-testid={`settings-page-${id}`} onClick={() => usePage.setState({ page: id })}>{name}</button>)}</div>
				{form && snap ? <>
					{chapter('storage', <>
						<div className="set-section"><div className="set-sec-title">Where projects and videos go</div>
							<div className="set-row">{text('studioRoot', 'Folder', { 'data-testid': 'settings-studio-root' })}{b.pickDirectory ? <button type="button" className="btn" onClick={() => void b.pickDirectory!(form.studioRoot).then((d) => { if (d) put({ studioRoot: d }); })}>Browse…</button> : null}</div>
							<Drives list={snap.drives} value={form.studioRoot} onPick={(studioRoot) => put({ studioRoot })} />
							<div className="dlg-note">Now it is <code>{snap.paths.studioRoot}</code>. Projects are not moved when you change this: copy the folder over yourself if you want them there.</div>
						</div>
					</>)}
					{chapter('ai', <>
						<div className="set-section"><div className="set-sec-title">Which one is asked</div>
							<select value={form.aiMode} aria-label="Which model is asked" data-testid="settings-ai-mode" onChange={(e) => put({ aiMode: e.target.value as AiMode })}><option value="auto">The one on this PC first, then the online one</option><option value="local">Only the one on this PC: nothing goes online</option><option value="cloud">The online one first</option><option value="off">None</option></select>
							<div className="dlg-note">A language model helps Auto Edit choose, and it is who you talk to in the Assistant panel. Everything else works without one.</div>
						</div>
						<div className="set-section"><div className="set-sec-title">On this PC</div>
							<div className="dlg-grid">
								{row('Program', <div className="set-row">{([['LM Studio', 1234], ['Ollama', 11434], ['llama.cpp', 8081]] as const).map(([name, port]) => { const url = `http://127.0.0.1:${port}`; return <button key={port} type="button" className={`st-chip${form.localModelUrl === url ? ' on' : ''}`} data-testid={`settings-local-${port}`} onClick={() => { put({ localModelUrl: url, localModelName: '' }); void look(url); }}>{name}</button>; })}</div>)}
								{row('Address', <div className="set-row">{text('localModelUrl', 'Address', { 'data-testid': 'settings-local-url' })}<button type="button" className="btn" data-testid="settings-test-local" onClick={() => void look(form.localModelUrl)}>Try it</button></div>)}
								{row('Model', text('localModelName', 'Model', { list: 'local-models', placeholder: 'The first one it offers' }))}
							</div>
							<datalist id="local-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
							<div className="dlg-note" data-testid="settings-local-status">{answer ?? 'Start the program, load a model in it and give it a context of 32768 or more. Models under 7 billion parameters are usually too weak for editing.'}</div>
						</div>
						<div className="set-section"><div className="set-sec-title">Online, with your own key</div>
							<div className="dlg-grid">
								{row('Company', <select value={form.cloudProvider} aria-label="Company" data-testid="settings-cloud-provider" onChange={(e) => { put({ cloudProvider: e.target.value as CloudProv }); setKeySaid(null); }}><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="custom">Another one that speaks OpenAI’s language</option></select>)}
								{form.cloudProvider === 'custom' ? row('Address', text('cloudBaseUrl', 'Address of the service', { placeholder: 'https://api.example.com/v1' })) : null}
								{row('Model', text('cloudModel', 'Online model', { placeholder: { anthropic: 'claude-opus-5-6 (claude-sonnet-5-6 costs half)', openai: 'The name of a model your key can use', openrouter: 'A free one, unless you enter another', custom: 'The name of the model' }[form.cloudProvider] }))}
								{row('Key', <div className="set-row"><input type="password" className="dlg-wfull" aria-label="Key" autoComplete="off" data-testid="settings-secret-input" placeholder={has ? 'A key is saved. Type to replace it.' : 'Paste it here'} value={key} onChange={(e) => setKey(e.target.value)} /><button type="button" className="btn" data-testid="settings-secret-save" disabled={!key.trim()} onClick={() => void setSecret(key.trim())}>Save key</button>{has ? <button type="button" className="btn" data-testid="settings-secret-clear" onClick={() => void setSecret(null)}>Remove</button> : null}</div>)}
							</div>
							<div className="dlg-note" data-testid="settings-secret-status">{keySaid ? `${keySaid} ` : ''}{has ? 'A key is saved. Windows encrypts it for your user, nobody else on this PC can read it.' : fromSystem ? 'A key comes from this PC’s environment.' : 'No key yet. Windows encrypts it for your user.'}</div>
						</div>
					</>)}
					{chapter('speech', <div className="set-section"><div className="set-sec-title">Who writes down what you say</div>
						<select value={form.speechEngine} aria-label="Speech recognition" data-testid="settings-speech-engine" onChange={(e) => put({ speechEngine: e.target.value as 'auto' | 'parakeet' | 'whisper' })}><option value="auto">Whichever is there, Parakeet first</option><option value="parakeet">Parakeet: fast, 25 European languages</option><option value="whisper">Whisper: English, or 100 languages with a larger model</option></select>
						{form.speechEngine === 'whisper' ? <>
							<div className="dlg-grid">
								{row('Folder', <div className="set-row">{text('whisperProgram', 'Folder of whisper.cpp', { 'data-testid': 'settings-whisper-program', placeholder: 'The one that came along' })}{b.pickDirectory ? <button type="button" className="btn" onClick={() => void b.pickDirectory!(form.whisperProgram).then((d) => { if (d) put({ whisperProgram: d, whisperModel: '' }); })}>Browse…</button> : null}</div>)}
								{row('Model', <select value={form.whisperModel} aria-label="Whisper model" data-testid="settings-whisper-model" onChange={(e) => put({ whisperModel: e.target.value })}><option value="">The best one there is{whisper?.models[0] ? ` (${whisper.models[0].name})` : ''}</option>{form.whisperModel && !whisper?.models.some((m) => m.file === form.whisperModel) ? <option value={form.whisperModel}>{form.whisperModel}</option> : null}{whisper?.models.map((m) => <option key={m.file} value={m.file}>{m.name} ({(m.bytes / 1e9).toFixed(1)} GB)</option>)}</select>)}
							</div>
							<div className="dlg-note" data-testid="settings-whisper-status">{whisper ? `${whisper.message.replace(/\.?$/, '.')} ` : ''}{whisper && !whisper.ready ? 'whisper.cpp is free software: github.com/ggml-org/whisper.cpp (Releases). Models: huggingface.co/ggerganov/whisper.cpp.' : 'A large model hears technical words better, but on a processor it needs about as long as the recording.'}</div>
						</> : <div className="dlg-note">Both run on this PC. Your voice is not sent anywhere.</div>}
					</div>, 'settings-speech')}
					{chapter('packs', <div className="set-section"><div className="set-sec-title">What can be added</div>
						<div className="dlg-note">Nothing is downloaded before you agree to it.</div>
						{packs ? <div className="pack-settings-list">{packs.packs.map((p) => { const out = p.status === 'excluded' || !p.pack.commercialAllowed; return (
							<div key={p.packId} className="pack-settings-row" data-testid={`settings-pack-${p.packId}`}>
								<div className="pack-head"><b>{p.pack.name}</b><span className={`pack-badge ${p.status}`}>{p.ready ? 'Installed' : out ? 'Not part of this version' : 'Not installed'}</span></div>
								<div className="dim">{out ? p.pack.excludedReason ?? p.message : p.ready ? p.message : p.pack.tagline}</div>
								{open === p.packId ? null : <div className="pack-meta"><span>{fmtPackBytes(p.pack.downloadBytes)}</span><span>{p.pack.license.spdx}</span></div>}
								{p.ready || out ? null : open === p.packId ? <PackPrompt inSettings packId={p.packId} onInstalled={() => void fetchPacksSnapshot().then(setPacks)} onClose={() => setOpen(null)} /> : <div><button type="button" className="btn mini" onClick={() => setOpen(p.packId)}>Install…</button></div>}
							</div>
						); })}</div> : <div className="dim">Looking what is installed…</div>}
					</div>, 'settings-packs-section')}
					{chapter('privacy', <>
						<div className="set-section"><div className="set-sec-title">Internet</div>
							<label className="dlg-check"><input type="checkbox" data-testid="settings-offline-chk" checked={form.offlineMode} onChange={(e) => put({ offlineMode: e.target.checked })} />Strict Offline Mode: nothing in this program may connect to the internet</label>
							<div className="dlg-note">Your recordings are never uploaded. With an online model and your own key, that model gets the words you speak, text on the screen, and single pictures of the video. Offline, it gets nothing.</div>
						</div>
						<div className="set-section"><div className="set-sec-title">Made by others</div><div><button type="button" className="btn" onClick={() => useEd.setState({ dialog: 'notices' })}>Licences of the parts…</button></div></div>
					</>)}
				</> : <div className="dim">{err ? '' : 'One moment…'}</div>}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ the first start
export const FirstRunStorageDialog: React.FC = () => {
	const [snap, setSnap] = useState<Snapshot | null>(null), [chosen, setChosen] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), b = bridge();
	useEffect(() => { void get2<Snapshot>('/api/v2/settings').then((d) => { setSnap(d); setChosen(d.drives.find((x) => x.recommended)?.targetPath || d.paths.studioRoot); }).catch((e) => setErr(reason(e))); }, []);
	const confirm = async () => {
		if (!chosen.trim() || busy) return;
		setBusy(true); setErr(null);
		try {
			const r = await post2<{ restartRequired?: boolean }>('/api/v2/settings', { studioRoot: chosen, setupCompleted: true });
			// Until then a new project would still go into the old place.
			if (r.restartRequired) { if (b.restart) { await b.restart(); return; } throw new Error('Saved. Start the program again now, so that it uses this folder.'); }
			close();
		} catch (e) { setErr(reason(e)); }
		setBusy(false);
	};
	const c = snap?.drives.find((d) => d.drive === 'C:');
	return (
		<Modal title="Where should your projects go?" onClose={close} onEnter={() => void confirm()} width={560} footer={<div className="dlg-foot-split"><button type="button" className="btn" onClick={() => openSettings()}>All settings…</button><span className="grow" /><button type="button" className="btn primary" data-testid="first-run-confirm-btn" disabled={busy || !chosen.trim()} onClick={() => void confirm()}>{busy ? 'Saving…' : 'Use this folder'}</button></div>}>
			<div className="dlg-form" data-testid="first-run-dialog">
				<div>Projects, and everything that is made for them, are kept in one folder. Videos are large: choose a drive with space.{c && c.freeGb < 20 ? ` Drive C: has only ${c.freeGb} GB left.` : ''}</div>
				{snap ? <Drives advise list={snap.drives} value={chosen} onPick={setChosen} /> : null}
				<div className="set-row"><input type="text" className="dlg-wfull" aria-label="Folder" spellCheck={false} data-testid="first-run-root-input" value={chosen} onChange={(e) => setChosen(e.target.value)} />{b.pickDirectory ? <button type="button" className="btn" onClick={() => void b.pickDirectory!(chosen).then((d) => { if (d) setChosen(d); })}>Browse…</button> : null}</div>
				<div className="dlg-note">You can change it later in the settings.</div>
				{err ? <div className="dlg-error" role="alert">{err}</div> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ licences of others
interface NoticesData { thirdPartyNotices: { markdown: string }; chromium: { available: boolean; url: string; note: string }; ccByCredits: { markdown: string; note: string }; modelAttributions: { id: string; name: string; license: string; source: string; attribution: string; notes: string }[] }
export const NoticesDialog: React.FC = () => {
	const [tab, setTab] = useState<'thirdparty' | 'models' | 'ccby' | 'chromium'>('thirdparty'), [q, setQ] = useState(''), [data, setData] = useState<NoticesData | null>(null), [err, setErr] = useState<string | null>(null);
	useEffect(() => { void get2<NoticesData>('/api/v2/notices').then(setData).catch((e) => setErr(reason(e))); }, []);
	const text = useMemo(() => { const all = data?.thirdPartyNotices.markdown ?? '', t = q.trim().toLowerCase(); return t ? all.split(/\r?\n/).filter((l) => l.startsWith('#') || l.startsWith('|---') || l.toLowerCase().includes(t)).join('\n') : all; }, [data, q]);
	return (
		<Modal title="Made by others" onClose={close} width={760} footer={<button type="button" className="btn primary" onClick={close}>Close</button>}>
			<div className="dlg-form notice-dialog" data-testid="notices-dialog">
				<div className="dlg-row"><div className="notice-tabs" role="tablist">{([['thirdparty', 'Program parts'], ['models', 'Models'], ['ccby', 'Sounds and pictures'], ['chromium', 'Chromium']] as const).map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`notice-tab${tab === id ? ' on' : ''}`} data-testid={`notices-tab-${id}`} onClick={() => setTab(id)}>{name}</button>)}</div><span className="grow" />{tab === 'thirdparty' ? <div className="dlg-kb-search" style={{ flex: '0 1 200px', minWidth: 120 }}><Icon name="search" size={13} /><input type="search" placeholder="Find" aria-label="Find" value={q} onChange={(e) => setQ(e.target.value)} /></div> : null}</div>
				{err ? <div className="dlg-error" role="alert">{err}</div> : !data ? <div className="dim">One moment…</div> : null}
				{data && tab === 'thirdparty' ? <pre className="notice-pre" data-testid="notices-thirdparty-body">{text}</pre> : null}
				{data && tab === 'models' ? <div className="notice-cards" data-testid="notices-models-body">{data.modelAttributions.map((m) => <div key={m.id} className="notice-card"><div className="notice-card-head"><b>{m.name}</b><span className="notice-badge">{m.license}</span></div><div>{m.attribution}</div><div className="dim">{m.notes}</div><div className="dim">From <code>{m.source}</code></div></div>)}</div> : null}
				{data && tab === 'ccby' ? <div className="notice-cards" data-testid="notices-ccby-body"><div className="dlg-note">{data.ccByCredits.note}</div><pre className="notice-pre">{data.ccByCredits.markdown}</pre></div> : null}
				{data && tab === 'chromium' ? <div className="notice-cards" data-testid="notices-chromium-body"><div className="dlg-note">{data.chromium.note} <a href={data.chromium.url} target="_blank" rel="noreferrer">Open it in a window of its own</a></div>{data.chromium.available ? <iframe title="Licences of Chromium" src={data.chromium.url} className="notice-iframe" /> : null}</div> : null}
			</div>
		</Modal>
	);
};
