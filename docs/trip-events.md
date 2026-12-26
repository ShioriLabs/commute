# Trip steps (OTW v2)

Status: steps 1 (server) and 2 (web OTW) built 2026-12-24, API live 2026-12-25; step 3
(Android) built 2026-12-25, not shipped. Designed 2026-12-12, gaps settled 2026-12-24. Server:
`apps/api/src/utils/otw-steps.ts` (steps), `journey-notes.ts` (what it needs from the cached legs),
`apps/schemas/src/otw.ts` (shape), `apps/api/src/routes/otw.test.ts` (tests). Web:
`apps/web/app/components/fare-sheet/steps.ts`, the only place that regroups steps. Android:
`JourneyMapper.kt` in `feature/journey/impl`, likewise.

## Why

`/_internal/trips` grew by bolting OTW fields onto legs. Moments (leaving a
station, the boarding platform, a same-platform change, the Sudirman crossing,
a train renumbering at Kampung Bandan) live inside spans (RIDE and TRANSFER
legs), so the clients have to rediscover them. The visible symptom: in a
transfer card, "keluar C" and "masuk B" render as sub-rows of the walk, at the
same weight as the walk time, when "leave the station here" is the instruction
that matters.

v2 answers with what the rider does, in order, each thing where it belongs, so
web OTW and the Android trip mode draw the spine straight from the response.

## Goals

- One ordered list of steps that is the journey spine, moments and spans
  interleaved, for both web OTW and Android.
- Tapping and physically leaving stated separately and exactly (matrix below).
- Rider-facing facts hang off the moment they matter at.
- Alternatives (other departures) out of the plan, in their own block.
- No change to `/_internal/trips` or `/fares` while either has callers.

## Non-goals

- Changing routing, ranking, fares or timing. v2 is a reshaping of what the
  engine already knows; the same route gives the same journeys in both.
- Telling riders when NOT to tap. No tap on a step means no tap; whether to
  say "nggak perlu tap" is the client's call.
- Per-gate debit amounts for ordinary segments (see Fares).

## Anti-goals

- A client deriving "is this walk actually a station exit?" from legs again.
- A header switch on the same path. Every cache layer (KV, service worker
  CacheStorage, 4h HTTP cache) keys on URL; a header would need `Vary`
  everywhere and invites stale-shape cache poisoning.
- `/fares` changing by a byte (public contract: OG, embed).

## Approaches

- **A. One ordered `steps` list (PICKED).** Moments and spans in one array, in
  ride order, discriminated by `type`; only RIDE and WALK have duration. Maps
  1:1 to the spine. Android's `TripPlan` mapper walks it once to regroup rides.
- B. Lean legs plus a separate `events` array pointing into legs by index.
  Dropped: every client must merge two lists to draw the spine, the derivation
  v2 exists to remove.
- C. Legs with `start`/`end` moments attached. Dropped: a tap with no walk
  (Manggarai KRL to KA Bandara) has to hang off a ride's start, misplaced again.

## Endpoint

`GET /_internal/otw/:from/:to`, same query params as `/_internal/trips`.
`/_internal` has no third-party users by intent; v1 is deleted once web and the
installed Android builds no longer call it.

Cache: own KV prefix `otw`, same scoping rules as `trips` (excluded lines,
front reorder, walking preference). The route is the cached half, clock times
the per-request half, exactly as v1 (`retime` stamps times on a cached body,
never written to KV).

### `inside`

`?inside=1`: the rider is already inside the paid area at the origin (today's
Android replan: the train left without them, they're on the platform, tapped
in). The journey then has no origin ENTER and opens on BOARD; if the route
leaves the station, it opens with `EXIT{tap OUT}` at the origin, which is the
right instruction. It changes only the first steps, never the route search,
so it is applied when the response is assembled (per-request half, like
`retime`) and does not join the KV cache key.

Android's `JourneyTripReplanner` maps onto v2 as is otherwise: ask
`/otw/:from/:to?at=readyAt&inside=1`, rank by `arrivalAt` then the first BOARD's
`line`, move onto a later first train via `departures.byBoard` (same
`LegDeparture` fields as v1, `connectBy`/`changeBeforeS` included) patching
`at` by step id. With `inside`, its "first leg must be a ride from here" filter
can go, which lets in answers that walk out (e.g. to a TJ halte next door).

## Shape

```ts
OtwResult = {
  from, to,                      // the stations asked for, as v1
  journeys: OtwJourney[]
}

OtwJourney = {
  key: string                    // the route's `?j=` share key, as the web makes it
  steps: Step[]                  // the spine
  segments: FareSegment[]        // billing summary, as v1
  totalFare, totalDistanceM, transferCount, boardings,
  walkDistanceM, labels, arrivalAt?, leaveBy?, estimate?   // as v1, estimate minus rideS
  departures?: Departures        // alternatives, see below
}
```

**Open:** whether the outer object needs more than `from`, `to` and `journeys`.
This design first listed `endpoints` and `excluded`, which v1 never sent. Adding
fields later breaks no client, so v2 starts with v1's three.

Stations are `FareStation` refs as in v1. Every step has a stable `id`,
derived from the route (leg position + step type, e.g. `l1.board`, then `l1.walk2` for a second one), so the same
route always yields the same ids and anything that refers to a step (departures,
live patches) uses the id, never the array index. Moment times (`at`) are
SCHEDULED times; live expectations are a separate overlay (see Live).

Steps:

| type | kind | fields |
|---|---|---|
| `ENTER` | moment | `station`, `exit?`, `tap?` |
| `EXIT` | moment | `station`, `exit?`, `tap?` |
| `TAP` | moment | `station`, `tap` (a gate with no building change) |
| `BOARD` | moment | `station`, `line`, `headsign`, `at?`, `tripId?`, `platform?`, `hint?` (`SAME_PLATFORM`/`ORIGIN_SEAT`), `lastService?`, `carPosition?`, `carPositionFor?`, `carPositionWindows?` (see `best-car-position.md`; unlike v1, also sent with a time, to say a later train may need another car) |
| `RIDE` | span | `line`, `operator`, `serviceLines?`, `headsign`, `stops`, `stopTimes?`, `distanceM`, `durationS?` (timed or TJ estimate) |
| `STAY` | moment | `station`, `continuesAs` (`tripId`, `headsign`): stay aboard, the train renumbers |
| `ALIGHT` | moment | `station`, `at?` |
| `WALK` | span | `from`, `to`, `distanceM?`, `durationS` (always; see Walk time), `via?`: `'CONCOURSE' \| 'CROSSING'`, inside one station only |

`Tap = { direction: 'IN' | 'OUT', operator, segment?, surcharge?: { fare, label } }`
`segment` indexes `segments`; absent when the tap belongs to none (passing
through a paid corridor, or tapping out after `inside=1`). `surcharge` only where
a gate debits something that is not a segment fare (see Fares).

### Tap and leave matrix

| | tap | leave building | steps between ALIGHT and BOARD |
|---|---|---|---|
| ordinary transfer (Sudirman to JPM to Dukuh Atas BNI) | yes | yes | `EXIT{tap OUT}`, `WALK`, `ENTER{tap IN}` |
| paid bridge (TJ Galunggung to Dukuh Atas) | no | yes | `EXIT`, `WALK`, `ENTER` |
| gate inside a station (Manggarai / BNI City, KRL to KA Bandara) | yes | no | `TAP{OUT}`, `TAP{IN}` |
| plain change (Manggarai KRL to KRL) | no | no | nothing |

Derivation, all from data the engine already has:

- A `TRANSFER` route leg is `EXIT`, `WALK`, `ENTER`. It taps unless the
  transfer row has `noTap` (seed: `tj_no_tap_transfers_seed.sql`, today the
  Galunggung skybridge and the Kuningan underpass; new bridges = flag the row).
- Ride to ride across `isSeparatelyGated` (`SEPARATELY_GATED_LINES`) with no
  walk is `TAP{OUT}`, `TAP{IN}`. Same rule `fare-summary.ts` splits segments on.
- Every operator taps both in and out (TJ included: tap-out since the
  Covid era, it used to be tap-in only), so taps need no per-operator rule.
- A journey that opens on a ride starts with `ENTER{tap IN}`, and one that closes
  on a ride ends with `EXIT{tap OUT}`. On foot, see below. Worked example:
  `docs/trip-events.example.jsonc` (Cakung to Rasuna Said, both journeys). `exit` is absent until origin/destination
  doors exist.
- A surcharged corridor (`SURCHARGED_CORRIDORS`, LRT Dukuh Atas to MRT Dukuh
  Atas via KCI Sudirman) expands through its `gatedStationId`:
  `EXIT{tap OUT}` LRT, `WALK`, `ENTER{tap IN}` KCI-SUD, `WALK`,
  `EXIT{tap OUT, surcharge}` KCI-SUD, `WALK`, `ENTER{tap IN}` MRT.
  `surcharge` is the corridor's fare for the payment method (Rp1 card, Rp3000 QRIS
  Tap) and its name. The middle walk has `from` = `to` (`internalWalkM`). The
  engine charges one change for the whole corridor; the three walks share it by
  distance and add up to it exactly.
- When the corridor's gated-station neighbour is a `throughOperator` ride (no
  surcharge in v1), there is no passerby tap: emit what the rider does.
- Same-line changes: `ALIGHT`, `BOARD{hint}`, no WALK (Cakung, Bekasi).

### Starting or ending on foot

The rider hasn't tapped in at the origin, or has already arrived at the end, so:

| journey | steps |
|---|---|
| walk only (MRT Dukuh Atas to KCI Sudirman) | `EXIT`, `WALK` |
| walk, then ride | `EXIT`, `WALK`, `ENTER{tap IN}`, `BOARD` |
| ride, then walk | `ALIGHT`, `EXIT{tap OUT}`, `WALK` |

- The opening `EXIT` has no tap; it carries the door to leave by. The trip ends
  when the walk arrives: no `ENTER` at the destination, so v1's `toExit` there is
  not sent.
- Except where the rider does tap: a paid corridor ending or starting at KCI
  Sudirman (`ENTER{tap IN}`, `EXIT{tap OUT, surcharge}`), and a paid bridge as the
  first walk (`ENTER{tap IN}` at the origin first) or the last (`ENTER`,
  `EXIT{tap OUT}` at the destination).

### Platform changes inside one station

A WALK with `from` = `to` is a platform-to-platform move without leaving.

| what we know | steps between ALIGHT and BOARD | example |
|---|---|---|
| easy, known | nothing; `BOARD.hint: SAME_PLATFORM` | Tanah Abang R to C bound Bekasi, Cakung |
| hard, known | `WALK{from = to, via: 'CONCOURSE' \| 'CROSSING'}` | Manggarai C to/from B (3 floors), Tanah Abang C to R, Sudirman platform 2 |
| unknown | nothing | most stations today |

- No WALK means easy only when the hint says so; otherwise it means unknown.
  Same rule as KCI amenities: missing = unknown, not absent.
- v1 `crossingVia` moves here as the in-station WALK's `via`; Sudirman's
  crossing timings keep their meaning.
- Manggarai C to/from B and Jatinegara 1/2 to/from 5/6 are walked over the
  concourse. This comes from the engine's `STATION_ZONES`
  (`libs/tsundere/src/planner/departures.ts`): add a station there and it gets the
  same WALK. Right after `ALIGHT`, so its `durationS` *is* `minChangeS`.
- Sudirman's crossing comes after `ENTER` instead, and its `durationS` is on top of `minChangeS`, which stops at the
  approach; `connectBy` already allows for it. It has no `distanceM`: the
  distances in `crossing.ts` are still placeholders.
- v2 fills only what is known today (Sudirman crossing, Manggarai and Jatinegara,
  same-line hints).
  The rest needs direction-keyed platform-change data, see Future.

### Walk time

Every WALK carries `durationS`, timed at the rider's walking-speed setting
(`walking` query param, BRISK..SLOWEST), whether or not the rides around it
are timed. It is the engine's own change rule (`changeBeforeS` in
`libs/tsundere/src/planner/departures.ts`: walks plus in-station allowances at
the rider's pace), so on a timed change it equals v1 `minChangeS`. The engine
publishes it as `transferSeconds`. A WALK is never untimed.

`distanceM: 0` means unmeasured (Grogol), not "no walk". It is sent as it is; the
client shows the time.

A transfer WALK's `durationS` runs platform to platform: the walk from the
alighting platform to the gate and from the gate to the boarding platform are
inside it, never separate steps. The moments around it (EXIT, ENTER) carry no
time of their own.

Origin ENTER to BOARD and destination ALIGHT to EXIT are untimed by decision:
the rider asked to go from station to station, so `arrivalAt` stays the train's
arrival, not when they're through the gate.

### Fares

`segments` and `totalFare` stay authoritative. A tap names its `segment`; the
client finds the segment fare there. `Tap.surcharge` is set only for corridor
surcharges for now. Why: under the JakLingko cap (code known-incorrect, on
hold) the per-gate debit for an ordinary segment isn't known, and a per-tap
number that doesn't sum to the total would mislead. Moving segment fares onto
their charging tap (tap OUT for KCI/MRT/LRT, tap IN for TJ flat) is a follow-up
once the cap is right.

### Departures

v1's `upcomingDepartures`, `earlierDepartures`, `moreDepartures`, `resumesAt`
move to one block, keyed to the BOARD step they are alternatives for:

```ts
Departures = {
  byBoard: { step: string /* BOARD step id */, minChangeS?: number, upcoming: LegDeparture[], earlier?: LegDeparture[] }[]
  more?: JourneyDeparture[]
  resumesAt?: string
}
```

Same semantics and ordering rules as v1 (first `upcoming` is the planned one;
`earlier` the 5-minute lookback for late trains). `minChangeS` is v1's, the
shortest change into this BOARD: a change with no WALK has it nowhere else, and a
client needs it to tell which later trains still connect.

With `?arriveBy=` (see `arrive-by.md`) the answer echoes `arriveBy`, and the lists
hold trains that make the deadline: the first ride's `upcoming` ends with the
planned train, `more` is earlier boardings, nearest first. Start from the first
BOARD's `tripId`, not from `upcoming[0]`. A journey no train of which makes it has
`late: true`. A journey that starts with TransJakarta has `leaveBy` instead: roughly
when to be at the stop. Write it with "sekitar", never as a bus time.

### Place-equivalent endpoints

When the journey starts or ends at a station that is the same place as the one
asked for (integrated hub, Arah pair; e.g. asked LRT Rasuna Said, arrives at TJ
Rasuna Said), there is no extra WALK/EXIT to the asked station: the rider has
arrived. The last step's station is where the journey really ends.
Same at the origin: steps start at the equivalent station actually left from.
With `inside=1`, a journey starting behind another operator's gates in the same
place (inside LRT Rasuna Said, boarding TJ) first says `EXIT{tap OUT}`.

## Live and replan

Not built in v2; v2 only keeps the door open.

- **Overlay, not route.** `/otw` stays a cacheable plan with scheduled `at`.
  Live facts (delay per `tripId`, platform change, line disruption), sourced
  from the Commute Network user-report feed, come from a separate feed keyed by
  `tripId` / line / station that knows nothing of riders or plans.
- **Pull, never push.** The phone downloads the whole (small, changes-only,
  Jabodetabek-wide) feed and matches it against its own plan locally. Asking
  "anything for 5047?" or pushing to riders of 5047 would tell the server who is
  on which train: fails the stalker test (never enable stalking).
- **The phone decides patch vs replan.** Expected ALIGHT + WALK `durationS`
  vs the next BOARD's departure: connection holds, patch steps by `id`; broken,
  try a later train from `departures.byBoard` on the same route; still broken,
  replan.
- **Replan is its own endpoint** (follow-up project), same `steps` shape but a
  journey may start mid-ride: "on trip 5047, next stop Manggarai, ~08.01"
  returns steps starting with a RIDE (no ENTER/BOARD). Step invariants must allow
  that for replan answers. The request carries the rider's trip: anonymous, and
  `tripId` + origin never logged together with anything identifying.
- **Replan fares are partial (known limitation, v1 has it too).** A replan
  prices from the replan station, but the rider's open segment started where
  they first tapped in (one KCI distance fare, not two). Today's `inside`
  answers share this. The replan endpoint fixes it, since it knows the trip so
  far; until then clients shouldn't present a replan's `totalFare` as the trip's.

## Examples (golden tests)

From the prod snapshot the regression suite uses:

1. Sudirman KRL to Dukuh Atas BNI TJ via JPM (exits C/B, the screenshot case).
2. LRT Dukuh Atas to MRT Dukuh Atas (corridor, card Rp1 and QRIS Tap Rp3000).
3. Manggarai KRL to KA Bandara (TAP, TAP, no walk).
4. TJ via Galunggung skybridge (EXIT, WALK, ENTER, no taps, one segment).
5. Kampung Bandan through-running (RIDE, STAY, RIDE).
6. Cakung same-platform and Bekasi origin-seat changes.
7. LRT to Sudirman platform 2 (in-station WALK, `via: 'CROSSING'`/`'CONCOURSE'`).
8. A TJ journey (untimed: no `at`, `durationS` from estimate).
9. `inside=1` from Manggarai: opens on BOARD; a route that walks out opens on
   `EXIT{tap OUT}`; same route ids/body otherwise as without `inside`.

Invariant tests: steps alternate legally (no two spans adjacent; a RIDE is
always bracketed by BOARD/STAY and ALIGHT/STAY, except a replan answer may open on a RIDE); step ids unique and stable across two requests for the same route; every tap's `segment` exists;
taps balance (each OUT closes an IN); v1 and v2 for the same request agree on
totals, distances, stations ridden and clock times.

## Clients

- **Web.** Every OTW surface fetches the new path (`tripApiUrl`), and journey cards
  render `steps` directly. A change between stations is its steps listed in order,
  with a mark on the rail for every gate and one for setting off on foot. The EXIT
  right after a ride sits in that ride's card. The rail is solid grey inside a
  station and dotted outside. The opening ENTER and closing
  EXIT show only with a door or a fee; a bridge with no taps says nothing about
  tapping. Walks show metres, or time when unmeasured; the time to change trains
  sits with the first walk. After a rider picks another train, whatever only the
  planned one knew is dropped (`retimeJourney`). The `?j=` share key must stay stable across v1 and v2 for
  the same route: every journey carries it as `key`, from the same function
  (`journeyKey` in `@commute/constants`).
- **Android.** A mapper from `steps` into the existing `Journey` legs: a ride per
  time on board, one transfer for everything between two rides, which keeps its
  steps for the timeline. `TripPlan`, the engine and stored plans are untouched.
  The replan does not send `inside=1` yet, so it still only takes answers that
  open on a ride from where the rider stands. Name clash: Android already has `TripEvent` (sensor inputs) and
  `TripStep`; the Kotlin DTO for this is `OtwStep` (or similar), never those.

## Migration

1. Server: builder + endpoint + golden/invariant tests. Deployable alone. **Built 2026-12-24.**
2. Web OTW on v2. **Built 2026-12-24.**
3. Android mapper on v2. **Built 2026-12-25**, not shipped.
4. Delete `/_internal/trips` once web is moved and installed Android builds
   older than step 3 are negligible. v1-only fields then come off the shared
   `RideLeg` schema; `/fares` keeps its own.

## Future

- Platform-change data keyed by station + arriving line/direction + leaving
  line/direction (Tanah Abang R to C bound Bekasi is cross-platform, C to R is
  up to the concourse and down), with `via`. Fills the in-station WALK; no
  schema change needed.
- How much climbing a platform change takes (Manggarai C to/from B is 3
  floors), for copy like "naik 3 lantai" or warning SLOWEST walkers. Dropped
  from v2 as `levels` because it was undefined: floors gained vs total floor
  changes (Tanah Abang C to R is up 1 and down 1), and whether stairs,
  escalator and lift count alike. Define it alongside the platform-change data,
  once it's known what can be recorded. Additive optional field.
- Segment fares on their charging tap once the JakLingko cap is fixed.
- Gate walk times per exit and arriving platform/line (Manggarai: C to the
  Saharjo exit vs B to the old building, 1-2 min; ~30 s at a small station).
  Would time ALIGHT to EXIT and ENTER to BOARD as in-station WALKs and split a
  transfer's platform-to-platform time into gate, street, gate. Revisit with
  POI, when the rider asks to reach a place, not a station, and the last walk
  out starts to count.

## How it is built

- Steps are made last, from the retimed v1 legs, not from engine legs as first
  suggested: `retimeTrips` can split a ride, change its line and reorder the
  answer, and a second copy of that would drift. What v1 throws away (fare
  segment per ride, paid bridges, the corridor's parts) rides along on the cached
  legs as private notes, written only for `/otw`.
- `/trips` and `/otw` share one search, cache scope and timing pass
  (`tripsOptions` in `routes/internal.ts`), so they can't disagree.
- RIDE `durationS` is the timetable's, else `estimate.rideS`, else absent.

## Calls made in this design

- `STAY` splits a through-running ride into two RIDE spans; their distance is
  shared by stops, as there is no per-hop distance here.
- Gate-only change is two `TAP` steps, not one combined step.
- The corridor's walks name their pinned doors, which v1's merged row can't.
- Own KV prefix `otw` (double cache entries during migration accepted).
