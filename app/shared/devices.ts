import { deviceIds, deviceRecipes, type DeviceId } from '@cls/engine/src/look/style-schema';
import type { IntentName } from './intents';

interface DeviceRenderer {
	description: string;
	status: 'ready' | 'planned';
	intents?: readonly IntentName[];
	components?: readonly string[];
	combos?: readonly string[];
}

const ready = (description: string, renderer: Omit<DeviceRenderer, 'description' | 'status'>): DeviceRenderer => ({
	description, status: 'ready', ...renderer,
});
const planned = (description: string): DeviceRenderer => ({ description, status: 'planned' });

const renderers: Record<DeviceId, DeviceRenderer> = {
	word_illustration: ready('Pop in a real logo, an image or a drawing for a spoken word.', { components: ['PopImage', 'IdeaPicture'] }),
	kinetic_caption: ready('Emphasize one spoken word in large type.', { components: ['KineticWord'] }),
	captions: ready('Display styled captions from the timed narration.', { intents: ['captions'], components: ['Captions'] }),
	statement: ready('Say one strong line in very large type, on a colour or over the picture.', { components: ['FilmStatement'] }),
	number: ready('Roll a spoken number into place, very large.', { components: ['FilmStat'] }),
	list: ready('Switch things on or off as they are named one after the other.', { components: ['FilmSwitches'] }),
	chapter: ready('Dive into the next chapter with its number and title.', { components: ['FilmChapter'] }),
	framed_screen: ready('Show the recording in a window on a colour.', { components: ['FilmWindow'] }),
	go_to: ready('Send the camera to the thing that is being talked about, inside a framed screen.', { components: ['FilmWindow'] }),
	outline: ready('Draw an outline with a name around a place in the framed screen.', { components: ['FilmWindow'] }),
	cut: ready('Join two pictures with a strong cut and its sound.', {}),
	title: ready('Introduce the next topic with a prominent title.', { intents: ['title'], components: ['Title', 'SlideTitle'], combos: ['section-slide-sfx', 'title-slam'] }),
	section_header: ready('Keep the name of the current step visible.', { components: ['Header'] }),
	zoom_hold: ready('Frame a visible target and hold while it is explained.', { intents: ['zoom_on'], combos: ['zoom-whoosh', 'zoom-spot-sfx', 'zoom-hl-sfx', 'zoom-3d-tilt', 'type-then-push'] }),
	ui_label: ready('Name the visible part of the interface being explained.', { intents: ['label'], components: ['UILabel'] }),
	color_chip: ready('Show a swatch for a named color.', { components: ['ColorChip'] }),
	meme: ready('Use a licensed reaction image or sticker to punctuate a joke.', { components: ['MemeSticker', 'MemeCut'], combos: ['meme-punchline'] }),
	mood: ready('Emphasize emotion with a full-frame treatment.', { combos: ['title-slam', 'stamp-verdict'] }),
	terminal: ready('Type a real command and reveal the output.', { components: ['Terminal'], combos: ['terminal-type-run'] }),
	code: ready('Reveal a source snippet, optionally highlighting lines.', { components: ['CodeBlock'] }),
	code_block: ready('Reveal a source snippet, optionally highlighting lines.', { components: ['CodeBlock'] }),
	neural_net: ready('Build a neural network diagram with activation pulses.', { components: ['NeuralNet'] }),
	stat_chart: ready('Compare quantities reported by the source.', { components: ['BarChart'] }),
	gauge: ready('Show a reported number on a gauge.', { components: ['Gauge'] }),
	arrow: ready('Point to a visible target.', { components: ['Arrow'] }),
	before_after: ready('Reveal a comparison with a divider and labels.', { components: ['BeforeAfter'], combos: ['before-after-wipe'] }),
	blur_region: ready('Obscure a selected region.', { intents: ['blur'], components: ['BlurRegion'] }),
	bracket_callout: ready('Attach a bracket and a short annotation to a region.', { components: ['BracketCallout'], combos: ['bracket-annotate'] }),
	broll_pip: ready('Place supplemental footage in a picture-in-picture overlay.', { components: ['VideoClip'] }),
	chapter_card: ready('Open a named chapter with a full-frame card.', { components: ['ChapterCard'], combos: ['chapter-riser'] }),
	counter_roll: ready('Roll digits up to a measured value.', { components: ['CounterRoll'], combos: ['counter-roll-chime'] }),
	cursor_glide: ready('Guide a cursor to a visible action and cue a click.', { components: ['CursorGlide'], combos: ['cursor-click-toast'] }),
	diagram_flow: ready('Show how two labeled concepts connect.', { components: ['DiagramFlow'], combos: ['diagram-build'] }),
	evidence_card: ready('Point to a highlighted quote or a document from the source.', { components: ['EvidenceCard', 'DocHighlightCard'], combos: ['evidence-callout'] }),
	generated_element: ready('Draw an element suited to an explanation.', { intents: ['element'], components: ['Generated'] }),
	highlight: ready('Draw a box, circle, or underline on a visible target.', { intents: ['highlight'], components: ['Highlight'], combos: ['zoom-hl-sfx'] }),
	lower_third: ready('Introduce a name and subtitle on a lower-third card.', { intents: ['lower_third'], components: ['LowerThird'] }),
	progress_bar: ready('Show progress toward a known milestone.', { components: ['ProgressBar'], combos: ['progress-milestone'] }),
	spotlight: ready('Dim the screen around a visible target.', { intents: ['spotlight'], components: ['Spotlight'], combos: ['zoom-spot-sfx'] }),
	stamp: ready('Emphasize a verdict with a stamp.', { components: ['Stamp'], combos: ['title-slam', 'stamp-verdict'] }),
	step_badge: ready('Number the current step.', { components: ['StepBadge'] }),
	strike_replace: ready('Strike out one phrase and reveal its replacement.', { components: ['StrikeReplace'], combos: ['strike-replace-sfx'] }),
	tilted_label: ready('Label a region in tilted type.', { components: ['TiltedLabel'], combos: ['tilted-label-pop'] }),
	toast_card: ready('Show a compact status notification.', { components: ['ToastCard'], combos: ['cursor-click-toast'] }),
	typewriter_title: ready('Type a title on screen at a controlled speed.', { components: ['TypewriterTitle'], combos: ['type-then-push'] }),
	jump_cut: planned('Cut a talking-head shot between phrases.'),
	silence_trim: ready('Take out long pauses while the screen stands still.', { intents: ['remove_silences'] }),
	face_punch_in: planned('Reframe a talking-head shot around the speaker’s face.'),
	broll_cutaway: planned('Find and insert relevant B-roll over a talking-head shot.'),
};

export const DEVICES = Object.fromEntries(deviceIds.map((id) => [id, { id, ...renderers[id], recipe: deviceRecipes[id] }])) as {
	[K in DeviceId]: DeviceRenderer & { id: K; recipe: (typeof deviceRecipes)[K] };
};
