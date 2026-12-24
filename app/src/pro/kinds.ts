/**
 * What a clip is, and its colour. In this editor colour means content and nothing else: footage, camera moves, words, pictures,
 * marks and moments on the picture side; voice, music and sounds on the sound side. The colours are the launch film's clip
 * colours, so a film scene has the same colour on the timeline as in the video. A label somebody chose always wins.
 */
import type { Clip, Item, Project } from '@cls/engine/src/seq/schema';

export type ClipKind = 'footage' | 'camera' | 'words' | 'pictures' | 'marks' | 'moments' | 'nested' | 'voice' | 'music' | 'sounds';
export const KINDS: Record<ClipKind, { name: string; color: string }> = {
	footage: { name: 'Footage', color: '#9a8dff' }, camera: { name: 'Camera and looks', color: '#b9bab4' }, words: { name: 'Words', color: '#ff8ab5' }, pictures: { name: 'Pictures', color: '#d3c0f7' },
	marks: { name: 'Marks', color: '#ffb224' }, moments: { name: 'Moments', color: '#ff6a4a' }, nested: { name: 'Sequence', color: '#6e8bff' },
	voice: { name: 'Voice', color: '#3bd9a8' }, music: { name: 'Music', color: '#56b4ff' }, sounds: { name: 'Sounds', color: '#c9f24f' },
};

/** The labels a project can store (the names are part of the file format), the film's seven first. */
export const LABELS: Record<string, string> = {
	iris: '#9a8dff', rose: '#ff8ab5', mango: '#ffb224', tan: '#ff6a4a', caribbean: '#3bd9a8', cerulean: '#56b4ff', yellow: '#c9f24f',
	lavender: '#d3c0f7', violet: '#b58cf2', purple: '#c07be8', magenta: '#f26fc4', blue: '#6e8bff', teal: '#3cc4c4', forest: '#7bc47f', green: '#9adb62', brown: '#c79a6b',
};
export const LABEL_NAMES: Record<string, string> = { iris: 'Iris', rose: 'Rose', mango: 'Mango', tan: 'Ember', caribbean: 'Mint', cerulean: 'Sky', yellow: 'Lime', lavender: 'Lavender', violet: 'Violet', purple: 'Purple', magenta: 'Magenta', blue: 'Blue', teal: 'Teal', forest: 'Forest', green: 'Green', brown: 'Brown' };

const WORDS = new Set(['Title', 'KineticWord', 'Header', 'UILabel', 'StepBadge', 'LowerThird', 'Captions', 'SlideTitle', 'TiltedLabel', 'TypewriterTitle', 'Stamp', 'KeyCaps', 'StrikeReplace', 'CounterRoll', 'ToastCard', 'ChapterCard', 'CodeBlock', 'Terminal', 'FilmStatement', 'FilmTranscript', 'FilmChapter', 'FilmEndCard', 'FilmSwitches', 'FilmAsk', 'FilmShell', 'FilmStat']);
const MARKS = new Set(['Highlight', 'Spotlight', 'BlurRegion', 'Arrow', 'ClickRipple', 'CursorGlide', 'BracketCallout', 'Lookalike', 'FilmProgress']);
const MOMENTS = new Set(['Flash', 'FadeBlack', 'Wipe', 'Reveal', 'Glitch', 'Vignette', 'Letterbox', 'MemeCut']);

export function clipKind(c: Clip, item: Item | undefined, track: 'video' | 'audio'): ClipKind {
	if (track === 'audio') {
		const tag = c.meta?.audioType, path = item?.path ?? '';
		if (tag === 'music' || (!tag && /(^|[\\/_-])music/i.test(path))) return 'music';
		if (tag === 'sfx' || tag === 'ambience' || (!tag && /(^|[\\/])sfx[\\/]/i.test(path))) return 'sounds';
		return 'voice';
	}
	const component = c.component?.component;
	if (component) return WORDS.has(component) ? 'words' : MARKS.has(component) ? 'marks' : MOMENTS.has(component) ? 'moments' : 'pictures';
	if (c.graphic) return c.graphic.layers.some((l) => l.type === 'text') ? 'words' : 'marks';
	switch (item?.kind) {
		case 'adjustment': case 'transparent': return 'camera';
		case 'image': return 'pictures';
		case 'sequence': return 'nested';
		case 'color': case 'black': return 'moments';
		default: return 'footage';
	}
}

/** What our components make, in words. Clips made from them carry the component's name ("BlurRegion · …") in the file. */
const PLAIN: Record<string, string> = {
	KineticWord: 'Word', Header: 'Headline', PopImage: 'Picture', IdeaPicture: 'Drawing', EvidenceCard: 'Card', MemeSticker: 'Sticker', VideoClip: 'Video', MemeCut: 'Meme', UILabel: 'Label', ColorChip: 'Color', CodeBlock: 'Code', BarChart: 'Chart', NeuralNet: 'Network', BlurRegion: 'Blur', ClickRipple: 'Click', StepBadge: 'Step', LowerThird: 'Lower third', FadeBlack: 'Fade to black', Letterbox: 'Cinema bars',
	SlideTitle: 'Title', TiltedLabel: 'Slanted label', TypewriterTitle: 'Typed title', StrikeReplace: 'Crossed out', CounterRoll: 'Counter', CursorGlide: 'Pointer', ToastCard: 'Note', BracketCallout: 'Bracket', DiagramFlow: 'Diagram', DocHighlightCard: 'Document', ProgressBar: 'Progress', BeforeAfter: 'Before and after', ChapterCard: 'Chapter', Lookalike: 'Made-up text', Generated: '', Element: '',
};
/** What a clip is called on the screen. */
export function clipName(c: Clip, item?: Item): string {
	const name = c.name || item?.name || c.id, m = /^([A-Z][A-Za-z]+)(?: · (.*))?$/s.exec(name), plain = m && m[1] in PLAIN ? PLAIN[m[1]] : null;
	if (plain === null) return name.replace(' · ', ': ');
	return m![2] ? (plain ? `${plain}: ${m![2]}` : m![2]) : plain || 'Graphic';
}

export function clipColor(c: Clip, p: Project | null, track: 'video' | 'audio'): string {
	if (c.label) return LABELS[c.label] ?? KINDS.footage.color;
	const item = c.itemId ? p?.items.find((i) => i.id === c.itemId) : undefined;
	return item?.label ? LABELS[item.label] ?? KINDS.footage.color : KINDS[clipKind(c, item, track)].color;
}
/** The colour of something in the Project panel. */
export function itemColor(it: Item): string {
	if (it.label) return LABELS[it.label] ?? KINDS.footage.color;
	if (it.kind === 'audio') return KINDS[/(^|[\\/_-])music/i.test(it.path ?? '') ? 'music' : /(^|[\\/])sfx[\\/]/i.test(it.path ?? '') ? 'sounds' : 'voice'].color;
	return KINDS[it.kind === 'image' ? 'pictures' : it.kind === 'sequence' ? 'nested' : it.kind === 'adjustment' || it.kind === 'transparent' ? 'camera' : it.kind === 'color' || it.kind === 'black' ? 'moments' : 'footage'].color;
}

export const MARKER_COLORS: Record<string, string> = { green: '#3bd9a8', red: '#ff6a4a', purple: '#b58cf2', orange: '#ffb224', yellow: '#c9f24f', white: '#f6f6f2', blue: '#56b4ff', cyan: '#3cc4c4' };
export const MARKER_NAMES: Record<string, string> = { green: 'Mint', red: 'Ember', purple: 'Violet', orange: 'Mango', yellow: 'Lime', white: 'Paper', blue: 'Sky', cyan: 'Teal' };
