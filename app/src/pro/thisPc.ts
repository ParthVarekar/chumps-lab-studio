/** What works on this PC, in words for someone who just wants to edit: the start screen and Help > About show it. */
import { useEffect, useState } from 'react';
import { fetchPacksSnapshot } from './PackPrompt';
import { get2, useEd, type SystemHardware } from './store';

export interface PcRow { ok: boolean; name: string; say: string }
export function useThisPc(): PcRow[] {
	const [pc, setPc] = useState<PcRow[]>([]);
	useEffect(() => {
		let here = true;
		void Promise.all([fetchPacksSnapshot(), useEd.getState().system ?? get2<SystemHardware>('/api/v2/system').catch(() => null)]).then(async ([p, s]) => {
			// An address in the settings is no model yet: somebody has to answer there.
			const model = p.ai.mode === 'off' ? null : await fetch('/api/v2/settings/test-local', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ url: p.ai.localModelUrl }) }).then((r) => r.json() as Promise<{ ok?: boolean; models?: string[] }>).catch(() => null);
			const by = (id: string) => p.packs.find((x) => x.packId === id), speech = by('speech'), screen = by('ocr'), gpu = s?.gpu?.name;
			if (here) setPc([
				{ ok: !!speech?.ready, name: 'Listening', say: !speech?.ready ? 'Not installed yet. Auto Edit asks for it the first time.' : /English only/.test(speech.message) ? 'Ready, for English. For other languages choose a larger Whisper model in the settings, under Speech.' : 'Ready.' },
				{ ok: !!screen?.ready, name: 'Reading the screen', say: screen?.ready ? 'Ready. Zooms go to the text you talk about.' : 'Not installed. Zooms follow movement instead.' },
				{ ok: true, name: 'Exporting', say: gpu ? `With ${gpu}` : 'On the processor. It works, only slower than with a graphics card.' },
				{ ok: !!model?.ok || p.ai.cloudConfigured, name: 'AI model', say: model?.ok ? `Connected: ${model.models?.[0] ?? 'the one on this computer'}` : p.ai.cloudConfigured ? 'Connected with your key' : 'None, and none is needed. With one of your own, Auto Edit chooses the lines better and the assistant works.' },
			]);
		}).catch(() => undefined);
		return () => { here = false; };
	}, []);
	return pc;
}
