package id.shiorilabs.commute.feature.search.presentation

import id.shiorilabs.commute.core.datastore.HistoryItem
import id.shiorilabs.commute.core.datastore.RecentSearch
import id.shiorilabs.commute.feature.search.domain.Searchable

/** A row of "Terakhir Dicari", resolved against the index: the web's `HistoryRow`. */
sealed interface HistoryRow {

    val key: String

    data class Place(val searchable: Searchable) : HistoryRow {
        override val key: String get() = "place:${searchable.key}"
    }

    data class Route(
        /** `OPERATOR-CODE`. */
        val fromId: String,
        val toId: String,
        val from: Searchable.Station,
        val to: Searchable.Station,
        /** Pinned to home. */
        val saved: Boolean,
    ) : HistoryRow {
        override val key: String get() = "route:$fromId>$toId"
    }
}

/**
 * What Temukan shows before the rider has typed enough to search: the pinned stations as tiles, one
 * history of places and pairs, then the lines by operator.
 */
data class IdleContent(
    /** Saved stations, in the order the rider arranged them. */
    val saved: List<Searchable.Station>,
    /** Places and pairs, newest first (see `mergeHistory`). */
    val history: List<HistoryRow>,
    val lines: List<Searchable.Line>,
)

/**
 * Builds the idle state from the index, resolving the saved ids and the history against it in their
 * own order. An id the index doesn't know (a station since retired, say) is skipped, and so is a pair
 * with either end unknown.
 */
fun idleContent(
    searchables: List<Searchable>,
    history: List<HistoryItem>,
    savedStationIds: List<String>,
    savedRoutes: Set<Pair<String, String>> = emptySet(),
): IdleContent {
    val stations = searchables.filterIsInstance<Searchable.Station>()
        .filter { it.stationId != null }
        .associateBy { it.stationId }
    val hubs = searchables.filterIsInstance<Searchable.Hub>()
        .filter { it.hubId != null }
        .associateBy { it.hubId }

    return IdleContent(
        saved = savedStationIds.mapNotNull(stations::get),
        history = history.mapNotNull { item ->
            when (item) {
                is HistoryItem.Place -> when (item.entry.type) {
                    RecentSearch.Type.STATION -> stations[item.entry.id]
                    RecentSearch.Type.HUB -> hubs[item.entry.id]
                }?.let(HistoryRow::Place)

                is HistoryItem.Pair -> {
                    val route = item.route
                    val from = stations[route.fromId]
                    val to = stations[route.toId]
                    if (from == null || to == null) {
                        null
                    } else {
                        HistoryRow.Route(route.fromId, route.toId, from, to, saved = (route.fromId to route.toId) in savedRoutes)
                    }
                }
            }
        },
        lines = searchables.filterIsInstance<Searchable.Line>(),
    )
}

/**
 * Rail lines grouped by operator, in the index's order: "Daftar Lin". Keyed by the entry's subtitle
 * (the operator's name), else its code, as the web's `LineGroups` does.
 */
fun lineGroups(lines: List<Searchable.Line>): List<Pair<String, List<Searchable.Line>>> =
    lines.groupBy { it.subtitle ?: it.operator }.toList()
