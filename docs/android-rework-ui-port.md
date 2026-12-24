# Porting the web's rework-ui to Android

**Status:** in progress on `feature/android-app`. Settings done (3a93b03a),
P0 foundations done (09ff8f74), P1 home feed done (51db221f), P2 station page
done (e5ebbe0a), P3 timetable done (e22be306), P4 line and hub pages done
(a5567108), P5 Temukan done (fafffd1c), P6–P8 to go. Companion to
`android-app.md`.

## Context

The web's rework-ui (PR #166, merged into `feature/android-app` as 597ef83c)
redesigned every mobile surface. Until then Android matched the web screen for
screen, so the PR's diff (`git diff fa39676e^1 fa39676e`) is exactly the work
left to port.

**The rule: no drift.** Copy, sizes, colours, layout, ordering and helper
rules come from the web verbatim. Where something can't be carried over as
written, or the choice would be the porter's, it goes on the
[Questionable](#questionable-listed-not-decided) list and is raised with the
owner. It is never quietly decided. Until an item is answered, the default is
the web's literal behaviour where possible; otherwise Android stays as it is.

## How every phase is done

1. **Read before writing.** Read every web file in the phase in full, plus its
   PR diff (`git diff fa39676e^1 fa39676e -- <file>`), to see what changed and
   what stayed.
2. **Map exactly.**
   - Tailwind becomes dp/sp: px-4 = 16, py-3.5 = 14, text-sm = 14/20,
     text-3xl = 30/37.5, and so on.
   - Web colours map to `core/ui/.../theme/Palette.kt`. A Tailwind shade that
     is missing there is added as a light/dark mirror pair.
   - Strings are copied verbatim into `strings.xml`, including content
     descriptions from `aria-label`/`sr-only`.
3. **Port helpers with their web tests.** Pure TS helpers become Kotlin, and
   the web's `*.test.ts` cases are ported one for one into JUnit, so the rules
   can't drift apart later.
4. **Delete what the web deleted.** If the web removed a component (the route
   bar, the mode toggle, …), Android's copy goes too.
5. **Check side by side.**
   - Run the web dev server (`wsl -e bash -lc 'pnpm --filter web dev'`) at a
     412 px viewport.
   - Screenshot the same screen and data on the Pixel_10 emulator, light and
     dark.
   - Fix any difference that isn't on the Questionable list.
6. **Report, then commit.** One commit per phase, made once the owner
   approves. Push only when asked.

## Phases

### P0 · Foundations — done (09ff8f74)

- **Constants** (`core/common/.../constants/`):
  - `LineDirections.kt`: `LINE_DIRECTIONS`, `LINE_DIRECTION_SECTIONS`,
    `lineDirectionsAt`, `DEPRIORITIZED_LINES`, `deprioritizeLines`.
  - `Sponsors.kt`: now the web's exact-name `STATION_SPONSORS` and
    `splitSponsor`. The old suffix match had drifted.
- **Helpers ported with their tests:**

  | Web | Android |
  | --- | --- |
  | `line-card/compact.ts` | `feature/station/api/.../domain/CompactDirections.kt` |
  | `timetable-content/grid.ts` | `feature/station/impl/.../timetable/TimetableGrid.kt` |
  | `line-strip/summary.ts` | `feature/line/impl/.../domain/LineSummary.kt` |
  | `utils/oklch.ts`, `sheet-tint.ts`, `line-header-tint.ts` | `core/ui/.../color/LineTints.kt` |
  | `amenity-groups.ts`, `exit-signs.ts` | `AmenityGroups.kt`, `ExitSigns.kt` |
  | `sortMixedLinesForDisplay` | `LineOrder.kt` |
  | `service-day.ts` per-minute dedupe | `ServiceDay.lastDepartures` |
  | `departureSortKey` | `DepartureBoard.kt` |

- **API models:**
  - `openapi/commute-internal.json` was regenerated
    (`pnpm --filter @commute/api openapi:internal`), so line stations carry
    `transferLines` and fare legs carry `continuesAs`.
  - A cached line from before the change that no longer parses is dropped and
    fetched again by `QueryClient.load`.
- **core/ui:**
  - `PageHeader.kt`: `PageHeaderScaffold`, `PageTitleBlock`, `CompactTitle`
    and `barProgress`.
  - `PageTitleSkeleton`.
  - `ConnectedButtonGroup.kt`: 3 dp gaps; 24/8 dp corners, 4 dp when pressed;
    the saved pin 5 dp apart.
  - The easing (`IosSpringEasing`) and entrance animations already existed.
- **Pulled forward from P1:** the halte frequency list follows the web's
  rework ("tiap ~N mnt" pill, bare hours behind a clock, arrow-led direction
  rows, "Koridor N"). It has not yet had its side-by-side check.
- **Not ported, on purpose:**
  - `LOOP_TRIP_ROTATIONS` and `THROUGH_RUNNING`: only the API reads them.
  - `getAccessibleForeground` and `contrastRatio`: nothing on the web calls
    them.
- **Moved to later phases:** the recents `at` stamps with `mergeHistory` (P5)
  and `buildFareOriginPath` (P2). They only matter for those screens.

### P1 · Home feed — done (51db221f)

- **Web sources:** `routes/home.tsx` (phone branch), `line-card/index.tsx`
  (compact mode), `frequency-card/index.tsx`, `saved-route-card/index.tsx`,
  `nav-buttons/*`.
- **Station card header:**
  - The name at xl bold, with the sponsor under it at xs slate-600, and a
    chevron.
  - No "Stasiun/Halte" prefix, except in the screen-reader label.
- **Compact `LineCard`:**
  - One row per curated direction (`compactDirections`): the soonest train,
    or up to 3 when a direction has several termini.
  - "Udahan, mulai lagi …" rows, and the platform pill.
- **The rest of the feed:**
  - Lines in `deprioritizeLines` order.
  - The skeleton: h-60 per line, at most 3.
  - The reworked saved route card, the empty state, and the rail cards.
- **Outcome:**
  - Station title: name 20/24 bold on one line, sponsor 12/16 semibold
    slate-600 under it, caret 16 slate-500; read as "Stasiun X"/"Halte X".
  - Compact `LineCard` (`compact = true` on home): curated direction rows,
    multi headers, "Udahan, …" rows, platform pills; full boards use
    `mergeDirections` headers. Lines in `deprioritizeLines` order; skeleton
    240 dp per line (64 dp for a halte), at most 3.
  - Pair title stacked (origin, then an arrow in the lead ride's line colour
    and the destination), in the feed and in the stuck bar.
  - Saved route card: a stone-100 box holding one `JourneyOptionRow` (ported
    now for reuse in P6). When the route has ended for the night it shows
    "Udahan, mulai lagi …" over the first trips after the restart.
  - Empty state at the web's smaller size. Rail cards are read by their face
    (no own labels), as on the web; the baseline-profile selectors follow.
  - Missed in P0, picked up here: the reworked SM roundel (3.5 dp ring,
    12.5/10 letter) and the letter centred on PT Sans's cap height in every
    roundel.
  - Fixed on the way: a two-line title (one with a sponsor) settling into the
    stuck bar while scrolling up kept the push's first offset, about 48 dp too
    high. The push now moves the title by placement, not by layer translation.
  - Checked side by side against the web at 412 px, light, on the same five
    stations and a Manggarai → Bogor pin; the measured sizes match.

### P2 · Station page (and the map's station sheet body) — done (e5ebbe0a)

- **Web sources:** `station-content.tsx`, `routes/station.tsx`,
  `station-actions.tsx`, `station-jump-bar.tsx`, `station-exits.tsx`,
  `last-departures/`, `density-badge/`, the full-board `line-card`.
- **Header:**
  - `PageHeader` with the line-tint scrim and MD roundels as the eyebrow.
  - The crowd badge under the name.
- **Actions:**
  - A connected pill row: OTW, Jadwal and the pin. TJ gets OTW only.
  - OTW slides the row into Dari Sini / Ke Sini / X (300 ms, ios-spring).
- **Boards:** full `LineCard` with curated direction headers
  (`mergeDirections`), followed by the reworked `LastDepartures`.
- **Jump bar:** a sticky chip row (Fasilitas / Pintu Keluar / Integrasi) that
  scrolls to each section and lights the current one.
- **Sections:**
  - The amenity tile grid.
  - Exit signs as the board prints them.
  - "Buka di Google Maps", Integrasi, the Bekasi Timur memorial, and the
    retired, unserved and offline notices.
- **Outcome:**
  - The page is `PageHeaderScaffold` + `PageTitleBlock`: MD roundels as the
    eyebrow (a deck that overlaps from 5 lines, `StationRoundelRow`), the
    crowd badge under the name, SM roundels in the compact bar.
  - `StationActions` is the connected OTW / Jadwal / pin row; OTW slides it to
    Dari Sini / Ke Sini / X. `onOtw` now carries the end (`OtwEnd`, in
    `core/common`) on the page, the map sheet and the hub; the map's OTW pins
    the chosen end and arms the other, as `handleSelectDeparture` does.
  - Line cards follow `deprioritizeLines`, 8 dp apart, with the station code.
    Last trains: earliest last train first (an after-midnight one counts as
    latest; test ported), SM roundel header, "via" in small slate, the last
    time as a line-coloured chip.
  - Jump bar: a list item that pins under the compact bar. A section is lit
    once its own top (past its gap) reaches the bar's bottom; Pintu Keluar
    counts from its wrapper, 32 dp sooner, as on the web. Taps land each
    heading 48 dp under the bar.
  - Fasilitas is the two-column grid with variants and the blue wheelchair
    mark; exits are yellow signs with an inverse badge and connection pills;
    Integrasi's exit directions use inline exit badges.
  - The map sheet keeps `StationHeader` (open page + close) until P7; its pin
    moved into the action row.

### P3 · Timetable page — done (e22be306)

- **Web sources:** `routes/timetable.tsx`, `timetable-content/index.tsx`.
- Direction tabs named by `directionName`.
- Hour blocks, with destination letter marks for every destination but the
  most frequent.
- The old `TimetableSections.kt` goes once the screen switches over.
- **Outcome:**
  - The page uses `PageHeaderScaffold` + `PageTitleBlock`: MD roundels (a
    plain wrapping row, no deck, as the web's list), the name, "Jadwal
    Lengkap" under it; SM roundels in the compact bar.
  - Tabs: one per line and direction (`buildGroups`, then
    `deprioritizeLines`), the picked one tinted at 15% and ringed 1.5 dp in
    its line colour. The row pins under the compact bar like the station
    page's jump bar.
  - Panel: line name over the arrow and direction, the platform chip, the
    "Tanpa tanda" legend, "Tampilkan / Sembunyikan jam sebelumnya" folding
    the hours fully gone, then the hour grid; the next departure filled in
    the line colour, pulsing within a minute of leaving.
  - The line filter and the open-at-soonest scroll are gone, as on the web.
    `TimetableSections.kt` and its test are deleted; the baseline profile
    taps the second tab instead of the filter.

### P4 · Line page and hub page — done (a5567108)

- **Line page:**
  - Header band from `lineHeaderTint`, with the summary "A – B".
  - Rows top-aligned, with transfer roundels split into rail and TJ ("+N").
  - The FDTJ node.
- **Hub page:**
  - Operator tiles inline with the title, with Arah pills below them.
  - The last side picked is remembered per operator.
- **Outcome:**
  - Line page: `PageHeaderScaffold` + `PageTitleBlock` with the MD roundel as
    eyebrow, the operator, then the "A – B" summary; SM roundel in the compact
    bar. A skeleton title until the line loads, as the web's
    `isLoading={!detail}`.
  - Strip: the web's line-strip geometry (rail 10 dp, TJ 14 dp, 52 dp gutter,
    32 dp nodes with the line letter over the number, an 8 dp dot on TJ),
    top-aligned rows, names wrapping. Transfers: rail roundels open their
    line, TJ sorted and capped at 3 (2 in a loop) with "+N", not tappable.
    Each roundel keeps the web's 29.6 px list-item height (a 24 px roundel on
    a text baseline), so rows space as on the web.
  - Branch ramp ("arah X" pill, the rail running on behind it) and the loop
    ring with its two-column cells, as the web's `BranchRamp` and
    `LoopSection`. The strip's skeleton is the web's.
  - `LineStrip`: tails drop stops already on the trunk, and an empty tail
    goes (TJ 1's tail is now ASEAN alone); a stop is emphasised for a rail
    transfer, not for TJ alone. Tests ported.
  - Hub page: operator groups (mode icon + uppercase operator, a stone box of
    rows: name, sponsor, SM roundels, chevron); mode glyphs in the compact
    bar. A place hub's page is the member station's page under the hub's own
    title block (tiles, pills, the member's roundels), through the new
    `StationBody.Page` + `StationPageHeader`.
  - `RoundelList` / `StationRoundels` moved to station/api so the hub shares
    the station header's roundel deck.
  - Checked side by side at 412 px against the local API: Lin Bogor (rows,
    transfers, Nambo ramp), Lin Cikarang (loop), Dukuh Atas, Pancoran (place
    hub). TJ corridor strips are reached only from the map; not checked on
    device.

### P5 · Temukan (search) — done (fafffd1c)

- The mode toggle goes (`mode-toggle.tsx` and `utils/search-mode.ts` were
  deleted on the web), and so does Android's `SearchMode`.
- **Route selector:** the search bar becomes the Dari/Ke selector on demand.
- **Pinned stations:** a sideways row of tinted tiles, plus a pencil to
  Disimpan.
- **History:** one merged list of stations and routes, newest first, with the
  OTW pill on station rows.
- **Ranking:** from `rank-searchables.ts`, with the row entrance stagger.
- **Outcome:**
  - `SearchModeRepository` deleted with its datastore. Recents and recent
    routes carry an `at` stamp; `mergeHistory` interleaves them newest first,
    unstamped entries last (the web's history tests ported).
  - Temukan: title row, the round search bar with the OTW pill, Disimpan as a
    snap-scrolling row of 144×96 tinted tiles with the pencil overhanging its
    line (-m-2), "Terakhir Dicari" with Hapus, Daftar Lin grouped by operator
    in one stone box. Rows sit in the shared stone box (`searchBoxRow`); station
    rows carry OTW and pin, OTW opening "Dari Sini" / "Ke Sini".
  - Route mode: the bar becomes the Dari/Ke card with an armed end; the list
    fills it (stations that can be an end only), history drops pairs once an
    end is set, and the hint names the armed end. Both ends set, the answer
    shows under the card, which folds into the pair's summary over the first
    stretch of scroll and snaps to the nearer end (300 ms, iOS spring).
  - Journey api's `OtwPanel` seam is replaced by `RouteFinder` (state,
    selector, answer); route mode reuses `JourneyViewModel`.
  - `Route.Otw` is now its own Cek Tarif page (the web's `/fare`): title row
    with pin, share and close over the fare panel. The answer's footer is
    "Buka halaman tarif" plus the route pin.
  - Haptics where the web calls `haptic()`: pins, OTW, Dari/Ke Sini, pick,
    recent pair, OTW pill.
  - Checked side by side at 412 px (idle, results, OTW row, route mode armed,
    picking, answer, fold in landscape, Cek Tarif). Box sizes measured from the
    web's DOM; a 2 px border adds to a box's size on the web, so the padding
    inside bordered buttons is 2 dp more on Android.

### P6 · OTW / Cek Tarif — done

- **Deleted, as on the web:**
  - `RouteBar.kt`.
  - `CriteriaSheets.kt`, replaced by the criteria settings sheet.
- **Option rows:** the folded pair header, option rows with `ProportionBar`,
  and `JourneyChain`.
- **The detail as step cards on one rail:**
  - Ride cards carry departure tiles on their top edge.
  - Walks run off-card on a dotted rail.
  - Exit rows, `CHANGE_HINT_COPY` and `continuesAs`.
- **Station fields, picker and OTW shortcuts:** the reworked versions.
- **Trip page:** Android's `TripScreen` checked against the web's trip detail.
- **Live trip page** (no web counterpart; 2026-12-24): `TripSteps.kt` sets its
  stops as the same step cards, keeping what's live: the rail grey behind the
  rider, the chevron, the yellow next stop, times against the timetable, and
  long rides folded.
- **Outcome so far:**
  - Domain: `Ride.continuesAs`, `Ride.changeHint` (`ChangeHint`),
    `Transfer.fromExitName/toExit/toExitName` mapped from the API;
    `tileLeadOf` (now / minutes / clock) with tests. `RouteBarSegments.kt`,
    `BoardingLines` and their tests deleted; `LegLine` kept in `LegLines.kt`.
  - `JourneyCards.kt` ports `journey-cards.tsx`: `JourneySummary`, departure
    tiles (tap re-times the legs after), ride / walk / change / exit steps on
    one rail, the pin card. `FareResultCard.kt` ports the options box
    ("N pilihan rute", token legend) and `JourneyDetail` (resumes notice,
    recap, Rincian Tarif, the October 2026 disclaimer).
  - Deleted with the web's removals: JourneyTimeline, JourneyDetail (old),
    JourneyCard, JourneyResult, RouteBar, DeparturePicker, CriteriaSheets.
  - `FarePanel`: FoldedPair (names, settings, caret) unfolding to
    `FareFields` (Dari/Ke, straddling swap, attached `CriteriaBar`) with
    "Lipat"; PickBothHint; `FareResultSkeleton` traced from the web's (also
    the trip page's loading state); the amber error box.
  - `CriteriaBar` rewritten as the web's attached bar (three segments plus
    departure, rose when changed) opening the settings sheet (segmented
    payment and modes, walking tiles) or the departure sheet (day chips,
    hour and minute wheels on a white band, −15 / Sekarang / +15 / +1 jam,
    Atur). Temukan's selector footer uses it attached.
  - `CommuteBottomSheet` takes the web's sheet shell: 24 dp corners, grabber,
    20 sp bold title, 32 dp stone close circle (`SheetCloseButton`).
  - Station picker restyled: pill search field, "Sering dipilih" stone chips,
    one stone list box with white 2 dp rules, name + operator rows with
    roundels at the end, the selected row rose.
  - Trip page: `JourneySummary` and `JourneyDetail`; the route bar and
    subtitle are gone. Its actions are the station page's connected group
    (OTW!, map, share, then the pin, apart once saved). Its header, on the
    user's call (2026-12-20), puts the route as the title: back, the pair's
    names at the page-title size with the first ride's arrow, close.
  - Arrows set in text follow the font scale (`Dp.textScaled()`), as the web's
    rem sizes do; in plain dp they outgrew small text. The destination pin is
    16 dp in its 24 dp node, not the web's 20, which crowded it (2026-12-24).
  - Synced with the web's OTW of 2026-12-24: the best car position
    (`CarPositionHint.kt`, `CarPosition.kt`), a mark on the rail for every
    door, the way out on the ride's own card, the rail solid grey inside a
    station and dotted outside, nodes level with a name's first line, and
    "Jalan kaki aja" for a journey with nothing to ride. See #84.
  - 19 strings the old screens used removed.
  - Checked side by side at 412 px, light and dark: folded and unfolded
    pair, options list, trip detail, settings sheet, departure sheet, picker
    (quick picks, query results). Fixes from the check:
    - Departure tiles stretched to their 7rem cap: a `fillMaxWidth` the
      web's `w-full` doesn't mean. Tiles now take their content's width.
    - In dark, `Paper` is the stone colour itself, so the selected segment
      and the wheel band vanished: both take `surfaceContainerHighest` there.
      The picker's 2 dp rules take `PageGround` (the sheet's white), which
      also stops them filling the last row's rounded corners.
  - The web's long-name truncation in the unfolded fields came from the
    iframe's desktop scrollbar (15 px), not the layout.

### P7 · Map (phone)

- **Sheet:**
  - A floating tinted header.
  - OTW, pin and Jadwal dock above the sheet and morph into the page's action
    row at full height.
- **Route chip:** `MapFareChip`, which opens into the OTW sheet.
- **Chrome and transitions:**
  - The recentre and about buttons fade.
  - Map → home shrinks back into the home card.
- **Tap feedback:** a ripple and a cloth press, in the Vulkan renderer.
- **On the S23:** check the feel of all of the above.

- **Stages:** one commit each, in order, shown on the S23 and approved before the next.
  - **P7a · Sheet shell (done):** floating header, page rise, dock morph.
  - **P7b · Fare chip and OTW sheet (done):** the chip, the OTW sheet on the floating host,
    corner lift and knock, the chip's morph into the sheet and back.
  - **P7c · Home ↔ map transitions (done):** the card thumbnail, the zoom in from the card,
    the shrink back into it, and the skeleton draw. Perf on the S23 still to look at (P7e).
  - **P7d · Map surface (Vulkan) (done):** the tap ripple
    and the cloth press.
  - **P7e · Feel pass:** all of P7 on the S23 next to the web; then P7 is done.

- **P7a outcome (done, checked on the S23):** the station, line and hub sheets float their
  headers over the map and rise into their pages; the dock lands on the page row. Notes:
  - Contract in `core/ui/.../sheet/DetailSheet.kt`: `DetailSheetHost.Sheet(tints, pageMode,
    header(close), dock, body)` is called by each sheet (station, hub, line), and the map's
    `MapDetailHost` implements it. `SheetChrome` (`LocalSheetChrome`) carries the peek→full
    progress, read in layout/draw phases only. `Modifier.sheetMorph(key)` is the web's
    `data-morph` FLIP: header and page title pieces pair by key, each measured against its side's
    root, travel × progress, swap at p > 0.9995. `SheetPageTitle` marks the page side.
    `DockPill` + `Modifier.dockTarget(piece)` are the web's dock morph (`measureDock`).
  - Sheets: the station floats `StationFloatingHeader` + `StationDock`; the line floats
    `LineHeader` (no dock); a plain hub floats `HubFloatingHeader` (no dock); a place hub runs
    the member's station through `StationBody.Sheet` with the hub's header and title
    (`StationSheetHeader`) and the station's dock. The interim headers and the open-page
    buttons are gone (`StationHeader`, `HubHeader`, `HubPlaceHeader`, settling #21 and #37).
  - Anything driven by the rise reads the progress before any early return: a frame without a
    landing (a list row rebuilt after scrolling) would otherwise stop it following the sheet.
    Morph pieces and dock targets unregister only their own entry, for the same rebuilt rows.
  - The map host draws, bottom to top: scrim (black/35 × p), the sheet (`SheetColour` feather +
    dock slot centred 16 dp under its top + body lifted 32 dp × p, page title shifted by
    (p−1) × its height), then the floating header (scrim × (1−p), white band to the sheet top,
    page backdrop, compact bar × bar-p × p).
  - Geometry: peek 30 %. Full is the screen top in page mode, else min(90 %, screen − header).
    Android's `MapSheetState` physics stay (Material flick/commit, critically damped spring),
    as they were before the PR; the PR's release rules are listed, not grafted on.
  - Camera: `Viewport.insetTop` (the header) as `map-clamp-transform`'s `insetT`; bottom =
    peek + 8 dp dock reserve (`surfaceInset`).
- **P7b outcome (done, checked on the S23):** the fare chip, the OTW sheet on the floating host,
  and the chip's morph into it. Notes:
  - `MapFareChipBody` is the web's `ChipBody`. The map's corner buttons sit above the chip, and
    stay there while the sheet is up from it. With no pair, the "OTW" pill opens the sheet at
    its peek.
  - The OTW sheet calls `DetailSheetHost.Sheet(pageMode = false)` with the route's run of line
    colours (or the brand's). Its header is "OTW", with save and share fading in at 2p − 1, and
    the close. With a pair, save and share dock above it. An empty pair shows `OtwShortcuts`
    (settling #51). Opening a journey swaps in the plain sheet (#70).
  - Tinted boxes (`data-tinted-boxes`): `LocalTintedBoxes` makes the palette's stone/slate
    shades and journey's see-through stone shades black at the web's alphas.
  - The corner knocks out (opacity 0, scale 0.9, 200 ms) once the dock pills' top, or the
    sheet's top without them, passes the corner's foot.
  - The morph (`MapChipMorph`):
    - below the peek, `MapFareChipGhost` moves the chip's card and names onto the folded box
      (`chipTwin`) by q = height / peek, landing where the box sits at the peek; the box takes
      over at q > 0.9995;
    - it also runs back into the chip as the sheet closes, and the chip then shows at once;
    - a drag up from the chip (8 dp) pulls the sheet and settles it as the sheet's own drag.
  - The floating header (every map sheet) now fades and drops in over 300 ms as a sheet opens,
    as the web's `starting:` styles do.
- **P7c outcome (done, checked on the S23; perf left for P7e):** settles #14. Notes:
  - `MapCardLink` (core/ui, provided by the nav host) is the web's `cloneCardFace`: home's map
    card writes its thumbnail and card rects, radii and face (`NavRailCardFace`), and arms it on
    tap. `mapZoomMetadata()` keeps both screens for each other's animations.
  - `MapZoomTarget` draws the zoom, the paper fallback, the shrink and the fade off the map
    entry's enter/exit transition (so predictive back scrubs it); the screen isn't drawn while
    one runs. `MapZoomState` holds chrome (`chromeEnter`) until the stand-in fades.
  - `MapStandIn` is the frame: the session's last still snapshot (now a flow, kept in step), or
    the preview and tiles drawn once at the opening camera. `MapCardThumbnail` (map api) crops it
    about its centre, which is `cardZoom`.
  - The skeleton (`map-skeleton.json`, bundled) is ordered by the ported `orderSkeleton` /
    `orderStations` and drawn by `MapSkeletonCanvas` with the web's draw, settle and fade
    timings, on the first opening without a frame and on direct openings.
  - Ported tests: `MapMorphCameraTest`, `MapSkeletonTest`.
- **P7d outcome (done, checked on the emulator and the S23):**
  - `MapSurfaceImpulse.kt` is `map-surface-impulse.ts` 1:1 (springs, `pressRadius`,
    `surfaceFrame`, four at most), with `MapSurfaceImpulseTest` ported.
  - The renderer draws the frame into a per-slot offscreen scene only while an impulse is live
    and warps it onto the window with `surface.frag`, the web's `SURFACE_FS` with y flipped
    (centres in y-down pixels, light from (-1, -1)). The scene is let go the first frame after.
  - `MapController`: a finger landing on a station, a name or a hub presses (sized from the
    shape hit, `MapHit.shape`); lifting, a drag past 8 dp or a second finger lets go. A tap on
    empty map ripples. A tap that pressed doesn't ripple.

### P8 · Sweep

- The 404 screen, if Android has an equivalent entry point.
- The slate-500 → 600 contrast sweep.
- `aria-label` parity on every ported screen.
- A last side-by-side pass.

## Questionable: listed, not decided

Each item waits for the owner's answer. When one is decided, record the
decision here.

**Accepted as they are, 2026-12-24:**

- Android's extras: #26, #31, #34, #35, #52.
- The same look built another way (motion, missing blur, sheet movement):
  #2, #6, #17, #23, #28, #45, #58, #61, #62, #63.
- Dark mirrors and recipes: #1, #12, #18, #25, #29, #39, #54.

1. **Dark theme.** *The web has had one since 2026-12-24, its palette taken
   from this app's `DarkColors.kt` and `Palette.kt`, so it is now the
   reference for dark too.* Matched to it that day: dark line colours are
   lifted to lightness 0.5 as strokes, icons and text (`Color.lineStroke`),
   home's cards are `Paper` with a white/8 rim, the map card's map is
   inverted with its hues kept, the header's scrim (#12), and the map
   sheet's tint (26% of the line over `Paper`, under a thinner wash).
   Kept different on purpose: the white disc behind line arrows, the
   lighter neutral greys on the black theme, and the fare chip's band.
   The web leaves the branch ramp's curve and the loop's ring unlifted
   beside a lifted rail; Android lifts them all. Still to decide: inside a
   tinted map sheet the web's grey boxes and text turn white at an alpha on
   dark, where Android's keep the plain dark shades.
   Before that: the web had none. New colours get dark mirrors as settings
   did, but the scrim and tint recipes have no web dark version. Swept
   2026-12-23: the map card's wash, the map sheets with their floating
   headers and dock, and the chip ghost take the theme's ground instead of
   white; inset rings and the text halo mirror; bottom sheets sit one step
   above the page under a black scrim; on the black theme slate-100 to 300
   fills are neutral greys. The map artwork itself stays light.
2. **Backdrop blur.** The web blurs the page header bar, the home card headers
   and the jump bar. Android's Frost (Haze) can't blur over the map's
   SurfaceView, and settings has no blur either. For now: no blur, just
   white/90.
3. **Desktop-only pieces are skipped:** masonry, the desktop pane, the map
   rail pill, map search suggestions, the side pane stack, the `TemukanPanel`
   grid, and hover effects.
4. **Web-only pieces are skipped:** the PWA install banner, the prereg page,
   meta/SEO, the audit scripts, the lite build, and the browser-history model.
5. **Android-only screens with no web design stay as they are:** the active trip
   (its stops became the trip page's step cards on 2026-12-24) and finished trips, the PIDS boards, the card reader, onboarding, watch,
   widgets, Live Updates, the map-home prototype, the streets/debug map, "Di
   dekat kamu", and pull to refresh. They will sit next to restyled screens.
6. **Morph mechanics.** The web's FLIP, box-morph and dock morphs are DOM/CSS.
   Android rebuilds the same motion in Compose, with durations and curves
   copied.
7. **Cloth press and ripple** are WebGL-only on the web. Porting them to the
   Vulkan shader is real renderer work.
8. ~~**"Buka di Google Maps"**~~ Settled: Android opens the web's
   maps.google.com URL (checked 2026-12-24).
9. **TJ line pages.** Settled in P4: the web has the page but still never
   links it from line cards, Integrasi, strip transfers or the line sheet's
   exit link (only the map's line sheet opens one), so Android's TJ links
   stay off.
10. **The map-home prototype (Experimental)** reuses home cards and map
    sheets, so it inherits these changes. Its own layout stays.
11. ~~**Header bar edge.**~~ Decided 2026-12-24: the fade, everywhere. The web's
    `border-b border-slate-100` hairline is dropped; the station, timetable,
    line and hub pages and the map's sheets fade their list out over 24 dp
    under the bar (`Modifier.pageBarFade`), as settings does. Rows that pin
    under the bar (the jump bar, the timetable tabs) sit over the fade.
12. **Dark page header.** The scrim keeps its fields and hues but turns
    deep, over a denser ground. The web's own values since 2026-12-24
    (lightness 0.32, chroma × 0.8); before that Android's, 0.4 and × 1.4.
    The name uses plain text colour instead of `lineInk`.
13. **Phase moves.** Recents `at` stamps and the fare origin path moved from
    P0 to P5/P2 (see P0).
14. **Map card thumbnail.** The web's map card now shows the map itself under a
    white/85 wash: the overlay's first frame, so the morph zooms into it. It
    is tied to the morph camera (`cardZoom`), so it moves to P7; until then
    the Android card has no thumbnail. *Settled in P7c.*
15. **Route card skeleton.** On the web the pair title and its card load as one
    block. Android keeps the title as its own sticky row, so only the card's
    200 dp box is a skeleton.
16. **Route row tap.** The web opens `/fare?j=…` with the option picked.
    Android opens its own trip page for that journey, or OTW when there is
    none, as it did before.
17. **Sticky header frost.** The web's home headers are `bg-rose-50/20
    backdrop-blur-2xl`. Android keeps its existing frosted bar (Haze), which
    differs in tint and strength.
18. **Dark mirrors added in P1:** emerald-700 (the "N mnt lagi" lead) mirrors
    to emerald-300; the stone box and fixed chips keep their light shades.
19. ~~**Pre-existing test failure.**~~ Fixed 2026-12-24. `SavedStationsViewModelTest`
    "a halte's card refetches on the hour" still expected a halte's timetable to
    be asked for, which f920b65d stopped on purpose; the test was out of date.
20. ~~**TJ page has no pin.**~~ Decided 2026-12-24: a halte's page gets the
    pin, beside OTW. The web still gives haltes OTW only.
21. **Map sheet header is interim.** Until P7 the sheet keeps its own header
    (SM roundels, open-page and close) over the new body.
    *Settled in P7a:* the floating header replaces it.
22. **Loading title.** The web shows a skeleton title while loading. Android
    keeps the name it was opened with (search, home, map) and skeletons only
    when it has none, so the shared-element name flight still lands.
23. **Jump bar without blur.** The web blurs behind the bar; on the phone the
    bar's ground is opaque `PageGround`, so Android draws no blur.
24. **Integrasi roundels wrap.** Android keeps a FlowRow; the web's row does
    not wrap. Only differs for a transfer with many lines.
25. **Dark mirrors added in P2:** blue-700 (parking, wheelchair) mirrors to
    blue-300; exit signs keep their yellow and navy in dark.
26. **"Laporkan masalah" at the page end** is Android-only (the web has no
    such row on the station page); kept as before.
27. **Live mark before "N mnt".** The web shows a small live glyph before the
    minutes on some rows; Android has none. Board rows belong to the line
    card, which P2 leaves as P1 made it.
28. **Timetable tab row without blur.** The web's row is white/90 with a
    small blur; Android's is opaque `PageGround`, as with the jump bar (#23).
29. **Hour rule and now-hour tint in dark.** black/5 and black/3 on the web;
    Android uses the theme's ink at the same alphas so they still show on the
    dark ground.
30. **Timetable roundels before the station loads.** The route carries only
    the name, so the header's roundels and tint appear once the station is
    cached or fetched (usually at once, from the station page's fetch).
31. **"Data lama" notice.** Android also shows its outdated-board notice
    (with age) on the timetable and station pages; the web only has the
    offline one. Kept from before the port.
32. ~~**Line page needs the new API.**~~ Settled: production's
    `/lines/{op}/{code}` sends `transferLines` (checked 2026-12-24), which the
    line page requires.
33. **Line error title.** Android's own "Gagal Memuat Data" is dropped; the
    error state uses the shared default "Gagal Memuat Jadwal", as the web.
34. **Hub error and extras.** On error the web keeps the skeleton forever;
    Android keeps its problem panel with retry, the offline banner, and
    "Laporkan masalah" at the end.
35. **Line offline/outdated banner** above the strip is Android-only; kept.
36. **Line and hub loading title** keep the name opened with, as #22.
37. **Map line and hub sheets** keep interim headers until P7 (the line
    sheet's header now carries the web's pane header content).
    *Settled in P7a:* both float the web's page-mode headers.
38. **Place hub per member.** Switching operator rebuilds the page scaffold
    (keyed by member), so the scroll goes back to the top.
39. **Hub row dividers in dark** use `PageGround`, the web's white, mirrored.
40. **Board destinations wrap.** The web's full board truncates a long
    destination ("Dukuh Atas Bank Syariah Indone…"); Android wraps it, under
    the keep-sponsor-names-whole rule. Seen on Pancoran's Lin Cibubur card.
41. ~~**Route answer body is P6's.**~~ Settled by P6. Under the card, Android shows its current
    `FarePanel` (journey card, old option rows) until P6 ports the web's.
42. ~~**Criteria row inside the card.**~~ Settled by P6. The selector's criteria footer is
    Android's current chips; the web's attached CriteriaBar and its
    CriteriaSettingsSheet come in P6.
43. ~~**Cek Tarif internals are P6's.**~~ Settled by P6, except the OTW shortcuts (#51). The page keeps the old station fields,
    picker sheet and empty state. Android's "Lihat di peta" and "Rute
    terakhir" are gone from it, as on the web (the web's recent routes now
    live in the OTW shortcuts, P6). Their strings stay until P6.
44. **System back in route mode.** Back is the web's Escape only while an end
    is armed with both ends set (back to the answer). Otherwise back leaves
    Temukan, where the web's browser back would leave the page too.
45. **Fold mechanism.** The web folds with FLIP and CSS variables; Android
    reads the same progress in graphicsLayer and layout (see #6). Same
    distances, timings and curve.
46. **Search placeholder.** "Mau cari apa?" becomes the web's "Cari stasiun
    atau lin".
47. **Options open the trip page.** The web pages from the options to the
    detail in place; Android still opens its trip page, which carries the
    Android-only OTW! start, pin, map and share.
48. **A lone journey.** The web shows a single journey's detail straight
    away; Android shows its one option row, so the trip page (and trip start)
    stays a tap away.
49. ~~**Trip page back row.**~~ Replaced by the route-title header, the
    user's call; its back arrow always shows (the web's back shows only with
    more than one option).
50. ~~**"halte" for TJ.**~~ Decided 2026-12-24: kept. The ride summary keeps "N halte" on TransJakarta
    legs, Android's earlier fix; the web says "stasiun" everywhere.
    The owner will settle the web later.
51. ~~**OTW shortcuts.**~~ Settled in P7b: they show on the map's OTW sheet,
    where the web renders `otw-shortcuts.tsx`.
52. **Picker's Android rows.** "Pakai lokasi kamu" and "Pilih di peta" stay
    in the restyled picker; the web has neither.
53. **One sheet shell for all.** Restyling `CommuteBottomSheet` also changes
    the crowd badge, reminder and trip-upload sheets, which have no web
    counterpart.
54. **Tile and band tints in dark** use `themedTint`, which mixes into the
    dark card surface, as the web's dark theme now does.
55. **Walk-only recap line.** Dropped, as on the web.
56. **Shadows ported mechanically.** Every shadow is now a Tailwind v4
    level from `core/ui/ext/TailwindShadow.kt` (`shadow2xs` to
    `shadow2xl`), layer for layer at Tailwind's offsets, spreads and inks.
    Each layer is drawn on the canvas as CSS draws it (grown by the
    spread, dropped, blurred, clipped out under the shape), not with
    Compose's `dropShadow`: that renders into a bitmap padded by only the
    blur radius, so every shadow ends in a hard cut, which the user saw
    under the connected groups. Only the blur is converted: CSS blur b is
    σ = b/2, Skia's mask blur σ = 0.577 r + 0.5 in pixels, so
    `skiaBlurRadius` solves for r per screen density. Copying b straight
    in blurred 50–65 % wider, the heavy halo the user saw (2026-12-20). Where the web has a shadow, Android
    takes the same level; the swap buttons and settings segment take
    `shadow-sm`, the selected tile `shadow-md`, the map's popovers and
    route chip `shadow-xl`, the map sheets `shadow-2xl`. Android-only
    shadows take the nearest level, `shadow-lg`: the home pills, the
    pull chevron, the map's pick and line pills, layer picker and debug
    panels. The home nav cards gain the web's `shadow-2xs`, which they
    lacked. Open: the picker and settings sheets lack the web's
    `shadow-2xl`, because M3's `ModalBottomSheet` applies the caller's
    modifier before its drag offset and hides the inner sheet's
    `shadowElevation`, so a drawn shadow would not follow the sheet. *Noted 2026-12-24, not
    decided.*
57. **Map wash not drawn (P7a).** The web multiplies a line wash over the
    map (`MapWash`, mix-blend-multiply at 0.15). The map is a Vulkan
    `SurfaceView`, which Compose cannot blend over; it waits for P7d's
    surface pass. *Still open after P7d: the surface pass draws only while a
    tap is live, so the wash would need it on every frame.* *Noted 2026-12-24, not decided.*
58. **Sheet physics stay Android's (P7a).** The floating sheet keeps
    `MapSheetState`'s drag and settle (Material's 125 dp/s flick and
    56 dp commit, a critically damped spring), as before the rework. The
    web's release rules (200 ms projection, 40 px commit, 18 % dismiss,
    80 ms lerp) and its 200 ms content hold on open are not grafted on.
59. **Header top follows Android's pages (P7a).** The floating header and
    the sheet's page title pad by the status bar plus 2rem, as Android's
    station page pads its title, not the web's max(2rem, safe-top); the
    compact bar is the status bar plus 80 dp. At full the sheet then equals
    the Android page. On the S23 the header sits ~40 dp lower than the web's
    in a browser tab.
60. **Status bar icons under the header (P7a).** While a floating header is
    up, the map's light-on-navy icons give way to the app's dark ones: the
    header's scrim is pale (on the dark themes it is dark, and so are the
    app's icons light). Android-only; the web has no say over them.
61. **Compact bar unblurred (P7a).** White/90 (its hairline is gone, see #11), no
    backdrop blur, as Android's `PageHeaderBar` already draws it.
62. **Dock taps at full (P7a).** The web turns the dock's pointer events
    off whenever the sheet's target is full. Compose has no
    pointer-events-none, so the dock is moved out of the way once its pills
    have swapped (p > 0.9995) and is tappable while the sheet is still
    settling up.
63. **Docked row pushes by layout (P7a).** The web's row takes no space
    and the content under it is translated by p × 56 (72 over a halte),
    with a spacer at the foot. Android's row item is that tall instead, so
    the list lays the rest out under it; same look, the jump bar follows by
    itself.
64. ~~**A halte's dock has the pin (P7a).**~~ Settled by #20: the pin now lands
    on its twin in the page row.
65. **Layers and debug buttons under the header (P7a).** The map's
    Android-only top-right buttons (Experimental streets, debug) are not
    faded with the close and title while a floating header is up.
66. **No corner OTW riding up (P7a).** The web's map hands its corner OTW
    pill to the dock (`otwTriggerOutside`), which then hides its own.
    Android's corner button is "Cek rute" and hides under a sheet, so the
    dock draws its own OTW.
67. **Line back swaps in place (P7a).** The web's back on a line opened from
    a station runs the line sheet's animated close, then reopens the
    station's sheet. Android has one sheet host on the map, so back swaps the
    content in place with the sheet where it was.
68. **Place hub side switch re-tints at once (P7a).** Switching operator or
    side rebuilds the station body (keyed by member, as #38), so the header's
    tint jumps to the new side's lines rather than easing.
69. **Plain hub camera reserve (P7a).** The camera keeps the 8 dp dock
    reserve for every hub; on the web only a place hub (which docks) has it.
70. **OTW sheet's journey page (P7b).** As #47, an option opens Android's
    trip page in the map's sheet. That page has its own header, so opening one
    swaps the floating OTW sheet for the plain sheet (same height), and back
    swaps the floating one in again.
71. **Text halo not inherited (P7b).** The web's `text-halo` is a
    `text-shadow`, which every text under it inherits. Android sets it on the
    shortcuts' own text (pick on map, the section headings, recent pairs). The
    saved routes' option rows inside it go without.
72. **Save haptics on the OTW sheet (P7b).** The web's save pin has no haptic.
    The OTW sheet's header and dock pins keep Android's toggle haptic, as the
    Cek Tarif page's pin already does.
73. **No first-frame skeleton (P7b).** The web's map fare sheet shows a
    `h-32` pulse until its body is ready (a first-frame deferral). Android's
    body is ready at once, so the skeleton is left out.
74. **"Lihat rute" opens at the peek (P7b, user's call).** On the web the
    chip's every tap opens the OTW sheet full. On Android its "Lihat rute"
    button opens it at the peek (the rest of the card still opens it full), a
    deliberate drift the user asked for.
75. **The map opens where it was left (P7c, user's call).** The web's card,
    zoom and first frame always show the Manggarai camera. Android keeps
    reopening where the map was left, so the card shows the map's last still
    frame, route and selection dimming included, and the zoom grows out of it.
    The camera maths is the web's, aimed at that frame.
76. **One frame, not tiles (P7c).** The web draws the card, the zoom and the
    shrink from the preview plus live tiles. Android uses one half-resolution
    frame: the map's last still snapshot, or, before it has one, the preview
    and tiles drawn once at the opening camera. Leaving mid-fling shrinks the
    last still frame, not the moving one.
77. **Hand-over signal (P7c).** The web fades its overlay on the map's first
    painted frame, or after 4 s. Android keeps its own rule: every tile drawn,
    or 800 ms after landing.
78. **Back from a map not opened from home (P7c).** The web changes route at
    once. Android fades the map out over 200 ms (the shrink's own fallback),
    so a back gesture to the trip page has something to scrub.
79. **The wash's muting (P7c).** The web's `backdrop-saturate-50` mutes only
    what lies under the card. Android mutes the whole zooming frame, fading
    with the face.
80. **Status bar during the zoom (P7c).** The map's light status icons
    switch on as the zoom starts, not when it lands.
81. **Card face spacing (P7c, from P1).** The web's card pads 16 px inside a
    2 px border and clips the icon's circle inside the border. Android pads
    16 dp from the outer edge and clips at the edge. The face drawn over the
    zoom is the card's own, so the two still match each other.
82. **The ring stays for reduced motion (P7d).** The plan said the Compose
    `TapRipples` ring goes. The web keeps its DOM ripple when
    `prefers-reduced-motion` is on, so Android keeps the ring when the
    system's animations are off, and draws the surface impulses otherwise.
83. **Home never idles (P7e, from P1).** The departure chevrons
    (`PidsChevrons`) pulse forever, as the web's do, so home draws every
    frame (120 fps on the S23) while one is on screen. Only the chevrons'
    layer alpha changes, with no recomposition; stopping the pulse would
    drift from the web.
84. **OTW still reads `/trips` (2026-12-24).** The web reads
    `/_internal/otw`, which isn't deployed yet; Android moves once it is
    (step 3 of `trip-events.md`). Until then:
    - A door reads "Keluar lewat" / "Masuk lewat", never "Tap keluar" /
      "Tap masuk", as `/trips` doesn't say where the rider taps. A gate with
      no door on record is left out.
    - The paid Dukuh Atas corridor stays one ticket step, not its separate
      gates and walks.
    - Changing platforms over a concourse (Manggarai, Jatinegara) isn't said.
    - The doors whose best car depends on the hour are listed by hand
      (`HOURLY_CAR_POSITIONS`).
