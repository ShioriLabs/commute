package id.shiorilabs.commute.feature.journey.presentation.savedroute

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.query.toUIState
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.DEPARTURE_SLOT_MINUTES
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.quantiseToSlot
import id.shiorilabs.commute.feature.journey.domain.resumeTimeOf
import id.shiorilabs.commute.feature.journey.domain.upcomingJourneys
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.domain.LineInfo
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.Instant

/** A saved pair's answer, and the line dictionary its roundels and colour read from. */
data class SavedRouteUiState(
    val answer: UIState<TripAnswer> = UIState.Loading,
    /** Keyed `OPERATOR:CODE`. Empty until it loads. */
    val lines: Map<String, LineInfo> = emptyMap(),
    /** What [answer] was asked with, for a row's trip page to ask the same. `null` until read. */
    val criteria: JourneyCriteria? = null,
    /**
     * Once tonight's service is over: the answer asked again at the restart, so the card shows
     * those trains instead of "Udahan" (the web's `nextTrip`). Null while the answer has rows.
     */
    val nextAnswer: TripAnswer? = null,
    /** What [nextAnswer] was asked with. */
    val nextCriteria: JourneyCriteria? = null,
)

/**
 * One saved pair's card on home: its trip answer for now.
 *
 * Asked with the rider's stored settings but always for departing now, whatever departure the OTW
 * search has picked: home answers "what leaves now". The answer is asked again each time the
 * departure slot turns over, the grain the API answers at, so the rows roll forward while home sits
 * open; between turnovers the card drops departed rows by the clock alone.
 */
@HiltViewModel(assistedFactory = SavedRouteViewModel.Factory::class)
class SavedRouteViewModel @AssistedInject constructor(
    @Assisted("from") private val fromId: String,
    @Assisted("to") private val toId: String,
    private val journeyRepository: JourneyRepository,
    private val farePreferences: FarePreferencesRepository,
    private val lineRepository: LineRepository,
    private val clock: Clock,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(@Assisted("from") fromId: String, @Assisted("to") toId: String): SavedRouteViewModel
    }

    private val mutableState = MutableStateFlow(SavedRouteUiState(lines = lineRepository.dictionary.value))
    val state: StateFlow<SavedRouteUiState> = mutableState.asStateFlow()

    /** The departure slot the answer was asked in. */
    private var loadedSlot: Long? = null
    private var load: Job? = null

    init {
        viewModelScope.launch {
            lineRepository.dictionary.collect { lines -> mutableState.value = mutableState.value.copy(lines = lines) }
        }
        load(clock.instant())
    }

    /** Called as the card's clock ticks, and as it comes back into view: a new slot asks again. */
    fun onClockTick(now: Instant) {
        if (loadedSlot != null && loadedSlot != slotOf(now)) {
            load(now)
        }
        askAtRestart(now)
    }

    /** The restart the next answer was asked for, so a tick doesn't ask twice. */
    private var nextAskedFor: Instant? = null
    private var nextLoad: Job? = null

    /** Service over with a restart known: ask again at the restart. */
    private fun askAtRestart(now: Instant) {
        val answer = (mutableState.value.answer as? UIState.Success)?.data ?: return
        val criteria = mutableState.value.criteria ?: return
        val resumesAt = if (upcomingJourneys(answer.journeys, now).isEmpty()) resumeTimeOf(answer.journeys) else null
        if (resumesAt == null) {
            if (nextAskedFor != null) {
                nextLoad?.cancel()
                nextAskedFor = null
                mutableState.value = mutableState.value.copy(nextAnswer = null, nextCriteria = null)
            }
            return
        }
        if (nextAskedFor == resumesAt) return
        nextAskedFor = resumesAt
        val atRestart = criteria.copy(departure = Departure.At(quantiseToSlot(resumesAt)))
        nextLoad?.cancel()
        nextLoad = viewModelScope.launch {
            journeyRepository.trips(fromId, toId, atRestart).observe().collect { query ->
                val next = (query.toUIState() as? UIState.Success)?.data ?: return@collect
                mutableState.value = mutableState.value.copy(nextAnswer = next, nextCriteria = atRestart)
            }
        }
    }

    fun retry() {
        load(clock.instant())
    }

    private fun load(now: Instant) {
        loadedSlot = slotOf(now)
        load?.cancel()
        // What this session already holds, on the card's first frame: the stored settings have to
        // have been read to know which answer that is, as they will have on a warm start.
        if (mutableState.value.answer !is UIState.Success) {
            farePreferences.cachedCriteria()
                ?.let { snapshot -> snapshot.criteria.homeRouteCriteria(now) }
                ?.let { criteria -> journeyRepository.trips(fromId, toId, criteria).cached()?.let { held -> criteria to held } }
                ?.let { (criteria, held) ->
                    mutableState.value = mutableState.value.copy(answer = UIState.Success(held), criteria = criteria)
                }
        }
        load = viewModelScope.launch {
            val criteria = farePreferences.criteria.first().homeRouteCriteria(now)
            mutableState.value = mutableState.value.copy(criteria = criteria)
            // The cache keeps the rows on screen while a refresh runs, and after one fails; only a
            // first load with nothing held says it failed. Home's pull to refresh lands here too.
            journeyRepository.trips(fromId, toId, criteria).observe().collect { query ->
                mutableState.value = mutableState.value.copy(answer = query.toUIState())
                askAtRestart(clock.instant())
            }
        }
    }

    private fun slotOf(now: Instant): Long = now.epochSecond / (DEPARTURE_SLOT_MINUTES * 60)
}
