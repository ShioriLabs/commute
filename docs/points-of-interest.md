# Points of interest (POIs)

**Status:** the engine and the empty tables are built, the rest is design. Rewritten 2026-12-26 for the trips planner, OTW
steps and Temukan; the first version was written for `/fare` alone. Batch 1 is
fixed, and three of its places go first (see "Build order"). Companion to
`transit-hubs.md`, `trip-events.md` and `arrive-by.md`.

## Goal

Riders think in places, not stations. Let them type GBK, Gambir or ICE in
Temukan and get a whole trip: which stop, which door, and the walk.

A nickname in `search-aliases.ts` already sends "monas" to one halte. A POI does
what an alias can't:

- **Picks the stop per trip.** From Lebak Bulus, GBK is a walk from the MRT. From
  Serpong it may be Palmerah.
- **Names the door** and gives the walk from it.
- **Explains a misleading name.** KRL doesn't stop at Gambir.

An alias is a name for the station itself. A POI is a place near one.

### Not in scope

- `/fares`. It is public, runs on `findRoute`, and its answer must not move. POIs
  work on `/_internal/otw` only, plus `/_internal/trips` for as long as that shares
  its code.
- Arbitrary addresses and "from my location" (`valhalla-service.md`). They can
  reuse the access walks below.
- Walking directions. We give metres, time and a door, not a path.

## The core idea: a POI is an end, never a stop

A POI is a trip end whose only links are walks to nearby stations. It exists only
for the request that asks for it.

Fares are priced on rides, so an access walk can't change a fare.

### Several stops, and the planner picks

GBK has stations on several sides. List each one worth walking to and let
`findRoutes` choose. It returns several journeys, so a rider can see "Istora, one
change" beside "Palmerah, direct".

Every journey pays for its access walk, so a long one loses on its metres, not on a
special rule.

### Districts

Senopati and Kemang have no door. Choosing their stations is a curation call: where
people actually get off.

### Too far to walk

There is no global walking limit; decide per link. A link with no `distance` means
"get off here, the rest isn't a walk we'd suggest". The trip ends at that station,
with no walk step, and the POI's `note` says what's left. ICE BSD is the first case:
Cisauk is about 2.7 km away in a straight line.

**Never mix the two kinds of link on one POI.** A trip that stops at a too-far station
pays nothing for what's left, so it would beat every honest walk.

## POI vs hub vs station

- **Station:** a `stations` row with ride edges.
- **Hub** (`transit-hubs.md`): stations that form one interchange. Members are stations.
- **POI:** a named place that is neither, linked to stations by walks.

POIs get their own tables. Putting landmarks in `hubs` or `stations` would leak them
into hub pages, boards and the public API.

The id is `POI-<NAME>`, stable, and the prefix is how code tells a POI from a station.

## Storage

Provisional migration `add_pois.sql.provisional`, types in `db/schemas/pois.ts`. Wrangler skips it
because of its name. Give it the next free number and a `.sql` ending when the walks are checked.

```sql
CREATE TABLE IF NOT EXISTS pois (
  id        VARCHAR(48)  PRIMARY KEY NOT NULL UNIQUE,  -- stable, e.g. 'POI-GBK'
  name      VARCHAR(128) NOT NULL,
  keywords  TEXT         NULL,                         -- JSON array of nicknames, lowercase
  category  VARCHAR(32)  NULL,
  note      TEXT         NULL,                         -- one line shown with the trip
  latitude  REAL         NULL,                         -- for maps, never for distances
  longitude REAL         NULL,
  score     INTEGER      NOT NULL DEFAULT 0,
  createdAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS poiStations (
  id        VARCHAR(96)  PRIMARY KEY NOT NULL UNIQUE,  -- `${poiId}:${stationId}`
  poiId     VARCHAR(48)  NOT NULL REFERENCES pois(id) ON DELETE CASCADE ON UPDATE CASCADE,
  stationId VARCHAR(48)  NOT NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  exitId    VARCHAR(64)  NULL REFERENCES stationExits(id) ON DELETE SET NULL ON UPDATE CASCADE,
  entrance  VARCHAR(128) NULL,                         -- where the walk meets the place
  distance  INTEGER      NULL CHECK (distance > 0),    -- walking metres; NULL = too far to walk
  source    VARCHAR(16)  NULL,                         -- 'FIELD' | 'OSM', where distance came from
  createdAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (poiId, stationId),
  CHECK ((distance IS NULL) = (source IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_poiStations_stationId ON poiStations (stationId);
```

- **`entrance`** says which gate the walk was measured to. Walks from two stations may end
  at different gates.
- **`latitude` / `longitude`** are for maps only. Distances never come from them.
- **`distance` and `source`** are both set or both empty; the database rejects the rest,
  along with a zero distance and the same station twice.
- **One walk per station**, the same length both ways. If a one-way gate ever breaks that,
  add a second distance.
- **No `slug`** until POIs have pages.

Seed from a hand-written `pois.sql`, like `station_exits.sql`.

### Exits: which door to use

"Take the MRT to Istora" is half an answer at a station with four exits. `exitId`
names the door, and `distance` is measured from it to `entrance`.

- One row per (POI, station), with the best door. A second door that also works is
  not a routing matter.
- `exitId` is optional. Without it the trip still works; it just names no door.
- Exits never enter the graph.

Who has exits today: MRTJ all 13 stations, LRT Jakarta and LRT Jabodebek 21 between
them, KCI only Sudirman, Kranji and Cakung. **Palmerah, Juanda, Gondangdia,
Cisauk and every TJ halte have none**, so those walks start without a door.

### Rules for the links

- **List every stop a rider would sensibly walk to**, not just the nearest.
- **List both sides of an "Arah" halte.** Each side serves one direction, so with one
  missing, half the trips can't use it. POIs are not in the place index, so nothing
  fills the other side in.
- **A direct link must not be longer than a chain.** If POI to A plus the transfer A
  to B is shorter than the POI's own link to B, the planner walks through A. The
  result is one merged walk with the wrong metres and no door. `buildGraph` corrects
  this for transfers; for POIs, a seed test should fail on it.
- **Only routable stops.** The graph has 376 stops with edges. Most street-side TJ
  stops, "GBK Pintu 7" and "St. Gambir 1" included, are not among them.

### Where distances come from

Measure each link once along the footpaths on OpenStreetMap, from the exit where there is
one to the entrance people use. Check it against what the ground is like: footbridges, shut
gates and closed footpaths (Gondangdia to Gambir). Mark it `OSM`, then `FIELD` once somebody
has walked it. Don't measure on Google Maps: `source` has no value for it, and its terms
restrict storing its results. No routing service (`valhalla-service.md`).

### Categories — take Jak Lingko's, don't invent one

`category` uses the POI vocabulary from the official DKI wayfinding standard rather than
a set coined here (see `jaklingko-wayfinding.md`). The rider has already met these
categories on station totems and locality maps, and each one has a drawn pictogram
waiting if we ever render category icons:

> Pasar, Masjid, Gereja, Pura, Klenteng, Vihara, Monumen, Museum, Kantor Polisi, Pemadam
> Kebakaran, Rumah Sakit, Sarana Olahraga, Penginapan, Pusat Perbelanjaan, Kantor
> Pemerintahan, Sekolah/Universitas, Apartemen/Perkantoran, Perumahan, SPBU, Pusat Wisata,
> Perpustakaan, Taman/RPTRA, Restoran, Kafe, Kantor Pos, Kedutaan Besar, Teater, Galeri
> Seni, Pantai, Bank.

Two additions of our own, both justified by things the standard handles differently:

- **`DISTRICT`** — the standard has no district category because a totem stands *inside*
  the district and never needs to point at it as a destination. We do (see the nightlife
  archetype above), so this one is ours.
- **`LANDMARK`** — the standard's answer for famous places is a *bespoke glyph per place*
  (Monas, Istiqlal, Kota Tua, GBK, Ancol…), which is an artwork commitment we aren't
  making. `LANDMARK` is the honest stand-in for "famous enough to deserve its own mark".

### What earns POI status — the two-tier test

The standard's curation criteria, worth following because they select for **navigational**
value rather than importance:

- **Primary** — a public attraction with heavy visitation; the nearest transit or
  bike-share access point; a distinctly local place; internationally recognised.
- **Secondary** — memorable and easily identified along a walking route; heritage or
  architecturally unusual; a place that *defines* an area; an important or well-known
  building; sited at a major junction.

The secondary tier is the useful one and the easy one to get wrong. A strange-looking
building on a corner is a better POI than a nationally significant one set back behind a
wall, because the test is "can the walker confirm they're on track", not "does this
matter". Curate `pois` rows against these, not against a mental list of famous places.

### Roster

Fixed 2026-11-25. Batch 1 was picked so that every kind of POI and every way this
can go wrong shows up at least once.

A POI earns its place where the name is **ambiguous** (many stops match "Ragunan")
or **misleading** (the stop named after a place isn't the way to it). Plain name
matching is already covered by search and its aliases.

#### Batch 1

Stops were checked on 2026-12-26 against the local database's edges, so all of them
are routable. Metres are **straight lines from a rough centre point**, and those points were
written from memory, not taken from a source. They are for picking candidates; never seed
them, or the points.

| id | Name | Category | Keywords | Candidate stops (straight line) | Why it's in batch 1 |
|---|---|---|---|---|---|
| `POI-GBK` | Gelora Bung Karno | `LANDMARK` | gbk, gelora | MRTJ-IST 830, MRTJ-SNY 900, KCI-PLM 1340, TJ Senayan Bank Jakarta (H00067P) 760, TJ Gerbang Pemuda (H00218S + H00219S) 890-930 | Many sides: the planner picks per trip |
| `POI-JCC` | Jakarta Convention Center | `LANDMARK` | jcc, balai sidang | TJ Gerbang Pemuda (both sides) 120-180, MRTJ-IST 890 | Inside GBK, but with a different best stop |
| `POI-MONAS` | Monas | `MONUMEN` | monas, monumen nasional, medan merdeka | TJ Gambir (H00058P) 360, TJ Monumen Nasional (H00131P) 490, TJ Balai Kota (H00006P) 570, TJ Gambir 2 (H00059P) 580. No KRL walks, see "Gambir and Monas from KRL" | Huge park, so the gate matters. Overlaps Gambir |
| `POI-KOTU` | Kawasan Kota Tua | `DISTRICT` | kotu, kota tua, fatahillah | TJ Museum Sejarah Jakarta (H00132P) 200, TJ Kali Besar (H00093P) 210, TJ Kota (H00275P) 250, KCI-JAKK 290 | A complex, not a pin |
| `POI-JIS` | Jakarta International Stadium | `SARANA OLAHRAGA` | jis, stadion jis | KCI-JIS 400, TJ Jakarta International Stadium (H00273P) 420 | Concert nights. The station has the same name, so the value is KRL against TJ and the gate walk |
| `POI-JIEXPO` | JIExpo Kemayoran | `LANDMARK` | jiexpo, prj, jakarta fair | TJ JIEXPO Kemayoran (H00090P) 370, KCI-RJW 1000 | Seasonal crowds. KCI-KMO (1760) is probably too far to list |
| `POI-ICE` | ICE BSD | `LANDMARK` | ice, ice bsd, indonesia convention exhibition | KCI-CSK 2730, no walk | Too far to walk: the no-`distance` link |
| `POI-GAMBIR` | Stasiun Gambir | `LANDMARK` | gambir, stasiun gambir | TJ Gambir (H00058P) 230, TJ Gambir 2 (H00059P) 250. No KRL walks, see "Gambir and Monas from KRL" | Misleading name: KRL doesn't stop here. The note says so |
| `POI-WHOOSH` | Stasiun Kereta Cepat Halim | `LANDMARK` | whoosh, kereta cepat, kcic | LRTJBDB-HAL 160, exit A (signed "Stasiun KCIC Halim") | People type "Whoosh", not "Halim". Not the airport. No routable TJ halte is nearby; TJ Halim is 1160 away |
| `POI-SENOPATI` | Senopati | `DISTRICT` | senop, senopati | TJ Senayan Bank Jakarta (H00067P) 710, MRTJ-SNY 800, MRTJ-IST 840, TJ Pasar Santa (H00249P) 1070 | District with no door. MRTJ-SSM (1550) looks too far |
| `POI-TEBET-ECO-PARK` | Tebet Eco Park | `TAMAN/RPTRA` | tep, tebet eco park | TJ Tebet Eco Park (H00241S + H00242S) 710-740, LRTJBDB-CKK 830, KCI-CW 840, KCI-TEB 1300 | An everyday place. Cawang KRL may beat Tebet; it depends on which entrance |

#### Gambir and Monas from KRL

Neither POI links to a KRL station (user, 2026-12-26):

- **Gondangdia:** the footpath is closed by the US embassy, for Gambir and Monas both.
  The way round, Jl. M.I. Ridwan Rais, is open but a bad walk.
- **Juanda:** open to Gambir, but a bad walk. Corridor 2 is better.

Never seed these walks, however short they look on a map. The planner would weigh them
by metres and could pick one over the bus.

**The planner can already do it with corridor 2**, since KRL Juanda to TJ Juanda is a
150 m transfer:

- **To:** Juanda, Pecenongan, Monumen Nasional, Balai Kota, Gambir 2.
- **From Gambir:** Gambir, Istiqlal, Juanda.
- **From Monas:** 5C or 7F from Monumen Nasional, via Pecenongan.

Corridor 2 is one-way here: riders arrive at Gambir 2 and leave from Gambir. Gambir
needs both links.

**6H, later.** From Gondangdia there is also TJ 6H, a street bus:

- **To Gambir:** Selatan St. Gondangdia (B06053P), Masjid Cut Meutia 1, BRI Menteng,
  Kanisius, Telkom Grapari, St. Gambir 1 (B05441P).
- **From Gambir** it doesn't go back to Gondangdia. It leaves from Sbr. St. Gambir
  (B04506P) and reaches KRL at St. Cikini Barat (B05431P).

We have 6H's stops and line, but no edges, so the planner can't use it yet. To add it:
edges for these two stretches, one way each, plus the walks to Gondangdia and Cikini. That
is a real ride with a real fare, not a POI link. Not needed for the first slice.

What changed from the first roster: Tebet Eco Park gains Cawang and Cikoko, JCC's
best stop is a TJ halte and not Istora, and Whoosh loses its TJ halte.

#### Backlog

Documented, not scheduled. Grouped by the reason each one would be worth adding.

- **Obvious landmarks:** Ancol/Dufan (also a misleading name: KRL Ancol is *not*
  Ancol Dreamland), Ragunan (the disambiguation poster child), TMII
  (LRTJBDB-TMI, TJ TMII Pintu 3), Blok M (district), SCBD (district),
  Bundaran HI / Grand Indonesia / Plaza Indonesia, Istiqlal + Katedral (KCI-JUA),
  big malls (Kokas, Central Park, Taman Anggrek, Plaza Senayan / Senayan City / FX,
  Pacific Place).
- **More misleading names:** Halim airport (vs LRT Halim / Whoosh), AEON Tanjung
  Barat (at KCI-TB, but nobody thinks of it by the station name), Mangga Dua
  (KCI-KPB often beats Jakarta Kota).
- **Fixed-time one-off trips** (a natural fit for `arrive-by.md`): VFS Global
  Kuningan City, US Embassy (Medan Merdeka Selatan), Japan and Australia
  embassies (Kuningan), Kantor Imigrasi (Kemayoran, Jaksel), Polda Metro Jaya
  (SKCK), Satpas Daan Mogot (SIM), Mal Pelayanan Publik. Hospitals: RSCM,
  RS Fatmawati, Harapan Kita/Dharmais, RS Persahabatan.
- **Event venues:** Indonesia Arena, Istora, Tennis Indoor (all inside the GBK
  complex, so they become children of the GBK POI), Beach City International
  Stadium Ancol.
- **Bus terminals and ports** (mudik, Kepulauan Seribu): Terminal Pulo Gebang,
  Kampung Rambutan, Kalideres, Lebak Bulus; Muara Angke / Kaliadem, Tanjung
  Priok passenger port.
- **Everyday places:** campuses (UI with two candidate stations, Binus
  Syahdan/Anggrek, Trisakti/Untar at Grogol, Atma Jaya at Semanggi,
  UNJ Rawamangun), Taman Literasi Martha Tiahahu (MRTJ-BLM), Hutan Kota GBK,
  M Bloc, Pos Bloc, TIM Cikini, Pasar Santa.
- **Time-of-day / seasonal** (needs calendar-aware `score`, not designed): the
  Bundaran HI CFD (Sunday mornings), Glodok / Petak Sembilan / Vihara Dharma
  Bhakti (Imlek), Monas + Bundaran HI (New Year's Eve), DPR/MPR at KCI-PLM
  (demo days, as somewhere to *avoid*).
- **Districts that test the radius rule:** Kemang (resolve to the station, no walk
  leg), Cikini, Melawai, PIK (TJ only).

## Routing

**Built 2026-12-26**, engine only. `findRoutes` takes the walks at either end:

```ts
interface PlanOptions {
  /** Walks from the origin, when it is a place and not a station. */
  accessWalks?: readonly PlaceWalk[]   // { stationId, distanceM }
  /** Walks to the destination, when it is a place and not a station. */
  egressWalks?: readonly PlaceWalk[]
}
```

`withPlaceWalks` (`libs/tsundere/src/planner/place-walks.ts`) copies the adjacency `Map`
for that one search. The origin place gets walks **out** only, and each of the
destination's stations gets a walk **in**. It copies the edge arrays it extends and never
pushes to a cached one. Without walks, the search is unchanged.

- **A POI can't become a shortcut.** It is only there when asked for, the origin has no
  way in, and the planner never expands a destination. Keep all three.
- **Too-far links** go into `originIds` / `targetIds` as plain stations instead. Those
  options exist already (`utils/places.ts`). The trip then ends at the station, just as
  it does for a place-equivalent end.
- `findRoute` stays as it is.

**Two POIs that share a station** (GBK to JCC) give a journey that is only walks, with
metres that go through the station. When both ends are places, the engine never returns
those. It still lets them compete until the end, or the planner rides out one stop and
straight back to get around the rule. If nothing is left, answer `NO_ROUTE` with the client saying the two are close enough to
walk.

## The API

`handleJourneyRequest` looks both ids up in the station index. Changes:

1. A `PoiIndex` cached per isolate, like `getStationIndex`: the POI, its links, its note.
2. An end is a station **or** a POI. Anything else is still `UNKNOWN_STATION`. `/fares`
   doesn't opt in, so a POI id there stays a 404.
3. `hydrate` names POIs too, or `POI-GBK` leaks as a name.
4. The exit resolver answers for (station, POI) pairs from `poiStations.exitId`, on top of
   the transfer pins.
5. `transferCount` leaves the access walk out. It isn't a change.
6. Bump `API_VERSION` whenever `pois.sql` changes: trips are cached in KV with their walks.

**Best car position comes for free.** `carPositionOf` already picks the car from the door
of the walk that follows. Once a link has an `exitId`, "naik gerbong 3" for GBK works
wherever that door is in `CAR_POSITIONS`.

### Steps

No new leg or step type. The old plan's `ACCESS` leg is dropped: OTW already says all of it.

| trip | steps |
|---|---|
| POI, then ride | `WALK`, `ENTER{exit, tap IN}`, `BOARD` |
| ride, then POI | `ALIGHT`, `EXIT{exit, tap OUT}`, `WALK` |
| ride, then a POI too far to walk | `ALIGHT`, `EXIT{tap OUT}` |
| station to a POI next door | `EXIT{exit}`, `WALK` |

One code change: `addWalk` in `otw-steps.ts` opens a walk with an `EXIT` from where it
starts. Skip that when it starts at a POI, since there is no station to leave.

### Times

- **From a POI:** `at` is when the rider sets off, so the first walk is already on the
  clock.
- **To a POI:** `arrivalAt` stays the train's arrival. The client adds the last `WALK`'s
  `durationS` when it says when the rider gets there.
- **Arrive-by:** already takes a closing walk off the deadline, so "di GBK jam 19.00" means
  at GBK. For a too-far POI the deadline is the station; the note has to cover that.

## Search and Temukan

**Send POIs in their own `pois` list in `/_internal/searchables`, not in `items`.** The
live web app loops over `lineKeys` on anything that isn't a line and would crash on an
entry without them, and Android maps `items` as a closed set of types. Both ignore a list
they don't know (Android sets `ignoreUnknownKeys`).

- **Ranking:** a POI whose name or nickname matches exactly goes above stations. Otherwise
  it ranks with them, by `score`. So never give a POI another station's name as a nickname
  ("senayan" for GBK would bury MRT Senayan). Gambir is the exception, on purpose. `rankSearchables` pushes non-stations down today, so POIs
  need their own case.
- **Aliases:** keep "monas", "jis" and "kota tua" on their stations; those are the stations'
  names too. Drop "whoosh" and "kcic" from LRT Halim once `POI-WHOOSH` ships.
- **Row:** a place icon where the roundels go, and "Tempat" as the subtitle.
- **Tap:** opens Temukan with the POI as Ke. There is no POI page yet.
- **Dari/Ke picker:** offers POIs too. `toPickableStations` drops everything that isn't a
  station, and `PickableStation` requires an operator, so this needs a wider type.
- **Console:** route pairs should take POIs ("cikini ke gbk").
- **Recents:** needs a new entry type. Check how an older build reads one.
- **Map search:** stations only for now.

### The note

One line with the trip, following `brand-voice.md`, no full stop. Only for POIs that need it.
Drafts, to be approved:

- Gambir: "KRL nggak berhenti di Gambir". The trip itself shows the way, so don't name
  6H until the planner can offer it
- ICE: "ICE masih jauh dari Stasiun Cisauk, lanjut naik ojol atau taksi"

Whoosh probably needs no note, since
the walk already ends at "Stasiun Kereta Cepat Halim".

## Sharing

Shared links are `/fare?from=&to=`, and that page opens on the ids it is given, so
`POI-GBK` can go in one. Link previews are the catch: they show a price, and `/fares`
won't answer for a POI. Check that they fall back to a plain card and not an error.

## Later

- **"Tempat terdekat"** on station and hub pages: read `poiStations` by station, grouped by
  door. This is why links list every sensible stop.
- **`/places/:slug` pages**, which search engines could index. Needs a `slug` column.
- **POIs on the map** as tap targets, and complex maps (`interior-and-locality-maps.md`).
- **Sokin:** a meet-up at a mall or stadium needs POIs (`sokin.md`).
- **Android:** search and trips, once the web version has settled.

## Build order

First slice: **GBK, Gambir, ICE.** Many stops, a misleading name, and too far to walk.
Between them they use every rule above except overlapping POIs.

1. **Engine:** built 2026-12-26, see "Routing".
2. **Data:** the migration is written (2026-12-27) but provisional, see "Storage". Left: `pois.sql` for the three with
   measured walks, and the seed test (known station ids, exits that belong to their station,
   routable stops, both "Arah" sides, no mix of walks and too-far links, no shorter chain).
3. **API:** `PoiIndex`, POI ends on `/_internal/otw`, exits, `transferCount`, steps. Add
   POI cases to the route regression suite, each with its why.
4. **Search:** the `pois` list, ranking, rows, the picker.
5. **Temukan:** the closing walk, arrival time and note. Check a shared link.
6. **Batch 1:** the other eight. Mostly measuring.

Deploy the API before the web. Seed the remote database before either.

## Open

- **Arrival wording to a POI:** "Sampai di GBK sekitar 19.12" (train plus walk), or keep the
  train's arrival and show the walk beside it? Lean: the first.
- **Senopati:** which stations count, and is it a walk at all?
- **Saved routes** with a POI at one end: allow from the start? Lean: later.
- **Lite and the FDTJ embed:** show POIs too? Lean: yes for Lite, ask FDTJ first for the embed.
