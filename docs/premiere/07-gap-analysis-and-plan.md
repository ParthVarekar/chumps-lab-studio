# 7. Gap analysis and the remake plan

The goal: the browser editor looks and works like Premiere 27, panel for panel and key for key, while keeping what makes ours different. The AI edits through the same commands the user does, and the element designer and the assistant become panels in Premiere's frame.

## Where we are today

| Area | Premiere | Ours (Dec 2026) | Gap |
| --- | --- | --- | --- |
| **Data model** | Project of bins and items. Several sequences per project. Each sequence has tracks V1…Vn / A1…An holding clips with a source In, speed, links, an effect stack and transitions | One EDD per project: contiguous **beats**, each with one base video/image/color plus camera moves, overlay layers and moods. Audio is one voice clip, music (unused by the renderer) and sfx points | **Fundamental.** Tracks, source ranges per clip, multiple sequences, nesting, linked A/V, audio clips with length, and transitions at cuts are all missing |
| **Shell** | Docking panels, tab groups, floating, workspaces, menu bar, header with Edit/Color, focus model | A fixed three-column layout (Library · Preview · Inspector/Assistant/Review) above a Timeline, plus a top bar | No docking, workspaces, menus or panel focus |
| **Project panel** | Bins, List/Icon/Freeform, columns, labels, hover scrub, New Item, Automate to Sequence | Media tab: a flat list with upload, thumbnails, delete | Most of it |
| **Source Monitor** | Load a clip, mark In/Out, drag video/audio only, Insert/Overwrite | None | All of it |
| **Program Monitor** | Transport bar, button editor, zoom, resolution, safe margins, guides, direct manipulation, comparison, trim views | Remotion Player preview with draggable overlay boxes and a transport | Buttons, zoom/fit, resolution, safe margins, guides, trim views, comparison |
| **Timeline** | Track headers (patching, targeting, sync lock, lock, eye/mute/solo, heights), thumbnails, waveforms, keyframe rubber bands, transitions, linked clips, render bar | react-timeline-editor rows built from the EDD by kind; razor, groups, disable, ripple, lane mute, markers, In/Out | Track model, headers, edge trims (ripple/roll), slip/slide, transitions, linked clips, rubber bands |
| **Tools** | 12+ tools with modifiers and cursors | V, C, A keys; no Tools panel | B, N, R, Y, U, P, H, Z, T, shapes; the Tools panel |
| **Editing commands** | Insert/Overwrite/Replace, 3- and 4-point, Lift/Extract, Q/W, E, Add Edit, Paste Insert/Attributes, Nest, Subclip, Match Frame | Lift/Extract, Q/W, Add Edit, ripple delete, copy/paste, groups, enable | Insert/Overwrite/Replace, 3/4-point, Extend Edit, Paste Insert/Attributes, Nest, Subclip, Match Frame, Close Gap, Speed/Duration, Frame Hold |
| **Trimming** | Regular/ripple/roll/slip/slide by mouse and keys, Trim mode, J-K-L dynamic trim | Q/W and box resize | Nearly all |
| **Effects** | Effects panel (categories, search, presets, custom bins), fixed Motion/Opacity/Time Remap, effect stack, per-property keyframes with Bezier, masks, blend modes, adjustment layers | Our own components dropped as layers (Highlight, Spotlight, Blur, Glitch, Vignette, Letterbox…); a single motion span per layer | Effect stack on clips, keyframes, masks, blend modes, adjustment layers, presets |
| **Transitions** | At cuts or clip ends, default transition, alignment, duration, handles | Wipe, Flash, FadeBlack as separate overlay layers | Real cut-based transitions |
| **Color** | Lumetri effect (6 sections), scopes, Color Mode | None | All of it |
| **Audio** | Gain, volume/pan keyframes, track and clip mixers, meters, Essential Sound (tagging, loudness, repair, ducking), crossfades | Render-time -14 LUFS, sfx volume, lane mute, waveform endpoint | Per-clip audio, keyframes, mixers, meters, Essential Sound UI, crossfades |
| **Graphics** | Type and shape tools, layered graphics, Properties text styling, styles, responsive design, MOGRTs | Title/LowerThird/etc. components, AI element designer (2D/3D/explainer), 19 presets | Type/shape tools in the monitor, text styling UI, styles; designer → Graphics Templates |
| **Captions / text** | Text panel (transcript, captions, graphics), text-based editing, caption tracks, styles, SRT/burn-in | Captions component | Text panel, caption tracks, transcript editing, export |
| **Export** | Export mode, presets, ranges, captions, effects; Quick Export | Render button (Remotion + ffmpeg, per-beat cache, -14 LUFS) | Export mode UI, presets, ranges, Quick Export |
| **History / Info / Markers** | Panels | Undo/redo server-side; markers on the ruler | The three panels |
| **Shortcuts** | Full default map, per-panel focus, customisable | Premiere-like subset (see [06](06-menus-and-shortcuts.md#where-our-current-keys-differ-to-fix-in-the-remake)) | Full map, focus model, remapping UI |
| **AI** | AI Assistant panel (27.0), generative tools | Assistant that edits through ops, sees the frame, has a free-model chain; element designer | Keep ours, and teach it the new ops |

## What stays ours

- **The command layer is the only way to change a project.** UI, AI, keyboard and scripts all go through the same typed ops. The server stays authoritative, with SSE live updates and undo/redo. The remake keeps this and adds the Premiere ops.
- **Renders stay deterministic** through Remotion + ffmpeg, so preview and export use the same React components.
- **AI-made elements** (the designer, the DSL, 3D) become our version of Motion Graphics templates, in the Graphics Templates panel.
- **The Assistant** becomes a dockable panel, our counterpart to Premiere's AI Assistant.
- **Free and local:** no cloud AI beyond the existing OpenRouter free chain + Bonsai fallback, and no paid services.

## Architecture changes

### 1. Foundation: a track-based sequence model

A new schema version (**EDD v2**, "Project + Sequence"), with the current EDD as a migration source:

```ts
Project   { version: 2, settings, bins: Bin[], items: Item[], sequences: Sequence[], activeSequence }
Item      = Media { id, name, path, kind: video|audio|image, duration, fps, width, height, audioChannels, label, inOut?, markers[] }
          | Synthetic { id, kind: colorMatte|blackVideo|adjustmentLayer|transparent|bars, color? }
          | Graphic { id, spec /* our element DSL or a text/shape layer list */ }
          | SequenceRef (nesting)
Sequence  { id, name, format { width, height, fps, sampleRate }, videoTracks: Track[], audioTracks: Track[],
            captionTracks: CaptionTrack[], markers[], inPoint?, outPoint?, workArea?, playhead }
Track     { id, name, kind: video|audio, clips: Clip[], targeted, sourcePatch?, syncLock, locked, hidden|muted, solo, height }
Clip      { id, itemId, start /* sequence seconds */, duration, srcIn /* source seconds */, speed, reverse,
            enabled, linkId?, groupId?, label?, effects: Effect[] /* fixed first */, transitionIn?, transitionOut?, meta }
Effect    { id, type /* 'motion' | 'opacity' | 'volume' | 'gaussianBlur' | 'lumetri' | … */, enabled, params: Record<string, Param> }
Param     = number | string | bool | point | colour, optionally { keyframes: [{ t, v, interp, ease }] }
Transition{ type, duration, alignment: center|start|end, params }
```

**Migration v1 → v2**, done automatically when a project opens, with a backup of the old file:

- Beats' base media → clips on **V1**. Each beat becomes a clip with `srcIn = base.from`, and consecutive beats from the same file become cuts in one source.
- Overlay layers (screen/stage) → **graphic clips on V2…Vn**, using the existing lane packing.
- Camera moves (zooms) → **Motion keyframes** on the V1 clip (scale + position with ease). This keeps the existing zoom-timing logic as a keyframe generator.
- Moods → **adjustment-layer clips** with the matching effect (shake, tint, vignette…).
- Voice → a clip on **A1**. SFX → clips on **A2/A3**. Music → **A4** (finally rendered).
- Markers → sequence markers. Groups, locked and disabled flags carry over.

**Renderer:** a new Remotion composition `SequenceView` stacks the video tracks bottom-up as `<Sequence>`s, each holding `<OffthreadVideo startFrom endAt playbackRate>` / image / graphic, with the effect stack applied (CSS transforms and filters, SVG filters, WebGL for Lumetri) and transitions rendered over the overlap. Audio uses `<Audio>` with volume curves from keyframes. The per-segment render cache moves from "beat" to "segment between edit points". The existing -14 LUFS mux stays.

**Ops v2:** insert, overwrite, replace, lift, extract, ripple delete, close gap, add edit, trim (regular/ripple/roll with edge + delta), slip, slide, rate stretch, speed/duration, frame hold, link/unlink, group, enable, nest, subsequence, add/remove track, target/patch/sync-lock/lock/mute/solo, add/remove/reorder effect, set param, add/move/remove keyframe, set interpolation, add/remove transition, markers, In/Out, caption segments. Every op is still pure, validated and undoable. The AI tool schema is generated from them as today.

### 2. Shell: docking panels and workspaces

- Use **dockview** (MIT, React, no dependencies: tab groups, drag-to-dock with drop zones, floating groups, popout windows, maximise, JSON save/load) instead of hand-building docking. The fallback is FlexLayout (MIT).
- **Workspaces** are named dockview layouts stored per user (built-ins: Editing, Essentials, Assembly, Effects, Audio, Color, Captions and Graphics, Learning-equivalent "AI"). Commands: Reset to Saved Layout, Save Changes, Save as New, Edit Workspaces. Alt+Shift+1…9 switch.
- **Menu bar** (File / Edit / Clip / Sequence / Markers / Graphics and Titles / View / Window / Help), driven by one command registry that also feeds shortcuts, the shortcut editor and the AI's tool list.
- **Header:** Home · Edit | Color · project/sequence name · Workspaces · Quick Export.
- **Focus model:** the active panel gets a blue outline. Shortcuts resolve app-wide first, then per panel. Ctrl+Shift+. / , cycle panels, ` maximises the panel under the pointer.
- The look follows Premiere's dark greys, Adobe-blue focus and selection, the label palette, and dense 11–12 px UI type.

### 3. Timeline v2 (our own component)

react-timeline-editor can't do track headers, patching, linked clips, rubber bands, transitions or Premiere's trim cursors. Write our own timeline: DOM for headers and clips, canvas for waveforms, thumbnails and keyframe lines. Requirements are in [02-panels.md](02-panels.md#timeline-panel-shift3) and [03](03-tools-and-editing.md). It has to handle about 1,000 clips smoothly through virtualised rendering.

## Phased build plan

Each phase ends with tests, a progress-log entry and a push. A phase that touches the renderer also renders a real project (the showcase) end to end before the push.

| Phase | Delivers | Notes |
| --- | --- | --- |
| **0. Research** | This folder | Done |
| **1. Sequence model** | EDD v2 schema + Zod, v1 → v2 migration (with backup), ops v2 with unit tests (insert/overwrite/ripple/roll/slip/slide/lift/extract/link…), `SequenceView` renderer, render pipeline on v2, AI tools regenerated | The riskiest phase, done first. Old projects must still render identically: compare a frame from each beat against a v1 render |
| **2. Shell** | dockview panels, workspaces, menu bar, header, focus model, command registry, Premiere default keymap (fixing the differences listed in 06) | Existing panels move into the shell unchanged at first |
| **3. Core editing panels** | Project panel (bins, List/Icon, hover scrub, New Item, labels), Source Monitor, Program Monitor (buttons, zoom, resolution, safe margins, Lift/Extract), Timeline v2 (headers, patching, targeting, sync lock, lock, eye/mute/solo, heights, thumbnails, waveforms, snapping, linked selection), Tools panel with all edit tools and cursors, Trim mode, History, Info, Markers panels | After this phase the editor works like Premiere for cutting |
| **4. Effects** | Effects panel (Premiere's categories, filled with what we can render), Effect Controls (fixed effects, stack, mini timeline, keyframes, interpolation, graphs), Properties panel, transitions at cuts (Cross Dissolve, Dip to Black/White, Push, Slide, Wipe, Iris, Cross Zoom, Morph-like dissolve), adjustment layers, masks (rect/ellipse/pen + feather/expansion/invert), blend modes, effect presets, Paste/Remove Attributes | Our existing effect components are re-registered as effects or transitions |
| **5. Audio** | Clip gain and volume keyframes, crossfades (constant power/gain), Audio Clip Mixer, Audio Track Mixer (faders, pan, mute/solo, read/write automation), Audio Meters, Essential Sound (tagging, loudness auto-match via ffmpeg loudnorm, repair via ffmpeg filters, ducking from our existing ducking logic) | |
| **6. Color** | Lumetri-style effect (Basic, Creative + LUTs, Curves, Wheels, HSL Secondary, Vignette) as one WebGL shader shared by preview and render, Lumetri Scopes (waveform, parade, vectorscope, histogram from preview frames), then a simplified Color Mode (Clip Grid + Color Controls + Color Monitor) | |
| **7. Graphics and captions** | Type and shape tools in the Program Monitor, text/shape layers with Properties styling and styles, the element designer as Graphics Templates, the Text panel (transcript from the sidecar's local Parakeet speech-to-text, text-based editing, captions tab), caption tracks, create captions from transcript | |
| **8. Project and export** | Export mode (Media File destination, presets, ranges, captions burn-in/SRT, overlays, progress), Quick Export, Export Frame, multiple sequences + nesting UI, subclips, Match Frame, Speed/Duration dialog, Frame Hold, preferences, keyboard shortcut editor, auto-save, Link Media | |
| **Later / maybe** | Multicam, proxies, Freeform view, Media Browser, scene edit detection, auto reframe, comparison view, keyframe graph editor polish, Search panel | |

**Out of scope** (cloud, other Adobe apps, or hardware): Firefly generative tools, Frame.io, Team Projects / Productions, Dynamic Link (After Effects / Audition / Photoshop), Media Encoder as a separate app, tape capture, VR/immersive, control surfaces, DirectX HDR, SRT streaming.

## Risks

- **Playback performance:** many stacked video tracks in a browser Remotion Player will stutter. Mitigations: playback and paused resolution (render the Player smaller), proxy files made with ffmpeg, and per-segment pre-renders ("render In to Out") so the render bar has real meaning.
- **Migration fidelity:** camera zoom timing was carefully tuned. The v1 → v2 conversion must reproduce it exactly, so the first test compares v1 and v2 frames.
- **Scope:** Premiere is decades of work. The phases are ordered so that each one leaves a usable, more Premiere-like editor, and nothing is half-switched.
- **AI compatibility:** the assistant's tool list and prompts move to ops v2 in phase 1. The designer is unaffected because its output becomes a Graphic item.
