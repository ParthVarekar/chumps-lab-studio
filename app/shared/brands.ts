/**
 * Names with a logo in what is said ("we install Docker on Ubuntu"). Many logos carry an everyday word as their name (Make,
 * Zoom, Swift, Next…), so a plain word only counts when it is written like a name in the middle of a sentence.
 */
export interface Brand { /** index of its first word */ at: number; count: number; id: string }

/** Said name → logo name, where the two differ. */
export const BRAND_ALIASES: Record<string, string> = {
	photoshop: 'adobephotoshop', vscode: 'visualstudiocode', chatgpt: 'openai', gpt: 'openai', cpp: 'cplusplus', 'c++': 'cplusplus', windows11: 'windows', windows10: 'windows',
	premierepro: 'adobepremierepro', aftereffects: 'adobeaftereffects', node: 'nodedotjs', nodejs: 'nodedotjs', nextjs: 'nextdotjs', vuejs: 'vuedotjs', threejs: 'threedotjs', postgres: 'postgresql', mongo: 'mongodb', js: 'javascript',
	davinci: 'davinciresolve', resolve: 'davinciresolve', google: 'google', chrome: 'googlechrome', firefox: 'firefoxbrowser', html: 'html5', css: 'css3', aws: 'amazonwebservices', gmail: 'gmail', drive: 'googledrive', tux: 'linux', obs: 'obsstudio', huggingface: 'huggingface',
};
/** Names nobody uses as an ordinary word: these count however they are written. */
const SURE = new Set('python linux ubuntu debian fedora archlinux docker kubernetes github gitlab git vscode visualstudiocode javascript typescript react reactjs nodejs npm java kotlin php mysql postgres postgresql mongodb redis firefox chrome youtube instagram reddit whatsapp telegram openai chatgpt gpt claude gemini nvidia intel amd android gimp photoshop figma premierepro aftereffects davinciresolve obs arduino raspberrypi wikipedia stackoverflow cplusplus cpp c++ html css sqlite svelte tailwindcss numpy pandas pytorch tensorflow jupyter opencv ollama huggingface zorin vmware virtualbox windows11 windows10 spotify netflix discord'.split(' '));

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]/g, '');
export function brandsIn(said: readonly { text: string }[], has: (id: string) => boolean): Brand[] {
	const out: Brand[] = [], keys = said.map((w) => plain(w.text));
	for (let i = 0; i < said.length; i++) {
		for (const count of [3, 2, 1]) {
			if (i + count > said.length) continue;
			// A name does not run on over the end of a sentence.
			if (said.slice(i, i + count - 1).some((w) => /[.,!?;:]$/.test(w.text))) continue;
			const key = keys.slice(i, i + count).join('');
			if (key.length < 2) continue;
			const id = [BRAND_ALIASES[key], key, key.replace(/\+/g, 'plus')].find((x): x is string => !!x && has(x));
			if (!id) continue;
			const name = SURE.has(key) || (/^[^a-z]*[A-Z]/.test(said[i].text) && i > 0 && !/[.!?]["”’)]?$/.test(said[i - 1].text) && key.length > 2 && !/^(I|I'm|I'll)$/.test(said[i].text));
			if (!name || (count > 1 && !SURE.has(key) && !said.slice(i, i + count).every((w) => /[A-Z0-9]/.test(w.text)))) continue;
			out.push({ at: i, count, id });
			i += count - 1;
			break;
		}
	}
	return out;
}
