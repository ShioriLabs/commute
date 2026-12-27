# Disruptions

Status: **step 1 live since 2026-12-27**, see "Steps". Disruption notices written by hand,
from Discord, before Commute Network exists (`commute-network.md`, 2d).

## The idea

The maintainer scrolls X or Threads, sees that LRT Jabodebek has a problem, and types:

```
/disruption line:LRT Jabodebek note:pintu rungkad
```

Riders of that line see it in the app within a minute or two. It goes away by itself.

A person reads the messy post, decides whether it is real, and sums it up. No feed we know of does
that, and operators' own posts are free text, sometimes late, and often never say it is over.

## Rules

1. **Never say all is well.** Only what someone saw is covered, so no report means "we don't know".
   No "semua lancar", no green mark, no empty state. Without a report, show nothing.
2. **A report, not a fact.** "Ada laporan", never "Gangguan" on its own.
3. **It always ends.** Every notice expires 60 minutes after it was last confirmed, whatever its
   source, unless the maintainer sets another time. A stale one is worse than none. 60 is the value
   for now; step 1 should tell if it is right.
4. **It never changes a route, a time or the commute card's leaving time.** It sits beside them.
5. **Never about a person.** The reporter may be on that train. Say nothing about who reported it,
   where from, or that they are aboard, and never name a train number. See rule zero in
   `commute-network.md`.
6. **Our own words.** Link to the post when there is one. Don't copy it.

## The command

| Option | Required | |
|---|---|---|
| `line` | Yes | Suggested while typing, from our own lines. A whole operator can be chosen too |
| `note` | Yes | What is wrong, up to 80 characters |
| `station` | No | When it is only one station or halte |
| `link` | No | The post. `https` only |
| `minutes` | No | Until it expires. Default 60, at most 240 |

1. The bot answers with a preview, exactly as riders will see it, and **Kirim** and **Batal**.
2. After Kirim, the same message gets **Masih** and **Udah normal** (ends it now, for good). Masih
   starts the chosen time again, also after the notice expired.
3. `/disruptions` lists up to five active notices with the same buttons, only visible to whoever asked.

It is used in a channel of a private server. While riders can't see notices yet, a sent one says
"Belum tampil di aplikasi". Remove that line with step 2.

Nothing reminds the reporter. If they fall asleep, the notice expires, which is the safe way to fail.

## How it works

- **Discord calls the API over HTTP**, so no bot has to stay connected. One route:
  `POST /_internal/discord`, in `routes/discord.ts` and `utils/discord/`.
- **Check the signature** of every request (`X-Signature-Ed25519` and `X-Signature-Timestamp`, over
  the raw body) and refuse the rest. Discord tests this when the address is set.
- **Answer within 3 seconds**, Discord's limit. One database write fits.
- **Check who sent it**: a list of allowed Discord user IDs, kept as a secret. Check it on buttons
  too, not only on the command.
- **Check the line again** on arrival. Discord lets people send text that isn't one of the
  suggestions.
- **No timed job.** The API has none, and needs none here: a notice past `expiresAt` is left out
  when read. Buttons on an old message still work, since each tap is a new request.

### Setting it up

Once, by the maintainer:

1. Create an app in the Discord developer portal and add it to the server with the
   `applications.commands` scope.
2. Set the secrets with `wrangler secret put`: `DISCORD_PUBLIC_KEY`, from the portal, and
   `DISCORD_ALLOWED_USERS`, the allowed Discord user IDs separated by commas. Without both, the route
   answers 503.
3. Apply migration `0019_add_disruptions.sql` to production, then deploy the API.
4. In the portal, set the Interactions Endpoint URL to
   `https://api.commute.shiorilabs.id/_internal/discord`. Discord tests it before saving.
5. Run `pnpm discord:register` in `apps/api`, with `DISCORD_APP_ID`, `DISCORD_GUILD_ID` and
   `DISCORD_BOT_TOKEN` in `apps/api/.env`. Run it again when `utils/discord/commands.ts` changes. The bot
   token never goes to the Worker.

## The tables

One row in `disruptions` is one notice, whoever it came from: the maintainer now, an automated source
or Commute Network later. The reading side and the app only know notices.

```sql
CREATE TABLE IF NOT EXISTS disruptions (
  id          VARCHAR(48)  PRIMARY KEY NOT NULL UNIQUE,  -- random
  source      VARCHAR(32)  NOT NULL,       -- 'MAINTAINER'; later 'NETWORK' or an automated source's name
  sourceRef   VARCHAR(128) NULL,           -- the source's own ID for the problem, never a person's
  type        VARCHAR(32)  NULL,           -- fixed choice, e.g. 'FLOOD'
  note        VARCHAR(80)  NULL,           -- our own words, only from MAINTAINER
  link        TEXT         NULL,
  publishedAt INTEGER      NULL,           -- NULL = draft, never shown
  confirmedAt INTEGER      NOT NULL,       -- the age riders see counts from here
  expiresAt   INTEGER      NOT NULL,
  endedAt     INTEGER      NULL,
  createdAt   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (source, sourceRef),
  CHECK (type IS NOT NULL OR note IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_disruptions_expiresAt ON disruptions (expiresAt);

CREATE TABLE IF NOT EXISTS disruptionScopes (
  id           INTEGER     PRIMARY KEY,
  disruptionId VARCHAR(48) NOT NULL REFERENCES disruptions(id) ON DELETE CASCADE,
  operator     VARCHAR(8)  NOT NULL,
  lineCode     VARCHAR(8)  NULL,           -- NULL = every line
  stationId    VARCHAR(48) NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  toStationId  VARCHAR(48) NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,

  CHECK (toStationId IS NULL OR (stationId IS NOT NULL AND lineCode IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_disruptionScopes_disruptionId ON disruptionScopes (disruptionId);
```

A notice shows when `publishedAt` is set, `endedAt` is null and `expiresAt` is ahead. Times that get
compared are Unix seconds, so no text dates in two formats.

**Where it is** has its own table, because one power failure at Manggarai stops several lines:

| Scope | `lineCode` | `stationId` | `toStationId` |
|---|---|---|---|
| Whole operator | | | |
| Whole line | set | | |
| One station or halte | set or null | set | |
| Between two stations, both directions | set | set | set |

**`source` and `type` have no `CHECK` list.** SQLite can't change one without rebuilding the table.
The API holds the lists. An app that gets a value it doesn't know shows plain "Ada laporan".

### What each source does

| | Maintainer | Automated | Network |
|---|---|---|---|
| A row starts as | A draft | A draft, sent to Discord | Published, once enough riders agree |
| Published by | Kirim | Kirim | The quorum |
| `sourceRef` | Null | The post or alert ID | Null |
| Words | `note` | `type`, plus a `note` the maintainer adds | `type` only |
| Kept alive by | Masih | Masih, or the source still saying so once published | A new quorum |

- **Automated sources send the same thing many times.** `sourceRef` finds the row to update. An
  update never clears `endedAt`, so Udah normal wins over a feed that is still repeating itself.
- **An automated source may skip the draft only after it has proved itself**, decided per source in
  the code. Its silence never means all is well.
- **A source ends only its own notices.** The maintainer can end any.
- **Two sources can report the same problem.** Keep both rows, so one being wrong doesn't touch the
  other. The app shows one notice per line, the maintainer's first.

### Network reports are not notices

A single rider's report never goes in `disruptions`. Reports get their own short-lived table when
Network is built, following "Credentials and linkage" in `commute-network.md`. Reaching the quorum
writes one notice, and that notice says nothing about the reports behind it:

- No link back to them, no count, and no credential, not even hashed.
- `confirmedAt` moves only with a new quorum. If one more report moved it, the age on screen would
  change with one person on that train.

Never store the maintainer's or a trusted reporter's Discord ID either.

### Left out on purpose

A new empty column is cheap to add later, so these wait until something needs them: a start time for
planned work, a single direction, and how bad it is.

## Reading it

`GET /_internal/disruptions` gives every notice that is showing, in one small answer for all pages.

```
{ id, source, type, note, link, confirmedAt, expiresAt,
  scopes: [{ operator, lineCode, stationId, toStationId }] }
```

- `scopes` is a list from the first version, even while the command writes only one.
- Leave out `sourceRef` and `createdAt`. Neither is for riders.
- Cache it for 60 seconds at most, and ask again every few minutes while the app is open.
- **The app checks `expiresAt` itself.** Answers are also kept on the device, so a phone that went
  offline would otherwise show yesterday's problem.
- When the request fails, show nothing new and no error. The rest of the page doesn't depend on it.
- Not in the public API. Others would show it without the rules above.

## In the app

> **Ada laporan di LRT Jabodebek**
> Pintu rungkad · 12 menit lalu

The age counts from `confirmedAt`. The heading says who it came from: "Ada laporan" for the
maintainer, "Dilaporkan pengguna" for Network. Automated sources get theirs when there is one.

In order:

1. The line page and the pages of its stations. For one station, only that station and the line.
2. The commute card and saved routes, when a ride uses that line.
3. Trips in Temukan, on the ride itself.

Not on the map, and no banner on home for a line the rider doesn't use.

## Steps

1. The tables, the Discord route and the commands, with nothing shown to riders. Use it for two weeks
   and see how often there is something to report, and how long after it started. Live since
   2026-12-27, review around 2027-01-10.
2. The line and station pages.
3. The commute card, saved routes and Temukan.
4. A few trusted reporters. Decide then whether a second person must confirm.

### After the two weeks

- **How often, and where?** If it is twice a month, stop here.

  ```sql
  SELECT date(d.createdAt, '+7 hours') AS day, s.operator, s.lineCode, d.note
  FROM disruptions d JOIN disruptionScopes s ON s.disruptionId = d.id
  WHERE d.publishedAt IS NOT NULL ORDER BY d.createdAt;
  ```

- **How late?** The ID in an X link holds the time of the post, so no start time has to be typed. This
  is the delay after the post, not after the problem started.

  ```sql
  SELECT note, (publishedAt - ((CAST(substr(link, instr(link, '/status/') + 8) AS INTEGER) >> 22)
    + 1288834974657) / 1000) / 60 AS minutesLate
  FROM disruptions WHERE publishedAt IS NOT NULL AND link LIKE '%/status/%';
  ```

- **Is 60 minutes right?** Compare `endedAt` with `expiresAt`, and count the notices that needed Masih
  (`confirmedAt > publishedAt`).

## Later

- **Hearing about it sooner.** The maintainer's own phone could pass operators' X notifications to
  Discord as a draft, never straight to riders. It must drop everything else on the phone first, since a
  notification listener also sees chats and codes.
- **Commute Network** adds reports from riders, with fixed choices and a quorum. It writes to the
  same table (see "The tables"). Free text stays for trusted reporters only.

## Open questions

- Planned changes, such as weekend track work, last for days. This isn't built for them.
- Android needs its own reading side. Before or after step 3?
