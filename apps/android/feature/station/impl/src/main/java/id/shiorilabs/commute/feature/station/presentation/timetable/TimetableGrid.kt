package id.shiorilabs.commute.feature.station.presentation.timetable

import id.shiorilabs.commute.core.constants.LineDirection
import id.shiorilabs.commute.core.constants.lineDirectionsAt
import id.shiorilabs.commute.core.time.servicePosition
import id.shiorilabs.commute.core.time.serviceStartMinute
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey

/*
 * The full timetable's tabs and hour grid: the web's `timetable-content/grid.ts`. Keep them in step.
 */

/** One departure in the grid. [serviceMinute] runs on through midnight, so 00.13 sorts after 23.xx. */
data class GridRow(
    val key: String,
    val tripNumber: String?,
    val boundFor: String,
    val via: String?,
    val minute: Int,
    val serviceMinute: Int,
)

/** One tab: a line's direction, named by its curated direction where there is one. */
data class GridDirection(
    val key: String,
    val lineKey: String,
    val lineCode: String,
    val lineName: String,
    val lineColor: String,
    /** Hand-written direction name (LINE_DIRECTIONS), else the API's last label. */
    val name: String,
    val label: List<String>,
    val platformCode: String?,
    val rows: List<GridRow>,
)

data class HourBlock(val hour: Int, val rows: List<GridRow>)

/** The web's fallback when the line dictionary hasn't loaded: slate-400. */
private const val LINE_COLOR_FALLBACK = "#94a3b8"

fun buildGroups(
    timetable: List<LineTimetable>,
    resolveLine: (key: String) -> LineInfo?,
    stationCode: String? = null,
): List<GridDirection> {
    val groups = mutableListOf<GridDirection>()
    for (line in timetable) {
        val meta = resolveLine(line.lineKey)
        val lineCode = codeOfLineKey(line.lineKey)
        val directions = lineDirectionsAt(line.lineKey, stationCode)
        // Over the whole line: a short-turn's midday gap can outlast its night.
        val start = serviceStartMinute(line.groups.flatMap { g -> g.destinations.flatMap { d -> d.departures.map { it.minute } } }) ?: (3 * 60)
        for (group in line.groups) {
            val rows = group.destinations.flatMap { destination ->
                destination.departures.map { departure ->
                    GridRow(
                        key = "${destination.boundFor}:${departure.tripNumber.orEmpty()}:${departure.minute}",
                        tripNumber = departure.tripNumber,
                        boundFor = destination.boundFor,
                        via = destination.via,
                        minute = departure.minute,
                        serviceMinute = start + servicePosition(departure.minute, start),
                    )
                }
            }.sortedBy { it.serviceMinute }
            groups += GridDirection(
                key = "${line.lineKey}:${group.key}",
                lineKey = line.lineKey,
                lineCode = lineCode,
                lineName = meta?.name ?: lineCode,
                lineColor = meta?.colorCode ?: LINE_COLOR_FALLBACK,
                name = directionName(rows, group.label, directions) ?: group.label.lastOrNull() ?: lineCode,
                label = group.label,
                platformCode = group.platformCode,
                rows = rows,
            )
        }
    }
    return disambiguate(groups)
}

/** The via most of a group's departures carry, if any; the first seen wins a tie. */
private fun dominantVia(rows: List<GridRow>): String? {
    val counts = LinkedHashMap<String, Int>()
    for (row in rows) row.via?.let { counts[it] = (counts[it] ?: 0) + 1 }
    var best: String? = null
    for ((via, count) in counts) if (best == null || count > counts.getValue(best)) best = via
    return best
}

/** Two tabs of one line under one curated name (both ways round the loop) get their via. */
private fun disambiguate(groups: List<GridDirection>): List<GridDirection> {
    val seen = groups.groupingBy { "${it.lineKey}|${it.name}" }.eachCount()
    return groups.map { g ->
        if ((seen["${g.lineKey}|${g.name}"] ?: 0) < 2) return@map g
        val via = dominantVia(g.rows)
        if (via != null) g.copy(name = "${g.name} via $via") else g
    }
}

/** The curated direction most of the group's departures fall under (matched as compact cards match). */
fun directionName(rows: List<GridRow>, label: List<String>, directions: List<LineDirection>): String? {
    val counts = LinkedHashMap<String, Int>()
    for (row in rows) {
        val direction = directions.find { d ->
            row.boundFor in d.termini && d.through.let { through -> through == null || through.any { stop -> stop in label || row.via == stop } }
        }
        if (direction != null) counts[direction.name] = (counts[direction.name] ?: 0) + 1
    }
    var best: String? = null
    for ((name, count) in counts) if (best == null || count > counts.getValue(best)) best = name
    return best
}

fun hourOfMinute(minute: Int): Int = Math.floorMod(minute, 1440) / 60

/** Rows must already be in service order. */
fun hourBlocks(rows: List<GridRow>): List<HourBlock> {
    val blocks = mutableListOf<Pair<Int, MutableList<GridRow>>>()
    for (row in rows) {
        val hour = hourOfMinute(row.minute)
        val last = blocks.lastOrNull()
        if (last != null && last.first == hour) last.second += row else blocks += hour to mutableListOf(row)
    }
    return blocks.map { (hour, blockRows) -> HourBlock(hour, blockRows) }
}

data class DestinationMarks(val primary: String?, val marks: Map<String, String>)

/** Most frequent destination goes unmarked; the rest get a short letter mark. */
fun destinationMarks(rows: List<GridRow>): DestinationMarks {
    val counts = LinkedHashMap<String, Int>()
    for (row in rows) counts[row.boundFor] = (counts[row.boundFor] ?: 0) + 1
    val ordered = counts.entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenComparator { a, b -> localeCompare(a.key, b.key) })
    val marks = LinkedHashMap<String, String>()
    val used = mutableSetOf<String>()
    for ((name) in ordered.drop(1)) {
        var mark = name.take(1).uppercase()
        var len = 2
        while (mark in used && len <= name.length) {
            mark = name.take(1).uppercase() + name.substring(1, len).lowercase()
            len++
        }
        used += mark
        marks[name] = mark
    }
    return DestinationMarks(ordered.firstOrNull()?.key, marks)
}

/** JavaScript's `localeCompare` for the names that reach it: case folded first, then as written. */
private fun localeCompare(a: String, b: String): Int =
    String.CASE_INSENSITIVE_ORDER.compare(a, b).takeIf { it != 0 } ?: a.compareTo(b)

fun formatHourMinute(minute: Int): String {
    val m = Math.floorMod(minute, 1440)
    return "%02d.%02d".format(m / 60, m % 60)
}
