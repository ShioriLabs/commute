package id.shiorilabs.commute.feature.journey.presentation.commute

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.StoredFareCriteria
import id.shiorilabs.commute.core.query.toUIState
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.core.datastore.Commute
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.feature.journey.domain.DEPARTURE_SLOT_MINUTES
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.LeaveTrip
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.core.datastore.commuteOf
import id.shiorilabs.commute.feature.journey.domain.leaveTripOf
import id.shiorilabs.commute.feature.journey.domain.minusMinutes
import id.shiorilabs.commute.feature.journey.domain.nextCommute
import id.shiorilabs.commute.feature.journey.presentation.savedroute.homeRouteCriteria
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.domain.LineInfo
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.Instant
import javax.inject.Inject

sealed interface CommuteCardUiState {

    /** The places aren't read yet. */
    data object Loading : CommuteCardUiState

    /** Not set up, a pair of it no longer saved, or a day off. */
    data object Hidden : CommuteCardUiState

    data class Shown(
        val places: CommutePlaces,
        val direction: CommuteDirection,
        /** When to be there, or when they can leave. Null once flipped: that trip is for now, not for the set times. */
        val at: Instant?,
        val commute: Commute,
        val trip: LeaveTrip,
        /** The settings asked with; [LeaveTrip.departure] goes over their departure. */
        val criteria: JourneyCriteria,
        /** Keyed `OPERATOR:CODE`. Empty until it loads. */
        val lines: Map<String, LineInfo>,
    ) : CommuteCardUiState
}

/**
 * Home's commute card. What it shows follows from the places, the clock and the answers so far
 * ([leaveTripOf]), which also says what to ask for next; the answers come back in and it is worked
 * out again.
 */
@HiltViewModel
class CommuteCardViewModel @Inject constructor(
    placesRepository: CommutePlacesRepository,
    farePreferences: FarePreferencesRepository,
    private val journeyRepository: JourneyRepository,
    lineRepository: LineRepository,
    clock: Clock,
) : ViewModel() {

    /** One request: a pair under full criteria. */
    private data class Ask(val fromId: String, val toId: String, val criteria: JourneyCriteria)

    /** [places] is null while there is no commute to show. */
    private data class Settings(val places: CommutePlaces?, val criteria: StoredFareCriteria?)

    private var settings: Settings? = null
    private var now: Instant = clock.instant()

    /** The direction the rider flipped away from, until the time turns it by itself. */
    private var flippedFrom: CommuteDirection? = null

    private val answers = mutableMapOf<Ask, UIState<TripAnswer>>()
    private val loads = mutableMapOf<Ask, Job>()
    private var wanted: Set<Ask> = emptySet()
    private var loadedSlot = slotOf(now)

    private val mutableState = MutableStateFlow<CommuteCardUiState>(CommuteCardUiState.Loading)
    val state: StateFlow<CommuteCardUiState> = mutableState.asStateFlow()

    private val lines = lineRepository.dictionary

    init {
        viewModelScope.launch {
            combine(placesRepository.commute, farePreferences.criteria, ::Settings).collect {
                settings = it
                refresh()
            }
        }
        viewModelScope.launch {
            lines.collect { lines ->
                mutableState.update { if (it is CommuteCardUiState.Shown) it.copy(lines = lines) else it }
            }
        }
    }

    /** Called as the card's clock ticks, and as home comes back into view: a new slot asks again. */
    fun onClockTick(now: Instant) {
        this.now = now
        if (slotOf(now) != loadedSlot) {
            loadedSlot = slotOf(now)
            stopAsking()
        }
        refresh()
    }

    /** Shows the other direction, for now. */
    fun flip() {
        val next = settings?.places?.let { nextCommute(now, it) } ?: return
        flippedFrom = if (flippedFrom == next.direction) null else next.direction
        refresh()
    }

    fun retry() {
        stopAsking()
        answers.values.removeAll { it is UIState.Error }
        refresh()
    }

    /** Works the card out again, asking for what it turns out to need. */
    private fun refresh() {
        val (places, stored) = settings ?: return
        val next = places?.let { nextCommute(now, it) }
        // Turned by itself, or a day off: the flip was for the direction before.
        if (next?.direction != flippedFrom) flippedFrom = null
        val flipped = flippedFrom != null
        val direction = next?.let { if (flipped) it.direction.other else it.direction }
        val commute = if (places == null || direction == null) null else commuteOf(places, direction)
        if (places == null || next == null || direction == null || commute == null) {
            keepAsking(emptySet())
            mutableState.value = CommuteCardUiState.Hidden
            return
        }
        val at = next.at.takeUnless { flipped }
        val criteria = stored.homeRouteCriteria(now)
        fun ask(departure: Departure) =
            Ask(commute.fromId, commute.toId, criteria.copy(departure = departure))
        val trip = leaveTripOf(
            now = now,
            minutes = commute.minutes,
            arriveBy = at?.takeIf { direction == CommuteDirection.OUT }?.minusMinutes(commute.minutesAfter),
            leaveFrom = at?.takeIf { direction == CommuteDirection.HOME },
            answerOf = { answers[ask(it)] },
        )
        mutableState.value = CommuteCardUiState.Shown(places, direction, at, commute, trip, criteria, lines.value)
        keepAsking(trip.asks.mapTo(mutableSetOf(), ::ask))
    }

    /** Observes each of [asks] and lets go of the rest. An answer in works the card out again. */
    private fun keepAsking(asks: Set<Ask>) {
        (loads.keys - asks).forEach { loads.remove(it)?.cancel() }
        answers.keys.retainAll(asks)
        wanted = asks
        for (ask in asks) {
            // An answer already held lands as its load starts, and can change what is wanted.
            if (ask in loads || ask !in wanted) continue
            val load = viewModelScope.launch(start = CoroutineStart.LAZY) {
                journeyRepository.trips(ask.fromId, ask.toId, ask.criteria).observe().collect { query ->
                    val answer = query.toUIState()
                    if (answers[ask] != answer) {
                        answers[ask] = answer
                        refresh()
                    }
                }
            }
            loads[ask] = load
            load.start()
        }
    }

    /** The answers stay on screen until the next come in. */
    private fun stopAsking() {
        loads.values.forEach { it.cancel() }
        loads.clear()
    }

    private fun slotOf(now: Instant): Long = now.epochSecond / (DEPARTURE_SLOT_MINUTES * 60)
}
