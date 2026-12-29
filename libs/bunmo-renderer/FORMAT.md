# The bunmofile format

Version 0, a draft.

> **This is a work in progress.** Any part of this document or the schema can still change, and the version stays 0 when that happens. You're welcome to try the format out, but expect to update your work later.

A bunmofile describes a transit map: the stations, the lines that connect them, and what's around them. It says what is on the map and where, and leaves the drawing to an engine. [bunmo-renderer](README.md) is one engine, and anyone can write another.

This document is the reference for the format. If bunmo behaves differently, one of the two has a bug.

- To make files, by hand or with a script, read [Writing a file](#writing-a-file).
- To make a program that opens them, read [Reading a file](#reading-a-file).
- To make an engine, read [Drawing a map](#drawing-a-map).

You can check the structure of a file with [`bunmofile.schema.json`](bunmofile.schema.json), a JSON Schema. It can't check everything, so the rest is listed under [Rules](#rules).

Three words have a fixed meaning here:

- **Must** is a requirement. Files and programs that break it won't work properly with others.
- **Should** is a recommendation. Do something else only if you have a good reason.
- **Can** is an option, or something that might happen.

## The file

- The content is JSON in UTF-8, with a single object at the top level.
- The extension is `.bunmofile`. Older files end in `.json`, but have the same structure.

Here is a small example, with two lines that share a station:

```json
{
  "version": 0,
  "name": "Two lines",
  "nodes": {
    "north": { "x": 0, "y": -300, "station": { "name": "North" } },
    "middle": { "x": 0, "y": 0, "station": { "name": "Middle", "label": "ne" } },
    "bend": { "x": 0, "y": 200 },
    "south": { "x": 200, "y": 400, "station": { "name": "South\nGate" } },
    "west": { "x": -300, "y": 0, "station": { "name": "West", "label": "w" } }
  },
  "lines": [
    { "id": "a", "code": "A", "name": "Line A", "color": "#EE2733", "path": ["north", "middle", "bend", "south"] },
    { "id": "b", "code": "B", "name": "Line B", "color": "#2A4FA5", "path": ["west", "middle"] }
  ],
  "links": []
}
```

### Coordinates

`x` increases to the right, and `y` increases **down** the page. Both must be between -1,000,000 and 1,000,000.

The grid step is 50 units. Things should sit on the grid, or on half steps when they need finer placing.

A unit has no physical size. [Measurements](#measurements) shows how wide a line is in units, which gives you a sense of scale.

### IDs

An ID is made of one or more of these characters: `A-Z a-z 0-9 _ -`. The only exception is `__proto__`, which isn't allowed.

Each ID must be unique within its own list. Two lines can't have the same ID, for example, but a line and a text can.

IDs only connect the parts of a single file, and a program can change them when it saves. If you need an ID for a station that never changes, use its `ref` field.

### Segments

A segment is the track between two neighboring nodes in a path. Its key is the two node IDs in ASCII order, with a `|` between them.

For example, the segment between `middle` and `bend` has the key `bend|middle`. The key is the same whichever direction the line runs.

## What a file contains

Fields marked **required** must be in the file. Everything else is optional, and leaving a field out is the same as giving it the default value.

### Map

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `version` | `0` | **required** | See [Versions](#versions). |
| `name` | string | `"Untitled map"` | The name of the map. |
| `nodes` | object | **required** | Each key is a node ID. Each value is a [node](#node). |
| `lines` | list of [lines](#line) | **required** | Listed from bottom to top. |
| `links` | list of [links](#link) | **required** | Connections between separate stations. |
| `trackOrders` | object | `{}` | Each key is a segment key. Each value is a [track order](#track-order). |
| `areas` | list of [areas](#area) | `[]` | Listed from bottom to top. |
| `texts` | list of [texts](#text) | `[]` | Any text that isn't a station name. |
| `icons` | list of [icons](#icon) | `[]` | Landmarks. |
| `sheet` | [sheet](#sheet) | not shown | The title and the legend. |

### Node

A node is a point that lines run through. With a `station` field it's a station, and without one it's just a bend.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `x`, `y` | number | **required** | The position of the node. |
| `id` | ID | the key in `nodes` | If you include it, it must match the key. |
| `station` | [station](#station) | none | Makes this node a station. |
| `curve` | number, above 0 | by line type | The radius of the curve where track bends here, measured at the line that's on the grid. Lines beside it curve around the same center. |

### Station

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | string | **required** | Use `\n` to start a new row. |
| `label` | string | `"e"` | Where the name goes. The values are listed below. |
| `align` | string | see below | The edge the rows of the name share: `left`, `center` or `right`. |
| `numberAbove` | boolean | see below | Whether BRT or bus numbers get their own row above the name (`true`), or start its first row (`false`). |
| `nudge` | `{ x, y }` | none | Moves the name this far from where `label` and `align` put it. Use it with `pinned`, or an editor may move the name. |
| `pinned` | boolean | `true` | `true` means a person chose the `label` position. When it's `false`, an editor can move the name. |
| `ref` | string | none | The ID of this station in the app that shows the map. The format itself doesn't use it. It can't be empty. |
| `closed` | boolean | `false` | Whether the station is closed, so every line passes without stopping. |
| `planned` | boolean | `false` | Whether the station isn't open yet, even though the track may be in service. If it's also `closed`, `planned` wins. |

The values of `label` are:

- `n`, `ne`, `e`, `se`, `s`, `sw`, `w` and `nw` put the name on that side of the station, with north at the top of the page.
- `slant-n` starts the name just above the station, and slants it up to the right at 45 degrees.
- `slant-s` slants the same way, but the name ends just below the station.

Without `align`, names to the right of a station and `slant-n` names align left, names to the left and `slant-s` names align right, and names directly above or below are centered. When `label` is `n` or `s`, `align` also moves the whole name, so that its left or right edge lines up with the same edge of the station's markers.

Without `numberAbove`, a single number starts the first row, and two or more get their own row.

A station doesn't have to be on a line.

Use `closed` when passengers would expect a stop, but there isn't one. For a line that just runs through, such as an express, use the line's `skips`. Use `planned` for a station that opens later than the line around it.

### Line

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | ID | **required** | The ID of the line. |
| `code` | string | **required** | A short code, such as `A` or `13E`. It can be empty. |
| `name` | string | **required** | The name of the line. |
| `color` | string | **required** | A `#` and six hex digits. |
| `path` | list of node IDs | **required** | The nodes the line runs through, in order. There must be at least two. A loop ends with the same node it starts with. |
| `type` | string | `"rail"` | What runs on it. The values are listed below. |
| `numbers` | object | `{}` | Each key is a node ID. Each value is the number this line gives that station. It's a string, so `"01"` keeps its zero. |
| `skips` | list of node IDs | `[]` | Stations the line runs through without stopping. |
| `badges` | string | `"both"` | Which ends of the line show its code: `both`, `start`, `end` or `none`. The start is the first node in `path`. A loop has no ends, so anything but `none` shows it once, at the first station in `path` where the line stops. |
| `badgesAt` | object | `{}` | Codes to show at a station, for routes that start or end there. Each key is a node ID. Each value is one or more codes with spaces between them, such as `"2 2A"`. At an end of the line, or a loop's first station, they replace the code that `badges` puts there. |
| `badgeSpots` | object | `{}` | Badges placed by hand. Each key is a node ID. Each value is a list of `{ x, y }`, one for each code at that station, in order. They're the centers of the badges, measured from the node. |
| `sections` | object | `{}` | Track that is `express`, or only `planned`. Each key is a segment key. |
| `oneWay` | object | `{}` | Stations where the line stops in only one direction. Each key is a node ID. The value is `forward` for the direction of `path`, or `back` for the opposite one. |
| `beside` | boolean | `false` | Whether to repeat the line's code beside the track. |
| `besideText` | string | `""` | Text to write beside the track instead of the code. If it's empty, the code is used. |
| `besideAt` | object | `{}` | Different text for part of the line, such as `"6 6A"`. Each key is a node ID. From that station on, following `path`, its value replaces `besideText` and the code, until the next station in `besideAt`. It has no effect while `beside` is `false`. |
| `codes` | list of [codes](#code) | none | Text beside the track, placed by hand. When it's there, even as an empty list, it replaces everything that `beside` would write. |
| `branchOf` | line ID | none | The main line, if this line is a branch. See [Branches](#branches). |

The values of `type` are:

- `rail`, for the trains the map is about, such as commuter rail, metro and light rail.
- `local`, for other local trains that connect to them, often running off the map.
- `highspeed`, for high-speed trains.
- `brt`, for bus rapid transit.
- `bus`, for other buses. It looks like `brt`, and a legend can list the two together. Wherever this document describes `brt` lines, the same goes for `bus` lines.

#### Code

A code in `codes` has a fixed position, so it stays where it is when the line moves.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `x`, `y` | number | **required** | The center of the text. |
| `text` | string | **required** | What to write, in the line's color. |
| `turn` | number | `0` | How far the text is turned, in degrees. It rises towards the right. |

#### Branches

A line that splits has more than two ends, which a single path can't describe. In the file, it becomes several lines: one main line, and one more for each branch. Every branch names the main line in its `branchOf` field.

A branch must follow these rules:

- `branchOf` must point to a main line, never to another branch. If a branch splits off another branch, it still names the main line.
- It must start or end on a node of the main line, or of another branch of that line.
- It must contain only its own track, starting from the node where it splits off.
- Its `code`, `color` and `type` must match the main line's.

To passengers, the main line and its branches are one line. A legend should list them once, for example.

Two separate lines can also share a junction, like an express that leaves the track of another route. If a line ends on a node of a line with the same `color` and `type`, and that node has no `station`, draw the two as joined tracks there. They are still two lines, each with its own `code`.

### Link

A link connects two separate stations. It shows that passengers can change between them without going outside.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | ID | **required** | The ID of the link. |
| `a`, `b` | node ID | **required** | The two stations, which must be different. |

### Track order

Where several lines share a segment, a track order says how they're arranged side by side. Without one, the engine decides.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `order` | list of line IDs | **required** | The lines from left to right, looking from the first node in the segment key towards the second. |
| `anchor` | line ID | **required** | The line that stays on the grid. The others are placed beside it. |

So when you're looking up the page, the lines on the left have smaller `x` values. When you're looking to the right, they have smaller `y` values.

A track order can be out of step with the lines that are really on the segment. In that case:

- Lines missing from `order` go after the ones that are listed.
- IDs in `order` that aren't on the segment are ignored.
- If `anchor` isn't on the segment, the leftmost line stays on the grid instead.

A track order applies to the whole stretch of connected segments that the same lines share. An editor should write it on every segment of that stretch, and reverse `order` wherever a segment's key points the other way.

### Area

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | ID | **required** | The ID of the area. |
| `kind` | string | **required** | What the area is. The values are listed below. |
| `points` | list of `{ x, y }` | **required** | The corners in order, at least three. Don't repeat the first one at the end, except on a `river` or `border`. |
| `width` | number, minimum 1 | `40` | The width of a `river`. Other areas ignore it. |
| `radius` | number, minimum 0 | by kind | How round the corners are. |

The values of `kind` are:

- `water`, for seas and lakes.
- `park`, for parks in the city.
- `countryside`, for the green around it.
- `land`, for land outside the area the map is about.
- `landmark`, for the grounds of something worth pointing out, such as an old town.
- `airport`, for airport grounds.
- `river`, for rivers and canals.
- `border`, for the edge of a city or region.
- `connection`, for a place where passengers change by leaving one station and walking to another.

A `river` or `border` is a line, so its points run along its middle, and two are enough. To make it a closed ring, repeat the first point at the end. A ring needs at least four points, counting the repeated one.

### Text

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | ID | **required** | The ID of the text. |
| `x`, `y` | number | **required** | The center of the text. |
| `text` | string | **required** | Use `\n` to start a new row. |
| `style` | string | `"place"` | `district`, `water`, `place` or `note`. |
| `turn` | number | `0` | How far the text is turned, in degrees: `0`, `45` or `90`. It rises towards the right. |
| `size` | number, above 0 | by style | The size of the text. |
| `color` | string | by style | A `#` and six hex digits. |
| `font` | string | by style | `narrow`, `narrow-bold`, `bold`, `italic` or `bold-italic`. |

### Icon

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | ID | **required** | The ID of the icon. |
| `x`, `y` | number | **required** | The center of the icon. |
| `icon` | string | **required** | The picture. The values are listed below. |

The values of `icon` are: `bus`, `train`, `lrt`, `airport`, `ferry`, `stadium`, `park`, `museum`, `monument`, `hospital`, `university`, `shopping` and `zoo`.

### Sheet

The sheet adds a title above the map and a legend below it.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `shown` | boolean | `false` | Whether the map has a sheet. |
| `title` | string | `""` | The title. If it's empty, the map's `name` is used. |
| `subtitle` | string | `""` | A smaller line under the title. |

## Writing a file

A file is **tidy** when it passes the schema and follows the rules below. The bunmo editor only writes tidy files, and other programs should do the same.

### Rules

1. Every ID that the file refers to must exist in it.
2. Two nodes must not share a position.
3. Every segment must be horizontal, vertical or at exactly 45 degrees. To go in any other direction, add a bend.
4. If a segment passes over a node, that node must be in the path. If it's a station where the line doesn't stop, add it to `skips` too.
5. The same node must not appear twice in a row in a path.
6. Every bend must have a purpose: a line ends there, turns there, or changes section there.
7. `numbers`, `skips`, `badgesAt`, `besideAt` and `oneWay` must only refer to stations on their own line, `badgeSpots` only to nodes in its path, and `sections` only to its segments.
8. Two stations must not have more than one link between them.
9. Every branch must follow the rules in [Branches](#branches).

Rule 4 is the one that lets lines share track. An engine only draws two lines side by side if their paths go through the same nodes.

If you're writing a script, you don't have to handle all of this yourself. When bunmo opens a file that isn't tidy, it cleans up the track:

- Segments at other angles get a bend.
- Nodes in the same position become one.
- Nodes that a segment passes over are added to the path.

Other programs can refuse the file instead, so tidy files are still the safer choice.

### Your own data

If you have more data about a station, the best place for it is a separate file, matched up through `ref`.

If it has to be in the bunmofile, start your keys with `x-`. The format will never use names that start that way.

**Caution:** programs can drop keys they don't recognize when they save a file. The bunmo editor does.

## Reading a file

A program that reads bunmofiles must do the following:

- **Refuse a `version` it doesn't know.** If the number is higher than the ones it knows, it should tell the user that the file is from a newer version.
- **Refuse a file if a required field is missing or wrong.** Showing part of a map as if it were all of it could mislead someone.
- **Ignore keys it doesn't know.**
- **Use the default** for any optional field that was left out.
- **Tidy or refuse a file that isn't tidy.** Drawn as it is, its track can come out crooked or overlapping.

If an optional field has a value that isn't allowed, the program should fall back to the default. An unknown `kind` or `icon` has no default to fall back to, so it counts as a wrong required field.

**Warning:** strings can contain anything, including HTML. Always escape them before putting them in HTML or SVG.

A program doesn't have to support everything, and can still open a file with features it can't show, such as one-way stops. But if it also saves files, it must keep the data it couldn't show.

## Drawing a map

Two engines can draw the same file a little differently, as long as both maps tell passengers the same thing.

### What must be the same

- Lines that share a segment are drawn side by side, never on top of each other. If there's a track order, they follow it.
- Lines stay straight where the track is straight. When others join or leave, they keep their place and leave a gap, instead of stepping sideways. A gap is never wider than one line, and it can close at a bend.
- Later lines in `lines` go above earlier ones. The exception is `brt` lines, which can go below all trains. Where two lines cross, the upper one is unbroken.
- A line has a marker at every station where it stops. It has none where it runs through, so passengers can tell the difference.
- A branch visibly joins its line, and the two share one marker there.
- `planned` track looks different from track in service, and so do stations that only have planned track, and links to them.
- `express` track looks different from ordinary track.
- The four line types look different from each other.
- One-way stops on `brt` lines show their direction. On trains, this is optional.
- A link is drawn between its two stations, and looks different from a `connection` area.
- A `closed` station looks different from an open one, on every line that passes it.
- A `planned` station looks different from both, on every line that passes it.
- Stations where no line stops are still shown.
- Station names go where `label` says, whether or not they're `pinned`.

### What an engine can choose

- How to arrange lines that share a segment without a track order
- Where the badges go
- Where the codes beside the track go
- How sharply bends are rounded
- The fonts
- Every color except the lines' own
- The design of the sheet

A line can have any color, even white. Make sure that people can still see it on your background.

### Drawing order

This is the order bunmo draws in, from bottom to top:

1. Areas, with the `connection` ones last
2. Texts in the `district` and `water` styles
3. Planned track, then links to stations that only have planned track, then those stations
4. `brt` lines, then all trains
5. All other links
6. Stations
7. Station names, badges, and codes beside the track
8. Texts in the `place` and `note` styles
9. Icons
10. The sheet

Every line has a white outline under its color, so it leaves a small gap in the lines it crosses over. A line and its branches are drawn together, so they don't cut into each other.

### Measurements

If you want your engine to look like bunmo, these are the values to use. They're all in map units.

| Item | `rail` | `brt` |
| --- | --- | --- |
| Width of a line | 25 | 15 |
| Width of a line and its white outline | 34 | 20 |
| Distance between the centers of two adjacent lines | 40 | 22.5 |
| Radius of a bend | 110 | 55 |
| Diameter of a station marker | 44 | 26.8 |
| Diameter of the white part of the marker | 36 | 17.8 |
| Text size of a station name | 50 | 39 |
| Distance between the rows of a station name | 46 | 36 |

- **Local trains:** 20 wide, or 28 with the white outline. The marker is a rounded square, 43 across with a ring of 4.
- **High-speed trains:** also 20 and 28 wide. The track is `#B0B4B5`, with dashes in `#EEF0EE` inside it: 13 wide, 50 long, with gaps of 10. The marker is an empty `#1B1B1B` ring, 41 across.
- **Everything else on trains** is the same as `rail`, such as names and spacing.
- **Mixed types:** a train and a `brt` line next to each other are 31.25 apart.
- **Bends:** neighboring lines curve around the same center, so the space between them stays even. The radius shrinks where the track is too short for it.
- **Branches:** where a branch leaves its line without a station, it curves away with the usual radius, but never past the nearest station. At a right angle, a branch that comes back to its line curves outwards at both ends. Any other branch curves towards the side of the line with more stations, and stays square if both sides have the same number. A single straight piece between two tracks can use twice the radius.
- **Links:** 27 wide, in `#1B1B1B`.
- **Planned track:** dashes of 40 with gaps of 10, in the line's color at 18% on white.
- **Pale lines:** a line whose contrast against white is below 1.45:1 gets an edge in a darker shade of its color, at 3:1. The edge is inside the line's normal width, and takes 10% of it on each side. Markers and badges get one too. That shade is also used for the dashes on express and high-speed track, for planned track and for codes beside the track. On high-speed track, the dashes are only 6 wide.
- **Express track:** a dashed white line down the middle of the track, 4 wide, with dashes and gaps of 11.5.
- **Station numbers on `rail` lines:** the marker shows the line's code, with the station's number under it.
- **Station numbers on `brt` lines:** the marker is an empty ring, and the code and number go before the name, as in "1-10 Tosari". Where several lines have a number, they're sorted by code on a row of their own, as in "12-11 14-6".
- **One-way stops:** a triangle that points in the direction where the line stops.
- **Fonts:** PT Sans, with PT Sans Narrow for station names.
- **Closed stations:** a grey ring in `#888A8A`, 41.2 across, around a cross in `#E51F30`. On `brt` lines it's 80% of that size.
- **Areas:** `#C2C6D5` for water and rivers, `#C9E9A7` for parks, `#F2FAE8` for countryside, `#F6F7F5` for land, `#CFC6AE` for landmarks and `#DDDEDB` for airports.
- **Borders:** 22.7 wide, in `#C8CBCB`.

Everything else is in [`src/scene/style.ts`](src/scene/style.ts).

**Credit:** the format is free for anyone to use. The measurements come from FDTJ's Jakarta integration map, © 2026-12, so please credit them if your engine copies the look. See [bunmo's attribution](../../apps/bunmo/README.md#attribution).

## Versions

`version` is a whole number, and it stays at `0` until the format is settled. Until then, two version 0 files can follow different drafts, so an older one might not open in a later bunmo.

Version 1 will be the first one that stays put. From then on, the number goes up whenever an older program would show the map wrong or lose data from it. For example:

- A field is removed or renamed, or its meaning changes.
- A new required field is added.
- A list of allowed values gets a new one, such as another icon or line type.

The number stays the same when a new field is optional and older programs can safely ignore it.

Newer versions of bunmo will keep opening every file from version 1 on. Programs should write the newest version they know.

bunmo's earliest files say version 1 or 2, because they're older than this document. For now, bunmo still opens them and saves them as version 0. Other programs don't have to.
