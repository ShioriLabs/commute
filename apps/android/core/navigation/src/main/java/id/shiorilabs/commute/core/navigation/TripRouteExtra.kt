package id.shiorilabs.commute.core.navigation

import android.content.Intent
import kotlinx.serialization.json.Json

private const val EXTRA_TRIP = "id.shiorilabs.commute.TRIP"

/**
 * Opens [route], for a notification of the app's own. An extra and not a web link: the pair can be
 * the rider's home and work, which never go in a link.
 */
fun Intent.putTripRoute(route: Route.Trip): Intent = putExtra(EXTRA_TRIP, encodeTripRoute(route))

/** What [putTripRoute] put, or `null`: the activity is exported, so anything may be there. */
fun Intent.tripRoute(): Route.Trip? = runCatching { getStringExtra(EXTRA_TRIP) }.getOrNull()?.let(::decodeTripRoute)

internal fun encodeTripRoute(route: Route.Trip): String = Json.encodeToString(route)

internal fun decodeTripRoute(raw: String): Route.Trip? = runCatching { Json.decodeFromString<Route.Trip>(raw) }.getOrNull()
