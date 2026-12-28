# Rumah & Tujuan

Status: **step 1 built 2026-12-27** on the web, 2026-12-28 on Android. A card on home that says when to leave for work or
school, and when to leave for home.

## What the rider sets

In Pengaturan, "Rumah & Tujuan" (`app/routes/settings/commute-places.tsx`):

- A station near home and one near the other place, called Kantor, Sekolah or Kampus.
- The minutes from each place to its platform, 0 to 90. We add no hidden margin.
- **Jam Masuk**, when to be there, and **Jam Pulang**, when they can leave. Default 09.00 and 17.00.
  Pulang may be earlier than Masuk, for a night shift.
- **Hari ke Kantor**, the days they go. Default Monday to Friday. Public holidays (`HOLIDAYS`) are
  days off unless they turn on "Tetap masuk di tanggal merah". Cuti bersama isn't, since many
  still work.

Home shows nothing new until both stations are set.

## What the card says

| When | It points to | It leads with |
|---|---|---|
| Before Jam Masuk | The other place | The last time to leave and still make it |
| That time has gone, up to 1 hour after Jam Masuk | The other place | The trip that arrives first, marked "Udah gak keburu" |
| Until Jam Pulang | Home | Of the trips after Jam Pulang, the one that arrives first |
| From Jam Pulang to halfway to the next Jam Masuk | Home | Of the trips from now, the one that arrives first |

- The minutes at both ends count. For Masuk 09.00 and 5 minutes from the station, trains must be in
  by 08.55, rounded down to 5 minutes.
- Leaving time = boarding time − minutes. A train the rider can't reach is never shown.
- When a bus comes first there is no timetable. With a deadline the card says "Berangkat sekitar",
  from `leaveBy` (see `arrive-by.md`). Without one it shows the trip's length and no countdown.
- On a day off there is no card. A day counts by when Jam Masuk falls, so a Friday night shift still
  shows the way home on Saturday. The card goes, and comes back, halfway through the time off.
- The flip button shows the other direction for now, ignoring the set times. It lasts until the app
  reopens or the direction turns by itself.
- A tap opens Temukan on the same train, with the same time asked. That time is never stored.

The code is `app/components/commute-card/`; the direction is `nextCommute` in
`utils/commute-places.ts`.

On Android the card is `presentation/commute/` in `:feature:journey:impl`, with `NextCommute.kt` and
`LeavePlan.kt` in its `domain/`. The page is `presentation/commuteplaces/` in `:feature:settings:impl`.

### Where Android differs

The web still does the first of each:

- **A tap when the card asked for now.** The web can open Temukan with a later time the rider picked
  there before. Android always opens the trip page with what the card asked.
- **Late, and the deadline's request failed.** The web doesn't mark the trip. Android still says
  "Udah gak keburu".
- **After the direction turns by itself.** A flip on the web comes back the next time the direction
  is the one it was made in. On Android it is gone.

## Privacy

Home and work together identify a person, so they stay on the device.

- One `localStorage` key, `commute-places`. Cleared in the page itself or in Atur Data.
- On Android, their own DataStore file, `commute_places`, left out of Google backup and device transfer.
- The API gets what any route search sends: two stations and a time. Never the names, the minutes
  or which end is home. It doesn't log the time.
- Never put them in a share link, a report or a log.

## Not built

- **A reminder while the app is closed.** A web app can't schedule its own notification. On Android
  a local alarm can do it, with nothing leaving the phone. On the web it needs a server that knows
  when to push, so it must be optional and encrypted.
- **Lite**, which has no Temukan.
