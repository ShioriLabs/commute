package id.shiorilabs.commute.feature.journey.navigation

import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import id.shiorilabs.commute.core.navigation.NavGraphContribution
import id.shiorilabs.commute.core.navigation.NavGraphScope
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.motion.pageTransitionMetadata
import id.shiorilabs.commute.feature.card.api.CardFareCheck
import id.shiorilabs.commute.feature.journey.presentation.FareScreen
import id.shiorilabs.commute.feature.journey.presentation.trip.TripScreen
import javax.inject.Inject

/**
 * Contributes [Route.Otw], the Cek Tarif page, and [Route.Trip], one journey in full: each slides in
 * over the page it came from.
 */
class JourneyNavContribution @Inject constructor(
    private val cardFareCheck: CardFareCheck,
) : NavGraphContribution {

    override fun EntryProviderScope<NavKey>.addEntries(scope: NavGraphScope) {
        entry<Route.Otw>(metadata = pageTransitionMetadata()) { key ->
            FareScreen(route = key, innerPadding = scope.screenPadding)
        }
        entry<Route.Trip>(metadata = pageTransitionMetadata()) { key ->
            TripScreen(route = key, innerPadding = scope.screenPadding, cardFareCheck = cardFareCheck)
        }
    }
}
