# Premiere reference for the Chumps Lab Studio remake

The studio's browser editor is being rebuilt to work like Adobe Premiere (desktop). This folder is our working spec: how Premiere behaves, which panels and tools it has, what each control does, and the default keys. Everything is written in our own words from Adobe's public help pages (plus a few third-party references for the tool keys). Follow the links for Adobe's originals.

**Target version: Adobe Premiere 27.0 (November 2026).** Adobe dropped the "Pro" from the name in 2026. Version 27 is where **Color Mode** arrived and the **Lumetri Color panel** was retired: Lumetri is now an effect edited in the **Properties** panel. Older tutorials describe a different app in places, so the notes flag what changed.

| File | What it covers |
| --- | --- |
| [01-interface.md](01-interface.md) | Application window, header (Edit / Color / Export), home screen, workspaces, docking, frames, maximising |
| [02-panels.md](02-panels.md) | Every panel: what it shows, its controls and its panel menu |
| [03-tools-and-editing.md](03-tools-and-editing.md) | Tools, sequences and tracks, source patching and targeting, insert/overwrite, three- and four-point edits, trimming, speed, nesting, markers, multicam, text-based editing |
| [04-effects-color-audio-graphics.md](04-effects-color-audio-graphics.md) | Effect stack, keyframes, transitions, masks, blend modes, color (Lumetri, scopes, Color Mode), audio (gain, volume, mixers, Essential Sound), graphics, captions |
| [05-project-and-export.md](05-project-and-export.md) | Projects, import, bins, labels, metadata, proxies, rendering previews, Export mode, Quick Export |
| [06-menus-and-shortcuts.md](06-menus-and-shortcuts.md) | The menu bar, item by item, and every default keyboard shortcut (Windows and macOS) |
| [07-gap-analysis-and-plan.md](07-gap-analysis-and-plan.md) | What our editor already has, what is missing, the architecture changes needed and the phased build plan |

## Sources

Adobe Premiere desktop help (all retrieved 7 Dec 2026):

- User guide index: https://helpx.adobe.com/premiere/desktop.html
- What's new (27.0, 26.5, 26.0): https://helpx.adobe.com/premiere/desktop/whats-new/whats-new.html
- Release notes: https://helpx.adobe.com/premiere/desktop/whats-new/release-notes.html
- Workspaces and home screen: https://helpx.adobe.com/premiere/desktop/get-started/tour-the-workspace/what-are-workspaces.html
- Tools panel: https://helpx.adobe.com/premiere/desktop/get-started/tour-the-workspace/tools-panel-and-options-panel.html
- Navigate panels: https://helpx.adobe.com/premiere/desktop/get-started/tour-the-workspace/navigate-the-panels.html
- Default keyboard shortcuts: https://helpx.adobe.com/premiere/desktop/get-started/keyboard-shortcuts/default-keyboard-shortcuts.html
- Source and Program Monitor overview: https://helpx.adobe.com/premiere/desktop/get-started/source-and-program-monitor-adjustments/about-source-monitor-and-program-monitor.html
- Monitor time controls: https://helpx.adobe.com/premiere/desktop/get-started/source-and-program-monitor-adjustments/time-controls-in-the-source-and-program-monitors.html
- Monitor button editor: https://helpx.adobe.com/premiere/desktop/get-started/source-and-program-monitor-adjustments/display-controls-in-the-source-and-program-monitors.html
- Monitors (older full page with resolution, zoom, comparison view): https://helpx.adobe.com/ie/premiere-pro/using/source-monitor-program-monitor.html
- Project panel views: https://helpx.adobe.com/premiere/desktop/get-started/customize-the-project-panel/customization-options-for-the-project-panel.html
- Project panel List View: https://helpx.adobe.com/au/premiere/desktop/get-started/customize-the-project-panel/customize-list-view-in-project-panel.html
- Bins and labels: https://helpx.adobe.com/africa/premiere-pro/using/organizing-assets-project-panel.html
- Timeline panel personalisation: https://helpx.adobe.com/ee/premiere-pro/how-to/working-with-timeline-panel.html
- Timeline preferences: https://helpx.adobe.com/premiere/desktop/get-started/preferences-and-settings/timeline-preferences.html
- Adding clips, targeting, three- and four-point edits: https://helpx.adobe.com/sg/premiere-pro/using/adding-clips-sequences.html
- Source patching and track targeting: https://helpx.adobe.com/in/premiere-pro/using/source-patching-track-targeting.html
- Trim mode: https://helpx.adobe.com/premiere/desktop/edit-projects/trim-clips/about-trim-mode.html and https://helpx.adobe.com/au/premiere-pro/using/trim-mode-editing.html
- Trim preferences: https://helpx.adobe.com/premiere/desktop/get-started/preferences-and-settings/trim-preferences.html
- Nested sequences: https://helpx.adobe.com/premiere/desktop/edit-projects/edit-nested-sequences/nest-a-sequence-in-another-sequence.html
- Effect Controls panel: https://helpx.adobe.com/premiere/desktop/add-video-effects/apply-video-effects/about-effect-controls-panel.html
- Keyframes and graphs: https://helpx.adobe.com/premiere/desktop/add-video-effects/control-effects-and-transitions-using-keyframes/keyframes-and-graphs-in-panels.html
- Keyframe interpolation: https://helpx.adobe.com/ie/premiere-pro/using/controlling-effect-changes-using-keyframe.html
- Add keyframes: https://helpx.adobe.com/ca/premiere/desktop/add-video-effects/control-effects-and-transitions-using-keyframes/add-keyframes.html
- Properties panel: https://helpx.adobe.com/premiere/desktop/edit-projects/intro-to-editing/edit-video-using-the-properties-panel.html
- Find and group effects: https://helpx.adobe.com/ca/premiere/desktop/add-video-effects/apply-video-effects/find-and-group-effects.html
- Video transitions list: https://helpx.adobe.com/premiere/desktop/add-video-effects/effects-and-transitions-library/list-of-video-transitions.html
- Effects reorganisation (26.0): https://helpx.adobe.com/premiere/desktop/add-video-effects/effects-and-transitions-library/effects-and-transitions-reorganization.html
- Lumetri Color effect: https://helpx.adobe.com/premiere/desktop/correct-color/add-color-effects/available-color-correction-effects.html
- Changes to Lumetri Color (27.0): https://helpx.adobe.com/premiere/desktop/correct-color/color-mode-fundamentals/lumetri-color.html
- Lumetri Scopes: https://helpx.adobe.com/premiere/desktop/correct-color/add-color-effects/available-lumetri-scopes.html and https://helpx.adobe.com/premiere/desktop/correct-color/add-color-effects/display-lumetri-scopes.html
- Color Mode: https://helpx.adobe.com/premiere/desktop/correct-color/color-mode-fundamentals/work-in-color-mode.html, https://helpx.adobe.com/premiere/desktop/correct-color/color-mode-fundamentals/color-mode-workflow.html, https://helpx.adobe.com/premiere/desktop/correct-color/color-mode-fundamentals/color-tools-panel-overview.html
- Essential Sound: https://helpx.adobe.com/premiere/desktop/add-audio-effects/adjust-volume-and-levels/audio-editing-with-essential-sound-panel.html
- Repair dialogue: https://helpx.adobe.com/premiere/desktop/add-audio-effects/adjust-volume-and-levels/repair-dialogue.html
- Dialogue clarity: https://helpx.adobe.com/premiere/desktop/add-audio-effects/adjust-volume-and-levels/improve-dialogue-clarity.html
- Auto ducking: https://helpx.adobe.com/premiere/desktop/add-audio-effects/adjust-volume-and-levels/automatically-duck-audio.html
- Captions overview: https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/about-captions.html
- Create captions: https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/create-captions.html
- Speech to Text: https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/auto-transcribe-video-using-speech-to-text.html
- Text-Based Editing: https://helpx.adobe.com/in/premiere-pro/using/text-based-editing.html
- Export video: https://helpx.adobe.com/premiere/desktop/render-and-export/export-files/export-video.html and https://helpx.adobe.com/ie/premiere-pro/using/export-video.html
- Export settings reference: https://helpx.adobe.com/uk/premiere-pro/using/export-settings-reference-premiere-pro.html
- Quick Export: https://helpx.adobe.com/premiere-pro/using/quick-export.html

Third-party references (used for the tool, playback and multicam keys, which Adobe lists on separate pages):

- https://www.editorskeys.com/blogs/news/premiere-pro-keyboard-shortcuts-pdf-cheat-sheet
- https://shortcuts.kstanchev.com/apps/premiere-pro/
- https://hotkeylab.com/shortcuts/premiere
- Timeline header controls: https://www.peachpit.com/articles/printerfriendly/2102372
- Timeline display settings ("wrench"): https://www.wipster.io/blog/premiere-pro-masterclass-series-master-the-wrench-settings
- Clip and Sequence menus: https://schoolofmotion.com/blog/exploring-the-menus-of-adobe-premiere-pro-clip and https://schoolofmotion.com/blog/exploring-the-menus-of-adobe-premiere-pro-sequence
- Clip menu item list: https://www.oreilly.com/library/view/adobe-premiere-pro/9781681986883/compend_3.xhtml
- Lumetri walkthrough: https://premierebro.com/premiere-in-post/the-complete-lumetri-color-workflow-in-premiere-pro
