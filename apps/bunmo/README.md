# bunmo!

**[bunmo.shiorilabs.id](https://bunmo.shiorilabs.id)**

A transit map editor with the look of the Jakarta integration map, for fictional networks (Cities: Skylines) and real ones.

Named for 「ヒカリのぶんも」 (*Hikari no bun mo*, "Hikari's share too"), the *Blue Archive* line about Tachibana Hikari, one half of Highlander Railroad Academy's train twins. Fittingly, most of the work here is lines sharing track.

It all runs in the browser, with no server. The live site counts visits with Cloudflare Web Analytics, which never sees your maps:

- **Draws lines** on a 45/90 grid, rail, BRT or bus. Lines that follow each other share the track and stay evenly spaced through bends, joins and loops.
- **Places labels itself.** Names move to the clearest side, line up in rows and columns, and slant at 45 degrees where it's tight, until you pin them.
- **Places stations** with names, numbers and black interchange bars.
- **Adds the surroundings:** water, rivers, parks, land, hatched connection areas, place names and landmark icons.
- **Renders in WebGL2**, text included, so the map stays sharp at any zoom.
- **Exports PNG, SVG and PDF.** All three match the screen.
- **Adds a title and legend** around the map when you want one, listing your lines and the symbols you used.

The look is based on Jakarta's wayfinding guidebook ([Kepgub DKI Jakarta 31/2022](https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2022KEPGUB003131.pdf)) and [FDTJ](https://transportforjakarta.or.id)'s Jakarta integration map. Bunmo isn't an FDTJ or government product. See [Attribution](#attribution).

## Running locally

```sh
pnpm --filter @commute/bunmo dev   # http://localhost:5175
```

An empty map lists a few examples to open. It needs a desktop browser with WebGL2.

There are more maps to open in [the renderer's fixtures](../../libs/bunmo-renderer/fixtures/README.md).

## Draw a map

Draw in whichever order suits the network:

- **Line first**, good for BRT corridors. Pick Draw Line and click where the stations go. Shift+click adds a bend instead.
- **Stations first**, good for rail. Place them with Add Station, then draw a line through them. Every station on the path joins the line.

To carry on a line, pick Draw Line and start at its end. Where more than one line meets, select yours first. Alt+click starts a new line there instead.

Lines stay at 45 and 90 degrees, and corners are added for you. Draw along another line to share its track. Lines sharing track sort themselves to cross as little as possible. Click a shared stretch to set the order yourself, and Auto-Order Lines undoes that.

Select a station to set its name, label position and numbers, or to make a line pass without stopping. Badges is for routes that end there, such as `2A 3F`. At the end of a line they replace its own badge. Picking a label position pins it, and Auto lets it move again. When two names get in each other's way, try another alignment under Label text: above or below a station, Left and Right line the name up with that edge of its dots. Number on Its Own Row makes a name with one BRT number narrower. Names on Auto try both by themselves when every plain spot is taken, and go back once there's room. Closed crosses the station out, and Planned fades it for one that opens later than its line. Schema ID is for apps that show the map: they get it back when someone taps the station. Link Stations joins two of them with a black interchange bar.

Click a stretch of a line to make it express or planned, or change the whole line at once. BRT and bus lines can also repeat their code beside the track, with your own text if one line carries several routes ("9 9A 9C"), and stop in one direction only. Where the codes change partway, select that station and set the new ones from there on.

For a line with more than one end, like Bogor and Nambo, select it and pick **Draw Branch**. Start where the branch leaves the line. It shares the line's code, colour and type, and the two count as one line in the legend. Branches curve into their line on their own. To choose which way a right-angle one turns, start it with a diagonal step. A separate line in the same colour and type also merges on its own when it ends on another line, away from any station. It keeps its own code and place in the legend. To turn a line you already drew into a branch, put one of its ends on the other line and choose that line under Branch of.

Very pale lines, like yellow or white, get a thin darker edge so they show up on the white map. The line keeps its own colour, and there's nothing to turn on.

When a line runs over the dot of a station it doesn't stop at, the dot gets an amber ring and the side panel lists it. The rings aren't in exports.

Stations without a line are grey dots. They show up in exports, and they stay behind when you delete their line.

### Areas, text and icons

Press A for the Add menu.

- **Water, parks, land and rivers:** click the corners, then press Enter. Sides follow the 45/90 grid while you draw, and corners can go anywhere on the grid afterwards. The small dot on a side adds a corner.
- **Connection areas:** drag a box with its edges on the stations that connect by walking outside. The border should run through their dots.
- **Text and icons:** click where they go. They always move in half grid steps, and station names keep clear of them.

Click anything to select it before you drag it. Until then, dragging pans the map, so nothing moves by accident. Hold Shift while dragging for half grid steps. With a line selected, its bends can be dragged right away. That moves every line sharing the bend. To take only the selected line off the shared track, hold Alt while dragging one of its bends or stations. The stretch moves along up to the next turns, and the other lines keep the stations.

### Title and legend

With nothing selected, turn on **Show Title and Legend** in the side panel. The title falls back to the map's name. The legend fills itself in from the map, and exports include both.

### Shortcuts

| Key | Action |
| --- | --- |
| V / L / S / K | Select / Draw Line / Add Station / Link Stations |
| A | Add areas, text and icons |
| Shift+click | Add a bend while drawing a line |
| Alt+click | Start a new line at the end of another |
| Alt+drag | Take the selected line off track it shares |
| Shift | Use half grid steps while dragging, adding stations or drawing areas |
| F | Flip the next corner while drawing |
| Backspace | Take back the last click while drawing, or delete the selection |
| Enter or Esc | Finish the line or area |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl+S | Save the map file |
| Scroll, + / - | Zoom |
| Space+drag, or drag anything that isn't selected with Select | Pan |
| 0 / G | Fit the map / show or hide the grid |

## Saving and exporting

The map autosaves in the browser, one map at a time. Save a `.bunmofile` to keep a copy or work on several. It's plain JSON, and [its format is documented](../../libs/bunmo-renderer/FORMAT.md), though still a draft. Older `.json` saves still open.

- **PNG** at 1x, 2x or 4x. Scales that would be too large for the browser are replaced by **Max**, 16,384 pixels on the longest side.
- **SVG** for editing in Figma or Illustrator, and **PDF** for printing. Both stay sharp at any size.

Text in SVG and PDF files is saved as shapes. It looks the same without PT Sans installed, but it can't be edited as text.

## How it works

This app is only the editor: the canvas, toolbar, side panel and undo history. Everything that draws, lays out, edits or exports a map is in [`@commute/bunmo-renderer`](../../libs/bunmo-renderer/README.md).

http://localhost:5175/viewer.html shows that library on its own, without the editor or React. It's only there in development.

Known limits:

- On very crowded maps some labels still overlap, or sit on a line. Move those by hand.
- Maps saved before automatic labels open with every label pinned. Auto-Place Labels, in the map panel, unpins them.
- Where a line ends in the middle of others, its badge can sit to the side or land on another line.
- Letters PT Sans lacks, such as Ŵ and ŋ, show as `[]`.

```sh
pnpm --filter @commute/bunmo --filter @commute/bunmo-renderer test
pnpm --filter @commute/bunmo --filter @commute/bunmo-renderer typecheck
pnpm --filter @commute/bunmo --filter @commute/bunmo-renderer lint
```

## Not built yet

- Cities: Skylines import
- Phone editing

## Attribution

The logo opens these in the app too, so change both.

- Fonts: PT Sans and PT Sans Narrow, © ParaType, [SIL Open Font License 1.1](../../libs/bunmo-renderer/scripts/fonts/OFL-PTSans.txt).
- Map icons: [Phosphor](https://phosphoricons.com), MIT.
- Fixture maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), and Wikipedia. Details are in [their README](../../libs/bunmo-renderer/fixtures/README.md).
- Line badges and typeface: Jakarta's wayfinding guidebook, adopted by [Kepgub DKI Jakarta 31/2022](https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2022KEPGUB003131.pdf).
- Map style: measured from the Jakarta integration map by [FDTJ](https://transportforjakarta.or.id), © 2026-12 (AYS, AP, F(A), FHW, HFS, MAD, MD, MIS, RG). Their map isn't included here.
