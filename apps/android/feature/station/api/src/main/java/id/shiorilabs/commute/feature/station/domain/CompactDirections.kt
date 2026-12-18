package id.shiorilabs.commute.feature.station.domain

import id.shiorilabs.commute.core.constants.LineDirection

/*
 * The web's `line-card/compact.ts`: board groups regrouped under curated direction names, for the
 * home card (compactDirections) and the full board (mergeDirections). Keep it in step with it.
 */

/** Departures a direction with several running termini lists, in time order. */
const val MULTI_LIMIT = 3

/** One train in a compact direction, naming its own terminus. */
data class CompactDeparture(val boundFor: String, val via: String?, val departure: Departure)

/** A direction with nothing running: when it starts again, else its last train. */
data class CompactEnded(val boundFor: String?, val restart: Departure?, val last: Departure)

/**
 * One row of the home card. One running terminus: its next train only. Several: the next
 * [MULTI_LIMIT] trains in time order, each naming its own terminus. Empty when all are over, and
 * then [ended] is set.
 */
data class CompactDirection(
    val key: String,
    val label: String,
    val platformCode: String?,
    val departures: List<CompactDeparture>,
    val multi: Boolean,
    val ended: CompactEnded? = null,
)

/** Board groups merged under one curated name ([name]), else by platform or by group. */
data class NamedDirection(
    val key: String,
    /** The curated name, when every destination in it has the same one. */
    val name: String?,
    val members: List<UpcomingGroup>,
    val destinations: List<UpcomingDestination>,
    val platformCode: String?,
)

/**
 * Board groups regrouped by curated direction, matched per destination so one group can split
 * across names. Uncurated destinations merge by shared platform ([byPlatform], the home card) or
 * stay in their own group (the full board).
 */
fun mergeDirections(
    groups: List<UpcomingGroup>,
    lineDirections: List<LineDirection>,
    byPlatform: Boolean,
): List<NamedDirection> {
    fun nameOf(group: UpcomingGroup, destination: UpcomingDestination): String? = lineDirections.find { direction ->
        destination.boundFor in direction.termini &&
            direction.through.let { through -> through == null || through.any { stop -> stop in group.label || destination.via == stop } }
    }?.name

    data class Entry(val name: String?, val members: MutableList<UpcomingGroup>)

    val merged = LinkedHashMap<String, Entry>()
    for (group in groups) {
        for (destination in group.destinations) {
            val name = nameOf(group, destination)
            val key = when {
                name != null -> "direction:$name"
                byPlatform && group.platformCode != null -> "platform:${group.platformCode}"
                else -> "group:${group.key}"
            }
            val entry = merged.getOrPut(key) { Entry(name, mutableListOf()) }
            entry.members += group.copy(destinations = listOf(destination))
        }
    }
    return merged.map { (key, entry) ->
        NamedDirection(
            key = key,
            name = entry.name,
            members = entry.members,
            destinations = entry.members.flatMap { it.destinations },
            platformCode = sharedPlatform(entry.members),
        )
    }
}

/**
 * Home-card view of a line, after Transit. Groups merge by their curated direction, else by shared
 * platform. [sortKey] maps a departure minute to a comparable time (the web's departureSortKey);
 * [minutesUntil] says how far off a minute is, for occasional directions.
 */
fun compactDirections(
    groups: List<UpcomingGroup>,
    sortKey: (minute: Int) -> Long,
    lineDirections: List<LineDirection> = emptyList(),
    minutesUntil: (minute: Int) -> Double = { 0.0 },
): List<CompactDirection> {
    val ranked = mergeDirections(groups, lineDirections, byPlatform = true).flatMap { named ->
        // Uncurated lines list their termini nearest first, by the route's stop list.
        val stops = named.members.flatMap { it.label }
        fun position(stop: String): Int = stops.indexOf(stop).let { if (it == -1) stops.size else it }
        val label = named.name ?: joinNames(
            named.destinations.map { it.boundFor }.distinct().sortedBy { position(it) },
        )
        val running = named.destinations.filter { !it.over && it.departures.isNotEmpty() }
        val limit = lineDirections.find { it.name == label }?.showWithinMinutes

        if (running.isNotEmpty()) {
            val next = running
                .flatMap { d -> d.departures.map { CompactDeparture(d.boundFor, d.via, it) } }
                .sortedBy { sortKey(it.departure.minute) }
                .take(MULTI_LIMIT)
            // Several termini on paper, but the next few all go one way: show it as one.
            val mixed = next.any { it.boundFor != next[0].boundFor || it.via != next[0].via }
            val departures = if (mixed) next else next.take(1)
            // A name listing several places stays a header over its (deduped) rows, and so does a
            // short-turn: "Kampung Bandan (Manggarai)" reads as reaching Kampung Bandan.
            val multi = mixed || MULTI_PLACES.containsMatchIn(label) || !label.contains(next[0].boundFor)
            if (limit != null && minutesUntil(departures[0].departure.minute) > limit) return@flatMap emptyList()
            val direction = CompactDirection(named.key, label, named.platformCode, departures, multi)
            return@flatMap listOf(direction to sortKey(departures[0].departure.minute).toDouble())
        }

        val restarts = named.destinations.mapNotNull { it.restart }
        val lasts = named.destinations.mapNotNull { it.departures.firstOrNull() }
        val ended = CompactEnded(
            boundFor = named.destinations.singleOrNull()?.boundFor,
            restart = restarts.minByOrNull { it.minute },
            last = lasts.maxBy { it.minute },
        )
        if (limit != null) return@flatMap emptyList()
        val direction = CompactDirection(
            key = named.key,
            label = label,
            platformCode = named.platformCode,
            departures = emptyList(),
            multi = MULTI_PLACES.containsMatchIn(label),
            ended = ended,
        )
        listOf(direction to Double.POSITIVE_INFINITY)
    }

    return ranked.sortedBy { it.second }.map { it.first }
}

private val MULTI_PLACES = Regex("[,&]")

/** The pill only shows when every merged group leaves from the same platform. */
private fun sharedPlatform(members: List<UpcomingGroup>): String? {
    val codes = members.map { it.platformCode }.toSet()
    return if (codes.size == 1) members[0].platformCode else null
}

private val SHORT_WORDS = mapOf("Pasar" to "Ps.", "Kampung" to "Kp.", "Tanjung" to "Tj.")
private val SHORT_WORD = Regex("\\b(Pasar|Kampung|Tanjung)\\s+")

/** Signage-style short form for compact surfaces only: "Kampung Bandan" → "Kp. Bandan". */
fun shortStationName(name: String): String =
    SHORT_WORD.replace(name) { match -> "${SHORT_WORDS.getValue(match.groupValues[1])} " }

/** "Depok, Bogor & Nambo". */
fun joinNames(names: List<String>): String =
    if (names.size < 2) names.joinToString("") else "${names.dropLast(1).joinToString(", ")} & ${names.last()}"
