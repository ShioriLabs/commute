package id.shiorilabs.commute.core.datastore

/*
 * The two routes of a commute, and how they live in the saved list: a port of the web's
 * `utils/commute-places.ts`.
 */

/** [OUT] is from home to the other place. */
enum class CommuteDirection {
    OUT,
    HOME,
    ;

    val other: CommuteDirection get() = if (this == OUT) HOME else OUT
}

/** What the way home changes. Null follows the way there. */
data class CommuteBack(
    val fromId: String? = null,
    val toId: String? = null,
    /** From the other place to [fromId]. */
    val minutes: Int? = null,
)

/** One direction as set so far. [minutes] is to [fromId]. */
data class CommuteEnds(val fromId: String?, val toId: String?, val minutes: Int) {

    /** Both ends on one station: there is no trip between them. */
    val isSameStation: Boolean get() = fromId != null && fromId == toId
}

/** The trip, with the minutes at each end; none at home, where nothing needs them. */
data class Commute(
    val fromId: String,
    val toId: String,
    /** To the first station's platform. */
    val minutes: Int,
    /** From the last station. */
    val minutesAfter: Int,
) {
    val route: SavedEntry.Route get() = SavedEntry.Route(fromId, toId)
}

/** The way home, with what it takes from the way there. */
private fun backOf(places: CommutePlaces): CommuteBack = CommuteBack(
    fromId = places.back.fromId ?: places.other?.stationId,
    toId = places.back.toId ?: places.home?.stationId,
    minutes = places.back.minutes ?: places.other?.minutes,
)

/** Changes the way home. A value the way there already has follows it again. */
fun CommutePlaces.withBack(change: (CommuteBack) -> CommuteBack): CommutePlaces {
    val there = backOf(copy(back = CommuteBack()))
    val next = change(back)
    return copy(
        back = CommuteBack(
            fromId = next.fromId.takeIf { it != there.fromId },
            toId = next.toId.takeIf { it != there.toId },
            minutes = next.minutes.takeIf { it != there.minutes },
        ),
    )
}

/** Sets both stations of one direction. The minutes stay. */
fun CommutePlaces.withRoute(direction: CommuteDirection, fromId: String, toId: String): CommutePlaces = when (direction) {
    CommuteDirection.HOME -> withBack { it.copy(fromId = fromId, toId = toId) }
    CommuteDirection.OUT -> copy(
        home = home?.copy(stationId = fromId) ?: CommutePlace(fromId),
        other = other?.copy(stationId = toId) ?: CommutePlace(toId),
    )
}

fun commuteEndsOf(places: CommutePlaces, direction: CommuteDirection): CommuteEnds = when (direction) {
    CommuteDirection.HOME -> backOf(places).let { CommuteEnds(it.fromId, it.toId, it.minutes ?: DEFAULT_PLACE_MINUTES) }
    CommuteDirection.OUT -> CommuteEnds(places.home?.stationId, places.other?.stationId, places.home?.minutes ?: DEFAULT_PLACE_MINUTES)
}

/** Null until it has two different stations. */
fun commuteOf(places: CommutePlaces, direction: CommuteDirection): Commute? {
    val ends = commuteEndsOf(places, direction)
    val fromId = ends.fromId ?: return null
    val toId = ends.toId ?: return null
    if (ends.isSameStation) return null
    val minutesAfter = if (direction == CommuteDirection.OUT) places.other?.minutes ?: 0 else 0
    return Commute(fromId, toId, ends.minutes, minutesAfter)
}

/** The pairs of both directions, those that are set. */
fun commuteRoutesOf(places: CommutePlaces): List<SavedEntry.Route> =
    CommuteDirection.entries.mapNotNull { commuteOf(places, it)?.route }

/** Whether both directions are set and still in the saved list. */
fun isCommuteSaved(places: CommutePlaces, entries: List<SavedEntry>): Boolean {
    val routes = commuteRoutesOf(places)
    return routes.size == 2 && entries.containsAll(routes)
}

/** The direction that uses a pair, if any. */
fun commuteUseOf(places: CommutePlaces, fromId: String, toId: String): CommuteDirection? {
    val route = SavedEntry.Route(fromId, toId)
    return CommuteDirection.entries.firstOrNull { commuteOf(places, it)?.route == route }
}

internal data class SyncedRoutes(val entries: List<SavedEntry>, val added: Set<SavedEntry.Route>)

/**
 * The saved list with the pairs of [after]. A way home that only followed the way there is swapped
 * in place, if the commute added it. Every other entry stays.
 */
internal fun syncCommuteRoutes(entries: List<SavedEntry>, before: CommutePlaces, after: CommutePlaces): SyncedRoutes {
    val next = entries.toMutableList()
    val added = before.added.orEmpty().filterTo(linkedSetOf()) { it in next }
    val routes = commuteRoutesOf(after)

    val oldHome = commuteOf(before, CommuteDirection.HOME)?.route
    val newHome = commuteOf(after, CommuteDirection.HOME)?.route
    val followed = before.back.fromId == null && before.back.toId == null
    if (followed && oldHome != null && newHome != null && oldHome in added && oldHome !in routes) {
        val at = next.indexOf(oldHome)
        next.removeAt(at)
        added -= oldHome
        if (newHome !in next) {
            next.add(at, newHome)
            added += newHome
        }
    }
    for (route in routes) {
        if (route in next) continue
        next += route
        added += route
    }
    return SyncedRoutes(next, added)
}
