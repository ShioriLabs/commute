package id.shiorilabs.commute.feature.station.presentation

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.ui.components.PageHeaderState

/**
 * A station's page under a header of the caller's own, the web's StationContent inside a hub's
 * page: its departures, facilities and transfers, with [header] standing where the station's name
 * and lines would. A seam, as [StationSheet] is: the hub feature may not depend on the station
 * feature's implementation.
 */
interface StationBody {

    /**
     * Station [stationId]'s content under [header]. [onOpenStation] is a transfer tapped; [onOtw] is
     * OTW's "Dari Sini" or "Ke Sini". [onIsolateLine] is a line card's name tapped, by its `OPERATOR:CODE`: false
     * when it can't be handled in place, for the line's page to open instead.
     */
    @Composable
    fun Content(
        stationId: String,
        header: @Composable () -> Unit,
        innerPadding: PaddingValues,
        onOpenStation: (stationId: String) -> Unit,
        onOtw: (end: OtwEnd) -> Unit,
        onIsolateLine: (lineKey: String) -> Boolean,
        modifier: Modifier,
    )

    /**
     * Station [stationId]'s content as the body of a hub's own page (the web's `routes/hub.tsx`):
     * [header]'s large title as the list's first row, and its compact bar fading in over the list.
     */
    @Composable
    fun Page(
        stationId: String,
        header: StationPageHeader,
        innerPadding: PaddingValues,
        onOpenStation: (stationId: String) -> Unit,
        onOtw: (end: OtwEnd) -> Unit,
        onIsolateLine: (lineKey: String) -> Boolean,
        modifier: Modifier,
    )
}

/**
 * A page header of the caller's own over a station's content: what `PageHeaderScaffold` needs, and
 * [titleBlock], a `PageTitleBlock` given the scaffold's state and the top padding that clears the
 * status bar.
 */
class StationPageHeader(
    val tints: List<String>,
    val title: String?,
    val closeLabel: String,
    val onClose: () -> Unit,
    val compactExtra: (@Composable RowScope.() -> Unit)?,
    val titleBlock: @Composable (state: PageHeaderState, topPadding: Dp) -> Unit,
)
