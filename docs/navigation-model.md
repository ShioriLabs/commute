# Navigation model

Status: proposal, 2026-12-13. Nothing in "Target" is built; the desktop Settings drill-in exists on mechanism 4 (see below).

## Why

Four mechanisms write browser history in the web app, and each one works around the others. The bugs this produces only show up where two of them meet, and the fixes so far have been ordering tricks (who hears `popstate` first, who holds the scroll position longest) rather than design. Adding Temukan to the desktop pane would be the fifth interaction on top of that, so this comes first.

## Today

| # | Mechanism | Where | What it does to history |
|---|---|---|---|
| 1 | React Router routes | `app/routes.ts`, two layouts | Real navigations. Pages close with `usePageClose` (`hooks/page-close.ts`: back if `state.idx > 0`, else replace to a fallback) or `resolveDismiss` (`lib/sheet-route-dismiss.ts`: back, or stay when embedded/no history) |
| 2 | Rail sheets ("faked URL") | `components/nav-buttons/sheet-button.tsx` (`/search`, `/settings` on phone) | `pushState({ modalOpen, sheetEntryId, originalUrl })` while the router still thinks it is on `/`; closes by deferring `history.back()` until the morph has landed |
| 3 | Map pane stack | `components/pane-stack/` (desktop map cards), `routes/map.tsx` | `pushState({ ...state, idx: idx + 1, paneEntryId })` per pushed card; `map.tsx` also mirrors selection into the query with `replaceState` |
| 4 | Desktop home pane | `components/desktop-pane.tsx` + `lib/pane-history-guard.ts` | `pushState({ desktopPane, desktopPaneDepth })` per pushed page, `replaceState` for a sibling picked from the panel; the guard (registered from `root.tsx` before the router) swallows pops onto those entries and hands the pane the depth |

Plus fourteen direct `history.back()` calls: every settings page's back chevron, `/search`'s X, `map.tsx`, `page-close.ts`.

### Known traps (all real bugs at some point)

- **Faked-URL gotcha.** Inside a sheet (2), any router-driven URL write (`navigate`, `setSearchParams`) resolves against `/` and stomps the faked path. `fare-sheet/index.tsx` works around it with `replaceState(history.state, …)`, which must pass the state through or the sheet's close logic breaks.
- **Router hears foreign pops.** A `popstate` onto an entry the router did not create makes it navigate to that URL's real route. That is what (4) originally did: back between two pane pages left home for the dedicated `/settings`. `window` listeners fire in registration order regardless of `capture`, hence the guard being imported from `root.tsx`.
- **`idx` bookkeeping.** The router computes its position from `state.idx`. An entry pushed without it (2 and 4 omit it; 3 adds it by hand) leaves the next router navigation with a wrong or `NaN` index, and `usePageClose` reads the same field.
- **ScrollRestoration.** Returning to an entry the router never left scrolls to the top. (4) re-holds the feed's scroll for up to a second to beat it.
- **Animation vs. unmount.** (2) defers its `back()` because a same-tick pop lets the router re-render while headlessui starts the leave transition, which kills the morph.
- **Direct access differs by mechanism.** `/settings` loaded directly is a Dialog page (`routes/settings/index.tsx`); opened from the phone rail it is a sheet over home; on desktop home it is the pane. Three presentations, three close paths.

## Target

**Every sheet and pane is a real nested route; the layout decides how to present it.** History has one owner: React Router.

```
/            home layout (feed)
├─ search            child: Temukan
└─ settings          child: settings list
   ├─ saved-stations, manage-data, installation, about, support, android-prereg
   └─ legal/…
```

- **Phone:** the home layout renders `<Outlet />` as the morphing sheet over the feed. The card→sheet morph keys off the child route matching instead of a click handler.
- **Desktop:** the same `<Outlet />` renders in the right pane beside the panel (today's `DesktopPaneView`, minus its own history).
- **Back/forward/deep links** come from the router. No `pushState`, no guard, no fake URLs; sheets may use `navigate`/`setSearchParams` freely.
- **Close** is one helper: `usePageClose('/')`-style (back if this visit has history, else replace to `/`), used by every X and back chevron.
- **Scroll:** the feed stays mounted under the outlet, so its scroll survives without fighting ScrollRestoration (use `getKey` to keep the home entry's position stable across child routes).

### Things the migration has to respect

- **Pre-rendered legal pages.** `layouts/static.tsx` exists because `layouts/default.tsx` creates the IndexedDB SWR cache at import, which breaks pre-rendering. Either make that provider lazy/guarded and merge the layouts, or keep `/settings/legal/*` and the other pre-rendered pages as children of a home layout variant that skips the provider.
- **Lite build.** Same route tree in both builds (see the note in `routes.ts`); lite never shows home, so nothing changes there.
- **Embeds.** `resolveDismiss`'s "stay when embedded" rule must carry over to the close helper; the TransportForJakarta embed broke on exactly this.
- **Exit animations.** When the child route unmounts, the sheet's leave morph needs the last outlet element to keep rendering (snapshot `useOutlet()` while closing). This replaces (2)'s deferred `back()`.
- **Direct access, decided per surface.** Instagram keeps a dedicated page; under this model `/settings` loaded directly could equally be "feed with Settings open". Pick one per surface; the model supports both (the dedicated variant is a sibling route outside the home layout).

### Desktop Settings: the drill-in (built on mechanism 4, 2026-12-13)

The presentation the Settings step should keep when it moves to routes. Desktop home only; phone keeps the sheet.

| Surface | Shows |
|---|---|
| Left panel | Normally the wordmark over the rail cards. With Settings open: `< Pengaturan` over the settings list (`settings-sheet/settings-list.tsx`, shared with the phone sheet), the current row highlighted |
| Right pane | The selected page. Opening Settings lands on Disimpan (`/settings/saved-stations`), never an empty pane |

| Action | History | Motion (240ms, `--ease-ios-spring`) |
|---|---|---|
| Pengaturan card | push the first page | panel swaps vertically (wordmark and rail rise out, `< Pengaturan` and the list rise in, body 25ms after header); page rises in |
| Panel row | replace (siblings share one entry) | page slides by list order: a lower row rises from below, a higher one drops from above (`LIST_ORDER` mirrors `settings-list.tsx`) |
| Link inside a page (Legal → Kebijakan Privasi) | push | page rises from below; the page gets a back chevron (top-level pages have none: the panel's `<` is the way out) |
| Page back chevron, browser back within Settings | pop | page drops from above |
| Panel `<`, Esc, browser back from a top-level page | back to the feed's entry | panel swaps back down; feed fades in at its scroll position |
| `/settings/...` loaded directly | — | the dedicated page, unchanged |

Motion rules that made it feel right: the outgoing side fades fast (90ms) and the incoming waits (+30ms, 150ms), so the two are never half-visible together; the panel uses transitions (closing mid-swap reverses from where it is), the pane keyframes per page. `PANE_SLIDE` in `desktop-pane.tsx` switches the pane to sideways (`'side'`). Pane pages are prefetched at idle and on card hover, switched in a transition with Suspense outside the keyed wrapper, and rendered directly once loaded (a `lazy()` still suspends once and React holds its ~300ms reveal throttle).

Under the target model this becomes a settings layout route: its element puts the list in the panel slot and `<Outlet />` in the pane, and the router's own history replaces the depth bookkeeping and the guard.

## Migration order

Each step is shippable alone, and each deletes code.

**Status (2026-12-14): steps 1 and 2 done for desktop.** `routes/home.tsx` is a route at `''` (a pathless layout in lite, where `/` is the map) with `/search` and every `/settings/*` page as children. An entry opened from home carries `{ pane: true, paneDepth, paneSibling? }` in `location.state`; with it, on desktop, home renders the feed with the child in its pane, otherwise the child is its own page (direct loads, phone, pre-rendering). `pane-history-guard.ts` and `layouts/static.tsx` are deleted (the IDB store is now created lazily, so pre-rendering works under the default layout). Temukan opens in the pane; its station rows still `replace`, so back from a station lands on the feed, as on phone. Phone still uses SheetButton's faked URL for both sheets: that is step 4.

1. **Settings.** Home becomes a layout; settings routes become its children, presented as the drill-in above on desktop. Delete `desktop-pane.tsx`'s history code, `pane-history-guard.ts`, and the settings SheetButton. Decide direct access for `/settings`. Sibling rows keep replacing rather than pushing (`navigate(…, { replace: true })`).
2. **Temukan.** `/search` as a child. Its Dari/Ke and OTW state can then live in the URL through the router (today the faked URL makes that risky). Desktop gets Temukan in the pane.
3. ~~**Cek Tarif.** `/fare` as a child; drop `fare-sheet`'s `replaceState` workaround.~~ Dropped 2026-12-24: `/fare` is kept for backcompat only (shared links, old links, FDTJ's embed) and stays a standalone page. Still linking to it: home's saved-route card and the station page's Dari Sini / Ke Sini.
4. **Remove SheetButton's history.** With 1 and 2 done on phone too, it only animates; `modalOpen`/`sheetEntryId`/`originalUrl` go.
5. **Map pane stack, maybe.** It is self-contained on `/map` and already keeps `idx` right. Move it only if it starts interacting with the rest.

## Verifying

The Playwright checks used while building the desktop pane (2026-12-13) become a navigation regression script next to `scripts/morph-regression.ts`: open → push → browser back/forward → chevron → X, asserting URL, visible page, that home stayed mounted, and the feed's scroll; plus direct loads of every child URL, phone and desktop widths, and an embedded load of `/fare`.

## Open questions

- Direct access to `/settings` and `/search`: dedicated page, or feed with the sheet open?
- Does the phone morph survive being route-driven without a visible hitch on slow devices (measure at 4× CPU throttle, as the SheetButton comments require)?
- Should the map's own sheets (station/line/hub) eventually be routes too, or stay map state?
