export const PRESETS = [
	{ id: 'match-high', name: 'Best', scale: 1, crf: 16, preset: 'veryfast', note: 'As large and sharp as the sequence' },
	{ id: 'match-med', name: 'Smaller file', scale: 1, crf: 21, preset: 'veryfast', note: 'About half the size, still sharp' },
	{ id: 'yt1080', name: '1080p', height: 1080, crf: 18, preset: 'veryfast', note: 'No larger than 1080 lines' },
	{ id: 'yt720', name: '720p', height: 720, crf: 20, preset: 'veryfast', note: 'No larger than 720 lines' },
	{ id: 'draft', name: 'Draft', scale: 0.5, crf: 26, preset: 'ultrafast', note: 'Half size and quick, for checking the cut' },
] as const;

/** What can come out of an edit. (A single picture has a button of its own under the video.) */
export const KINDS = [
	{ id: 'mp4', name: 'Video (MP4)', note: 'For YouTube and everywhere else' },
	{ id: 'hevc', name: 'Video, smaller file (HEVC)', note: 'As sharp to the eye in two thirds of the size, for camera footage in half. YouTube, phones and new PCs play it; some older programs do not' },
	{ id: 'gif', name: 'Moving picture (GIF)', note: 'For places where no video can be put' },
	{ id: 'mp3', name: 'Only the sound (MP3)', note: 'What is heard, as a file for a podcast. It plays everywhere' },
	{ id: 'wav', name: 'Only the sound (WAV)', note: 'What is heard, without any loss, for working on in another program' },
] as const;
export const GIFS = [
	{ id: 'small', name: 'Small', width: 480, fps: 12 }, { id: 'medium', name: 'Medium', width: 720, fps: 15 }, { id: 'large', name: 'Large', width: 1080, fps: 20 },
] as const;

export function exportPreset(id: string, height: number) {
	const preset = PRESETS.find((entry) => entry.id === id);
	if (!preset) throw new Error('Unknown export preset: ' + id);
	return { scale: 'height' in preset ? Math.min(1, preset.height / height) : preset.scale, crf: preset.crf, preset: preset.preset };
}
