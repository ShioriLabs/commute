# Navigation model

Status: proposal, 2026-12-13. Nothing here is built yet beyond what "Today" describes.

## Why

Four mechanisms write browser history in the web app, and each one works around the others. The bugs this produces only show up where two of them meet, and the fixes so far have been ordering tricks (who hears `popstate` first, who holds the scroll position longest) rather than design. Adding Temukan to the desktop pane would be the fifth interaction on top of that, so this comes first.

## Today

| # | Mechanism | Where | What it does to history |
|---|---|---|---|
| 1 | React Router routes | `app/routes.ts`, two layouts | Real navigations. Pages close with `usePageClose` (`hooks/page-close.ts`: back if `state.idx > 0`, else replace to a fallback) or `resolveDismiss` (`lib/sheet-route-dismiss.ts`: back, or stay when embedded/no history) |
| 2 | Rail sheets ("faked URL") | `components/nav-buttons/sheet-button.tsx` (`/search`, `/settings` on phone) | `pushState({ modalOpen, sheetEntryId, originalUrl })` while the router still thinks it is on `/`; closes by deferring `history.back()` until the morph has landed |
| 3 | Map pane stack | `components/pane-stack/` (desktop map cards), `routes/map.tsx` | `pushState({ ...state, idx: idx + 1, paneEntryId })` per pushed card; `map.tsx` also mirrors selection into the query with `replaceState` |
| 4 | Desktop home pane | `components/desktop-pane.tsx` + `lib/pane-history-guard.ts` | `pushState({ desktopPane: path })` per Settings page; the guard (registered from `root.tsx` before the router) swallows pops onto those entries |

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
├─ fare              child: Cek Tarif
└─ settings          child: settings list
   ├─ saved-stations, manage-data, installation, about, support, android-closed-test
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

## Migration order

Each step is shippable alone, and each deletes code.

1. **Settings.** Home becomes a layout; settings routes become its children. Delete `desktop-pane.tsx`'s history code, `pane-history-guard.ts`, and the settings SheetButton. Decide direct access for `/settings`.
2. **Temukan.** `/search` as a child. Its Dari/Ke and OTW state can then live in the URL through the router (today the faked URL makes that risky). Desktop gets Temukan in the pane.
3. **Cek Tarif.** `/fare` as a child; drop `fare-sheet`'s `replaceState` workaround.
4. **Remove SheetButton's history.** With 1–3 done it only animates; `modalOpen`/`sheetEntryId`/`originalUrl` go.
5. **Map pane stack, maybe.** It is self-contained on `/map` and already keeps `idx` right. Move it only if it starts interacting with the rest.

## Verifying

The Playwright checks used while building the desktop pane (2026-12-13) become a navigation regression script next to `scripts/morph-regression.ts`: open → push → browser back/forward → chevron → X, asserting URL, visible page, that home stayed mounted, and the feed's scroll; plus direct loads of every child URL, phone and desktop widths, and an embedded load of `/fare`.

## Open questions

- Direct access to `/settings` and `/search`: dedicated page, or feed with the sheet open?
- Does the phone morph survive being route-driven without a visible hitch on slow devices (measure at 4× CPU throttle, as the SheetButton comments require)?
- Should the map's own sheets (station/line/hub) eventually be routes too, or stay map state?
