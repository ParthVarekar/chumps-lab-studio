/**
 * The style director's reading half: what a creator says about a video → which styles fit, which traits have to be on, and
 * whether something should be asked first. Rules and the styles' own `fit` data only, so it works without a model and always
 * gives the same answer. A model may choose among what is left (server/style-director.ts); what must be avoided is settled here.
 */
import { composeStyle, STYLE_CATALOGUE, type StyleInputs, type StyleProfile } from './style';

export interface StyleTalk {
	/** What the creator wrote, oldest first. */
	messages: readonly string[];
	project?: { durationSec?: number; aspect?: string; topic?: string; platform?: string | null };
	/** The style the project has now: kept when nothing speaks for another one. */
	current?: string;
}
export interface StyleScore { id: string; score: number; why: string[] }
export interface StyleQuestion { question: string; options: { label: string; hint: string; preset: string }[] }
export interface StyleReading {
	/** Best first, six at most, never more than three of one family. */
	shortlist: StyleScore[];
	/** All styles, best first. */
	ranked: string[];
	/** The creator named somebody whose videos look like the first one: "like Fireship". */
	named: boolean;
	/** The shape the video will have: 16:9, 9:16… */
	aspect?: string;
	/** Traits for what was asked for or ruled out by name. */
	traits: string[];
	/** The same in plain words: "no memes", "a still camera". */
	said: string[];
	ask?: StyleQuestion;
}
type Weights = Record<string, number>;

// ------------------------------------------------------------------ words
const plain = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9:%'&/+ .,;!?()-]+/g, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (s: string) => plain(s).replace(/tik tok/g, 'tiktok').replace(/lo-?fi/g, 'lofi').match(/[a-z][a-z0-9+']*|\d+:\d+|\d+/g) ?? [];
const stem = (w: string) => (w.startsWith('speaker') ? 'speaker' : w).replace(/'s$/, '').replace(/ies$/, 'y').replace(/(ings?|ers?|ed|es|s|ly|al)$/, (m, _a, i: number) => (i >= 4 ? '' : m));
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const COMMON = new Set('the and for with that this make made want have like just please into from about some over what when your our you can its are was were they them then than also very really still keep going goes edit edited video videos clip clips style styles look looks vibe feel feels something thing things best whatever would should could does dont only more most less much many every each under while where who how why out all any not but nor yes let lets put use using get got give show shows showing person people good great nice kind sort bit lot way ways day days week today tomorrow morning top one two'.split(' '));
/** Where a video goes says little about how it looks; the platform and the shape of the frame are scored on their own. */
const PLACES = new Set('shorts short reels tiktok vertical youtube linkedin twitter instagram twitch square social'.split(' '));

/** Letters changed, added, dropped or swapped with their neighbour. */
function distance(a: string, b: string): number {
	const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
	for (let j = 1; j <= b.length; j++) d[0][j] = j;
	for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
		d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
	}
	return d[a.length][b.length];
}
const creatorOf = (reference: string) => reference.replace(/\s*\(.*$/, '');
let vocabulary: Set<string> | undefined;
const known = () => (vocabulary ??= new Set([
	...Object.values(STYLE_CATALOGUE.presets).flatMap((p) => [...p!.fit.keywords, ...p!.fit.topics, ...p!.fit.moods, ...p!.fit.audiences, ...p!.fit.platforms, ...p!.fit.references.map(creatorOf), p!.name].flatMap(wordsOf)),
	...'captions subtitles subtitle caption music memes zooms camera flashes linkedin udemy instagram tiktok chapter cards karaoke vertical square sarcastic professional benchmark ranking animation accessibility tutorial documentary something should'.split(' '),
]));
/** "tutorail" → tutorial. Short words are only mended when two letters changed places: "store" must not turn into "story". */
function mended(w: string): string {
	if (w.length < 5 || COMMON.has(w) || known().has(w) || known().has(stem(w))) return w;
	for (const k of known()) {
		if (k.length < 5 || k[0] !== w[0] || Math.abs(k.length - w.length) > 2) continue;
		if (w.length < 7 ? k.length === w.length && distance(w, k) === 1 && [...w].sort().join('') === [...k].sort().join('') : distance(w, k) <= (w.length >= 9 ? 2 : 1)) return k;
	}
	return w;
}
const mendedText = (s: string) => s.replace(/[A-Za-z][A-Za-z']{4,}/g, (w) => { const low = w.toLowerCase(), fixed = mended(low); return fixed === low ? w : fixed; });

// ------------------------------------------------------------------ what is wanted, what is not
const NOT = /\b(?:no|zero|without|never|not|don'?t|avoid|remove|drop|skip|rather than|instead of|minus|turn(?:ed)? off)\b/;
/** "it feels kind of dry right now" is a complaint, not a wish. */
const COMPLAINT = /\b(?:feels?|looks?|seems?|sounds?|is|it's)\s+(?:kind of |kinda |too |a bit |so |really |pretty |way too |very )*(?:dry|boring|flat|slow|dull|bland|empty|amateur\w*|cheap|messy|chaotic|busy)\b(?!\s+(?:style|look|humou?r|delivery))/g;
interface Parts { yes: string; no: string }
/** "no memes, no music, just a tutorial" → wanted: a tutorial; not wanted: memes, music. */
function parts(message: string): Parts {
	const yes: string[] = [], no: string[] = [];
	for (const clause of plain(message).replace(/\bnot (so|as|too|that) (many|much)\b/g, 'fewer').split(/[,.;!?()]| - |\b(?:but|just|and keep|and make|because|so|with)\b/)) {
		const complaint = clause.match(COMPLAINT), rest = clause.replace(COMPLAINT, ' '), m = NOT.exec(rest);
		if (complaint) no.push(...complaint);
		yes.push(m ? rest.slice(0, m.index) : rest);
		if (!m) continue;
		// "No zooms at all on this terminal walkthrough": what is ruled out ends where the sentence goes on about the video.
		const [, out, on] = /^(\s*(?!for\b|on\b|in\b)\S+(?:\s+\S+){0,4}?)\s+(?:at all|on|in|for|from|when|while|during)\b(.*)$/.exec(rest.slice(m.index + m[0].length)) ?? [null, rest.slice(m.index + m[0].length), ''];
		no.push(out); yes.push(on);
	}
	return { yes: yes.join(' , '), no: no.join(' , ') };
}

/** What can be asked for or ruled out by name, and the trait that does it. Order is importance: a style takes four traits. */
const RULES: { trait: string; say: string; test: (all: string, yes: string, no: string) => boolean }[] = [
	{ trait: 'humor-no-memes', say: 'no memes', test: (_a, y, n) => /\b(memes?|jokes?|humou?r|cring\w*|silly|stickers?)\b/.test(n) || /\b(meme|joke)s? (zero|off|free)\b/.test(y) },
	{ trait: 'sound-music-off', say: 'no music', test: (_a, _y, n) => /\bmusic|soundtrack|background (track|song)\b/.test(n) },
	{ trait: 'captions-off', say: 'no captions', test: (a, _y, n) => /\b(captions?|subtitles?|subs)\b/.test(n) || /\b(captions?|subtitles?) off\b/.test(a) },
	{ trait: 'camera-static', say: 'a still camera', test: (a, y, n) => (/\bzoom(s|ing)?\b/.test(n) && !/\b(crazy|too|slow)\b/.test(n)) || /\bcamera (completely |totally )?(still|static|fixed|locked)\b|\b(still|static|locked|fixed) camera\b/.test(a) && !/\bzoom/.test(y) },
	{ trait: 'safety-no-flash', say: 'no flashes', test: (a, _y, n) => /\bflash(es|ing)?\b|\bstrob/.test(n) || /\b(epilep|photosensitiv|accessib)/.test(a) },
	{ trait: 'camera-no-shake', say: 'no shaking', test: (_a, _y, n) => /\bshak(e|es|ing|y)\b|\bflashy\b/.test(n) },
	{ trait: 'safety-accessible-captions', say: 'captions everybody can read', test: (a) => /\baccessib|hard of hearing|\bdeaf\b/.test(a) },
	{ trait: 'color-clean-neutral', say: 'true colours', test: (a, _y, n) => /\b(vignette|grain|filters?|grading|colou?r grade)\b/.test(n) || /\bcolou?r accurate|crystal accurate|true colou?rs\b/.test(a) },
	{ trait: 'sound-sfx-minimal', say: 'few sound effects', test: (_a, _y, n) => /\b(whoosh\w*|sound effects?|sfx|dings?)\b/.test(n) },
	{ trait: 'pacing-natural-pauses', say: 'pauses stay', test: (a, _y, n) => /\b(cut|trim|censor|remove|touch)\w*( out)?\b.*\b(pauses?|breath\w*|silences?)\b/.test(n) || /\bpauses?\b.*\b(sit|stay|breathe)\b|\b(keep|let|leave)\b.*\b(pauses|silences?)\b/.test(a) && !/\b(quick|fast|no) pauses\b/.test(a) },
	{ trait: 'transitions-hard-cuts', say: 'hard cuts only', test: (_a, y, n) => /\bhard cuts?\b/.test(y) || /\btransitions?\b/.test(n) },
	{ trait: 'captions-karaoke', say: 'captions that light up', test: (_a, y) => /\bkaraoke\b/.test(y) },
	{ trait: 'captions-line', say: 'a plain subtitle line', test: (_a, y) => /\b(clean |simple |plain |normal )?subtitle line\b|\b(clean|simple|plain|normal) (subtitles?|captions?)\b|\bsubtitles? (at|along|on) the bottom\b/.test(y) },
	{ trait: 'captions-top', say: 'captions at the top', test: (_a, y) => /\bcaptions?\b.*\b(near |at |on )(the )?top\b/.test(y) },
	{ trait: 'captions-center', say: 'captions in the middle', test: (_a, y) => /\bcaptions?\b.*\b(centered|centred|cent(er|re)|middle)\b/.test(y) },
	{ trait: 'captions-pop', say: 'big captions', test: (_a, y) => /\b(big|bold|huge|pop) captions?\b/.test(y) },
	{ trait: 'camera-snap-zoom', say: 'quick zooms', test: (_a, y) => /\b(snap|snappy|fast|quick|hard|punchy)\w* zooms?\b|\bzooms? (snap|in) (fast|quick)\w*|\bzooms snap\b/.test(y) },
	{ trait: 'camera-slow-push', say: 'slow zooms', test: (_a, y) => /\bslow\w* (zooms?|pans?|push\w*)\b/.test(y) },
	{ trait: 'text-all-caps', say: 'capitals', test: (_a, y) => /\b(huge|all) caps\b|\ball capitals\b/.test(y) },
	{ trait: 'sound-lofi-bed', say: 'soft lo-fi music', test: (_a, y) => /\blofi (bed|music|beats?)\b/.test(y) },
	{ trait: 'sound-synth-bed', say: 'synthesiser music', test: (_a, y) => /\b(synth\w*|electronic) (bed|music|pulse|score|drops?)\b|\batmospheric synth\b/.test(y) },
	{ trait: 'color-warm-film', say: 'warm colours', test: (_a, y) => /\bwarm (colou?rs?|film|tones?|lamp|light\w*)\b/.test(y) },
	{ trait: 'pacing-tight-trim', say: 'no pauses', test: (_a, y, n) => /\bsuper brisk\b/.test(y) || /\b(pauses|dead air|fluff)\b/.test(n) },
];

/** What sort of video it is says more about its style than any adjective. In a message it counts in full, in the project's topic a little less. */
const KINDS: [RegExp, Weights][] = [
	[/\b(tutorials?|how to|guide|walk ?through|walkthru|set(ting)? up|getting started|installing|howto|teach(es|ing)?)\b/, { 'tutorial-minimal': 2.6, 'tutorial-step-course': 1.4, 'calm-educator': 0.8, 'short-micro-tutorial': 1.6 }],
	[/\b(mentor|professor|teacher|patient(ly)?|walk(s|ing)? (someone|people|you|them|viewers|everyone) through)\b/, { 'calm-educator': 2.6, 'tutorial-step-course': 0.8 }],
	[/\b(course|lessons?|modules?|curriculum|bootcamp|workshop|beginners?|never (used|opened|coded|touched)|udemy|step by step|every click|numbered steps)\b/, { 'tutorial-step-course': 3.4, 'calm-educator': 1.6, 'tutorial-minimal': 1.4 }],
	[/\b(live cod\w*|coding (live|session|stream)|pair program\w*|dev ?logs?|build with me|building|implementing|debugging|refactor\w*|live debug\w*)\b/, { 'tutorial-live-coding': 2.4, 'tech-deep-dive': 0.9, 'tutorial-minimal': 0.7, 'chumps-lab': 0.7 }],
	[/\b(quick tips?|tips?|tricks?|shortcuts?|aliases|hacks?|one flag|where to (click|tap))\b/, { 'tutorial-quick-tip': 3, 'short-micro-tutorial': 3.4 }],
	[/\b(product (tour|demo|walk ?through|overview|video)|demo|onboarding|dashboards?|saas|b2b|enterprise|corporate|our (app|tool|product|platform|software)|ctos?|executives?|buyers?|professional|for (work|clients?))\b/, { 'pro-product-demo': 3, 'pro-linkedin-explainer': 1, 'pro-saas-launch': 0.8 }],
	[/\blinkedin\b|\b(on|works?|watched) mute[d]?\b|\b(early-stage )?founders\b|\bops managers?\b/, { 'pro-linkedin-explainer': 2.6 }],
	[/\b(launch\w*|teaser|trailer|promo|announc\w+|product hunt|release video|hero video|go live)\b/, { 'pro-saas-launch': 3.2, 'launch-film': 2, 'pro-product-demo': 0.8 }],
	[/\b(news|round-?ups?|weekly|this week in|headlines?|release news|updates? on|earnings|quarter(ly)?|market shifts?)\b/, { 'tech-news-recap': 3.4, 'tech-fast-explainer': 1.2 }],
	[/\b(conference|keynote|summit|meetup|panel|webinar|booth|our event)\b/, { 'pro-conference-recap': 3.6 }],
	[/\b(histor(y|ical)|origins?|retrospective|(18|19)\d\d|centur(y|ies)|archiv\w+|ancient|war|pioneers?|forgotten|reverent|legacy|bygone|once upon)\b/, { 'doc-history': 2.6, 'doc-documentary': 1.4 }],
	[/\b(documentar(y|ies)|video essay|film essay|cinematic)\b/, { 'doc-documentary': 3, 'doc-history': 1.2, 'doc-narrative': 1 }],
	[/\b(investigat\w+|fraud|leaks?|leaked|osint|court|receipts|evidence|myster\w+|suspense|forensic\w*|scandal|cold case|vanish\w*|disappear\w*|trac(e|ed|ing)|track(ed|ing)? down|clues?|scammers?|unsolved|dig(ging)? (through|into))\b/, { 'doc-investigative': 3.2, 'doc-narrative': 1.2 }],
	[/\b(story|stories|bankrupt\w*|shut down|rise and fall|post-?mortem|personal|journey|what happened|failed|collapse\w*|implod\w*|downfall|drama|empire|courtroom|gut-punch|burn(ed|t) through)\b/, { 'doc-narrative': 2.6, 'doc-documentary': 0.8 }],
	[/\b(deep[- ]dive|internals|under the hood|architecture of|kernel|compilers?|databases?|profil\w+|performance|senior|staff engineers?|system design|algorithm)\b/, { 'tech-deep-dive': 2.8, 'review-benchmark': 0.4, 'tutorial-live-coding': 0.6 }],
	[/\b(benchmarks?|versus|(?<!(myth|myths) )vs|head-to-head|shootout|comparison|compar(e|ing)|testing|tested|charts?|metrics|measured|1% low|lab (report|test)|results)\b/, { 'review-benchmark': 3, 'review-product': 1 }],
	[/\b(reviews?|reviewing|unboxing|hands[- ]on|first impressions?|worth it|verdict|pros and cons|after \d+ (days|weeks|months)|\d+ days with)\b/, { 'review-product': 2.8, 'review-benchmark': 0.8 }],
	[/\b(tier|rankings?|ranked|rank|best to worst|worst to best|top \d+)\b/, { 'review-tier-list': 3.4 }],
	[/\b(strategy|chess|rts|tactical|tactics|build orders?|speedruns?|routing|unit counters|challenge run|puzzles?)\b/, { 'gaming-strategy': 3, 'gaming-esports': 1 }],
	[/\b(tournaments?|e-?sports?|grand finals?|match(es)?|vods?|league|championship|competitive|analysts?|broadcast|studio show|player names?)\b/, { 'gaming-esports': 2.6, 'gaming-hype': 0.8 }],
	[/\b(gameplay|gaming|montage|clutch|trickshots?|gamers?|kills?|highlight reel|ranked play|squads?|final circle|battle royale|boss fight|pvp)\b/, { 'gaming-hype': 2.2, 'gaming-esports': 0.8, 'gaming-strategy': 0.4 }],
	[/\b(react(ing|s) to|reactions?|commentary|reddit|viewers? (fails?|code)|funny (moments|fails))\b/, { 'comedy-reaction': 3.2, 'comedy-roast': 0.8 }],
	[/\b(roast\w*|tear ?downs?|terrible|worst|awful|misleading|takedown|scam|rants?|brutal|garbage|lies|ripped off|yell\w*|hate)\b/, { 'comedy-roast': 2.6, 'comedy-reaction': 1.4 }],
	[/\b(memes?|unhinged|chaos|chaotic|shitpost\w*|brainrot|vine booms?|absurd)\b/, { 'comedy-meme-chaos': 2.6, 'chumps-lab': 0.7, 'comedy-reaction': 0.4 }],
	[/\b(deadpan|dry (humou?r|delivery|wit|joke)|awkward|satir\w+|sarcas\w+)\b/, { 'comedy-deadpan': 2.6, 'comedy-roast': 1.1, 'chumps-lab': 0.7, 'tech-fast-explainer': 0.5 }],
	[/\b(kids?|children|toddlers?|classrooms?|school|for (families|parents))\b/, { 'calm-kid-friendly': 3.4, 'calm-whiteboard': 0.8, 'calm-educator': 0.6 }],
	[/\b(study\w*|notes|notion|diary|journal\w*|cozy|cosy|routine|lofi|burnout|reflective|desk setup|planner|piano|over coffee|making coffee|rainy|candles?)\b/, { 'calm-study-lofi': 2.8, 'calm-educator': 1, 'doc-narrative': 0.3 }],
	[/\b(how .{2,60} works?|explain\w*|concepts?|proofs?|maths?|science|physics|economics|biology|philosophy|understand\w*)\b/, { 'calm-educator': 2.4, 'calm-whiteboard': 1.6, 'tech-fast-explainer': 0.4 }],
	[/\b(chalkboard|whiteboard|sketch\w*|diagrams?|drawn|drawings?|mental models?)\b/, { 'calm-whiteboard': 3.2, 'calm-educator': 0.8 }],
	[/\b(typograph\w*|architects?|architectural|museums?|craft|negative space|serif|editorial|magazine|refined|fonts?|galler(y|ies))\b/, { 'aesthetic-editorial': 2.6 }],
	[/\b(\d+ (things|facts|reasons|tools|ways|apis|apps|sites|hidden|websites)|facts?|did you know|nobody (remembers|knows|talks))\b/, { 'short-quick-facts': 2.6 }],
	[/\b(casual|to a friend|telling a friend|keep it real|honest|no corporate|just me talking|straight to camera)\b/, { 'short-native-captions': 2.2, 'doc-narrative': 0.3 }],
	[/\b(talking head|podcast|interview|opinions?|my take|thoughts|native (style )?(captions?|subtitles?))\b/, { 'short-native-captions': 2.4, 'pro-linkedin-explainer': 0.6, 'pro-conference-recap': 0.5 }],
	[/\b(scroll\w*|hook|retention|every \d seconds?|constant motion|counters)\b/, { 'short-retention': 2.8, 'gaming-hype': 0.6, 'short-quick-facts': 0.4 }],
	[/\b(terminal|command line|cli|vim|neovim|zsh|bash|tmux|hacker|ctf|exploit\w*|linux)\b/, { 'aesthetic-terminal-hacker': 1.6, 'tutorial-live-coding': 0.8, 'chumps-lab': 0.8 }],
	[/\b(vhs|retro|90s|80s|nineties|eighties|crt|cassette|tape|vintage|nostalg\w+)\b/, { 'aesthetic-retro-vhs': 3, 'doc-history': 0.8 }],
	[/\b(late[- ]night|\d ?am|midnight|night drive|moody|cruising)\b/, { 'aesthetic-synthwave': 1.5, 'doc-investigative': 1, 'calm-study-lofi': 0.6 }],
	[/\bsynth (pads?|music|sounds?|lines?)\b/, { 'aesthetic-synthwave': 2.4 }],
	[/\b(neon|synthwave|cyberpunk|outrun|shaders?|futuristic|synthesi[sz]er)\b/, { 'aesthetic-synthwave': 3 }],
	[/\b(brutalis\w*|manifesto|harsh|stark|poster|raw)\b/, { 'aesthetic-brutalist': 3 }],
	[/\b((in|under) (\d+|a|two|three) (seconds?|minutes?|mins?|secs?)|in a nutshell|crash course|fast explainer|snappy|myths?|dense|no breathing room|debunk\w*)\b/, { 'tech-fast-explainer': 2, 'tutorial-quick-tip': 0.8 }],
];
const kindsIn = (text: string): Weights => {
	const out: Weights = {};
	for (const [re, weights] of KINDS) if (re.test(text)) for (const [id, n] of Object.entries(weights)) out[id] = (out[id] ?? 0) + n;
	return out;
};

// ------------------------------------------------------------------ moods
const CALM = /\b(calm|calmly|meditative|relax\w*|gent(le|ly)|quiet(ly)?|cozy|cosy|slow(ly)?|unhurried|chill|soothing|soft(ly)?|silent(ly)?|asmr|peaceful|cinematic|thoughtful(ly)?|patient(ly)?|steady|breathe)\b/;
const WILD = /\b(hype|high[- ]energy|energetic|adrenaline|loud|hyper\w*|ultra fast|unhinged|chaotic|chaos|punchy|insane|fast cuts?|screeching|booming|constant motion|explosive|aggressive|crazy|scrappy|no dead air|hostile|relentless|frantic)\b/;
const SERIOUS = /\b(serious|enterprise|board|professional|corporate|formal|b2b|executives?|ctos?|for work|respectful|solemn)\b/;
const SILLY = /\b(meme page|memes?|shitpost\w*|brainrot|deep-fried|clown|goofy)\b/;
const FUNNY = /\b(fun|funny|joke\w*|humou?r\w*|sarcas\w*|roast\w*|hilarious|comed\w*|laugh\w*|memes?|unhinged|playful|witty|absurd)\b/;
const OPPOSITES: [RegExp, RegExp, string, string][] = [
	[CALM, WILD, 'calm', 'full of energy'],
	[SERIOUS, SILLY, 'serious', 'full of jokes'],
	[/\b(minimal|zero overlays|no overlays|empty|sparse)\b/, /\b(packed|hud|dense|busy|everything on screen|tons of)\b/, 'nearly empty', 'full of things to see'],
	[/\b(clinical|modern|bright white|futuristic|brand new|sterile)\b/, /\b(vhs|grain|sepia|vintage|retro|archival|old film)\b/, 'clean and new', 'old and worn'],
	[/\b(editorial|museum|swiss|elegant|refined|documentary)\b/, /\b(screeching|vine[- ]booms?|mrbeast|brainrot|clown|airhorns?)\b/, 'refined', 'loud and silly'],
];
/** Two wishes in one breath that cannot both come true. In a later message a new wish simply replaces the old one. */
const contradiction = (messages: readonly Parts[], raw: readonly string[]) => {
	const hit = messages.length === 1 ? OPPOSITES.find(([a, b]) => a.test(`${messages[0].yes} ${/zero overlays|no overlays/.exec(raw[0]) ?? ''}`) && b.test(messages[0].yes)) : undefined;
	return hit && { calm: hit[2], wild: hit[3] };
};

// ------------------------------------------------------------------ scoring
/** How many styles use a word: a word all of them use says nothing. */
let commonness: Map<string, number> | undefined;
const rarity = (w: string) => {
	if (!commonness) {
		commonness = new Map();
		for (const p of Object.values(STYLE_CATALOGUE.presets)) for (const s of new Set([...p!.fit.keywords, ...p!.fit.moods, ...p!.fit.topics].flatMap(wordsOf).map(stem))) commonness.set(s, (commonness.get(s) ?? 0) + 1);
	}
	return 1 / Math.sqrt(commonness.get(stem(w)) ?? 1);
};
/** The shape the video will have. What somebody says counts more than what the timeline happens to be. */
const shapeOf = (yes: string, now?: string) => (/\b(vertical|9:16|shorts|reels|tiktok)\b/.test(yes) ? '9:16' : /\b(square|1:1)\b/.test(yes) ? '1:1' : now);
interface Wants { aspect?: string; text: string; stems: Set<string>; noStems: Set<string>; topic: Set<string>; kinds: Weights; topicKinds: Weights; energy?: number; humor?: number; named: Named }
function score(p: StyleProfile, w: Wants, talk: StyleTalk): StyleScore {
	const why: string[] = [];
	let s = 0;
	const add = (n: number, reason?: string) => { s += n; if (reason && n > 0) why.push(reason); };
	const telling = (phrase: string) => wordsOf(phrase).filter((x) => x.length > 1 && !COMMON.has(x) && !PLACES.has(x));
	for (const k of [...p.fit.keywords, p.name]) {
		const own = telling(k), hit = own.filter((x) => w.stems.has(stem(x)));
		if (own.length && hit.length === own.length) add((own.length > 1 ? 3.6 : 2.6) * Math.min(1, hit.reduce((n, x) => n + rarity(x), 0) / own.length), k.toLowerCase());
		else for (const x of hit) if (x.length > 3) add(0.7 * rarity(x));
	}
	for (const k of p.fit.moods) if (w.stems.has(stem(k))) add(1.4 * rarity(k), k);
	for (const [list, n] of [[p.fit.topics, 1.2], [p.fit.audiences, 1.4]] as const) for (const k of list) {
		const own = telling(k.replace(/-/g, ' ')), hit = own.filter((x) => w.stems.has(stem(x))).length, near = own.filter((x) => w.topic.has(stem(x))).length;
		if (hit) add((n * hit) / own.length, k.replace(/-/g, ' ')); else if (near) add((0.8 * near) / own.length);
	}
	const kind = w.kinds[p.id] ?? 0;
	add(kind); add(0.7 * (w.topicKinds[p.id] ?? 0));
	const like = w.named.get(p.id);
	if (like) add(like.partly ? 3 : 5, `like ${like.name}`);

	const platform = `${talk.project?.platform ?? ''} ${w.text}`.toLowerCase(), { aspect } = w;
	for (const k of p.fit.platforms) if (k !== 'youtube' && platform.includes(k)) add(k === 'course' || k === 'linkedin' ? 1.8 : 0.8);
	if (aspect === '9:16') add(p.family === 'short' ? 5 : p.fit.aspects.includes('9:16') ? 0 : -5);
	else if (aspect && p.family === 'short') add(-6);
	else if (aspect && !p.fit.aspects.includes(aspect)) add(-1.2);
	const d = talk.project?.durationSec, [lo, hi] = p.fit.lengthSec;
	if (d) add(-Math.min(3, 1.4 * Math.log(d < lo ? lo / d : d > hi ? d / hi : 1)));
	if (w.energy !== undefined) add(-5 * Math.max(0, Math.abs(p.fit.energy - w.energy) - 0.15));
	if (w.humor !== undefined) add(-4 * Math.max(0, Math.abs(p.fit.humor - w.humor) - 0.15));
	for (const x of p.fit.avoidWhen) { const own = telling(x).filter((y) => y.length > 3), hit = own.filter((y) => w.stems.has(stem(y))).length; if (hit) add(hit >= 2 ? -3 : -0.6); }
	// "No memes" speaks against a style that is known for memes, and for one that is known for having none.
	for (const k of [...p.fit.keywords, ...p.fit.moods]) if (wordsOf(k).some((x) => x.length > 3 && w.noStems.has(stem(x)))) add(/^no /.test(k) ? 1.2 : -2.5);
	if (p.id === talk.current) add(1);
	return { id: p.id, score: +s.toFixed(2), why: [...new Set(why)].slice(0, 4) };
}

type Named = Map<string, { name: string; /** only some of that creator's work looks like this style */ partly: boolean }>;
const BEFORE = new Set('like similar inspired la reference think way style of copy imitate'.split(' ')), AFTER = new Set('style styled vibe vibes type esque pacing energy edit edits editing look'.split(' '));
/** The creators somebody names: "like Fireship", "MrBeast style". A name without such a word may just as well be the subject. */
function namedStyles(text: string): Named {
	const out: Named = new Map(), words = plain(text).replace(/tik tok/g, 'tiktok').match(/[a-z0-9][a-z0-9.']*/g) ?? [];
	for (const p of Object.values(STYLE_CATALOGUE.presets)) for (const r of p!.fit.references) {
		const name = creatorOf(r), key = squash(name), partly = r.includes('(');
		for (let i = 0; i < words.length; i++) for (let j = i + 1, run = squash(words[i]); j <= words.length && run.length <= key.length; run += squash(words[j++] ?? ' ')) {
			if (run !== key || !(words.slice(Math.max(0, i - 4), i).some((w) => BEFORE.has(w)) || words.slice(j, j + 2).some((w) => AFTER.has(w)))) { if (j >= words.length) break; continue; }
			if (!out.has(p!.id) || (out.get(p!.id)!.partly && !partly)) out.set(p!.id, { name, partly });
			break;
		}
	}
	return out;
}

/** Reads the whole conversation: a later message replaces what it contradicts. */
export function readTalk(talk: StyleTalk): StyleReading {
	const raw = talk.messages.map((m) => plain(mendedText(m)).replace(/lo-?fi/g, 'lofi')), split = raw.map(parts), last = split[split.length - 1] ?? { yes: '', no: '' };
	const yes = split.map((x) => x.yes).join(' , '), no = split.map((x) => x.no).join(' , ');
	const mood = CALM.test(last.yes) || WILD.test(last.yes) ? last.yes : yes, calm = CALM.test(mood), wild = WILD.test(mood), wish = (id: string) => RELATIVE.some((x) => x.trait === id && wished(x, raw[raw.length - 1] ?? '', last)), up = wish('energy-punchier'), down = wish('energy-calmer');
	const wants: Wants = {
		aspect: shapeOf(yes, talk.project?.aspect), text: yes, stems: new Set(wordsOf(yes).map(stem)), noStems: new Set(wordsOf(no).map(stem)), topic: new Set(wordsOf(talk.project?.topic ?? '').map(stem)),
		kinds: kindsIn(yes), topicKinds: kindsIn(plain(talk.project?.topic ?? '')), named: namedStyles(raw.join(' ')),
		// "A notch more energy" moves the style; it does not turn it upside down.
		energy: up && !down ? 0.72 : down && !up ? 0.35 : wild && !calm ? 0.86 : calm && !wild ? 0.28 : undefined,
		humor: FUNNY.test(yes) ? 0.7 : SERIOUS.test(yes) || /\b(memes?|jokes?|cring\w*)\b/.test(no) ? 0.05 : undefined,
	};
	const scored = Object.values(STYLE_CATALOGUE.presets).map((p) => score(p!, wants, talk)).sort((a, b) => b.score - a.score || Number(b.id === 'launch-film') - Number(a.id === 'launch-film'));
	const perFamily = new Map<string, number>();
	const shortlist = scored.filter((s) => { const f = STYLE_CATALOGUE.presets[s.id]!.family, n = perFamily.get(f) ?? 0; perFamily.set(f, n + 1); return n < 3; }).slice(0, 6);

	// Traits: the last message first, so that "nvm, a plain subtitle line instead" beats the karaoke captions asked for before.
	const traits: string[] = [], said: string[] = [];
	for (let i = split.length - 1; i >= 0; i--) for (const r of RULES) {
		const t = STYLE_CATALOGUE.traits[r.trait];
		if (!t || traits.length >= 4 || traits.includes(r.trait) || !r.test(raw[i], split[i].yes, split[i].no)) continue;
		if (traits.some((x) => t.conflicts.includes(x) || STYLE_CATALOGUE.traits[x]!.conflicts.includes(r.trait))) continue;
		traits.push(r.trait); said.push(r.say);
	}
	// "Fewer zooms", "more diagrams" say what to change; more or less energy is already in the choice of the style.
	for (const x of RELATIVE) if (!x.trait.startsWith('energy-') && traits.length < 4 && !traits.includes(x.trait) && raw.some((m, i) => wished(x, m, split[i])) && !traits.some((k) => STYLE_CATALOGUE.traits[k]!.conflicts.includes(x.trait))) { traits.push(x.trait); said.push(x.say); }

	const clash = contradiction(split, raw), option = (id: string) => { const p = STYLE_CATALOGUE.presets[id]!; return { label: p.name, hint: p.description, preset: id }; };
	const energyOf = (s: StyleScore) => STYLE_CATALOGUE.presets[s.id]!.fit.energy;
	let ask: StyleQuestion | undefined;
	if (clash) {
		// One style from each side, and the one that fits best as a whole.
		const near = [...scored.slice(0, 12)].sort((a, b) => energyOf(a) - energyOf(b));
		ask = { question: `You asked for ${clash.calm} and for ${clash.wild}. Which matters more?`, options: [...new Set([near[0].id, near[near.length - 1].id, scored[0].id])].map(option) };
	} else if (!informed(raw.join(' '), yes, wants, traits)) {
		const seen = new Set<string>(), spread = scored.filter((s) => { const f = STYLE_CATALOGUE.presets[s.id]!.family; return !seen.has(f) && !!seen.add(f); }).slice(0, 4);
		ask = { question: 'Which of these is closest to what you have in mind?', options: spread.map((s) => option(s.id)) };
	}
	return { shortlist, ranked: scored.map((s) => s.id), named: wants.named.get(scored[0].id)?.partly === false, aspect: wants.aspect, traits, said, ask };
}
/** Is there anything to go by? "Make it pop" and "should it look old or new?" are not; "no zooms" and "for beginners" are. */
function informed(raw: string, yes: string, w: Wants, traits: readonly string[]): boolean {
	if (/\beither (works|is fine|way)\b|\b(maybe|should (i|we|it))\b[^.!]*\bor\b/.test(raw)) return false;
	return traits.length > 0 || w.named.size > 0 || Object.keys(w.kinds).length > 0 || CALM.test(yes) || WILD.test(yes) || SERIOUS.test(yes) || FUNNY.test(yes) || [...w.stems].filter((s) => s.length > 3 && !COMMON.has(s) && !PLACES.has(s) && known().has(s)).length >= 2;
}

/** The inputs of a style (preset and traits) for what was read, without anybody choosing. A trait the style has anyway is harmless. */
export const inputsFor = (r: StyleReading, preset = r.shortlist[0].id): StyleInputs => settled({ preset, traits: r.traits, knobs: [] });

// ------------------------------------------------------------------ "a bit calmer", "no memes", "like a documentary instead"
/** Wishes that only make sense against what is there now, and the trait that grants them. */
const RELATIVE: { trait: string; say: string; test: RegExp }[] = [
	{ trait: 'camera-fewer-zooms', say: 'fewer zooms', test: /\b(fewer|less|not so many|too many|reduce( the)?|tone down( the)?) (zoom\w*|camera)|\bzooms? (less|too (often|much))\b/ },
	{ trait: 'camera-more-zooms', say: 'more zooms', test: /\bmore (zoom\w*|camera|close-?ups?)|\bzoom (in )?more( often)?\b/ },
	{ trait: 'humor-meme-heavy', say: 'memes everywhere', test: /\b(lots of|tons of|way more|full of|go crazy with( the)?) (memes?|stickers?)\b/ },
	{ trait: 'humor-more-memes', say: 'more memes', test: /\bmore (memes?|stickers?|jokes?|humou?r|fun)|\bfunnier\b|\bmore playful\b/ },
	{ trait: 'humor-serious-tone', say: 'more serious', test: /\bmore serious|\bless (silly|funny|jokey|goofy)|\btoo (silly|goofy|jokey|childish)\b/ },
	{ trait: 'sound-music-up', say: 'louder music', test: /\b(louder|more) music|\bmusic (up|louder)|\bturn (up the music|the music up)\b/ },
	{ trait: 'sound-music-subtle', say: 'quieter music', test: /\b(quieter|softer|lower|less|subtle) music|\bmusic (down|quieter|softer|lower|is too loud|too loud)|\bturn (down the music|the music down)\b/ },
	{ trait: 'sound-sfx-minimal', say: 'fewer sounds', test: /\b(fewer|less|quieter|softer|too many) (sound\w*|sfx|whoosh\w*|pops?)( effects?)?\b/ },
	{ trait: 'sound-sfx-heavy', say: 'more sounds', test: /\b(more|louder|punchier) (sound effects?|sounds?|sfx|whoosh\w*)\b/ },
	{ trait: 'overlay-sparse', say: 'less on screen', test: /\b(fewer|less|too many|too much) (graphics?|overlays?|text|pictures?|icons?|on screen|clutter|stuff|things)|\bcleaner\b|\bless (busy|cluttered)|\btoo (busy|cluttered|crowded)\b/ },
	{ trait: 'overlay-dense', say: 'more on screen', test: /\bmore (graphics?|overlays?|text|pictures?|icons?|visuals?|on screen|stuff)|\bdenser\b/ },
	{ trait: 'energy-calmer', say: 'calmer', test: /\bcalmer|\bslower|\bless (energy|energetic|hectic|hype|intense)|\btoo (fast|hectic|hype|much energy|intense)|\bslow (it|this|things) down|\btone it down|\bmore relaxed|\bchill (it )?out\b/ },
	{ trait: 'energy-punchier', say: 'more energy', test: /\bmore (energy|energetic|punch|hype|dynamic|exciting|intense)|\bpunchier|\bfaster|\blivelier|\bsnappier|\bquicker|\btoo (slow|boring|flat|dull|calm)|\bspeed (it|this|things) up|\benergy up|\bless boring|\bspice (it|this) up|\b(feels?|looks?|seems?|is|it's)( \w+){0,3} (boring|dry|flat|dull|bland|lifeless|slow)\b/ },
	{ trait: 'color-warm-film', say: 'warmer colours', test: /\bwarmer\b/ },
	{ trait: 'color-cool-noir', say: 'darker and cooler', test: /\b(darker|moodier|cooler colou?rs?|more (moody|dramatic|mysterious))\b/ },
	{ trait: 'color-clean-neutral', say: 'plain colours', test: /\b(neutral|natural|plain|true|original) colou?rs?\b|\bless (grain|vignette|colou?r)\b/ },
	{ trait: 'color-vhs-grain', say: 'old tape grain', test: /\b(add|more|some|with) (vhs|grain|tape)\b/ },
	{ trait: 'camera-3d-tilt', say: 'a tilted camera', test: /\b3d( tilt| camera| perspective)?\b|\btilt(ed)? (camera|zooms?|perspective)\b/ },
	{ trait: 'transitions-dissolves', say: 'soft transitions', test: /\b(soft|smooth|gentle)(er)? (transitions?|cuts?)|\bdissolves?\b|\bcross-?fades?\b/ },
	{ trait: 'transitions-glitch-cuts', say: 'glitch cuts', test: /\bglitch\w* (cuts?|transitions?)|\bmore glitch\w*\b/ },
	{ trait: 'transitions-whip-heavy', say: 'whip cuts', test: /\bwhip\w*\b|\bmore transitions\b/ },
	{ trait: 'transitions-chapter-cards', say: 'chapter cards', test: /\b(add|with|more|numbered|use) (chapter|section) (cards?|titles?)|\badd chapters\b/ },
	{ trait: 'text-typewriter-titles', say: 'typed titles', test: /\btypewriter|\btyped (titles?|text)\b/ },
	{ trait: 'text-clean-lower-thirds', say: 'small titles below', test: /\blower thirds?\b/ },
	{ trait: 'text-sentence-case', say: 'normal letters', test: /\b(sentence case|normal letters|stop (shouting|yelling)|not all caps)\b/ },
	{ trait: 'overlay-evidence-heavy', say: 'more quotes and diagrams', test: /\bmore (evidence|quotes?|proof|diagrams?|receipts|charts?)\b/ },
	{ trait: 'pacing-tight-trim', say: 'shorter pauses', test: /\b(shorter|cut( out)? the|trim( the)?|remove( the)?|fewer) (pauses|silences?|gaps)|\btighter\b/ },
	{ trait: 'pacing-natural-pauses', say: 'pauses stay', test: /\b(longer|more) pauses|\bmore room to breathe|\blet it breathe\b/ },
];
/** "More memes" counts only where it is wished for; "it feels flat" is a complaint, and says what to change all the same. */
const wished = (x: (typeof RELATIVE)[number], raw: string, split: Parts) => x.test.test(split.yes) || x.test.test((raw.match(COMPLAINT) ?? []).join(' , '));
export interface StyleChangeRead { inputs: StyleInputs; /** what changed, in plain words */ said: string[]; /** the style itself was swapped */ swapped: boolean }
/** "Captions at the top" in a style without captions asks for captions, too. */
export function settled(inputs: StyleInputs): StyleInputs {
	const place = inputs.traits.find((t) => t === 'captions-top' || t === 'captions-center');
	return place && composeStyle(inputs).text.captions.mode === 'none' ? { ...inputs, traits: withTrait(withTrait(inputs.traits, 'captions-line'), place) } : inputs;
}
/** A trait on top of the ones there are: it replaces what it contradicts, and the oldest goes when there are more than four. */
export function withTrait(traits: readonly string[], id: string): string[] {
	const t = STYLE_CATALOGUE.traits[id];
	if (!t) return [...traits];
	return [...traits.filter((x) => x !== id && !t.conflicts.includes(x) && !STYLE_CATALOGUE.traits[x]?.conflicts.includes(id)), id].slice(-4);
}
/** Wishes about one thing that contain a word a whole style could have, too: "slow zooms", "soft transitions". */
const DETAILS = /\b(slow\w*|quick|fast|snap\w*|hard|punchy) (zooms?|pans?|push\w*|cuts?)|\b(big|bold|huge|clean|simple|plain|normal) (captions?|subtitles?)( line)?|\bkaraoke( captions?)?|\bwarm\w* (colou?rs?|light\w*|tones?)|\bsoft\w* (music|transitions?|colou?rs?|cuts?)|\b(lofi|synth\w*|quiet|calm|louder?) (music|bed|beats?)/g;
const FOR_WHOM = /\b(for|on|to) (my |our |the )?(\w+ )?(shorts|reels|tiktok|youtube|linkedin|twitter|instagram|udemy|website|beginners?|kids?|children|students?|developers?|engineers?|clients?|customers?|founders?|gamers?|everyone|people|viewers|audience|channel)\b/;
/**
 * Does this say what the video is or how all of it should feel ("a tutorial for beginners", "for Shorts, make it fun")? Then it
 * asks for a style. If it only names changes ("calmer, no memes"), the style there is gets changed.
 */
export function describesVideo(message: string): boolean {
	const raw = plain(mendedText(message)).replace(/lo-?fi/g, 'lofi');
	// "Switch to Synthwave" names the style it wants.
	if (/\b(switch|change|set|use|take|pick|go)\b/.test(raw) && Object.values(STYLE_CATALOGUE.presets).some((p) => raw.includes(plain(p!.name)))) return false;
	if (namedStyles(raw).size) return true;
	const rest = RELATIVE.reduce((t, x) => t.replace(new RegExp(x.test.source, 'g'), ' '), parts(raw).yes.replace(DETAILS, ' '));
	return Object.keys(kindsIn(rest)).length > 0 || [CALM, WILD, FUNNY, SERIOUS, FOR_WHOM].some((x) => x.test(rest));
}
/** What a follow-up changes about the style there is. Null: nothing in it is about the style, as far as rules can tell. */
export function readChange(message: string, now: StyleInputs, talk: Omit<StyleTalk, 'messages'> = {}): StyleChangeRead | null {
	const raw = plain(mendedText(message)).replace(/lo-?fi/g, 'lofi'), split = parts(raw), said: string[] = [];
	let { preset } = now, traits = [...now.traits], swapped = false;
	// Another style altogether: named, or a clear kind of video, and said as a wish for the whole.
	const r = readTalk({ ...talk, messages: [message] }), best = r.shortlist[0], second = r.shortlist[1], named = Object.values(STYLE_CATALOGUE.presets).find((p) => p!.id !== now.preset && raw.includes(plain(p!.name)));
	const whole = /\b(instead|style|look like|feel like|like an? |more like|turn (it|this) into|make (it|this) an? |switch to|change (it )?to|try)\b/.test(raw);
	if (named) { preset = named.id; swapped = true; } else if (whole && !r.ask && best.id !== now.preset && best.score >= (namedStyles(raw).has(best.id) ? 2 : 4.5) && best.score - (r.shortlist.find((s) => s.id === now.preset)?.score ?? second?.score ?? 0) > 1.2 && Object.keys(kindsIn(split.yes)).length + namedStyles(raw).size > 0) { preset = best.id; swapped = true; }
	if (swapped) said.push(STYLE_CATALOGUE.presets[preset]!.name);
	const add = (trait: string, say: string) => { if (traits.includes(trait)) return; const next = withTrait(traits, trait); if (next.includes(trait)) { traits = next; said.push(say); } };
	for (const x of RULES) if (x.test(raw, split.yes, split.no)) add(x.trait, x.say);
	const ruled = new Set(said);
	for (const x of RELATIVE) if (wished(x, raw, split) && !(ruled.size && [...ruled].some((s) => s.replace(/^no /, '') === x.say.replace(/^(fewer|more|less) /, '')))) add(x.trait, x.say);
	return said.length ? { inputs: settled({ ...now, preset, traits, ...(swapped ? { mix: undefined, knobs: [], sectionTraits: undefined } : {}) }), said, swapped } : null;
}

// ------------------------------------------------------------------ is this about the style at all?
/** A moment, a clip, a thing on the screen: that is an edit, not the style of the video. */
const PLACED = /\b(at|from|until|till|after|before|between|around) (the )?(\d|playhead|start|end|beginning|word|sentence|first|last|second|part)|\bfor (\d|two|three|a few|a couple)[^ ]* ?(s|sec|secs|seconds?)\b|\d+:\d\d(?! aspect)|["“”]|\b(this|that|selected|the|my|a|an|these|those|every|each) (\w+ )?(clip|title|label|shot|marker|track|button|line|word|logo|text|section|part|arrow|box|intro|outro|ending|opening|graphic|image|picture|sentence|email|face|name|zoom|cut|gap)\b|\b(right )?here\b|\b(zoom|punch) (in )?(on|to|into|at)\b|\bwhen (i|he|she|they|it) (say|says|said|mention|mentions|click|clicks)\b|\b(music|voice|audio|sound|volume|narration)\b.{0,20}\b(loud|quiet|low|high)(er)?\b/;
/** What an editor is told to do, at the start of a sentence or after "then". */
const COMMAND = /(?:^|[,.;:!?] ?|\b(?:then|and|please|pls|you|to|now) )(add|put|place|insert|delete|remove|split|cut|trim|move|highlight|circle|underline|blur|spotlight|mute|unmute|duck|lower|raise|label|mark|set|rename|replace|fade|crop|rotate|import|export|extend|shorten|lift|shift|nudge|show|hide|reveal|draw|generate|create|undo|redo|find|transcribe|open|save|render)\b/;
const OVERALL = /\b(style|vibe|vibes|look and feel|aesthetic|overall|whole (video|edit|thing)|entire (video|edit)|pacing|energy|mood|tone)\b|\b(an?|the|some) ([\w-]+ ){0,3}look\b/;
/** Is this message about the style of the whole video? In doubt it is an edit: a request to do something must never be taken for a wish about the style. */
export function isStyleTalk(message: string): boolean {
	const raw = plain(mendedText(message)).replace(/lo-?fi/g, 'lofi'), overall = OVERALL.test(raw);
	if (raw.split(' ').length > 90 || /^(is|are|does|do|did|has|have|was|were)\b.*\?$/.test(raw) || /\b(why|what|how many|how long|which|where|who)\b[^.!]*\?/.test(raw)) return false;
	if (PLACED.test(raw) || (COMMAND.test(raw) && !overall)) return false;
	if (namedStyles(raw).size) return true;
	const split = parts(raw), level = /^sound-music-(up|subtle)$/;
	// "The music is too loud" is a volume, not a style.
	const wish = RELATIVE.some((x) => !level.test(x.trait) && wished(x, raw, split)) || RULES.some((x) => x.test(raw, split.yes, split.no));
	const kind = Object.keys(kindsIn(split.yes)).length > 0 || [CALM, WILD, FUNNY, SERIOUS].some((x) => x.test(split.yes)), generic = /\b(make|edit|keep|do) (it|this|the (video|edit)|this (video|edit))\b|\b(make|give) (it|this) (pop|more|look|feel)|\b(polish|stylize|stylise|restyle)\b|\byou (decide|pick|choose)\b/.test(raw);
	return wish || kind || (overall && generic) || (generic && raw.split(' ').length <= 14 && !/\b(louder|quieter|shorter|longer|bigger|smaller|darker|brighter|louder|vertical|square|wider|seconds?|minutes?)\b/.test(raw));
}

/** The answer to a question the director asked: "the second one", "2", or the name of an option. */
export function answerTo(q: StyleQuestion, answer: string): StyleQuestion['options'][number] | null {
	const raw = plain(answer), nth = /^(?:the |number |option )?(1|2|3|4|first|second|third|fourth|last)\b/.exec(raw)?.[1];
	if (nth) return q.options[nth === 'last' ? q.options.length - 1 : { first: 0, second: 1, third: 2, fourth: 3 }[nth] ?? Number(nth) - 1] ?? null;
	const words = new Set(wordsOf(raw).filter((w) => !COMMON.has(w)).map(stem)), hits = q.options.map((o) => ({ o, n: wordsOf(o.label).filter((w) => !COMMON.has(w) && words.has(stem(w))).length })).sort((a, b) => b.n - a.n);
	return hits[0]?.n && hits[0].n > (hits[1]?.n ?? 0) ? hits[0].o : null;
}
