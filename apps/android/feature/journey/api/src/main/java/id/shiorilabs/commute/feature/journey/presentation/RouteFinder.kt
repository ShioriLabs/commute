package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.StationPair

/**
 * Temukan's route mode: the search bar turned into the Dari/Ke pair, and the answer under it once
 * both ends are set. The web's `RouteSelector` and the search page's `FarePanel` (`fields={false}`).
 *
 * A seam, as the map's sheets are: search may not depend on journey's implementation. The ends are
 * filled by search's own list, so this hands back the pair and takes picks; the card and the answer
 * are drawn here.
 */
interface RouteFinder {

    /** The pair and its answer, kept as long as the screen hosting it. */
    @Composable
    fun rememberState(): RouteFinderState

    /**
     * The Dari/Ke card. [armed] is the end the list below is filling, its field the text input
     * holding [query]; null while both just show. With [fold], the card folds into the pair's
     * summary as the answer scrolls, and carries the criteria as its bottom row.
     */
    @Composable
    fun Selector(
        state: RouteFinderState,
        armed: PairEnd?,
        query: String,
        onQueryChange: (String) -> Unit,
        onArm: (PairEnd) -> Unit,
        onCancel: () -> Unit,
        onClose: () -> Unit,
        fold: RouteFold?,
        modifier: Modifier,
    )

    /** The answer for a complete pair, with "Buka halaman tarif" and the pin under it. */
    @Composable
    fun Answer(state: RouteFinderState, modifier: Modifier)
}

@Stable
interface RouteFinderState {

    val pair: StationPair

    /** The station ids that can be a fare end; empty until the index is in. */
    val pickableIds: Set<String>

    /** Sets [end] to [stationId]; the other end's station swaps the two. False if it isn't one. */
    fun fill(stationId: String, end: PairEnd): Boolean

    /** Both ends at once, from a recent pair. False if either isn't a station. */
    fun setPair(fromId: String, toId: String): Boolean

    fun swap()

    /** Leaves route picking: both ends cleared. */
    fun reset()
}

/**
 * The card folding into the pair's summary over the first [Selector]-reported distance of the
 * answer's scroll (the web's `Collapse`). [scrolled] is how far the answer has scrolled, px;
 * [onDistance] reports how far the fold runs, px; [onExpand] scrolls back to the top, from the
 * folded summary's tap.
 */
class RouteFold(
    val scrolled: () -> Int,
    val onDistance: (Int) -> Unit,
    val onExpand: () -> Unit,
)
