package id.shiorilabs.commute.feature.journey.presentation.trip

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.DeveloperPreferencesRepository
import id.shiorilabs.commute.core.datastore.LocationPreferencesRepository
import id.shiorilabs.commute.core.datastore.CommuteUnpin
import id.shiorilabs.commute.core.datastore.RoutePins
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.TripStart
import id.shiorilabs.commute.feature.journey.domain.cardFareFor
import id.shiorilabs.commute.feature.journey.domain.toTripPlan
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.resolveArriveByLegs
import id.shiorilabs.commute.feature.journey.domain.resolveTimedLegs
import id.shiorilabs.commute.feature.journey.domain.retimeJourney
import id.shiorilabs.commute.feature.journey.domain.tripStartFor
import id.shiorilabs.commute.feature.journey.domain.fareShareUrl
import id.shiorilabs.commute.feature.journey.domain.boardingPick
import id.shiorilabs.commute.feature.journey.domain.findJourneyByKey
import id.shiorilabs.commute.feature.journey.domain.toCriteria
import id.shiorilabs.commute.feature.journey.domain.toLinkParams
import id.shiorilabs.commute.feature.journey.domain.withLink
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.trip.TripController
import kotlinx.coroutines.delay
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Clock

/**
 * The trip page: [route]'s pair asked for again under its criteria, and the journey it names found
 * in the answer by route and boarding. Opened from an OTW option, that answer is the one the tab
 * just showed, held in the query cache, so the page lands straight on it.
 *
 * The criteria are fixed for the visit: the page has no settings of its own, and a changed ask is a
 * different list the journey may not be in.
 */
@HiltViewModel(assistedFactory = TripViewModel.Factory::class)
class TripViewModel @AssistedInject constructor(
    @Assisted private val route: Route.Trip,
    private val journeyRepository: JourneyRepository,
    private val lineRepository: LineRepository,
    private val farePreferences: FarePreferencesRepository,
    private val savedRepository: SavedRepository,
    private val pins: RoutePins,
    private val clock: Clock,
    private val tripController: TripController,
    locationPreferences: LocationPreferencesRepository,
    developerPreferences: DeveloperPreferencesRepository,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(route: Route.Trip): TripViewModel
    }

    /** `null` until stored settings are read: nothing is fetched under the wrong payment method. */
    private val criteria = MutableStateFlow<JourneyCriteria?>(null)
    private val lines = lineRepository.dictionary
    private val trip = MutableStateFlow<TripPageState>(TripPageState.Loading)
    private val retries = MutableStateFlow(0)

    /** Leg index to the `tripId` the rider chose there. One that cannot be made is ignored while it cannot, and applies again if it can. */
    private val picks = MutableStateFlow<Map<Int, String>>(emptyMap())

    /** [trip] as the rider's picks have retimed it; everything the page shows or starts reads this. */
    private val shown: StateFlow<TripPageState> = combine(trip, picks, minuteTicks()) { trip, picks, now ->
        if (trip is TripPageState.Loaded) trip.retimed(boardingPick(trip.journey.legs, route.boardingClock) + picks, now) else trip
    }.stateIn(viewModelScope, WhileUiSubscribed, TripPageState.Loading)

    val state: StateFlow<TripUiState> = combine(shown, lines, criteria) { trip, lines, criteria ->
        TripUiState(
            trip = trip,
            lines = lines,
            shareUrl = criteria?.let { fareShareUrl(route.fromId, route.toId, it, route.journeyKey) },
        )
    }.stateIn(viewModelScope, WhileUiSubscribed, TripUiState())

    /**
     * Where "Mulai perjalanan" stands for the loaded journey, `null` until there is one. Looked at
     * again every half minute, so a page left open becomes startable when its train gets close.
     */
    val tripStart: StateFlow<TripStart?> = combine(
        shown,
        tripController.active,
        minuteTicks(),
        developerPreferences.forceTripStart,
    ) { trip, active, now, force ->
        (trip as? TripPageState.Loaded)
            ?.takeIf { loaded -> loaded.journey.legs.any { it is JourneyLeg.Ride } }
            ?.let { tripStartFor(it.journey, route, active?.origin, now, force) }
    }.stateIn(viewModelScope, WhileUiSubscribed, null)

    /** What a card touched to this page is held against; `null` while the page shouldn't read one. */
    val cardFare: StateFlow<Int?> = combine(shown, tripStart, criteria) { trip, start, criteria ->
        (trip as? TripPageState.Loaded)?.let { cardFareFor(it.journey, start, criteria?.paymentMethod) }
    }.stateIn(viewModelScope, WhileUiSubscribed, null)

    /**
     * Whether starting a trip asks for location: not when "Posisi akurat saat OTW" is off in
     * Pengaturan → Lokasi, as the trip would run by the clock anyway.
     */
    val tripAsksLocation: StateFlow<Boolean> = locationPreferences.use.map { it.allowsTripFixes }
        .stateIn(viewModelScope, WhileUiSubscribed, true)

    /** Follows the loaded journey from now, in place of any trip already running. */
    fun startTrip() {
        val journey = (shown.value as? TripPageState.Loaded)?.journey ?: return
        // A journey with no ride (walk only) has no train to follow.
        if (journey.legs.none { it is JourneyLeg.Ride }) return
        tripController.start(journey.toTripPlan(), route)
    }

    private fun minuteTicks() = flow {
        while (true) {
            emit(clock.instant())
            delay(TICK_MILLIS)
        }
    }

    /** Whether the pair is pinned to home: the pin beside share. `null` for a pair of one station. */
    val routeSaved: StateFlow<Boolean?> = savedRepository.entries
        .map { entries -> if (route.fromId == route.toId) null else SavedEntry.Route(route.fromId, route.toId) in entries }
        .stateIn(viewModelScope, WhileUiSubscribed, null)

    init {
        viewModelScope.launch {
            val now = clock.instant()
            criteria.value = farePreferences.criteria.first().toCriteria(now)
                .withLink(route.paymentMethod, route.at, route.modes, route.walking, route.arriveBy, now)
        }
        viewModelScope.launch { fetchTrip() }
    }

    fun onToggleSaveRoute() {
        if (route.fromId == route.toId) {
            return
        }
        viewModelScope.launch { pins.toggle(route.fromId, route.toId) }
    }

    /** The pair whose unpinning has to be confirmed, as the commute uses it. */
    val unpinAsked: StateFlow<CommuteUnpin?> = pins.asking

    fun onConfirmUnpin() {
        viewModelScope.launch { pins.confirm() }
    }

    fun onDismissUnpin() = pins.dismiss()

    /** Rides [tripId] on the leg at [legIndex]; the legs after it are retimed to connect. */
    fun onPickDeparture(legIndex: Int, tripId: String) {
        picks.update { it + (legIndex to tripId) }
    }

    fun retry() {
        retries.update { it + 1 }
    }

    /** Search's OTW tab on the same pair and criteria: where the options are, once this journey is gone. */
    fun optionsRoute(): Route.Otw {
        val params = criteria.value?.toLinkParams()
        return Route.Otw(
            fromId = route.fromId,
            toId = route.toId,
            paymentMethod = params?.paymentMethod ?: route.paymentMethod,
            at = if (params != null) params.at else route.at,
            modes = params?.modes ?: route.modes,
            walking = params?.walking ?: route.walking,
            arriveBy = if (params != null) params.arriveBy else route.arriveBy,
        )
    }

    private suspend fun fetchTrip() {
        combine(criteria.filterNotNull(), retries) { criteria, _ -> criteria }
            .collectLatest { criteria ->
                trip.value = TripPageState.Loading
                // The last answer held for this ask comes first, however old, then a fresh one; the
                // journey is found again in each, by its route and the boarding it was opened on.
                journeyRepository.trips(route.fromId, route.toId, criteria).observe().collect { query ->
                    val answer = query.data
                    if (answer == null) {
                        val failure = query.failure
                        trip.value = when {
                            failure == null -> TripPageState.Loading
                            failure is Failure.Remote && failure.code == 404 -> TripPageState.NotFound
                            else -> TripPageState.Failed
                        }
                        return@collect
                    }
                    val index = findJourneyByKey(answer.journeys, route.journeyKey, route.boardingClock)
                    trip.value = when {
                        index != null -> TripPageState.Loaded(
                            journey = answer.journeys[index],
                            updatedAt = query.updatedAt,
                            isOutdated = query.isOutdated,
                            arriveBy = answer.arriveBy,
                        )
                        // An old answer without it says little: wait for the fresh one to say so.
                        query.isFetching -> TripPageState.Loading
                        else -> TripPageState.Gone
                    }
                }
            }
    }

    private companion object {

        const val TICK_MILLIS = 30_000L
    }
}

private fun TripPageState.Loaded.retimed(picks: Map<Int, String>, now: Instant): TripPageState.Loaded {
    val timed = if (arriveBy != null) resolveArriveByLegs(journey.legs, picks, now) else resolveTimedLegs(journey.legs, picks, notBefore = now)
    return copy(journey = retimeJourney(journey, timed), timed = timed)
}
