# Same-line train changes as their own cards

**Status:** *accepted* (2026-12-02). Built, not yet committed or deployed. Engine side: `libs/tsundere/src/planner/split.ts`, reached through `Tsundere.bestRideSplit`. API side: `withRideSplits` in `apps/api/src/utils/journey-times.ts`, run inside `retimeTrips`.

## Context

The search is line-level. Cikarang to Pasar Senen comes out as one ride on line C. `resolveDepartures` (`libs/tsundere/src/planner/departures.ts`) then times that ride with **one** train that serves the whole of it. Changing trains part-way along the same line is never considered, although regulars do it on purpose.

Measured on 2026-12-02 against the Gapeka 2026 timetable on the local API:

- **Cikarang to Pasar Senen at 07:00.** The router offered only 6019: 07:49, Senen 08:44. Riding 5047 to Bekasi and changing to 6015 reaches Senen at **08:08**, 36 min sooner. 6015 starts at Bekasi.
- **Cikarang to Manggarai at 07:30.** The router offered only 5059: 08:23, Manggarai 09:23. A change at Bekasi onto 5529 reaches Manggarai at **08:48**.
- **Pasar Senen to Cikarang at 17:00.** The "fewest changes" card rode line C the long way round its loop, through Kampung Bandan, Angke and Manggarai, with no times. No single train runs that way. It is two trains joined at Kampung Bandan.

Line C's Cikarang branch is thin because the double-double track to Cikarang is unbuilt. Most westbound trains start at Bekasi, so Bekasi turnbacks carry the frequency. The user, who changes there daily, says:

- **Cakung westbound** is a same-platform change.
- **Bekasi** needs a platform change, but boarding at the first stop gets a seat when there is time.

Prior art the user pointed to: the JR East app offers a half-circle Yamanote trip both ways round (sotomawari and uchimawari), not just the fastest.

## Decision

Add same-line changes as a **per-request pass after the search** (approach A below):

1. **The engine finds the stop.**
   - `bestRideSplit` cuts one ride leg at each stop along it and times each cut with the unchanged `resolveDepartures`.
   - Two RIDE legs back to back with no transfer are already timed as a change of vehicle there, charged the in-station allowance (`changeSecondsAt`, about 84 s at average pace). So a split is timed by exactly the rule every other change is.
   - The pass never splits a separately gated line (KA Bandara), and never splits a ride shorter than 4 stops.
2. **Picking among stops that arrive in the same minute:**
   - first, a stop where the second train **starts** and the rider has at least 6 min to cross for a seat (Bekasi);
   - then a **same-platform** change: both trains on the same `PLATFORM_CODES` entry (Cakung westbound, `3/4`);
   - otherwise the latest stop that connects.

   The reason is published as `changeHint: 'ORIGIN_SEAT' | 'SAME_PLATFORM'` on the second ride leg. The web shows it next to "Pindah kereta".
3. **The API builds the card.**
   - It cuts the wire legs to match and stamps them with the existing `toRouteLegs` and `timeOnce`, so a split card is timed by the same code as every other card.
   - Fare and `transferCount` are copied from the parent card. There is no tap-out at the change station, and a same-station change is not a transit, by the earlier [[transfer-count-semantics]] decision. `boardings` goes up by one.
   - Nothing is cached. The KV route body is untouched.
4. **Card rules, decided with the user:**
   - A split arriving **at least 5 min** sooner than anything its parent card offers (`moreDepartures` included) becomes **its own card**. The direct card stays.
   - A rail card that no single train runs is **replaced** by its split. It is kept only within **20 min** of the earliest card, so a loop shows both ways round only when both are sane.
   - A rail card that neither one train nor one change can time is **dropped**, unless it is the last card left.
   - An added split is dropped when another card arrives no later with no more boardings.
   - Journeys with a TransJakarta ride are never touched.

## Consequences

- Cikarang riders see the 08:08 card above the 08:44 one. Loop trips get timed "other way round" cards instead of junk.
- Split cards carry no `moreDepartures` in v1, so a rider who misses the change train gets no list of alternatives on that card.
- No new "Tercepat" badge. `byArrival` already sorts the split card first. An arrival badge would re-badge every journey in the app, which is a separate decision.
- **The Manggarai feeder never shows up.** The case that started this was the Manggarai–Angke feeder (5525, 5715, 5717) leaving ahead of a through train. A search of 5 origins × 3 destinations from 05:00 to 22:40 found no case where the timetable alone puts the feeder ahead. It only wins when the through train overruns its dwell, which needs live data.
- **Platforms come from `PLATFORM_CODES`** (`@commute/constants`, the same table the departure boards use). The API passes it to the engine as `platforms`. A key can carry `<prevStop` (`KCI-JNG:C:KLD<POK`) where the platform depends on where the train came from; the boards ignore those keys. A station or direction missing from the table means "unknown", never "different platform".
- **Station zones** (`STATION_ZONES` in departures.ts) price changes across a station. A train's zone comes from its line, else from its platform, and a change between zones costs that station's walk. Stair flights count as `STAIR_FLIGHT_M` = 55 m each, an estimate.
  - Jatinegara, by platform: 1/2 (Manggarai side) and 5/6 (Senen side). The walk is 120 m (map, centre to centre) plus 2 flights, about 3:12 at average pace.
  - Manggarai, by line: C on floor 1, B on floor 3. The walk is 2 flights plus a PLACEHOLDER 100 m horizontal, about 2:55 at average pace.
  - Neither walk has been timed.
- **Cost:** a few dozen extra timing calls per long rail leg. Local `/_internal/trips` stayed at 27–154 ms. `hasLaterTrip` scans every trip per timed leg and is the part to watch.
- **Chain gaps:** about 22% of KCI trips have gaps in their stop chain, so a real route can look untimed only because our data is missing stops. The "never drop the last card" guard covers the worst case. Every `trips.regression` case whose answer changes needs its reason written down.
- **Android** (`feature/android-app`) has not been checked against two consecutive same-line RIDE legs. A C-to-B change at Manggarai has the same shape, so it may already work.
- No `API_VERSION` bump is needed. The cached body does not change, and `changeHint` is optional.

## Alternatives considered

- **B. Trip-by-trip rail search (RAPTOR over the trips layer).** It would find every change, including a cross-line change part-way along a ride (off C onto B at Manggarai). Rejected for now:
  - it rewrites the engine's core;
  - it only works for rail, because TransJakarta cannot be timed this way ([[time-aware-routing]]), so routing would split into two engines.

  A does not block it. A stays a separate pass after the search.
- **A hint on the direct card** ("lebih cepat kalau ganti di Cakung") instead of its own card. Rejected by the user in favour of a separate card.
- **Making the split the default answer.** Rejected: it pushes a change onto riders who would rather sit through.
- **Always showing both ways round a loop, like JR East.** Rejected: on line C the long way can be an hour or more plus a change, and it mostly clutters the list. The 20 min window keeps the real choices, such as Senen versus Manggarai.

## Addendum (2026-12-06): through-running is not a change

Full Racket trains (55xx, 60xx) change number at Kampung Bandan and run on as N+1. KAI Commuter announced the rule on 2025-04-04, and the timetable trace matches it. The planner now treats N plus N+1 as **one ride leg**, not a split.

- **Engine:** `loadGraph({ continuations })` puts the hand-overs into the trip index. `candidatePatterns` (in `departures.ts`) also returns a one-off pattern over the leg's own stops, joining N and N+1. Building it per leg avoids loops that repeat a station. No change time is charged. The leg keeps N's trip id, uses N+1's headsign, and carries `continuesAs`. `bestRideSplit` never offers a continuation pair as a change.
- **API:** `buildContinuations` (`apps/api/src/utils/continuations.ts`) derives the list from `TRIP_PATTERNS` and `THROUGH_RUNNING`. On 2026-12-06 it found 79 hand-overs (45 of them 55xx, 34 of them 60xx). The wire leg gets `continuesAs: { tripId, station }`.
- **Web:** the fare card shows "Ganti nomor di Kp. Bandan, tetap di kereta". The new number is left out, because picking a later train in the departure picker would make it stale.
- **Measured:** Rajawali to Duri at 07:00 was 6011, then a change to 5038, arriving 07:47. It is now 6011 running on as 6012, arriving 07:32.
- **Open: Android.** Trip mode tracks the train by `tripId` (N). After Kampung Bandan the live train is N+1, so it should follow `continuesAs`.
