package id.shiorilabs.commute.feature.map.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/**
 * The map in home's map card, the web's `MapCardThumbnail`: the map's first frame, shrunk to cover
 * the card and centred on it, so the map's zoom out of the card starts from exactly this. The map
 * feature's seam, so home never depends on its internals.
 */
interface MapCardThumbnail {

    /** Fills [modifier]'s box; nothing while the frame isn't ready. */
    @Composable
    fun Content(modifier: Modifier)
}
