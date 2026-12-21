package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect

/** The sheet's height over its peek at which the chip's ghost hands over to the box: the web's 0.9995. */
const val CHIP_HANDOVER_Q = 0.9995f

/**
 * The fare chip turning into the OTW sheet's folded Dari/Ke box (the web's `MapFareChipGhost` and
 * `data-open-twin`): while the sheet is below its peek, a ghost of the chip moves onto the box by
 * [q], the sheet's height over its peek, and lands where the box stands at the peek; from there up
 * the box is real. The map sets [active], [q] and [peekTop]; the chip its rects as it opens the
 * sheet; the sheet its twins.
 *
 * All in root coordinates, except the twins' tops: those are down from the sheet's top, which
 * below the peek the body doesn't move against.
 */
@Stable
class MapChipMorph {
    /**
     * The sheet is up from the chip and not leaving, or being pulled from it. Read from the map's
     * state as asked, so it holds from the very frame the chip lets go of its look.
     */
    var active: () -> Boolean = { false }

    /** The sheet's height over its peek, 0..1, read in layout and draw only. */
    var q: () -> Float = { 1f }

    /** Where the screen the ghost is drawn over stands in the root. */
    var origin: () -> Offset = { Offset.Zero }

    /** Where the sheet's top stands at its peek. */
    var peekTop: () -> Float = { 0f }

    /** Where the sheet's top stands now. */
    var sheetTop: () -> Float = { 0f }

    /** The chip's card and its names as it opened the sheet. */
    var chipCard by mutableStateOf<Rect?>(null)
    var chipPair by mutableStateOf<Rect?>(null)

    /** The folded box and its names in the sheet, their tops down from the sheet's top. */
    var twinCard by mutableStateOf<Rect?>(null)
    var twinPair by mutableStateOf<Rect?>(null)

    /** The ghost stands in for the box now: up from the chip and below the peek. */
    fun morphing(): Boolean = active() && q() < CHIP_HANDOVER_Q
}
