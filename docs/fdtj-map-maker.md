# FDTJ-style map maker (preliminary)

**Status:** idea, 2026-12-14. Nothing built. Code goes in a new workspace
package, `@commute/bunmo` (`apps/bunmo`).

## Pitch

A transit diagram editor whose output looks like the FDTJ Jakarta integration map,
for fictional networks (Cities: Skylines) and real ones. The user currently uses
tennessine.co.uk/metro, whose output reads as TfL. This would be the Jakarta
equivalent.

**Settle first:** the visual language is FDTJ's design work, and we have a working
relationship with them. Personal use is fine. Anything published or branded
"FDTJ-style" gets run past FDTJ, or built with them.

## The style, as already measured

All values are world units on the 9513.57 x 6726.88 sheet (1 PDF pt = 1 unit).
They come from the July vector prototype (`origin/dhika/map-vector-primitives`,
`build-map-geometry.ts`) and the skeleton builder. Re-verify against the current
edition before relying on them.

| Element | Spec |
|---|---|
| Rail line | 25 wide; the high-speed corridor is 20 |
| BRT corridor | 15 wide |
| White outline | rail 34 (the cyan C-line 32), BRT 20; drawn as outline+line PAIRS in document order, so a crossing line's outline cuts the lines under it |
| Rail station marker | 44 coloured disc under a 40 white disc |
| BRT halte marker | small white disc in a black ring (inner r ~8.9); stacks become capsules |
| Interchange | black bar, 27 wide, spanning the stacked lines |
| Station number | roundel: line letter over digits ("B" / "20"), see `LineRoundel` |
| Corridor badge | "1-8" prefix before TJ halte names |
| Labels | PT Sans Narrow / Narrow Bold, white text halo ~9; flush-left, centred or right-aligned; wrapped lines set tight (negative gap) |
| Express sections | white runs (11-15 wide) over the corridor fill |
| Planned lines | dashed |
| Angles | 45 / 90 degree geometry |

## What we can reuse

- **Style constants and drawing order:** the prototype's width classes and painter's
  order (`mergeDocOrder`).
- **`LineRoundel`:** text centred on cap height, already matched to FDTJ.
- **Label rules from `scripts/build-label-points.ts`:** wrap spacing, the three
  alignments, badge prefixes. These work as layout rules in reverse.
- **Line colours:** the current corridor palette, as a starting palette.

## What's new

1. **Editor.** A 45/90 snapping grid, drag stations, draw lines through them,
   undo/redo, save/load (JSON).
2. **Shared track.** N lines along one path need consistent parallel offsets
   through bends and junctions, plus interchange bars spanning them. This is the
   hard part of any metro map tool, and the one FDTJ's look depends on most.
3. **Labels.** Automatic placement with manual override, wrapping, badges.
4. **Export.** SVG first, then PNG; PDF later.

## Cities: Skylines

- Start with manual drawing.
- Importing lines from a save needs a game mod. Check what existing mods export
  before planning around it.

## First slice

1. Web app. Canvas or SVG editor with grid snapping and stations + lines (single
   line per segment).
2. FDTJ line, outline and marker rendering, plus roundels.
3. SVG export.
4. Then shared-track offsets, then labels.

## Open questions

- Renderer: SVG (simple export) or WebGL (reuse the map renderer)?
- Scope of "FDTJ-style" without FDTJ's sign-off: generic "Jakarta-inspired" theme?
- Other themes later (TfL-like, Tokyo-like), or FDTJ only?
