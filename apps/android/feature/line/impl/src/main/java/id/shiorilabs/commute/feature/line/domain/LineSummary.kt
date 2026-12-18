package id.shiorilabs.commute.feature.line.domain

import id.shiorilabs.commute.core.constants.OPERATOR_TJ

/*
 * How a line names itself and its stops: the web's `line-strip/summary.ts`. Keep them in step.
 */

private val TJ_NAME_DASH = Regex("\\s+-\\s+")

/**
 * The line's end stations: "Jakarta Kota – Bogor". A continuation counts as the line's end, a side
 * branch doesn't. On a loop the far end is the turnaround at its middle (Kampung Bandan). A TJ
 * corridor's official name is its ends ("Ragunan - Galunggung").
 */
fun lineSummary(detail: LineDetail): String? {
    val trunk = detail.segments.find { it.kind == SegmentKind.TRUNK }
    val first = trunk?.stations?.firstOrNull()
    val trunkEnd = trunk?.stations?.lastOrNull()
    if (first == null || trunkEnd == null) return null
    val continuation = detail.segments.find { it.kind == SegmentKind.CONTINUATION && it.joinsAtCode == trunkEnd.code }
    val loop = detail.segments.find { it.kind == SegmentKind.LOOP && it.joinsAtCode == trunkEnd.code }
    val turnaround = loop?.stations?.getOrNull((loop.stations.size + 1) / 2 - 1)
    if (detail.operator == OPERATOR_TJ) return detail.name.replace(TJ_NAME_DASH, " – ")
    val last = continuation?.stations?.lastOrNull() ?: turnaround ?: trunkEnd
    return "${first.name} – ${last.name}"
}

/** What riders call the line: TJ corridors by number, everything else by name. */
fun lineTitle(operator: String, name: String, lineCode: String): String =
    if (operator == OPERATOR_TJ) "Koridor $lineCode" else name

/** Other lines at a stop, split by mode: rail (same operator first) and TJ. */
data class StopTransfers(val rail: List<String>, val tj: List<String>)

/** A TJ line's parallel corridors land with TJ, not rail. */
fun stationTransfers(stop: LineStop): StopTransfers {
    val all = stop.otherLines + stop.transferLines
    return StopTransfers(
        rail = all.filter { it.substringBefore(':') != OPERATOR_TJ },
        tj = all.filter { it.substringBefore(':') == OPERATOR_TJ },
    )
}

/** A stop worth emphasising: a rail transfer. A TJ halte alone doesn't count. */
fun hasRailTransfer(stop: LineStop): Boolean = stationTransfers(stop).rail.isNotEmpty()
