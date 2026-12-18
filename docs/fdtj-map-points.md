# Authoring FDTJ map tap-targets (`points.json`)

**Status:** Rail (`KCI-`/`MRTJ-`/`LRTJBDB-`/`LRTJ-`/`HUB-`) and **all TransJakarta
BRT corridors** are done and verified — 385 points as of 2026-08 (this count
keeps growing with retiling/hub/APCGK additions; check `points.json` directly
if precision matters), and **every GTFS halte code is reachable from a tap**.
The 15 directional `Arah …` pairs share one drawn marker each: the partner code
rides along as `<code>-b` with a `station` field (see *One halte drawn twice*).
Non-BRT TJ services: TODO.

`apps/web/app/data/points.json` holds tap-target shapes, consumed by
`app/routes/map.tsx` → `app/lib/map-renderer.ts`. The map is a **schematic**
(TfL-style, not geo-accurate) — read positions **off the drawing**, never from
GTFS lat/lon.

**Do not move this file back under `public/`.** It lives in `app/` so that
`map.tsx` can import it as `../data/points.json?url`, which makes Vite
content-hash it into `/assets/`. Files in `public/` are copied verbatim under
stable names, and a stable URL cannot be cached correctly for a file that
changes every time a tap target is edited — edits would ship to the origin but
never reach users, pinned behind the service worker and a one-year `immutable`
header. The tiles beside it (`public/maps/fdtj/`) stay put: those really are
immutable between map releases.

**The Android app reads stable copies.** An installed app can't follow a
content hash, so the web build also emits this file, `label-points.json`,
`map-lines.json` and `map-corridors.json` under `/maps/fdtj/` (`appMapData` in
`vite.config.ts`), revalidated every five minutes (`public/_headers`). Edit
`app/data/` as usual: a web deploy ships the change to the app too, with no app
release. The app only takes a copy that parses, names real stations and carries
the same `version` as the `manifest.json` it is drawing; otherwise it keeps the
last good one (first launch: the copy bundled into its build), so a bad edit or
a points edition paired with the wrong tiles never breaks its taps.

## Point shape

```jsonc
{ "id": "TJ-H00014P", "ax": 3320, "ay": 5040, "bx": 3320, "by": 5040, "r": 14 }
```

`ax,ay → bx,by` is the capsule centerline, `r` the half-width (`Point` in
`map-renderer.ts`); `ax==bx && ay==by` is a dot. Coords are world/viewBox space
`0 0 9513.57 6726.88`. `cr` = optional corner radius (hubs only).

## id → station

`map.tsx` splits the id on the **first hyphen** → `/stations/{operator}/{code}`.
A TJ point is `TJ-<code>`, where `<code>` is the GTFS **`location_type=1` parent**
stop_id (`H…P/S/C`) — the same codes `apps/api/src/db/data/topology.tj.ts` uses.
Names ↔ codes: `stops.txt` in `file_gtfs.zip` (repo root). The **map is
authoritative** for which halte sits where; the feed is only the name→code
dictionary (e.g. the map draws Monas `H00131P` on K1 where the feed routes via
Petojo `H00170P` — follow the map).

### One halte drawn twice — the `station` field

`id` is the **unique key for a drawn shape**, not the station. A few haltes are
drawn in two places, so each shape needs its own `id` while both resolve to the
same station. Optional `station` carries the real `OPERATOR-CODE`; the resolved
station is **`station ?? id`** (`pointStationId()` in `map-renderer.ts` — use it
anywhere station identity matters, never raw `p.id`).

Convention: extra dots suffix the station id with `-b`, `-c`, …

The same field covers the inverse case: **directional halte pairs**. TransJakarta
splits 15 haltes into two rows (`… Arah Utara`/`… Arah Selatan`, 32–168 m apart)
but the map draws **one** marker. Both codes now point at that marker — the
drawn one as the plain id, its partner as `<code>-b` with `station` set — so
either direction resolves from a tap. Web-side, `utils/directional-stations.ts`
folds the pair into a single search result carrying the **union** of both sides'
lines (12 of 15 pairs serve different line sets, e.g. `7R` stops at Kali Grogol
only northbound, so picking one side would hide routes).

```jsonc
// primary — station parsed from id, as always
{ "id": "TJ-H00037C", "ax": 6390, "ay": 4200, "bx": 6390, "by": 4200, "r": 14 }
// second dot for the SAME halte
{ "id": "TJ-H00037C-b", "station": "TJ-H00037C",
  "ax": 6216, "ay": 4309, "bx": 6216, "by": 4309, "r": 14 }
```

Worked example: **`11-13 10-15 Flyover Jatinegara`** is drawn as a teardrop on
the K11 line at (6390, 4200) *and* a bar at (6216, 4309); the bar's right end and
the teardrop's tail join behind the label, so it is one halte in two places. Both
are tappable and both open `/stations/TJ/H00037C`.

Second case: **Tanjung Priok** (`H00240P`) sits on the `10-1 12-22` `○○` pair at
(6144, 1421–1447) *and* on a separate circle at (5977, 1492) terminating the
corridor-10H stub to the west. The label's route badges (`10 10D 10H 12`) are the
tell that more corridors serve the halte than the pair has circles.

Beware the neighbours — four distinct haltes cluster within ~400 units and are
easy to mix up: `5-16 Bali Mester` (`H00148P`, `▽` at 5829,4306), `5-17 11-15
Jatinegara` (`H00082P`, `▽▽` at y=4391), `11-14 Stasiun Jatinegara` (`H00225P`,
circle at 5986,4200 under the `C15` roundel), and Flyover Jatinegara (both dots
above). Match by the **leader line** from the label to its marker — proximity and
a shared name both mislead here, and zoom in far enough to see which shapes
actually connect.

## Pixel → world

Re-fitting moved markers after a new edition is automatic: see `docs/map-update.md`.
For hand plotting, `@2x` tiles are exactly **2 px/world-unit**. The grid is in
`public/maps/fdtj/manifest.json` (8x8 today, 1189.19625x840.86 world per tile):

```
origin: x0 = c*tileSize.w,  y0 = r*tileSize.h   (c=col, r=row)
world  = origin + px_@2x / 2
```

Sanity-check a known rail point first (e.g. `MRTJ-BHI` = 3635,3494 on the M13 marker).

## Shapes

- **Stack of markers** (`○○`, or `○○△▽△` like Monas) → capsule spanning the two
  extreme marker centers, oriented along the row. Precedent: Manggarai `KCI-MRI`.
  A stack belongs to **one** halte — it is that stop's glyphs across the corridor
  lines it serves. **A black connector joining two glyph clusters is an interchange
  link between two different haltes, not one big stack**: e.g. the Kuningan elbow
  carries Underpass Kuningan (`○▽` at ~4214,4820) at one end and Simpang Kuningan
  (`○◁` at ~4304,4890) at the other — 304 m apart in reality. Give each end its
  own point; never let a capsule cross the connector. Same for the Velbak/Kebayoran
  elbow and the Jatinegara bar.
- **Single marker** → dot.
- **Radius:** `r≈12`; black pills/loops (e.g. Dukuh Atas) `r≈14` — match the shape.
- Hug the markers; don't overshoot.

## Reading marker centres

**Do not eyeball centres off the grid ruler.** Reading a coordinate by eye inside
a thick marker ring is unreliable — it lands on the ring's *top edge*, ~25 world
units high, and a wide-zoom overlay still looks correct. Detect the centre
instead: flood-fill the near-white disc inside the ring (a component that doesn't
touch the crop border), filter by radius/aspect/fill, and take its centroid.
Marker discs are **r≈8.9 world units**; hitbox `r` is 12 (14 for black
pills/bars/loops). Triangle glyphs (△/▽/▷) fail the circularity filter — drop
the aspect/fill constraints to get their blob centroid.

Verify every point with a **tight** overlay crop (a few hundred world units
tall): the shape must sit *concentrically on* its marker, not above or beside it.

## Workflow

Helpers are throwaway scratchpad PIL scripts (grid / fine-crop / overlay). Loop:

1. **Grid overlay** a tile crop (world-coord ruler); read marker centers, convert.
2. **Fine-crop** (5–7×) dense clusters to nail endpoints + orientation.
3. **Verify overlay** — draw the shapes back on the map, eyeball every one, iterate.
4. **Write** — append to the end of `points` (match 4/6-space indent, pure add;
   leave existing lines and `version`/`manifest.json` untouched).
5. **Validate** — JSON parses; `len(points)` and ids unique.

Final human check: `/map?author=1` (dev) renders all hitboxes. Author mode
hydrates from `localStorage['fdtj-author-points-v1']` first, so clear that key to
see edits made directly in the file. Its Export button downloads a file named
`points.json` — that belongs in `apps/web/app/data/`, not `public/maps/fdtj/`.

## Koridor 1 — conventions set

- **Directional-split haltes:** two points when the map draws two distinct
  direction markers (1-2 → ASEAN `H00265P` on the `▷`, Kejaksaan Agung `H00266P`
  on the `▽`); one point when it's a single `○○` marker (Kebon Sirih = `H00268S`).
  Where one marker serves two codes, the **lower corridor-label number wins** and
  the sibling goes unplotted (see the 15 codes listed under *Status*).
- **Match haltes by NAME, never by the corridor-label number.** The map's printed
  numbers routinely disagree with the feed's stop order (a stop listed as `4-13`
  may be drawn `5-13`), and similar names are entirely distinct markers —
  `Flyover Jatinegara` (`H00037C`) vs `Stasiun Jatinegara` (`H00225P`) vs
  `Jatinegara` (`H00082P`) vs `Bali Mester` (`H00148P`) all cluster within ~400
  units (see *One halte drawn twice* for their exact positions).
  Confirm a candidate by checking that its neighbours along the drawn line are the
  adjacent haltes in the corridor.
- **A shared number is NOT evidence of a shared marker.** The marker drawn
  `9-25 12-25 Penjaringan` is Penjaringan only — both numbers are its own (stop 25
  on K9 *and* on K12). Bandengan `H00007P` is a separate `◁` glyph at
  (3109, 1918) labelled `12-24`, ~1.7 km away in reality. Note the map's K12
  numbering runs one *behind* the feed's near the corridor end (feed `12-25` =
  Bandengan, drawn `12-24`). Two codes only share a marker when the drawing shows
  a single glyph for them — verify with GTFS lat/lon before merging any pair.
- A code the API doesn't yet serve on a corridor can 404 at `/stations/TJ/<code>`
  until seeded — expected, not a blocker.

See also `docs/tj-gtfs-import.md` (feed) and `platform-codes.md`.
