package id.shiorilabs.commute.core.datastore

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import javax.inject.Inject

/** A pair the rider wants off home that their commute uses for [direction]: asked about first. */
data class CommuteUnpin(val route: SavedEntry.Route, val direction: CommuteDirection)

/** A page's pin on a pair. Unpinning one the commute uses asks first, as the web's `confirmUnsave`. */
class RoutePins @Inject constructor(
    private val saved: SavedRepository,
    private val places: CommutePlacesRepository,
) {

    private val mutableAsking = MutableStateFlow<CommuteUnpin?>(null)

    /** What to ask the rider about, until [confirm] or [dismiss]. */
    val asking: StateFlow<CommuteUnpin?> = mutableAsking.asStateFlow()

    /** Pins the pair, or unpins it unless that has to be asked about. */
    suspend fun toggle(fromId: String, toId: String) {
        val route = SavedEntry.Route(fromId, toId)
        val use = if (route in saved.entries.first()) commuteUseOf(places.places.first(), fromId, toId) else null
        if (use == null) saved.toggleRoute(fromId, toId) else mutableAsking.value = CommuteUnpin(route, use)
    }

    suspend fun confirm() {
        val route = mutableAsking.value?.route ?: return
        dismiss()
        saved.edit { it - route }
    }

    fun dismiss() {
        mutableAsking.value = null
    }
}
