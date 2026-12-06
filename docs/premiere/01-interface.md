# 1. Interface: window, header, workspaces, docking

## The application window

Premiere runs in one **Application Window**. Everything inside it is a **panel** (Project, Source Monitor, Timeline, and so on). Panels sit in **frames**. A frame can hold several panels as tabs (a **panel group**). The arrangement of frames and groups is a **workspace**. When one frame is resized, the neighbouring frames give way so the window always stays full, with no gaps and no overlaps unless a panel is floated.

From top to bottom:

1. **Menu bar**: File, Edit, Clip, Sequence, Markers, Graphics and Titles, View, Window, Help. See [06-menus-and-shortcuts.md](06-menus-and-shortcuts.md).
2. **Header bar**, left to right:
   - **Home** button: back to the home screen.
   - **Mode tabs: Edit | Color.** Edit is the normal editing environment. Color opens **Color Mode**, a separate grading environment for the current sequence (new in 27.0). Older versions had Import / Edit / Export tabs here, and some still show an Export entry.
   - Project name / current sequence in the centre.
   - On the right: the **Workspaces** menu, **Quick Export** (a one-dialog H.264 export), progress/notification indicators and full-screen video.
3. **The workspace**, which is all the docked panels.
4. A thin status area: background tasks (indexing, conforming, transcription) and render progress.

## Home screen

This is what you see before a project is open. The left column has **New project** and **Open project**, then recent projects with thumbnails, plus learning content. As you open more projects it shows more recents and fewer tutorials. New project goes through an import-first flow: a name, a location, media picked from disk, optional "create new sequence" and "automatic transcription" switches. After that the Edit workspace opens.

**Ours:** the New project dialog and media bin already do roughly this, so we only need to give it the Home-screen layout.

## Workspaces

A workspace is a saved layout. Adobe says Premiere ships **16 default workspaces**. The ones its docs name:

| Workspace | Shortcut | What the layout favours |
| --- | --- | --- |
| All Panels | Alt+Shift+1 | Every panel open at once (a reference layout) |
| Assembly | Alt+Shift+2 | A big Project panel for logging and rough-cut assembly |
| Audio | Alt+Shift+3 | Essential Sound, Audio Track Mixer, meters, large waveforms |
| Captions and Graphics | Alt+Shift+4 | Text panel on the left, Program Monitor, Properties + Graphics Templates on the right, Timeline below |
| Color | Alt+Shift+5 | Program Monitor, scopes and color tools. Color Mode now takes this role |
| Editing | Alt+Shift+6 | The classic two-monitor layout (below) |
| Effects | Alt+Shift+7 | Effects panel + Effect Controls next to the monitors |
| Essentials | Alt+Shift+8 | The single-monitor default: Program Monitor, Properties on the right, Project bottom-left |
| Learning | Alt+Shift+9 | Essentials plus the Learn panel with in-app tutorials |
| Vertical | (none) | For 9:16 work. Source and Program share one frame and you toggle between them |
| Review | (none) | Frame.io panel for review comments |
| Production | (none) | Production panel for team projects |
| Libraries / Metalogging | (none) | Creative Cloud Libraries; Metadata-heavy logging |

**Reset to Saved Layout** (Alt+Shift+0) puts the current workspace back the way it was saved.

### The Editing layout (what most people picture as "Premiere")

```
┌──────────────────────────────┬──────────────────────────────┐
│ Source Monitor               │ Program Monitor              │
│ (tabs: Effect Controls,      │                              │
│  Audio Clip Mixer, Metadata) │                              │
├──────────────────┬──┬────────┴────────────────────────┬─────┤
│ Project          │T │ Timeline (one tab per open      │Audio│
│ (tabs: Media     │o │ sequence)                       │Meter│
│  Browser, Info,  │o │                                 │  s  │
│  Effects, Markers│l │                                 │     │
│  History)        │s │                                 │     │
└──────────────────┴──┴─────────────────────────────────┴─────┘
```

The Tools panel is a thin vertical strip between Project and Timeline. Audio Meters is a thin strip at the far right.

### Workspace commands (Window > Workspaces)

- Pick a workspace from the list (or the header's Workspaces menu). Changes you make while in it, like dragging panels or resizing, stick to that workspace.
- **Reset to Saved Layout**: throw the changes away.
- **Save Changes to this Workspace**: make the current arrangement the saved one.
- **Save as New Workspace…**: name and save a custom layout. It appears in the list.
- **Edit Workspaces…**: reorder workspaces, hide them from the header list, delete custom ones. Built-in workspaces can be hidden but not deleted.
- **Import Workspace from Projects**: a project can carry its workspace. When a project opens, Premiere can use that layout.

## Docking, grouping and floating panels

- **Move a panel:** drag it by its tab. As you drag, drop zones light up over each frame:
  - **Centre** zone: add it as a tab to that group.
  - **Edge** zones (top, bottom, left, right): split that frame and dock the panel beside it.
  - Edges of the whole window: dock along the full width or height.
- **Float a panel:** use the panel menu > **Undock Panel**, or Ctrl-drag (Cmd-drag on macOS) the tab out. It becomes a separate window. Dock it back by dragging its tab onto a drop zone. **Undock Frame** floats the whole group.
- **Resize:** drag the divider between frames. Dragging a corner where frames meet resizes in both directions.
- **Close:** panel menu > **Close Panel**, or **Close Other Panels in Group**. Any panel can be reopened from the **Window** menu. Opening one that is already open brings it to the front.
- **Panel group settings** (panel menu): **Panel Group Settings > Stacked Panel Group** shows tabs as an accordion instead of tabs, and you can hide tab labels to show icons only.
- **Too many tabs:** a chevron (») at the right of the tab row lists the hidden ones.

## Panel menu and focus

- Every panel has a **panel menu** (the ≡ icon next to its name on the tab). It holds that panel's own options, like views, display settings, and Undock/Close.
- **Focus:** exactly one panel is active, shown by a blue outline. Many shortcuts belong to a panel and only work while it has focus: nudging, slipping and sliding belong to the Timeline; guides and object nudges belong to the Program Monitor. Global shortcuts work everywhere. A clone has to model focus.
- **Cycle focus:** Ctrl+Shift+. (period) moves focus to the next panel, and Ctrl+Shift+, (comma) to the previous one. On macOS the modifier is Control.
- **Jump to a panel:** Shift+1 Project, Shift+2 Source, Shift+3 Timeline, Shift+4 Program, Shift+5 Effect Controls, Shift+6 Audio Track Mixer, Shift+7 Effects, Shift+8 Media Browser, Shift+9 Audio Clip Mixer. Pressing the same key again cycles through panels of the same kind, for example several open bins or timelines.

## Maximise and full screen

- **Maximize or restore the panel under the pointer:** the grave key (`` ` ``). **Maximize Frame** (the focused frame) is Shift+`` ` ``. The maximised frame fills the workspace. Press again to return.
- **Full-screen video:** Ctrl+`` ` `` plays the Program Monitor full screen.
- **Second display:** the Program Monitor can be mirrored to a second display as a clean feed (Playback preferences, "Mercury Transmit").

## Appearance

Premiere's interface is dark. Appearance preferences set brightness (darker to lighter greys), the highlight colour for focus and selection (Adobe blue by default), and interactive-control brightness. Labels (clip colours in the Project panel and Timeline) come from a palette set in Labels preferences: Violet, Iris, Caribbean, Lavender, Cerulean, Forest, Rose, Mango, Purple, Blue, Teal, Magenta, Tan, Green, Brown, Yellow, with defaults per media type.

**Visual cues worth copying exactly:**

- A **blue focus outline** around the active panel.
- **Panel tabs** in a row: the active tab has light text, inactive tabs are dimmer, and the ≡ menu sits next to the active tab's name.
- The **playhead**: a blue line with a blue head in the time ruler.
- **In/Out range**: the ruler between In and Out is shaded. In the Timeline the range is lightly highlighted down through the tracks.
- The **render bar** under the Timeline ruler: **red** means the section needs rendering to play smoothly, **yellow** means it may play without rendering, **green** means preview files have been rendered. No bar means native media that needs nothing.
