package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.runtime.Composable

/**
 * The planner's own station picker and time wheels, for Pengaturan → Rumah & Tujuan. A seam, as
 * [RouteFinder] is: settings may not depend on journey's implementation.
 */
interface CommutePlaceSheets {

    /** Picks one station, [selectedId] marked in the list. */
    @Composable
    fun StationSheet(title: String, selectedId: String?, onPick: (stationId: String, name: String) -> Unit, onDismiss: () -> Unit)

    /**
     * Picks a time that repeats every day, as a minute of the day. Nothing changes until the button.
     * [word] names the wheels: "Jam masuk".
     */
    @Composable
    fun TimeSheet(title: String, word: String, value: Int, onSelect: (Int) -> Unit, onDismiss: () -> Unit)
}
