# bunmo

A transit map editor with the look of the Jakarta integration map, for fictional networks (Cities: Skylines) and real ones.

Named for 「ヒカリのぶんも」 (*Hikari no bun mo*, "Hikari's share too"), the *Blue Archive* line about Tachibana Hikari, one half of Highlander Railroad Academy's train twins. Fittingly, most of the work here is lines sharing track.

It does four things, all in the browser, with no server:

- **Draws lines** on a 45/90 grid, rail or BRT. Lines that follow each other share the track and stay evenly spaced through bends, joins and loops.
- **Places stations** with names, numbers, eight label positions and black interchange bars.
- **Renders in WebGL2**, text included, so the map stays sharp at any zoom.
- **Exports PNG** at 1x, 2x or 4x with the same renderer, so the file matches the screen.

**Local and private for now.** The visual style is FDTJ's design work. Talk to them before publishing the app, or sharing maps made with it.

## Running locally

```sh
pnpm --filter @commute/bunmo dev   # http://localhost:5175
```

On an empty map, **Open the example** loads the area around Dukuh Atas. It needs a desktop browser with WebGL2.

## Draw a map

Draw in whichever order suits the network:

- **Line first**, good for BRT corridors. Pick Draw line and click where the stations go. Shift+click adds a bend instead.
- **Stations first**, good for rail. Place them with Add station, then draw a line through them. Every station on the path joins the line.

Lines stay at 45 and 90 degrees, and corners are added for you. Draw along another line to share its track. Click a shared stretch to change the order side by side.

Select a station to set its name, label position and numbers, or to make a line pass without stopping. Link stations joins two of them with a black interchange bar.

Stations without a line are grey dots. They show up in exports, and they stay behind when you delete their line.

### Shortcuts

| Key | Action |
| --- | --- |
| V / L / S / K | Select / Draw line / Add station / Link stations |
| Shift+click | Add a bend while drawing |
| F | Flip the next corner while drawing |
| Backspace | Take back the last click while drawing, or delete the selection |
| Enter or Esc | Finish the line |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl+S | Save the map file |
| Scroll, + / - | Zoom |
| Space+drag, or drag empty space with Select | Pan |
| 0 / G | Fit the map / show or hide the grid |

## Saving and exporting

The map autosaves in the browser, one map at a time. Save a `.json` file to keep a copy or work on several. An export scale is greyed out when the image would be too large for the browser.

## How it works

Each step feeds the next. Everything before `gl/` is plain functions with tests.

| Folder in `src/` | Does |
| --- | --- |
| `model/` | The map file, edits and undo history. |
| `layout/` | Shared track, spacing, rounded corners and labels. |
| `scene/` | Turns the layout into an ordered list of shapes. |
| `gl/` | Draws those shapes with WebGL2. |
| `editor/` | The canvas, toolbar and side panel around it all. |

Things to know before changing it:

- **Every edit ends in `normalize`** (`src/model/edit.ts`). It keeps what the layout relies on: one node per position, only 45/90 segments, and a node wherever lines on the same track meet.
- **Measurements live in `src/scene/style.ts`,** in the integration map's own units. Where they come from is in [docs/fdtj-map-maker.md](../../docs/fdtj-map-maker.md).
- **Text comes from a glyph atlas.** Run `pnpm --filter @commute/bunmo build:glyph-atlas` after changing the fonts or their characters.
- **Known limits:**
  - Labels don't avoid lines or each other.
  - Line badges avoid labels, but can land on another line.
  - Letters PT Sans lacks, such as Ŵ and ŋ, show as `[]`.

```sh
pnpm --filter @commute/bunmo test
pnpm --filter @commute/bunmo typecheck
pnpm --filter @commute/bunmo lint
```

## Not built yet

- Automatic label placement
- Dashed and express sections, one-way stops
- Water, parks, landmarks and hatched transfer areas
- SVG and PDF export
- Cities: Skylines import
- Phone editing

## Attribution

- Fonts: PT Sans and PT Sans Narrow, © ParaType, [SIL Open Font License 1.1](scripts/fonts/OFL-PTSans.txt).
- Visual style: after FDTJ's Jakarta integration map.
