# Navigation model

Status: built, 2026-12-25. One thing still writes its own history: the map's pane stack, on purpose (see "Left").

**Every sheet and pane is a real nested route; home decides how to present it.** History has one owner: React Router.

```
/            home (feed)
├─ search            Temukan
└─ settings          settings list
   ├─ saved-stations, appearance, manage-data, installation, about, support, android-prereg
   └─ legal/…
```

## How a child is presented

The same URL has three looks. `routes/home.tsx` picks one from `location.state`, which survives a reload:

| Opened from | `location.state` | Shows |
|---|---|---|
| Desktop home | `{ pane: true, paneDepth, paneSibling? }` (`components/desktop-pane.tsx`) | the feed, with the child in the right pane |
| Phone home's rail card | `{ sheet: true }` (`components/nav-buttons/sheet-entry.ts`) | the feed, with the child's sheet over it, morphing from its card |
| Anywhere else: a direct load, a link from another page | none | the child as its own page |

- **The feed stays mounted** under a pane or a sheet, so its scroll survives.
- **Phone sheets** are only `/search` and `/settings`. A settings page opened from the sheet is its own page; back from it lands on the sheet, already open, with no morph.
- **Station rows in Temukan** replace the sheet's entry on phone, so back from a station lands on the feed.
- **Lite** has the same tree, but `/` is the map and home is never shown.

## Closing

- **Pages:** `usePageClose(fallback)` (`hooks/page-close.ts`) for every X and back chevron: back if this visit has history, else replace to the page's parent. Never a bare `history.back()`: loaded directly, there is nothing behind it.
- **Pane:** the pane's own `close` / `back`.
- **Phone sheet:** the Dialog's close. SheetButton shrinks the panel first and pops the entry after.
- **`/fare`:** `resolveDismiss` (`lib/sheet-route-dismiss.ts`), which stays put when embedded. The TransportForJakarta embed broke on exactly this. `/fare` is a standalone page kept for old links, shared links, the embed and Lite. Home's saved-route card and the station page's Dari Sini / Ke Sini open Temukan (`hooks/open-route.ts`, with the route in `location.state.route`), but their `href` stays `/fare`, for new tabs and copied links.

## Traps (all real bugs at some point)

- **Never `pushState` a URL the router doesn't know about.** Back onto it makes the router navigate to that URL's real route, and an entry without `state.idx` breaks the router's position and `usePageClose`.
- **A pop during the leave kills the morph.** It re-renders the router's tree as headlessui starts the leave; headlessui then finds no transition and drops the panel at full size. Hence pop after the panel has left the DOM.
- **The router is late to a tap.** It waits for the route's chunk, so SheetButton opens on the tap (`tapped`) and lets the entry catch up. A sheet closed before its entry arrives pops it on arrival (`cancel`).
- **headlessui loses reversed transitions.** Closed again mid-open, it can keep the dialog mounted for good. SheetButton uses the panel's own `transitionend` as the truth and remounts the dialog if it is still there.
- **ScrollRestoration** scrolls to the top on entries it has no position for. The pane re-holds the feed's scroll for up to a second; the sheet pushes with `preventScrollReset`.

## Desktop Settings: the drill-in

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

## Left

- **Map pane stack** (`components/pane-stack/`, desktop map cards) pushes its own entries, keeping `idx` right by hand, and `routes/map.tsx` mirrors the selection into the query with `replaceState`. It is self-contained on `/map`. Move it to routes only if it starts interacting with the rest.

## Verifying

`pnpm test:nav` (dev servers running) walks the phone sheets, the desktop pane and direct loads of `/search` and the settings pages: URL, what shows, home still mounted, feed scroll, and that the sheet shrinks rather than vanishes. `pnpm test:morphs` covers the scroll and drag morphs.
