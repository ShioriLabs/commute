# bunmo-renderer

Draws the maps made in [bunmo](../../apps/bunmo/README.md), in WebGL2. No React, and no server.

The look is based on Jakarta's wayfinding guidebook and FDTJ's Jakarta integration map, © 2026-12. If you use it, please credit them too: see [bunmo's attribution](../../apps/bunmo/README.md#attribution).

## Show a map

```ts
import { createMapView, parseMap } from '@commute/bunmo-renderer'

const view = createMapView(canvas, parseMap(json), {
  onTap(tap) {
    if (tap?.kind === 'station') openStation(tap.ref)
  },
  onError: message => showInstead(message)
})
```

- **Size** the canvas with CSS. The map is fitted to it until someone moves it.
- **Moving around:** drag, wheel and pinch work on their own.
- **`onTap`** gets a station, a line, or null. Tapping a branch gives the line it belongs to. `ref` is the station's ID in your app, set in the editor. Stations without one have no `ref`.
- **`onError`** means nothing can be drawn, usually because the browser has no WebGL2. Show something else.
- **`view`** has `setMap`, `fit`, `zoomBy`, `select` and `dispose`. `select` takes the `id` from a tap, which is only stable within one map file.

The file format is documented in [FORMAT.md](FORMAT.md). It's still a draft (version 0). Use it for making maps some other way or drawing them with another engine.

It ships as TypeScript source with an image and fonts, so the app needs a bundler that handles those, such as Vite. A viewer downloads about 140 KB of code and a 3.1 MB letter image.

## Entry points

| Import | For |
| --- | --- |
| `@commute/bunmo-renderer` | Showing a map |
| `@commute/bunmo-renderer/editor` | Changing one: edits, label placement, hit testing, styles |
| `@commute/bunmo-renderer/export` | Saving one as PNG, SVG or PDF |
| `@commute/bunmo-renderer/schema` | JSON Schema for [the file format](FORMAT.md) |
| `@commute/bunmo-renderer/fixtures/*` | [Example maps](fixtures/README.md) |

## How it works

Each step feeds the next. Everything before `gl/` is plain functions with tests.

| Folder in `src/` | Does |
| --- | --- |
| `model/` | The map file and every edit to it. |
| `layout/` | Shared track, spacing, rounded corners and labels. |
| `scene/` | Turns the layout into an ordered list of shapes. |
| `gl/` | Draws those shapes with WebGL2. |
| `view/` | The viewer: moving around and tapping. |
| `export/` | Writes the shapes as PNG, SVG or PDF. |

Things to know before changing it:

- **The file format is documented.** It's a draft, so it can change, but changing what `parseMap` accepts or a field means also changes [FORMAT.md](FORMAT.md) and `bunmofile.schema.json`. `src/format.test.ts` catches some of that, not all.
- **Every edit ends in `normalize`** (`src/model/edit.ts`). It keeps what the layout relies on: one node per position, only 45/90 segments, and a node wherever lines on the same track meet.
- **Track orders and styles are stored per segment.** Anything that replaces a segment has to `carry` them over to the new one.
- **A branch is a line with `branchOf`.** It holds only its own track, starting at the junction. `tieBranches` in `src/model/branches.ts` keeps that true after every edit.
- **Measurements live in `src/scene/style.ts`,** in the integration map's own units. Where they come from is in [docs/fdtj-map-maker.md](../../docs/fdtj-map-maker.md).
- **Text comes from a glyph atlas.** Run `pnpm --filter @commute/bunmo-renderer build:glyph-atlas` after changing the fonts or their characters.
- **A new kind of shape needs drawing twice:** in `src/gl/buffers.ts` for the screen and PNG, and in `src/export/outline.ts` for SVG and PDF.
- **Icons are polygons** made from Phosphor. Run `pnpm --filter @commute/bunmo-renderer build:icons` after changing the list in `scripts/build-icons.ts`. That script is the only thing here that needs React.

## Attribution

- Fonts: PT Sans and PT Sans Narrow, © ParaType, [SIL Open Font License 1.1](scripts/fonts/OFL-PTSans.txt).
- Map icons: [Phosphor](https://phosphoricons.com), MIT.
- Example maps: see [fixtures/](fixtures/README.md).
