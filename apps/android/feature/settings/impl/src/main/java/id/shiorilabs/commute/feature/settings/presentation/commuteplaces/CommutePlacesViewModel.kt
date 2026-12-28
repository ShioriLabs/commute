package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.MAX_PLACE_MINUTES
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.feature.station.data.StationRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

enum class PlaceEnd { HOME, OTHER }

data class CommutePlacesUiState(
    val places: CommutePlaces,
    /** The picked stations' names by id, as they load. */
    val names: Map<String, String> = emptyMap(),
)

/** Rumah & Tujuan, each change straight to the store. */
@HiltViewModel
class CommutePlacesViewModel @Inject constructor(
    private val repository: CommutePlacesRepository,
    private val stationRepository: StationRepository,
) : ViewModel() {

    private val names = MutableStateFlow<Map<String, String>>(emptyMap())

    /** Null until read off disk. */
    val state: StateFlow<CommutePlacesUiState?> = combine(repository.places, names, ::CommutePlacesUiState)
        .stateIn(viewModelScope, WhileUiSubscribed, null)

    init {
        viewModelScope.launch {
            repository.places.collect { places ->
                listOfNotNull(places.home, places.other)
                    .map { it.stationId }
                    .filterNot { it in names.value }
                    .forEach(::loadName)
            }
        }
    }

    private fun loadName(stationId: String) {
        viewModelScope.launch {
            stationRepository.station(stationId).fetch().onRight { station ->
                names.update { it + (stationId to station.name) }
            }
        }
    }

    /** The minutes stay: a rider picking the next station over fixes them after. */
    fun setStation(end: PlaceEnd, stationId: String, name: String) {
        names.update { it + (stationId to name) }
        change(end) { it?.copy(stationId = stationId) ?: CommutePlace(stationId) }
    }

    fun setMinutes(end: PlaceEnd, minutes: Int) = change(end) { it?.copy(minutes = minutes.coerceIn(0, MAX_PLACE_MINUTES)) }

    fun update(change: (CommutePlaces) -> CommutePlaces) {
        viewModelScope.launch { repository.update(change) }
    }

    fun clear() {
        viewModelScope.launch { repository.clear() }
    }

    private fun change(end: PlaceEnd, change: (CommutePlace?) -> CommutePlace?) = update { places ->
        when (end) {
            PlaceEnd.HOME -> places.copy(home = change(places.home))
            PlaceEnd.OTHER -> places.copy(other = change(places.other))
        }
    }
}
