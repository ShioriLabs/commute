# FDTJ-style map maker (preliminary)

**Status:** v1 built 2026-12-23 in `apps/bunmo` (`@commute/bunmo`). Live at
[bunmo.shiorilabs.id](https://bunmo.shiorilabs.id) since 2026-12-27, deployed from Git by Cloudflare. The renderer is its own library,
`libs/bunmo-renderer`, so another app can show a map from its file. The file format is specified in
`libs/bunmo-renderer/FORMAT.md`.

## What v1 does

- Draw lines on a 45/90 grid: rail, local trains, high-speed rail, BRT or bus. Lines drawn over each other share the
  track and stay parallel through bends, joins and loops. The order side by side
  can be set per stretch.
- Two ways to draw: click stations as you go (Shift+click for a bend), or place
  stations first and draw through them. A station with no line is a grey dot, also
  in exports.
- Stations, numbers, automatic labels (eight sides and two slants, until pinned), line badges beside the name (at the ends, or for routes ending at any station), interchange bars.
- Branches (Bogor and Nambo): several ends under one code, colour and legend row,
  sharing one dot where they split.
- Express and planned track per stretch, one-way stops, and line codes repeated
  beside the track, which can change from any station on.
- Water, parks, countryside, land, landmark and airport grounds, rivers, city borders, closed and unopened stations, hatched connection areas, four text styles and twelve
  landmark icons.
- Undo/redo, autosave in the browser, save and open as `.bunmofile` (JSON).
- PNG export at 1x, 2x and 4x.

## How it fits together

`model/` (the map file and edits) → `layout/` (shared track, offsets, rounding) →
`scene/` (an ordered list of shapes) → `gl/` (WebGL2). Everything before `gl/` is
plain functions with tests. All measurements live in `scene/style.ts`.

- `normalize` in `model/edit.ts` runs after every edit and restores what the
  layout relies on: one node per position, only 45/90 segments, and a node
  wherever lines on the same track meet.
- The renderer is ported from the July prototype. Text comes from a glyph atlas:
  run `pnpm build:glyph-atlas` after changing its fonts or characters.

## Pitch

A transit diagram editor whose output looks like the FDTJ Jakarta integration map,
for fictional networks (Cities: Skylines) and real ones. The user currently uses
tennessine.co.uk/metro, whose output reads as TfL. This would be the Jakarta
equivalent.

**Credit:** the line badges and typeface follow Jakarta's wayfinding guidebook
([Kepgub DKI Jakarta 31/2022](https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2022KEPGUB003131.pdf)).
The rest of the look was measured from FDTJ's integration map, © 2026-12. Credit both, don't
call bunmo an FDTJ product, and don't include their map or a redraw of it.

## The style, as already measured

All values are world units on the 9513.57 x 6726.88 sheet (1 PDF pt = 1 unit).
They come from the July vector prototype (`origin/dhika/map-vector-primitives`,
`build-map-geometry.ts`) and the skeleton builder. Re-verify against the current
edition before relying on them.

| Element | Spec |
|---|---|
| Rail line | 25 wide |
| Local train | 20 wide, no outline; station a rounded square 43 across, ring 4 |
| High-speed rail (Whoosh) | `#B0B4B5` 20 wide, `#EEF0EE` dashes 13 wide inside, 50 on and 10 off; station a plain black ring 41 across |
| BRT corridor | 15 wide |
| White outline | rail 34 (the cyan C-line 32), BRT 20; drawn as outline+line PAIRS in document order, so a crossing line's outline cuts the lines under it |
| Rail station marker | 44 coloured disc under a 40 white disc |
| BRT halte marker | small white disc in a black ring (inner r ~8.9); stacks become capsules |
| Interchange | black bar, 27 wide, spanning the stacked lines. Between stops it leaves each one across its track, meets in one rounded right angle and runs through the whole row of dots |
| Station number | roundel: line letter over digits ("B" / "20"), see `LineRoundel` |
| Corridor badge | "1-8" prefix before TJ halte names |
| Labels | PT Sans Narrow / Narrow Bold, white text halo ~9; flush-left, centred or right-aligned; wrapped lines set tight (negative gap) |
| Express sections | white dashes 4 wide along the middle, 11.5 on and 11.5 off |
| Planned lines | no outline, 40 on and 10 off, the colour at 18% on white; markers in the same tint with grey text |
| One-way stop | rounded triangle 25 x 28 with a 4 wide ring, pointing the way it stops |
| Line codes beside track | Narrow Bold 34, in the line's colour, turned with the track |
| Areas | water `#C2C6D5`, park `#C9E9A7`, countryside `#F2FAE8`, land `#F6F7F5`, landmark `#CFC6AE`, airport `#DDDEDB`; city border 22.7 wide in `#C8CBCB` |
| Closed station | `#888A8A` ring, 41 across, around a `#E51F30` cross (Gambir) |
| Unopened station | Its usual marker, 45% solid over the track, with the name in grey (Proklamasi) |
| Connection area | border 19 wide: two 5 wide `#B3B4B3` lines with white between; `#E2E3E2` stripes at 45 degrees, 13.5 wide every 23; corner radius ~45 |
| District names | PT Sans Italic 74, leading 75, `#9C9EA0`, no halo |
| Notes and water names | PT Sans Bold Italic, `#B3B4B3` at 30 and `#3A77C4` at 60 |
| Landmark icon | 62 square, radius 7, `#051C2C` with a white drawing |
| Angles | 45 / 90 degree geometry |

## What we can reuse

- **Style constants and drawing order:** the prototype's width classes and painter's
  order (`mergeDocOrder`).
- **`LineRoundel`:** text centred on cap height, already matched to FDTJ.
- **Label rules from `scripts/build-label-points.ts`:** wrap spacing, the three
  alignments, badge prefixes. These work as layout rules in reverse.
- **Line colours:** the current corridor palette, as a starting palette.

## Not built yet

- Cities: Skylines import. It needs a game mod; check what existing mods export
  first.
- Phone editing

## Future enhancements

Found while drawing Taichung, Kaohsiung and New York:

- One-way stops on rail. Only BRT and buses have them, so New York's Aqueduct Racetrack needed
  a note.
- Keeping one line on the grid along a whole trunk automatically. Each stretch picks
  its own now, so wide trunks shift sideways unless you set it by hand.

Missing next to the 2026-12 integration map, most useful first:

- Landmark drawings.
- KAI and HSR versions of the train icon. Skipped for now (2026-12-24).
- Free angles, for the airport Skytrain.
- On the sheet: grid references, both ends of each line, a compass, logos, credits,
  a QR code and a second language.
- Smaller text within a station name. Only two names use it: Boulevard Utara, with Summarecon Mall's
  logo lettering, and Stadhuis after Museum Sejarah Jakarta. Other sponsors are as big as the name.

Before Commute's `/map` can use the renderer:

- A Jakarta map drawn in bunmo, and FDTJ's okay to show it.
- Station IDs filled in, matching Commute's.
- A fallback for phones without WebGL2.
- A letter image smaller than 3.1 MB, and the layout worked out ahead of time if
  phones turn out slow.
- Fading other lines, and drawing a trip on the map.

## Answered questions

- **Renderer:** WebGL2 for the whole canvas.
- **Theme:** FDTJ look only.
