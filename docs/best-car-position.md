# Best car position

**Status:** built. API 2026-12-14, web OTW 2026-12-24
(`apps/web/app/components/fare-sheet/car-position-hint.tsx`: a train lit where to
board, with the door, next line or exit pinned over it); coverage is still sparse. Companion to `platform-codes.md`
(same keying and curation model) and `points-of-interest.md` (exits are the
usual target).

## Goal

Tell riders where to stand when boarding so they alight next to the way out or
the connection they need, the way Citymapper does: **"Front"**, not
**"Car 3"**. That saves the walk down a crowded platform at Manggarai or Tanah
Abang, and it's the difference between catching and missing a tight connection.

Why coarse positions instead of car numbers:

- **Train lengths vary.** KRL runs 8, 10 and 12-car sets on the same line, so
  "car 3" is a different spot on the platform from one train to the next.
  "Front" isn't.
- **Nobody sees car numbers.** Riders board where they're standing; they can
  see whether they're at the front, middle or back of the platform.
- **Much cheaper to curate.** A field check can say "the escalator to Exit B
  is at the front end" in seconds; per-car mapping per train length is survey work.

The right spot isn't a property of the station alone. It depends on **which exit**
you're heading for and **what time it is**, because stations change which
escalators run up or down during the day (see [Time windows](#time-windows)).

## Encoding: a bitmask of thirds

The train is split into thirds, **relative to the direction of travel**: `FRONT`
is the leading end, the one that reaches the next station first.

```ts
export const CarPosition = {
  FRONT: 1 << 0, // 1
  MIDDLE: 1 << 1, // 2
  BACK: 1 << 2 // 4
} as const
export type CarPositionMask = number // 0..7
```

| Mask | Meaning | Label |
|---|---|---|
| `0` | no hint (unknown, or not worth showing) | *(nothing shown)* |
| `1` | front | Depan |
| `2` | middle | Tengah |
| `4` | back | Belakang |
| `3` | front or middle | Depan–tengah |
| `6` | middle or back | Tengah–belakang |
| `5` | either end | Ujung depan atau belakang |
| `7` | any car works (verified) | *(nothing shown; see below)* |

Why a bitmask: exits and connectors often sit between thirds (an escalator at the
front-middle boundary), and some stations have useful stairs at **both** ends. A
single enum can't say "front or middle" or "either end" without adding members;
a mask gets every combination from three bits, and the pieces combine with plain
bitwise operations.

**`0` versus `7`.** Both render as nothing, but they mean different things: `0`
is "no data" and `7` is "someone checked, it doesn't matter". Keeping them apart
lets coverage reports tell unchecked stations from checked-and-irrelevant ones.

## Key: arrival direction plus target

A hint depends on three things: the station you alight at, which way the train
arrives, and where you're going next.

```
${stationId}:${lineCode}:${prevHopCode}:${targetId}
```

- **`prevHopCode`**, the station the train comes *from*, fixes the direction.
  It's the arrival-side mirror of `PLATFORM_CODES`' next-hop key, and unlike next
  hop it still works at termini, where the train has no next station.
- **`targetId`** is what you're heading for:
  - a `stationExits.id` (`MRTJ-IST:B`), when the journey ends here or continues on
    foot to a POI;
  - `transfer:${lineCode}` for a same-station line change (`transfer:B`);
  - `transfer:${stationId}` for a walk to another station (`transfer:TJ-H00047P`);
  - `*` for any target: used when no exact entry exists, for stations where the
    answer is the same whatever you're heading for (Lin Cikarang, Jatinegara to
    Kranji: middle, both ways). `carPositionFor` is then the real target if
    known, or absent.

Example: `KCI-MRI:C:JNG:transfer:A` = at Manggarai, on the Cikarang line arriving
from Jatinegara, heading for the Soekarno-Hatta airport line → probably `FRONT`.
*(Illustrative; every real value comes from a field check.)*

### Which exit

The exit is part of the key, so a hint only exists once a target exit is known:

- **Journey continues on foot** (to a POI, or a walk transfer): the exit on the
  closing walk to a POI, as above.
- **Journey ends at the station itself** (no POI picked): if the station has one
  exit (LRTJBDB Setiabudi has only `LRTJBDB-SET:A`), use it. With several exits,
  fall back to a curated per-station **default exit** (the one most riders use),
  and name it in the label (*"… dekat Pintu A"*) so riders heading elsewhere know
  the hint isn't for them. No default, no hint.

## Time windows

Some stations flip escalator directions during the day to follow the peak flow,
so the connector nearest a given exit moves along the platform.

Real case: **LRT Jabodebek Setiabudi** switches its escalators at **10:00**. For
riders arriving **southbound** (from Dukuh Atas, so `prevHopCode` = `DKA`) and
heading for **Exit A**:

| Time | Best position | Why |
|---|---|---|
| before 10:00 | `BACK` | the up escalator toward Exit A is at the back end |
| from 10:00 | `MIDDLE` | after the switch, the usable one is mid-platform |

*(The exact escalator per window still needs a field check before this goes in
as data. Northbound arrivals from Rasuna Said are a separate key and unchecked.)*

So a value is either a plain mask (time doesn't matter, the common case) or a list
of windows:

```ts
export type CarPositionWindow = {
  from: string // 'HH:mm', inclusive, service-day clock (03:00 rollover)
  to: string // 'HH:mm', exclusive
  days?: ('WD' | 'SAT' | 'SUN')[] // omitted = every day
  mask: CarPositionMask
}
export type CarPositionValue = CarPositionMask | CarPositionWindow[]
```

```ts
// LRTJBDB Setiabudi, toward Exit A (illustrative until field-checked)
'LRTJBDB-SET:${line}:DKA:LRTJBDB-SET:A': [
  { from: '03:00', to: '10:00', mask: CarPosition.BACK },
  { from: '10:00', to: '03:00', mask: CarPosition.MIDDLE } // to 03:00 = end of service day
]
```

Rules:

- Windows are matched on the **estimated arrival time at the alighting station**,
  not boarding time: that's when the rider meets the escalators. The trip layer
  already has per-stop times; for TJ-only or untimed results, use the request
  time plus the leg's estimated duration.
- `days` uses the same `WD`/`SAT`/`SUN` vocabulary as `?day=`. Operators often
  run different escalator schedules on weekends; leave it out until a field
  check says otherwise.
- Windows must not overlap; a gap means "no hint" in that period (mask `0`).
- If the arrival is within ~5 minutes of a switch, show the hint for the window
  it lands in but don't try to be clever: switch times drift on the day.
- When the result has **no time** to match against (a bare fare lookup), show
  the hint only if every window agrees; otherwise show both, compactly:
  *"Gerbong belakang (sebelum 10.00), tengah (setelahnya)"*.

## Storage: curated overlay in code

Same decision and reasons as `platform-codes.md`: small, curated, versioned with
the code, and reviewed as a diff. `CAR_POSITIONS: Record<string, CarPositionValue>` in
`@commute/constants`, sparse (only keys with a checked value), and **bump
`API_VERSION` on edits** because results are cached in KV.

Once a station has an interior map (`interior-and-locality-maps.md`), its hints
can be **derived** instead: project the connector nearest each target onto the
platform's travel axis and set the bit for the third(s) it falls in, or two bits if it
sits near a boundary. Curated entries then act as overrides for the cases where
the geometry misleads (a closer escalator that's usually broken, say). Derivation
needs each connector's **direction schedule** (up/down per time window), not just
its position, or it'll fall into the Setiabudi trap: pointing at an escalator
that's running the wrong way.

## Where it shows up

On the **ride leg**, at boarding time, not at arrival: by the time you arrive,
it's too late to move.

- Result timeline, under the boarding station: *"Naik di gerbong **depan**"*,
  with a small train glyph that has the matching third(s) filled.
- Two bits fill both thirds, nothing finer. "A bit front, not the very front"
  is recorded as `3` and drawn as front + middle filled; riders read that
  correctly (decided 2026-12-14). No sub-third positions.
- The hint belongs to the ride leg and names its reason:
  *"… dekat Pintu B"* or *"… untuk transit ke Lin Bogor"*.
- A timed hint is just the resolved mask; the label doesn't mention time unless
  the result is untimed (see [Time windows](#time-windows)).
- Journeys with several ride legs get one hint per leg (each for its own
  alighting target).

API: an optional `carPosition` on the RIDE leg (the mask, omitted when `0` or
`7`) plus `carPositionFor` (the target it was computed for), and, for untimed
results only, `carPositionWindows` (the raw windows) so the client can render the
"before/after" label. `/_internal/otw` sends the windows on timed answers too: the
web hides the hint once the rider picks another train, and shows none on an untimed
ride with windows (the "before/after" label isn't built). All in both
`apps/api` models and `@commute/schemas`.

## Women-only cars

A plain `FRONT` or `BACK` hint can send men to a car they can't board, so the web
marks the women-only car in the drawing and says so under it, only when the advice
includes that end and the rule applies during the ride (`WOMEN_ONLY` in
`car-position.ts`).

| Operator | Cars | When |
|---|---|---|
| KRL | both ends | always |
| MRT Jakarta | both ends | weekdays 07.00-09.00, 17.00-19.00 |
| LRT Jabodebek | last car | weekdays, all day |
| LRT Jakarta | none | |

Checked 2026-12-24. LRT Jabodebek's rule was rush hours only during the December 2024
trial and has been all day since its launch on 23 December 2024. MRT's 2023
announcement names only the front car; both ends is a rider's report, kept because
warning about one car too many is the smaller mistake.
Public holidays count as weekends.

## Scope and coverage

- **Worth it:** long trains and busy transfers, meaning KRL at Manggarai, Tanah Abang,
  Sudirman, Jatinegara, Duri, Kampung Bandan; MRT at stations with exits at both
  ends (Dukuh Atas, Bundaran HI); LRTJBDB at its branch stations.
- **Not worth it:** LRT Jakarta (short trains; always `0`), TJ BRT (a bus has two
  doors, and the halte door, not the car, is what matters: that's a platform-code
  question).
- Start with the transfers people get wrong most (Manggarai first), then the exits
  that POIs point at.

## Build order

1. `CarPosition` + `CAR_POSITIONS` (empty) in `@commute/constants`; schema field
   on the RIDE leg.
2. Resolution in the fare/trip response: for each ride leg, look up
   `${alightStation}:${line}:${prevHop}:${target}`, where the target is the next
   leg's transfer, the exit on the journey's closing walk to a POI, or the station's
   sole/default exit; if the value has windows, pick by estimated arrival time.
3. Timeline rendering: label, train glyph, KRL women-only note.
4. Field-check Manggarai's transfers, then the POI exits, then Setiabudi's
   10:00 escalator switch (southbound first, then northbound; both windows, weekend too).
5. Later: derive from interior maps where they exist.

## Open questions

- Default exits: curate per station, or derive from POI/ridership data once
  there's enough of it.
- Escalator schedules change without notice. Timed entries need a
  `checkedAt` date and should be re-checked more often than plain ones.

- Whether mask `5` (either end) is worth a label, or should collapse to "no hint"
  because it doesn't narrow the choice much.
- Direction of travel for trains that reverse mid-journey (terminus turnbacks
  a rider stays on board through): rare, but FRONT flips.
- Whether to show the hint on departure boards too ("for Exit B, board at the
  front"), or only in journey results.
