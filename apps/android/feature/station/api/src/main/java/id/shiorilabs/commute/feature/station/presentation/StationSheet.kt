package id.shiorilabs.commute.feature.station.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.type.OtwEnd

/**
 * A station's page as the map's sheet shows it, the web's StationSheet: its departures, facilities
 * and transfers. A seam, as the journey feature's RouteFinder is: the map may not depend on the
 * station feature's implementation.
 */
interface StationSheet {

    /**
     * Station [stationId]'s content. [onClose] closes the sheet; [onOpenPage] opens the full page;
     * [onOpenStation] is a transfer tapped; [onOtw] is OTW's "Dari Sini" or
     * "Ke Sini". [onIsolateLine] is a line
     * card's name tapped, by its `OPERATOR:CODE`: false when the map can't draw that line apart,
     * for the line's page to open instead.
     */
    @Composable
    fun Content(
        stationId: String,
        onClose: () -> Unit,
        onOpenPage: () -> Unit,
        onOpenStation: (stationId: String) -> Unit,
        onOtw: (end: OtwEnd) -> Unit,
        onIsolateLine: (lineKey: String) -> Boolean,
        modifier: Modifier,
    )
}
