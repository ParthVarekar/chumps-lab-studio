# 5. Projects, media management, rendering and export

## Projects

- A **project file** (.prproj) holds bins, items, sequences, settings and the workspace. It points at media files and never contains them. Several projects can be open at once, and items can be dragged between them. Project locking warns when another user has a project open.
- **Project Settings** (File > Project Settings): General (video/audio display formats, capture format, renderer: Mercury GPU or software, preview cache), Scratch Disks (where captured media, previews, auto-saves, CC Libraries downloads and motion graphics templates go), Ingest Settings (copy, transcode or create proxies on import), Color settings.
- **Auto Save** (preferences): every N minutes, keep M versions, optionally save the main project too. Auto-saved copies go in an Auto-Save folder.
- **Save / Save As / Save a Copy** (Ctrl+S / Ctrl+Shift+S / Ctrl+Alt+S). **Revert** goes back to the last save.
- **Project Manager** (File > Project Manager): **Collect files and copy** to a new location, or **Consolidate and transcode** (optionally excluding unused clips, adding handles, keeping only the used parts of media), for archiving and handover.
- **Templates:** a project saved as a starting point (bins, sequences, graphics).
- **Productions** and **Team Projects**: multi-user setups (out of scope).

## Importing

- **Import** (Ctrl+I), drag from Explorer/Finder, the **Media Browser** (Ctrl+Alt+I imports from it), or the import flow of **New Project**.
- **Formats:** most video codecs (H.264/HEVC/ProRes/DNx/AV1/raw formats), images (PNG/JPG/TIFF/PSD with layers/AI/SVG/EXR…), **image sequences** (numbered stills as one clip; tick "Image Sequence"), audio (WAV/AIFF/MP3/AAC/FLAC…), captions (SRT, SCC…), projects (Premiere, Final Cut XML, AAF, EDL).
- **Layered PSD** files import as merged, as individual layers, or as a sequence of layers.
- **Still image default duration** is set in Timeline preferences (5 s by default), as is the default scale to frame size.
- **Conforming and indexing:** audio is conformed to a cache file and media is indexed, both in the background (Progress panel). The **Media Cache** location and cleanup are in preferences.
- **Automatic transcription on import** is an option in the import flow.

## Organising

- **Bins** (Ctrl+B, nested), **search bins** (saved searches), **labels**, **metadata** columns, **Find** (Ctrl+F, with column/operator/match criteria), **Freeform** storyboards. **Usage** columns and **Reveal in Project** show where a clip is used.
- **Media intelligence:** natural-language visual and audio search across the project.
- **Offline media:** clips whose files are missing show as red "Media Offline". The **Link Media** dialog relinks them: it searches by name, extension, media start, tape name, file ID, and can relink others relative to the first one found. 26.5 added smarter path tracking.
- **Interpret Footage:** override a clip's frame rate, pixel aspect ratio, field order, alpha (ignore, invert, premultiplied), VR projection and color space.
- **Proxies:** Create Proxies (via Media Encoder, with presets) > Attach Proxies > Toggle Proxies (a button). **Reconnect Full Resolution Media**. Export always uses full resolution.

## Previews and rendering

- **Render bar** colours: red, yellow, green (see [03](03-tools-and-editing.md#playback-and-rendering)).
- **Preview files** are written to the scratch disk in the sequence's preview format. They can be used for export ("Use Previews"), which speeds it up.
- **Smart rendering:** exporting to the same codec as the source copies unchanged frames instead of re-encoding.
- **Render and Replace** a clip, **Restore Unrendered**.
- **Delete Render Files** (all or In to Out).

## Export

### Export mode (File > Export > Media, Ctrl+M)

A full-window screen that uses the active sequence (or selected Project items) as the source. It reads left to right:

1. **Destinations** (left column): **Media File**, plus optional publish targets (YouTube, Vimeo, TikTok, X, Facebook, Behance, Adobe Stock contributor) with account sign-in. Several destinations can be ticked and are exported together.
2. **Settings** (centre) for the selected destination: **File Name**, **Location**, **Preset** (with a More presets… **Preset Manager** for favourites and custom presets), **Format** (H.264, HEVC, ProRes, DNxHR/HD, QuickTime, AVI, MXF, AAF, animated GIF, PNG/TIFF/JPEG sequences, WAV/AIFF/MP3/AAC audio only, Wraptor DCP…). Collapsible sections:
   - **Video:** **Match Source**, Frame Size, Frame Rate, Field Order, Aspect, Render at Maximum Depth, Use Maximum Render Quality, Time Interpolation, plus encoding settings: Profile, Level, Hardware/Software encoding, **Bitrate Encoding** (CBR, VBR 1-pass, VBR 2-pass) with Target/Maximum bitrate, Keyframe distance.
   - **Audio:** format, codec (AAC…), **Sample Rate**, **Channels** (Mono / Stereo / 5.1, with downmix), Audio Quality, **Bitrate**.
   - **Multiplexer:** MP4 or none (separate files).
   - **Captions:** None / **Create Sidecar File** (SRT, SCC, MCC, XML, STL) / **Burn Captions Into Video** / **Embed In Output File**.
   - **Effects:** export-time overlays and adjustments: Lumetri Look/LUT, SDR Conform, **Image Overlay** (watermark), **Name Overlay**, **Timecode Overlay**, Time Tuner, Video Limiter, Loudness Normalization (ITU BS.1770 target, true-peak limit).
   - **Metadata:** XMP export options.
   - **General:** Import into project when done, Set Start Timecode, Render Alpha Only, **Use Previews**, **Use Proxies**, Content Credentials (26.5).
3. **Preview** (right): the export frame, with scrubbing and playback, **Range** (**Entire Source**, **Source In/Out**, **Work Area**, **Custom**), **Scaling** (Scale to Fit, Scale to Fill, Stretch to Fill), and an estimated file size.

Buttons: **Send to Media Encoder** (queue the job in Adobe Media Encoder and keep editing) and **Export** (render now, with progress).

### Quick Export

The header button opens a small dialog: file name + location, a preset (**Match Source – Adaptive High Bitrate**, or a short list of common sizes), an estimated size, and Export. The output is H.264 MP4.

### Other exports

- **Export Frame** (Ctrl+Shift+E, a monitor button): name, format (PNG, JPEG, TIFF, DPX, OpenEXR, BMP, GIF, Targa), path, optional "Import into project".
- **EDL**, **OMF**, **AAF**, **Final Cut Pro XML**, **Captions** (sidecar), **Transcript**, **Markers** (as HTML or CSV), **Motion Graphics Template**, **Media Encoder queue**.
- **Stream (SRT):** live output of the Program Monitor (out of scope).

**Ours:** Export is currently a single render button that runs the server's Remotion + ffmpeg pipeline (per-beat cache, -14 LUFS mux). The clone needs Export mode on top of that pipeline: destinations (Media File only), presets (Match Source, YouTube 1080p/4K, Shorts 9:16), range, captions burn-in or SRT, and a progress view, with a Quick Export button in the header.
