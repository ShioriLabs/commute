package id.shiorilabs.commute.feature.journey.startup

import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.datastore.commuteRoutesOf
import id.shiorilabs.commute.core.startup.StartupWarmup
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.nextCommute
import id.shiorilabs.commute.feature.journey.presentation.savedroute.homeRouteCriteria
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Clock
import javax.inject.Inject

/**
 * Reads each pinned pair's answer into memory while the splash plays, under the settings its card
 * on home asks with, so the card paints its rows on home's first frame. The commute's own two are
 * left out while its card stands for them. Reading the settings is
 * also what lets the card find them without a read of its own.
 */
class SavedRoutesWarmup @Inject constructor(
    private val savedRepository: SavedRepository,
    private val commutePlaces: CommutePlacesRepository,
    private val farePreferences: FarePreferencesRepository,
    private val journeyRepository: JourneyRepository,
    private val clock: Clock,
) : StartupWarmup {

    override suspend fun warm() = coroutineScope {
        val now = clock.instant()
        val commute = commutePlaces.commute.first()?.takeIf { nextCommute(now, it) != null }
        val routes = savedRepository.entries.first().filterIsInstance<SavedEntry.Route>() - commute?.let(::commuteRoutesOf).orEmpty().toSet()
        val criteria = farePreferences.criteria.first().homeRouteCriteria(now)
        for (route in routes) {
            // The first value is what the disk held; a stale one goes on refreshing on its own.
            launch { journeyRepository.trips(route.fromId, route.toId, criteria).observe().first() }
        }
    }
}
