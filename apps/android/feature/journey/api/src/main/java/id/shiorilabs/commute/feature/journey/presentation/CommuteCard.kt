package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/**
 * Home's commute card: when to leave for work or school, and when to leave for home. A seam, as
 * [SavedRouteCard] is.
 */
interface CommuteCard {

    /**
     * The pairs the card stands for, from and to, which home then leaves out of its feed. Empty when
     * there is no trip to show: both ways aren't set (Pengaturan → Rumah & Tujuan) and saved, or it
     * is a day off. Null until that is known.
     */
    @Composable
    fun shownRoutes(): Set<Pair<String, String>>?

    /** The card under its own title. */
    @Composable
    fun Content(modifier: Modifier)
}
