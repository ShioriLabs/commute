# bunmo

A transit map editor with the look of the Jakarta integration map, for fictional networks (Cities: Skylines) and real ones.

Named for 「ヒカリのぶんも」 (*Hikari no bun mo*, "Hikari's share too"), the *Blue Archive* line about Tachibana Hikari, one half of Highlander Railroad Academy's train twins. Fittingly, most of the work here is lines sharing track.

It all runs in the browser, with no server:

- **Draws lines** on a 45/90 grid, rail or BRT. Lines that follow each other share the track and stay evenly spaced through bends, joins and loops.
- **Places labels itself.** Names move to the clearest side, line up in rows and columns, and slant at 45 degrees where it's tight, until you pin them.
- **Places stations** with names, numbers and black interchange bars.
- **Adds the surroundings:** water, rivers, parks, land, hatched connection areas, place names and landmark icons.
- **Renders in WebGL2**, text included, so the map stays sharp at any zoom.
- **Exports PNG, SVG and PDF.** All three match the screen.
- **Adds a title and legend** around the map when you want one, listing your lines and the symbols you used.

**Local and private for now.** The visual style is FDTJ's design work. Talk to them before publishing the app, or sharing maps made with it.

## Running locally

```sh
pnpm --filter @commute/bunmo dev   # http://localhost:5175
```

On an empty map, **Open the example** loads the area around Dukuh Atas. It needs a desktop browser with WebGL2.

For something bigger, open the Taichung or Kaohsiung map in [fixtures/](fixtures/README.md).

## Draw a map

Draw in whichever order suits the network:

- **Line first**, good for BRT corridors. Pick Draw line and click where the stations go. Shift+click adds a bend instead.
- **Stations first**, good for rail. Place them with Add station, then draw a line through them. Every station on the path joins the line.

Lines stay at 45 and 90 degrees, and corners are added for you. Draw along another line to share its track. Lines sharing track sort themselves to cross as little as possible. Click a shared stretch to set the order yourself, and Order automatically undoes that.

Select a station to set its name, label position and numbers, or to make a line pass without stopping. Picking a label position pins it, and Auto lets it move again. Link stations joins two of them with a black interchange bar.

Click a stretch of a line to make it express or planned, or change the whole line at once. BRT lines can also repeat their code beside the track, with your own text if one line carries several routes ("9 9A 9C"), and stop in one direction only.

Stations without a line are grey dots. They show up in exports, and they stay behind when you delete their line.

### Areas, text and icons

Press A for the Add menu.

- **Water, parks, land and rivers:** click the corners, then press Enter. Sides follow the 45/90 grid while you draw, and corners can go anywhere on the grid afterwards. The small dot on a side adds a corner.
- **Connection areas:** drag a box with its edges on the stations that connect by walking outside. The border should run through their dots.
- **Text and icons:** click where they go. They move in half grid steps, and station names keep clear of them.

An area has to be selected before it can be dragged, so panning over a big one doesn't move it.

### Title and legend

With nothing selected, turn on **Show them around the map** in the side panel. The title falls back to the map's name. The legend fills itself in from the map, and exports include both.

### Shortcuts

| Key | Action |
| --- | --- |
| V / L / S / K | Select / Draw line / Add station / Link stations |
| A | Add areas, text and icons |
| Shift+click | Add a bend while drawing |
| F | Flip the next corner while drawing |
| Backspace | Take back the last click while drawing, or delete the selection |
| Enter or Esc | Finish the line or area |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl+S | Save the map file |
| Scroll, + / - | Zoom |
| Space+drag, or drag empty space with Select | Pan |
| 0 / G | Fit the map / show or hide the grid |

## Saving and exporting

The map autosaves in the browser, one map at a time. Save a `.json` file to keep a copy or work on several.

- **PNG** at 1x, 2x or 4x. A scale is greyed out when the image would be too large for the browser.
- **SVG** for editing in Figma or Illustrator, and **PDF** for printing. Both stay sharp at any size.

Text in SVG and PDF files is saved as shapes. It looks the same without PT Sans installed, but it can't be edited as text.

## How it works

Each step feeds the next. Everything before `gl/` is plain functions with tests.

| Folder in `src/` | Does |
| --- | --- |
| `model/` | The map file, edits and undo history. |
| `layout/` | Shared track, spacing, rounded corners and labels. |
| `scene/` | Turns the layout into an ordered list of shapes. |
| `gl/` | Draws those shapes with WebGL2. |
| `export/` | Writes them as PNG, SVG or PDF. |
| `editor/` | The canvas, toolbar and side panel around it all. |

Things to know before changing it:

- **Every edit ends in `normalize`** (`src/model/edit.ts`). It keeps what the layout relies on: one node per position, only 45/90 segments, and a node wherever lines on the same track meet.
- **Track orders and styles are stored per segment.** Anything that replaces a segment has to `carry` them over to the new one.
- **Measurements live in `src/scene/style.ts`,** in the integration map's own units. Where they come from is in [docs/fdtj-map-maker.md](../../docs/fdtj-map-maker.md).
- **Text comes from a glyph atlas.** Run `pnpm --filter @commute/bunmo build:glyph-atlas` after changing the fonts or their characters.
- **A new kind of shape needs drawing twice:** in `src/gl/buffers.ts` for the screen and PNG, and in `src/export/outline.ts` for SVG and PDF.
- **Icons are polygons** made from Phosphor. Run `pnpm --filter @commute/bunmo build:icons` after changing the list in `scripts/build-icons.ts`.
- **Known limits:**
  - On very crowded maps some labels still overlap, or sit on a line. Move those by hand.
  - Maps saved before automatic labels open with every label pinned. Place all labels automatically, in the map panel, unpins them.
  - Where a line ends in the middle of others, its badge can sit to the side or land on another line.
  - Letters PT Sans lacks, such as Ŵ and ŋ, show as `[]`.

```sh
pnpm --filter @commute/bunmo test
pnpm --filter @commute/bunmo typecheck
pnpm --filter @commute/bunmo lint
```

## Not built yet

- Cities: Skylines import
- Phone editing

## Attribution

- Fonts: PT Sans and PT Sans Narrow, © ParaType, [SIL Open Font License 1.1](scripts/fonts/OFL-PTSans.txt).
- Map icons: [Phosphor](https://phosphoricons.com), MIT.
- Fixture maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), and Wikipedia. Details are in [fixtures/](fixtures/README.md).
- Visual style: after FDTJ's Jakarta integration map.
