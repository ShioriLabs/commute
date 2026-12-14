# Conductor simulator (preliminary)

**Status:** idea, 2026-12-14. Nothing built. A separate, non-transit-app project
that reuses Commute's data.

## Pitch

You ride as the conductor of a real KRL run, such as an early-morning Bogor →
Jakarta Kota train from the current Gapeka. At every stop you:

- make the "next station" announcement in the right window
- open the doors on the correct side
- hold them for the dwell time
- close them when the platform clears
- keep to the timetable

The automated announcements and the in-car PIDS run alongside and react to what you do.
Scoring is punctuality, door-side mistakes, and how well you handled the crowd.

## What Commute already provides

| Need | Source |
|---|---|
| Run, stops and scheduled times | KCI Gapeka stop times (real train numbers); MRTJ, LRTJ, LRTJBDB boards |
| Station names and numbers | line detail (`/lines/:op/:code`), e.g. AB01, B20 |
| Connections ("transit ke ...") | hubs, `otherLines`, same-line change cards (`docs/same-line-changes.md`) |
| Exits ("pintu keluar ...") | station exits (`station_exits.sql`) |
| Platform number | `PLATFORM_CODES` overlay (`docs/platform-codes.md`) |
| Dwell and lateness | scheduled arrive/depart; known padded runs (`kci-padded-trips`) |
| Crowd at the doors | ridership curves, station density model (`docs/station-density.md`, `docs/train-load-plan.md`) |
| Special cases | KPB through-running vs turn-back, the Sudirman crossing, last train |
| Track position between stops | track shapes (`docs/track-shapes.md`) |

## Gaps

- **Door side.** Nothing records which side the doors open (left/right/both), and
  platform numbers don't imply it. It needs a small curated table keyed per station,
  line and direction, like `PLATFORM_CODES`. Android trip mode could use it too.
- **Train composition.** 8/10/12 cars, and which cars stop short of a short
  platform. Partly in `docs/best-car-position.md`.
- **Announcement audio.** Needs our own scripts and voice (see below).

## Must be original

- **Voice and chimes.** KCI's recorded announcements and jingles are theirs and
  can't be used. Write template scripts (Indonesian + English) and voice them with
  TTS or our own recordings.
- **PIDS look.** Our own design. Showing the same kind of information is fine;
  copying KCI's screen layout or branding is not.
- **Data use** stays within each operator's terms, and OSM-derived shapes carry
  ODbL attribution.

## First slice

1. One line (Bogor), one real run, read-only from the existing API.
2. A door-side table for that line only.
3. Doors (open/close, side), the dwell clock, the "next station" announcement
   window, and an automated PIDS.
4. Scoring: departure delta per stop, wrong-side opens, missed announcements.

## Open questions

- Platform: web (reuse the app stack) or native?
- Announcement voice: TTS vs recorded, and which language goes first.
- Crowd model: static per-station density, or simulated boarding?
- Does it live in this repo (a new `apps/` package) or its own?
