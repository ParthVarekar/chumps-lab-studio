import { Generated, GeneratedProps } from '../element/Element';
import { Arrow, ArrowProps, BlurRegion, BlurRegionProps, Captions, CaptionsProps, ClickRipple, ClickRippleProps, FadeBlack, FadeBlackProps, Flash, FlashProps, Glitch, GlitchProps, Highlight, HighlightProps, Letterbox, LetterboxProps, LowerThird, LowerThirdProps, Spotlight, SpotlightProps, StepBadge, StepBadgeProps, Vignette, VignetteProps, Wipe, WipeProps, Reveal, RevealProps } from './Effects';
import { ColorChip, ColorChipProps, EvidenceCard, EvidenceCardProps, MemeCut, MemeCutProps, MemeSticker, MemeStickerProps, PopImage, PopImageProps, VideoClip, VideoClipProps } from './Media';
import { IdeaPicture, IdeaPictureProps } from './Idea';
import { BarChart, BarChartProps, Gauge, GaugeProps } from './tech/Charts';
import { CodeBlock, CodeBlockProps, Terminal, TerminalProps, terminalBeats } from './tech/Code';
import { NeuralNet, NeuralNetProps } from './tech/NeuralNet';
import { KeyCaps, KeyCapsProps } from './KeyCaps';
import { SlideTitle, SlideTitleProps, Stamp, StampProps, stampBeats, StrikeReplace, StrikeReplaceProps, strikeReplaceBeats, TiltedLabel, TiltedLabelProps, TypewriterTitle, TypewriterTitleProps, typewriterTitleBeats } from './CreatorTitles';
import { BeforeAfter, BeforeAfterProps, BracketCallout, BracketCalloutProps, ChapterCard, ChapterCardProps, CounterRoll, CounterRollProps, counterRollBeats, CursorGlide, CursorGlideProps, cursorGlideBeats, DiagramFlow, DiagramFlowProps, diagramFlowBeats, DocHighlightCard, DocHighlightCardProps, docHighlightCardBeats, ProgressBar, ProgressBarProps, progressBarBeats, ToastCard, ToastCardProps } from './CreatorGraphics';
import { LookalikeMask, LookalikeProps } from './LookalikeMask';
import { TextBlock, TextProps } from './TextBlock';
import type { ComponentDef } from './types';
import { UILabel, UILabelProps } from './UILabel';
import { FILM_SCENES } from '../film';

export const COMPONENT_LIBRARY = 'cls-motion@0.3.0';

/**
 * Every component the planner may reference. The planner sees name + description + props schema
 * (exported to JSON Schema); it can't invent components — new ones go through a component request.
 */
export const REGISTRY: Record<string, ComponentDef> = {
	Title: { description: 'Big section title (display font), e.g. slides in with motion blur', props: TextProps, Component: TextBlock },
	KineticWord: { description: 'A single spoken word as big centred type', props: TextProps, Component: TextBlock },
	Header: { description: 'Small persistent step header in the accent colour, e.g. top-left', props: TextProps, Component: TextBlock },
	PopImage: { description: 'Logo / icon / photo / cut-out that illustrates the spoken word', props: PopImageProps, Component: PopImage },
	IdeaPicture: { description: 'Line drawing of an idea (wifi, bug, deadline…) that draws itself on a plain tile as its word is said', props: IdeaPictureProps, Component: IdeaPicture, space: 'screen' },
	EvidenceCard: { description: 'Screenshot of a real source on a card, with a highlight sweep on the quoted line', props: EvidenceCardProps, Component: EvidenceCard },
	MemeSticker: { description: 'Animated reaction sticker (💀 😭 🤯 …) that pops in on a meme beat; licensed library only', props: MemeStickerProps, Component: MemeSticker },
	VideoClip: { description: 'A video clip playing on top of the picture (picture-in-picture, b-roll)', props: VideoClipProps, Component: VideoClip },
	MemeCut: { description: 'Full-frame meme card, usually a hard cut on a punchline', props: MemeCutProps, Component: MemeCut },
	UILabel: { description: 'Label placed on the UI element being explained, with an outline around it', props: UILabelProps, Component: UILabel, space: 'stage' },
	ColorChip: { description: 'Colour swatch when a colour is named', props: ColorChipProps, Component: ColorChip },
	// Technical visuals (Phase 4)
	CodeBlock: { description: 'Syntax-highlighted code on a dark panel; lines appear, key lines get highlighted', props: CodeBlockProps, Component: CodeBlock },
	Terminal: { description: 'A terminal where the command types out and the output appears', props: TerminalProps, Component: Terminal, beats: terminalBeats },
	BarChart: { description: 'Animated bar chart comparison (benchmarks, prices, counts) with a highlighted bar', props: BarChartProps, Component: BarChart },
	Gauge: { description: 'Speedometer-style gauge whose needle swings to a value (performance, usage, temperature)', props: GaugeProps, Component: Gauge },
	NeuralNet: { description: 'Neural network diagram that builds layer by layer, then activation pulses flow through it', props: NeuralNetProps, Component: NeuralNet },
	// Effects, transitions, captions, elements (Phase 5)
	Highlight: { description: 'Outline (box, ellipse or underline) that draws itself around a region', props: HighlightProps, Component: Highlight, space: 'stage' },
	Spotlight: { description: 'Dims everything except a region', props: SpotlightProps, Component: Spotlight, space: 'stage' },
	BlurRegion: { description: 'Blurs, frosts or blacks out a region (hide text or faces)', props: BlurRegionProps, Component: BlurRegion, space: 'stage' },
	Arrow: { description: 'Animated arrow pointing at something; rotate the layer to aim it', props: ArrowProps, Component: Arrow, space: 'stage' },
	ClickRipple: { description: 'Click ripple with a cursor, marks where to click', props: ClickRippleProps, Component: ClickRipple, space: 'stage' },
	StepBadge: { description: 'Numbered badge for steps', props: StepBadgeProps, Component: StepBadge, space: 'screen' },
	LowerThird: { description: 'Name / title bar that slides in at the lower left', props: LowerThirdProps, Component: LowerThird, space: 'screen' },
	Flash: { description: 'Quick full-frame flash (cut accent)', props: FlashProps, Component: Flash, space: 'screen' },
	FadeBlack: { description: 'Fade to / from black, or dip through it', props: FadeBlackProps, Component: FadeBlack, space: 'screen' },
	Wipe: { description: 'Colour bar wipes across the frame (transition)', props: WipeProps, Component: Wipe, space: 'screen' },
	Reveal: { description: 'Transition: iris, clock sweep, slats or whip-blur covers the frame and uncovers it', props: RevealProps, Component: Reveal, space: 'screen' },
	Glitch: { description: 'Digital glitch bars (transition / emphasis)', props: GlitchProps, Component: Glitch, space: 'screen' },
	Vignette: { description: 'Darkened edges', props: VignetteProps, Component: Vignette, space: 'screen' },
	Letterbox: { description: 'Cinematic black bars', props: LetterboxProps, Component: Letterbox, space: 'screen' },
	Captions: { description: 'Subtitles from the transcript: pop-word, line or karaoke style', props: CaptionsProps, Component: Captions, space: 'screen' },
	Generated: { description: 'An animated element defined by a spec (speedometer, wifi pulse, plant…), with its own settings', props: GeneratedProps, Component: Generated, space: 'screen' },
	SlideTitle: { description: 'Bold display section title that slides in with directional motion blur and crisp dark stroke', props: SlideTitleProps, Component: SlideTitle, space: 'screen' },
	TiltedLabel: { description: 'Energetic rotated keyword label with thick outline ("Variables", "Operators")', props: TiltedLabelProps, Component: TiltedLabel, space: 'stage' },
	TypewriterTitle: { description: 'Typed-on title with blinking cursor (exact duration scales from text length / charsPerSecond)', props: TypewriterTitleProps, Component: TypewriterTitle, space: 'screen', beats: typewriterTitleBeats },
	KeyCaps: { description: 'A keyboard shortcut as the keys one presses (Ctrl + K), with an optional note what it does', props: KeyCapsProps, Component: KeyCaps, space: 'screen' },
	Stamp: { description: 'Verdict stamp ("FAILED" / "WORKS") that slams onto screen at an angle with double border', props: StampProps, Component: Stamp, space: 'screen', beats: stampBeats },
	StrikeReplace: { description: 'Strikes through oldText and pops newText cleanly below', props: StrikeReplaceProps, Component: StrikeReplace, space: 'screen', beats: strikeReplaceBeats },
	CounterRoll: { description: 'Animated numerical stat counter rolling cleanly from start to end with prefix/suffix/label', props: CounterRollProps, Component: CounterRoll, space: 'screen', beats: counterRollBeats },
	CursorGlide: { description: 'Eased cursor gliding between coordinates on the picture, clicking with expanding ripple rings', props: CursorGlideProps, Component: CursorGlide, space: 'stage', beats: cursorGlideBeats },
	ToastCard: { description: 'Slide-in notification toast card with status badge, title and subtitle', props: ToastCardProps, Component: ToastCard, space: 'screen' },
	BracketCallout: { description: 'Progressive bracket drawing along one edge with bold uppercase label', props: BracketCalloutProps, Component: BracketCallout, space: 'stage' },
	DiagramFlow: { description: 'Two-node architecture diagram with animated labelled arrow connecting boxes', props: DiagramFlowProps, Component: DiagramFlow, space: 'screen', beats: diagramFlowBeats },
	DocHighlightCard: { description: 'Evidence quote or document card with corner badge and animated highlighter sweep', props: DocHighlightCardProps, Component: DocHighlightCard, space: 'screen', beats: docHighlightCardBeats },
	ProgressBar: { description: 'Smooth animated percentage progress meter', props: ProgressBarProps, Component: ProgressBar, space: 'screen', beats: progressBarBeats },
	BeforeAfter: { description: 'Animated vertical comparison divider sweeping across before/after tags', props: BeforeAfterProps, Component: BeforeAfter, space: 'screen' },
	ChapterCard: { description: 'Numbered section or chapter opener card', props: ChapterCardProps, Component: ChapterCard, space: 'screen' },
	Lookalike: { description: 'Opaque redaction mask: same-shape fake token replacement, pixelate mosaic, or solid cover', props: LookalikeProps, Component: LookalikeMask, space: 'stage' },
	// Film scenes (full-frame, made by the film director)
	...FILM_SCENES,
};

/** Compute named internal animation beat timestamps (seconds from clip start) for any component object. */
export function componentBeats(
	comp: { component?: unknown; props?: unknown; enter?: { durationFrames?: number } } | undefined,
	fps: number,
): Record<string, number> {
	if (!comp || typeof comp.component !== 'string') return {};
	const def = REGISTRY[comp.component];
	if (!def?.beats) return {};
	const props = comp.props && typeof comp.props === 'object' ? (comp.props as Record<string, unknown>) : {};
	return def.beats(props, fps, Number(comp.enter?.durationFrames ?? 0));
}
