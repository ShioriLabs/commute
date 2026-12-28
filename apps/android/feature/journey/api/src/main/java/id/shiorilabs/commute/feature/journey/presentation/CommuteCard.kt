package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/**
 * Home's commute card: when to leave for work or school, and when to leave for home. A seam, as
 * [SavedRouteCard] is.
 */
interface CommuteCard {

    /**
     * Whether there is a trip to show: both places are set (Pengaturan → Rumah & Tujuan), and it
     * isn't a day off. Null until the places are read.
     */
    @Composable
    fun isShown(): Boolean?

    /** The card under its own title. */
    @Composable
    fun Content(modifier: Modifier)
}
