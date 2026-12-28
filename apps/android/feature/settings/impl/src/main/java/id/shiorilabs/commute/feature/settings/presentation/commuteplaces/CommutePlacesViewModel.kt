package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.MAX_PLACE_MINUTES
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.datastore.commuteEndsOf
import id.shiorilabs.commute.core.datastore.withBack
import id.shiorilabs.commute.core.datastore.withRoute
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.feature.station.data.StationRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Which end of a direction. */
enum class RouteEnd { FROM, TO }

/** One direction being edited. Nothing is stored until the button. */
data class RouteEdit(val direction: CommuteDirection, val draft: CommutePlaces)

data class CommutePlacesUiState(
    val places: CommutePlaces,
    /** The pinned pairs. */
    val saved: Set<SavedEntry.Route> = emptySet(),
    /** Stations' names by id, as they load. */
    val names: Map<String, String> = emptyMap(),
    val edit: RouteEdit? = null,
)

/** Rumah & Tujuan. A route is stored on Atur, anything else as it changes. */
@HiltViewModel
class CommutePlacesViewModel @Inject constructor(
    private val repository: CommutePlacesRepository,
    savedRepository: SavedRepository,
    private val stationRepository: StationRepository,
) : ViewModel() {

    private val names = MutableStateFlow<Map<String, String>>(emptyMap())
    private val edit = MutableStateFlow<RouteEdit?>(null)

    /** Null until read off disk. */
    val state: StateFlow<CommutePlacesUiState?> = combine(repository.places, savedRepository.entries, names, edit) { places, entries, names, edit ->
        CommutePlacesUiState(places, entries.filterIsInstance<SavedEntry.Route>().toSet(), names, edit)
    }.stateIn(viewModelScope, WhileUiSubscribed, null)

    /** Asked for once each. */
    private val asked = mutableSetOf<String>()

    init {
        viewModelScope.launch {
            combine(repository.places, savedRepository.entries) { places, entries ->
                CommuteDirection.entries.flatMap { commuteEndsOf(places, it).run { listOfNotNull(fromId, toId) } } +
                    entries.filterIsInstance<SavedEntry.Route>().flatMap { listOf(it.fromId, it.toId) }
            }.collect { stationIds -> stationIds.filter(asked::add).forEach(::loadName) }
        }
    }

    private fun loadName(stationId: String) {
        viewModelScope.launch {
            stationRepository.station(stationId).fetch().onRight { station ->
                names.update { it + (stationId to station.name) }
            }
        }
    }

    fun onEdit(direction: CommuteDirection) {
        val places = state.value?.places ?: return
        edit.value = RouteEdit(direction, places)
    }

    fun onCloseEdit() {
        edit.value = null
    }

    /** The minutes stay: a rider picking the next station over fixes them after. */
    fun setStation(end: RouteEnd, stationId: String, name: String) {
        names.update { it + (stationId to name) }
        changeDraft { direction, places ->
            when {
                direction == CommuteDirection.HOME && end == RouteEnd.FROM -> places.withBack { it.copy(fromId = stationId) }
                direction == CommuteDirection.HOME -> places.withBack { it.copy(toId = stationId) }
                end == RouteEnd.FROM -> places.copy(home = places.home?.copy(stationId = stationId) ?: CommutePlace(stationId))
                else -> places.copy(other = places.other?.copy(stationId = stationId) ?: CommutePlace(stationId))
            }
        }
    }

    /** To the first station of the direction being edited. */
    fun setMinutes(minutes: Int) = changeDraft { direction, places ->
        val kept = minutes.coerceIn(0, MAX_PLACE_MINUTES)
        when (direction) {
            CommuteDirection.HOME -> places.withBack { it.copy(minutes = kept) }
            CommuteDirection.OUT -> places.copy(home = places.home?.copy(minutes = kept))
        }
    }

    /** From the last station to the other place. */
    fun setMinutesAfter(minutes: Int) = changeDraft { _, places ->
        places.copy(other = places.other?.copy(minutes = minutes.coerceIn(0, MAX_PLACE_MINUTES)))
    }

    /** Jam Masuk on the way there, Jam Pulang on the way home. */
    fun setTime(minuteOfDay: Int) = changeDraft { direction, places ->
        if (direction == CommuteDirection.OUT) places.copy(startsAt = minuteOfDay) else places.copy(endsAt = minuteOfDay)
    }

    fun fillFrom(route: SavedEntry.Route) = changeDraft { direction, places -> places.withRoute(direction, route.fromId, route.toId) }

    /** Atur: stores the draft, and its pairs with it. */
    fun saveEdit() {
        val draft = edit.value?.draft ?: return
        viewModelScope.launch {
            repository.save {
                it.copy(home = draft.home, other = draft.other, back = draft.back, startsAt = draft.startsAt, endsAt = draft.endsAt)
            }
        }
    }

    fun update(change: (CommutePlaces) -> CommutePlaces) {
        viewModelScope.launch { repository.update(change) }
    }

    fun clear() {
        viewModelScope.launch { repository.clear() }
    }

    private fun changeDraft(change: (CommuteDirection, CommutePlaces) -> CommutePlaces) =
        edit.update { edit -> edit?.copy(draft = change(edit.direction, edit.draft)) }
}
