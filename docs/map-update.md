# Updating the FDTJ map to a new edition

One command, run from `apps/web`, with the new PDF dropped at the repo root:

```
pnpm map:update "2026-12 Peta Integrasi Jakarta FDTJ Web.pdf"
```

The edition (`2026-12`) is read from the filename; pass `--version=` if the name
doesn't start with one. It never commits, never stages the PDF and never deploys.
Read `scratch/map-update/<edition>/report.md` when it finishes, settle what's under
**Needs attention**, then run the full test suite and commit.

Prerequisites: `pdf2svg` on PATH, and Playwright's Chromium
(`pnpm exec playwright install chromium`). No Python. The PDF is read with the
`mupdf` npm package (the engine PyMuPDF wraps; AGPL, build-time only, nothing ships).
If mupdf ever needs to run for users (a worker, the browser), swap
`scripts/lib/map-pdf.ts`, the only file that imports it, to `pdfjs-dist`
(Apache-2.0), then re-check label-points against the committed file.

## What it does

| step | what | automatic |
|---|---|---|
| `preflight` | PDF, tools, MediaBox. A MediaBox change aborts: every coordinate is void | yes |
| `tiles` | `build-map-tiles.ts`: tiles, rasters, manifest, `TILE_BUILD` stamp | yes |
| `skeleton` | `build-map-skeleton.ts`: `map-skeleton.json` + `map-corridors.json`; `build-map-roundels.ts`: `map-roundels.json`; `build-map-dark.ts`: the dark and black tile sets, `DARK_TILE_BUILD` stamp | yes |
| `palette` | pairs old and new strokes by position; rewrites shifted hexes in `map-*.ts` sources and tests | yes, refuses on conflicts |
| `points` | checks every `points.json` marker, refits moved ones, bumps its version, syncs `FDTJ_ANCHOR_*`, `FDTJ_PREVIEW_*`, `FDTJ_SPAWNS` | sure moves only |
| `labels` | `build-label-points.ts`: label tap-targets from the PDF text layer | yes |
| `lines` | `build-map-lines.ts` against PROD (map-lines tracks prod) | yes |
| `verify` | map test suites, plus a pixel diff of old vs new rasters | yes |

Before overwriting anything it snapshots the current edition to
`scratch/map-update/<edition>/before/`. Re-runs reuse that snapshot (it is the true
"before"); `--resnapshot` retakes it. `--from=<step>` resumes, `--only=<step>` runs
one step, `--api=<url>` points station lookups and `lines` elsewhere.

## How points are refitted

A marker is a white disc enclosed by ink; `scripts/lib/map-discs.ts` finds them by
flood fill, never by eye (eyeballed centres were ~25u off). Per point, and per end
of a capsule:

- **unchanged**: a disc is still within 4u of the stored coordinate. The entry is
  left byte-identical.
- **not checkable**: no disc in either edition (faded LRTJ discs, `HUB-*` pills,
  black bars). Listed, never touched.
- **moved**, by the first rule that is unambiguous:
  1. `number`: the station's roundel numbers from the API (`B20`, `AB01`) found
     stacked in the PDF text, case-sensitive (`B24` Cilebut is not `b24` Cibinong).
     Two numbers make a capsule.
  2. `shift`: every old disc of the point reappears, same size, by one common offset
     (a whole halte stack sliding sideways).
  3. `set`: a two-disc point whose two same-size discs nearby now form a new shape
     (a stacked pair redrawn as a pill).
- **manual**: anything else. Left as is, flagged with old/new crops in
  `scratch/map-update/<edition>/points/`.

A disc another point already sits on is never taken. The "before" side is read from
the snapshot's `@2x` WebP tiles; the "after" side from the PDF at 4 px/unit.

## What stays manual

- New stations, or stations removed from the map (e.g. a retired one): add or delete
  the `points.json` entry, then `--from=labels`.
- Anything under **Needs attention**: manual points, palette conflicts, failing tests.
- `FALLBACK_NAMES` and `OUTLINED_SUBTITLES` in `scripts/build-label-points.ts`.
- A remote D1 or `API_VERSION` change, if station data changed with the map.
