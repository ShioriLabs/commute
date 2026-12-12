# Trip steps (OTW v2)

Status: design, not built. 2026-12-12.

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

## Shape

```ts
TripStepsResult = {
  endpoints, excluded,           // as v1
  journeys: OtwJourney[]
}

OtwJourney = {
  steps: Step[]                  // the spine
  segments: FareSegment[]        // billing summary, as v1
  totalFare, totalDistanceM, transferCount, boardings,
  walkDistanceM, labels, arrivalAt?, estimate?   // as v1, estimate minus rideS
  departures?: Departures        // alternatives, see below
}
```

Stations are `FareStation` refs as in v1. Steps:

| type | kind | fields |
|---|---|---|
| `ENTER` | moment | `station`, `exit?`, `tap?` |
| `EXIT` | moment | `station`, `exit?`, `tap?` |
| `TAP` | moment | `station`, `tap` (a gate with no building change) |
| `BOARD` | moment | `station`, `line`, `headsign`, `at?`, `tripId?`, `platform?`, `hint?` (`SAME_PLATFORM`/`ORIGIN_SEAT`), `lastService?` |
| `RIDE` | span | `line`, `operator`, `serviceLines?`, `headsign`, `stops`, `stopTimes?`, `distanceM`, `durationS?` (timed or TJ estimate) |
| `STAY` | moment | `station`, `continuesAs` (`tripId`, `headsign`): stay aboard, the train renumbers |
| `ALIGHT` | moment | `station`, `at?` |
| `WALK` | span | `from`, `to`, `distanceM?`, `durationS` (always; see Walk time), `via?`: corridor label / bridge between stations; `'CONCOURSE' \| 'CROSSING'` inside one |

`Tap = { direction: 'IN' | 'OUT', operator, segment: number, fare? }`
`segment` indexes `segments`. `fare` only where a gate debits something that is
not a segment fare (see Fares).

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
- The journey opens with `ENTER{tap IN}` at the origin and closes with
  `EXIT{tap OUT}` at the destination. Worked example:
  `docs/trip-events.example.jsonc` (Cakung to Rasuna Said, both journeys). `exit` is absent until origin/destination
  doors exist.
- A surcharged corridor (`SURCHARGED_CORRIDORS`, LRT Dukuh Atas to MRT Dukuh
  Atas via KCI Sudirman) expands through its `gatedStationId`:
  `EXIT{tap OUT}` LRT, `WALK`, `ENTER{tap IN}` KCI-SUD, `WALK`,
  `EXIT{tap OUT, fare: 1}` KCI-SUD, `WALK`, `ENTER{tap IN}` MRT.
  `fare` is the corridor fare for the payment method (Rp1 card, Rp3000 QRIS
  Tap). Split of the corridor distance across the walks: builder's call
  (`internalWalkM` is the inside part).
- When the corridor's gated-station neighbour is a `throughOperator` ride (no
  surcharge in v1), there is no passerby tap: emit what the rider does.
- Same-line changes: `ALIGHT`, `BOARD{hint}`, no WALK (Cakung, Bekasi).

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
- `durationS` is the internal-platform walk the router already adds to the
  change time, so it can be set even where `via` is not known.
- v2 fills only what is known today (Sudirman crossing, same-line hints).
  The rest needs direction-keyed platform-change data, see Future.

### Walk time

Every WALK carries `durationS`, timed at the rider's walking-speed setting
(`walking` query param, BRISK..SLOWEST), whether or not the rides around it
are timed. It is the engine's own change rule (`changeBeforeS` in
`libs/tsundere/src/planner/departures.ts`: walks plus in-station allowances at
the rider's pace), so on a timed change it equals v1 `minChangeS`. The engine
already computes it for untimed changes, it just isn't published; the builder
exposes it. A WALK is never untimed.

A transfer WALK's `durationS` runs platform to platform: the walk from the
alighting platform to the gate and from the gate to the boarding platform are
inside it, never separate steps. The moments around it (EXIT, ENTER) carry no
time of their own.

Origin ENTER to BOARD and destination ALIGHT to EXIT are untimed by decision:
the rider asked to go from station to station, so `arrivalAt` stays the train's
arrival, not when they're through the gate.

### Fares

`segments` and `totalFare` stay authoritative. A tap names its `segment`; the
client finds the segment fare there. `Tap.fare` is set only for corridor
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
  byBoard: { step: number, upcoming: LegDeparture[], earlier?: LegDeparture[] }[]
  more?: JourneyDeparture[]
  resumesAt?: string
}
```

Same semantics and ordering rules as v1 (first `upcoming` is the planned one;
`earlier` the 5-minute lookback for late trains).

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

Invariant tests: steps alternate legally (no two spans adjacent; a RIDE is
always bracketed by BOARD/STAY and ALIGHT/STAY); every tap's `segment` exists;
taps balance (each OUT closes an IN); v1 and v2 for the same request agree on
totals, distances, stations ridden and clock times.

## Clients

- **Web.** OTW fetches the new path (`journeyApiUrl`), journey cards render
  `steps` directly. The `?j=` share key must stay stable across v1 and v2 for
  the same route (it is computed from the route, not the shape); verify.
- **Android.** A new mapper from `steps` into the existing `TripPlan`
  (`Ride`/`Transfer`). The engine and stored plans are untouched in this
  project. Name clash: Android already has `TripEvent` (sensor inputs) and
  `TripStep`; the Kotlin DTO for this is `OtwStep` (or similar), never those.

## Migration

1. Server: builder + endpoint + golden/invariant tests. Deployable alone.
2. Web OTW on v2.
3. Android mapper on v2, ship.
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

## Left to the builder

- Where the builder hooks in: build from engine `RouteLeg`s (they carry
  `noTap`, gating, corridor merges) rather than from the v1 response, which has
  already thrown that away. Sharing code with `fare-journey.ts` is encouraged.
- Corridor distance split across its three walks.
- Exact TS names beyond those above; schema descriptions in Indonesian like v1.
- Whether `RIDE.durationS` for TJ comes from `estimate.rideS` directly.

## Calls made in this design (not discussed, check these)

- Origin ENTER and destination EXIT always emitted, with taps.
- `STAY` splits a through-running ride into two RIDE spans.
- Gate-only change is two `TAP` steps, not one combined step.
- `Tap.fare` only for corridor surcharges in v2; segment fares by reference.
- WALK `durationS` uses the engine's change rule (walk + in-station allowances), not distance / pace alone.
- Own KV prefix `otw` (double cache entries during migration accepted).
- WALK `distanceM` optional: in-station walks often have no measured distance.
