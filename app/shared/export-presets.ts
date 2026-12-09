export const PRESETS = [
	{ id: 'match-high', name: 'Match Source – High bitrate', scale: 1, crf: 16, preset: 'veryfast', note: 'Same size and frame rate as the sequence, best quality' },
	{ id: 'match-med', name: 'Match Source – Medium bitrate', scale: 1, crf: 21, preset: 'veryfast', note: 'Smaller file, still sharp' },
	{ id: 'yt1080', name: 'YouTube 1080p', height: 1080, crf: 18, preset: 'veryfast', note: 'Scaled to 1080 lines' },
	{ id: 'yt720', name: 'YouTube 720p', height: 720, crf: 20, preset: 'veryfast', note: 'Scaled to 720 lines' },
	{ id: 'draft', name: 'Draft (half size, fast)', scale: 0.5, crf: 26, preset: 'ultrafast', note: 'For checking the cut' },
] as const;

export function exportPreset(id: string, height: number) {
	const preset = PRESETS.find((entry) => entry.id === id);
	if (!preset) throw new Error('Unknown export preset: ' + id);
	return { scale: 'height' in preset ? Math.min(1, preset.height / height) : preset.scale, crf: preset.crf, preset: preset.preset };
}
