package id.shiorilabs.commute.core.datastore

/** One row of search's "Terakhir Dicari": a place opened, or a pair checked. The web's `HistoryItem`. */
sealed interface HistoryItem {

    data class Place(val entry: RecentSearch) : HistoryItem

    data class Pair(val route: RecentRoute) : HistoryItem
}

private val HistoryItem.at: Long?
    get() = when (this) {
        is HistoryItem.Place -> entry.at
        is HistoryItem.Pair -> route.at
    }

/**
 * Places and pairs as one history, newest first: the web's `mergeHistory` (utils/recents.ts).
 *
 * The two stay in separate stores so neither can push the other out, and only meet here, for
 * display. Entries from before timestamps existed sort after every stamped one, keeping their stored
 * order: places, then pairs. They age out on their own as new entries replace them.
 */
fun mergeHistory(recents: List<RecentSearch>, routes: List<RecentRoute>): List<HistoryItem> =
    (recents.map(HistoryItem::Place) + routes.map(HistoryItem::Pair))
        // sortedWith is stable, so unstamped items keep the order above.
        .sortedWith { a, b ->
            val atA = a.at
            val atB = b.at
            when {
                atA == null && atB == null -> 0
                atA == null -> 1
                atB == null -> -1
                else -> atB.compareTo(atA)
            }
        }
