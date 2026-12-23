export const PRESETS = [
	{ id: 'match-high', name: 'Best', scale: 1, crf: 16, preset: 'veryfast', note: 'As large and sharp as the sequence' },
	{ id: 'match-med', name: 'Smaller file', scale: 1, crf: 21, preset: 'veryfast', note: 'About half the size, still sharp' },
	{ id: 'yt1080', name: '1080p', height: 1080, crf: 18, preset: 'veryfast', note: 'No larger than 1080 lines' },
	{ id: 'yt720', name: '720p', height: 720, crf: 20, preset: 'veryfast', note: 'No larger than 720 lines' },
	{ id: 'draft', name: 'Draft', scale: 0.5, crf: 26, preset: 'ultrafast', note: 'Half size and quick, for checking the cut' },
] as const;

export function exportPreset(id: string, height: number) {
	const preset = PRESETS.find((entry) => entry.id === id);
	if (!preset) throw new Error('Unknown export preset: ' + id);
	return { scale: 'height' in preset ? Math.min(1, preset.height / height) : preset.scale, crf: preset.crf, preset: preset.preset };
}
