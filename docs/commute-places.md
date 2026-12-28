# Rumah & Tujuan

Status: **built 2026-12-27** on the web, 2026-12-28 on Android. Separate routes each way **2026-12-29**, on both.
A card on home that says when to leave for work or school, and when to leave for home.

## What the rider sets

In Pengaturan, "Rumah & Tujuan" (`app/routes/settings/commute-places.tsx`):

- **Berangkat**, from a station near home to one near the other place. That place has no name, since
  it can be an office, a market or a hospital. With the minutes from home to the first platform and
  from the last one to the other place, 0 to 90. We add no hidden margin.
- **Pulang**, Berangkat reversed until they change it. Each field follows Berangkat on its own, so a
  new office moves both. It can end elsewhere: one station may have the later train in the morning,
  another be nearer going home. There are no minutes at the end, since the card has no use for them.
- Either can be filled from a saved route.
- **Jam Masuk**, when to be there, and **Jam Pulang**, when they can leave. Default 09.00 and 17.00.
  Pulang may be earlier than Masuk, for a night shift.
- **Hari Berangkat**, the days they go. Default Monday to Friday. Public holidays (`HOLIDAYS`) are
  days off unless they turn on "Tanggal Merah Juga Masuk". Cuti bersama isn't, since many
  still work.

The page shows each route as one summary row; a tap edits it in a sheet
(`settings-sheet/commute-route-sheet.tsx`), and nothing changes until Atur.

## Backed by saved routes

Both pairs live in the saved list (`saved-stations`). `commute-places` only points at them, and a
direction counts while its pair is there, so home shows the card once both are set and saved.

- **Atur** adds a missing pair to the end of the list (`syncCommuteRoutes`).
- **Changing Berangkat** leaves its old pair as a normal saved route. A Pulang that only followed it
  is swapped in place, if the commute added it.
- **Removing a pair** anywhere asks first, then the card goes. The times and minutes stay, and saving
  the pair again brings the card back.
- **Hapus Semua** also removes the pairs the commute added (`added`), never the rider's own.
- While the card shows, home hides the saved cards for these two routes. They are back on a day off.
- Commutes from before this save their pairs once, on opening the app (`backCommuteOnce`).

## What the card says

| When | It points to | It leads with |
|---|---|---|
| Before Jam Masuk | The other place | The last time to leave and still make it |
| That time has gone, up to 1 hour after Jam Masuk | The other place | The trip that arrives first, marked "Udah gak keburu" |
| Until Jam Pulang | Home | Of the trips after Jam Pulang, the one that arrives first |
| From Jam Pulang to halfway to the next Jam Masuk | Home | Of the trips from now, the one that arrives first |

- The minutes at both ends count on the way there. For Masuk 09.00 and 5 minutes from the station,
  trains must be in by 08.55, rounded down to 5 minutes.
- Leaving time = boarding time − minutes. A train the rider can't reach is never shown.
- When a bus comes first there is no timetable. With a deadline the card says "Berangkat sekitar",
  from `leaveBy` (see `arrive-by.md`). Without one it shows the trip's length and no countdown.
- On a day off there is no card. A day counts by when Jam Masuk falls, so a Friday night shift still
  shows the way home on Saturday. The card goes, and comes back, halfway through the time off.
- The flip button shows the other direction for now, ignoring the set times. It lasts until the app
  reopens or the direction turns by itself.
- A tap opens Temukan on the same train, with the same time asked. That time is never stored.
- A trip that arrives too late always says "Udah gak keburu", even when the arrive-by request failed.

The code is `app/components/commute-card/`; the direction is `nextCommute` in
`utils/commute-places.ts`.

On Android the card is `presentation/commute/` in `:feature:journey:impl`, with `NextCommute.kt` and
`LeavePlan.kt` in its `domain/`. The page is `presentation/commuteplaces/` in `:feature:settings:impl`.
The rules for the two routes are `CommuteRoutes.kt` in `:core:datastore`, and the question before
removing a pair is `RoutePins.kt` there.

### Where Android differs

The web still does the first of each:

- **A tap when the card asked for now.** The web can open Temukan with a later time the rider picked
  there before. Android always opens the trip page with what the card asked.
- **After the direction turns by itself.** A flip on the web comes back the next time the direction
  is the one it was made in. On Android it is gone.

## The reminder (Android)

Two switches on the page, both off at first: "Ingatkan berangkat dari rumah" and "Ingatkan pulang".
Each sends a notification 10 minutes before leaving, with the app closed. They show while both pairs
are set and saved, and without that nothing is sent.

- The leaving time is the card's. When a bus comes first on the way home there is no such time, so it
  counts from Jam Pulang.
- Once per direction per commute, and never after the leaving time. Quiet on days off, when Jam Masuk
  can't be made, when nothing runs, and while a trip is running.
- Offline it goes by the last answer held and says "sekitar". With none it tries again.
- It shows clock times only, never a station or which place it is about. Android hides a private
  notification on the lock screen only if the rider chose to hide sensitive ones.
- A tap opens the trip page. The trip goes as an intent extra, never as a link.

**The alarm.** It is inexact, as an exact one needs a permission granted by hand. Android may bring it
late by up to 75% of the wait, at most an hour. So `alarmFor` aims early enough that the latest it
can come is still on time, and an alarm that comes early sets the next one, nearer. Each one works
the leaving time out again. The first is up to 5 hours before Jam Masuk, or 1 hour 45 before Jam Pulang.

What it can't do:

- Xiaomi's and similar battery savers can block it. A force stop ends it until the app is opened.
- Android gives an app that is rarely opened fewer alarms, so the reminder may come late or not at all.
- It doesn't know where the rider is, so it also reminds one who has left without starting a trip.

The code is `domain/LeaveReminder.kt` and `reminder/` in `:feature:journey:impl`.

## Privacy

Home and work together identify a person, so they stay on the device.

- Two `localStorage` keys. `commute-places` has the times, the minutes and which end is home, and is
  cleared in the page itself. The pairs are in `saved-stations`, as any saved route.
- On Android, `commute_places` is its own DataStore file, left out of Google backup and device
  transfer. The pairs are also in `commute_saved`, which is backed up, as any saved route: they don't
  say which end is home.
- The API gets what any route search sends: two stations and a time. Never the names, the minutes
  or which end is home. It doesn't log the time.
- Never put them in a share link, a report or a log.

## Not built

- **The reminder on the web.** A web app can't schedule its own notification. It needs a server that
  knows when to push, so it must be optional and encrypted.
- **Lite**, which has no Temukan.
