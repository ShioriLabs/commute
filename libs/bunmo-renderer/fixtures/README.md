# Fixtures

Maps drawn in bunmo. Open them with Open map file. The tests use them too.

| File | Shows |
| --- | --- |
| `taichung.json` | Railways, the MRT Green line and six trunk bus lines. Lots of shared track and long columns of names. |
| `taichung-300.json` | Bus routes 300 to 310. Up to 11 lines side by side, with splits close together and one line kept on the grid along the trunk. |
| `taiwan-boulevard.json` | Every bus on Taiwan Boulevard: 81 routes, up to 37 lines side by side, with stubs where they join and leave. |
| `transjakarta-6.json` | Transjakarta corridor 6 and its family, 6A to 6W. BRT and ordinary buses together, with roadside stops beside the median stations, loops and one-way stops. |
| `kaohsiung.json` | Metro, light rail loop, TRA and HSR, with parks, water, a planned section and a connection area. |
| `new-york-ace.json` | The A, C and E trains, all in one blue. Branches, a branch off a branch, and express and local trains side by side. Every station has its MTA stop ID as its app ID. |
| `galactic-railroad.json` | The route in Kenji Miyazawa's *Night on the Galactic Railroad*. Small, and every station has an app ID. |

Taichung and Kaohsiung are schematic, and not official or complete. Some names are shortened, and Taichung leaves out most bus stops served only on the way back.

On the 300 to 310 map, colours are ours, and side variants of the routes are left out. All 11 routes stop at every former BRT station. The express sections on 309 and 310 are our reading of their stop lists, not an official name.

## Every bus on Taiwan Boulevard

Shows 81 routes between Taichung Station and Wuqi Elementary School, the last stop on the boulevard. Schematic and not official. Colours outside the 300 series are ours, and several are used more than once.

- **Counted:** routes that share at least two stops in a row with the boulevard. Variants are drawn as one route, and the Tunghai campus shuttle is left out.
- **Stubs** show where a route joins or leaves, not where it goes.
- **Jianguo Road:** 11 of the routes stop there, but none of them go straight down the boulevard from it. They join elsewhere.
- **Simplified:** 33's stop at the Taiwan Blvd halte and eastbound detours by Ziyou Road aren't drawn, and 1619 ends at Jianguo-Minzu although it goes on.

## Transjakarta 6 family

Shows all 15 routes numbered 6 to 6W in Transjakarta's GTFS feed of 13 November 2026, with the feed's own colours. Schematic and not official.

- **Main pattern only:** each route's usual trips. Short trips and other routings are left out, such as 6D by the underpass and 6N by Prapanca Raya.
- **Roadside stops** next to a BRT station are on the same row, joined by a black bar. We paired them by their positions in the feed, so the bar means they're close, not that changing is free.
- **Merged stations:** where one route uses both a BRT station and the roadside stop beside it, they can be drawn as one, such as Duren Tiga.
- **Paired stops:** most stops across the road from each other are drawn as one. When their names differ, both are shown with a slash.
- **(Jln.)** marks a roadside stop that shares its name with a BRT station.
- **Royaltrans** 6P only runs at weekday rush hours.

## New York A, C and E

Shows the main weekday daytime pattern in the MTA's timetable for November 2026 to May 2027. Schematic and not official, with water and Central Park only roughly placed.

- **Left out:** late night stops, other lines, E trains to Jamaica-179 St, and 75 Av and Briarwood, which most daytime E trains skip.
- **Rockaway Park** only gets a few rush hour trains, and **Aqueduct Racetrack** only trains to Manhattan. Both are notes on the map.

## Night on the Galactic Railroad

Follows [the Japanese text on Aozora Bunko](https://www.aozora.gr.jp/cards/000081/files/456_15050.html), which is in the public domain in Japan. The line runs south along the left bank of the Milky Way, and stops and sights are in the order the book reaches them.

- **From the book:** the places, their order, the times, and which side the river, the Scorpion's Fire and the Palace of the Twin Stars are on.
- **Made up for the map:** station numbers, the line's colour and code, distances, bends, and the side Centaurus Village is on.
- **Names** are our own translations. The small station has no name in the book. Colorado is only what the place reminds Giovanni of.

## Attribution

- Contains information from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, made available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It was used for the bus stops on the Taichung maps, for all of the Taiwan Boulevard map, and for checking where stations, parks and landmarks are in Kaohsiung.
- The Transjakarta map's routes, stops and colours come from Transjakarta's GTFS feed. Transjakarta hasn't endorsed it.
- New York's stops, stopping patterns, stop IDs and line colour come from the [MTA's timetable feed](https://www.mta.info/developers). The MTA hasn't endorsed this map.
- Station names, numbers and order for Taiwan also come from Wikipedia, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/):
  - Taichung: the Green line, Taichung line, Western Trunk line and Chengzhui line articles, and [List of bus routes in Taichung](https://en.wikipedia.org/wiki/List_of_bus_routes_in_Taichung).
  - Taichung 300 to 310: the [Taiwan Boulevard busway](https://zh.wikipedia.org/zh-tw/%E8%87%BA%E4%B8%AD%E5%B8%82%E5%84%AA%E5%8C%96%E5%85%AC%E8%BB%8A%E5%B0%88%E7%94%A8%E9%81%93) and [route 300](https://zh.wikipedia.org/wiki/%E5%8F%B0%E4%B8%AD%E5%B8%82%E5%85%AC%E8%BB%8A300%E8%B7%AF) articles.
  - Kaohsiung: [Red line](https://en.wikipedia.org/wiki/Red_line_(Kaohsiung_Metro)), [Orange line](https://en.wikipedia.org/wiki/Orange_line_(Kaohsiung_Metro)), [Circular light rail](https://en.wikipedia.org/wiki/Circular_light_rail), [Western Trunk line](https://en.wikipedia.org/wiki/West_Coast_line_(Taiwan)) and [Pingtung line](https://en.wikipedia.org/wiki/Pingtung_line).

Keep this attribution with the Taichung, Kaohsiung and New York maps, and with images exported from them.
