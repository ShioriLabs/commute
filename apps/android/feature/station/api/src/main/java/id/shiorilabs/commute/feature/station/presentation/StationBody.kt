package id.shiorilabs.commute.feature.station.presentation

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.Composable
import id.shiorilabs.commute.core.ui.sheet.DetailSheetHost
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.ui.components.PageHeaderState

/**
 * A station's page under a header of the caller's own, the web's StationContent inside a hub's
 * page: its departures, facilities and transfers, with a hub's header standing where the station's
 * name and lines would. A seam, as [StationSheet] is: the hub feature may not depend on the station
 * feature's implementation.
 */
interface StationBody {

    /**
     * Station [stationId]'s content in the phone map's sheet under a hub's floating header (the web's
     * `HubSheet` docked): the station's dock and list in [host], [header]'s header and large title.
     */
    @Composable
    fun Sheet(
        stationId: String,
        host: DetailSheetHost,
        header: StationSheetHeader,
        onOpenStation: (stationId: String) -> Unit,
        onOtw: (end: OtwEnd) -> Unit,
        onIsolateLine: (lineKey: String) -> Boolean,
    )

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

/**
 * A hub's header over a station's content in the phone map's sheet: [tints] for the sheet, the
 * floating [header] given the sheet's close, and the large [titleBlock] given the sheet's header
 * state and the top padding that clears the status bar. Both are handed the station's crowd badge
 * for this hour, already marked as the header's "density" piece, or null without a forecast.
 */
class StationSheetHeader(
    val tints: List<String>,
    val header: @Composable (close: () -> Unit, crowd: (@Composable () -> Unit)?) -> Unit,
    val titleBlock: @Composable (state: PageHeaderState?, topPadding: Dp, crowd: (@Composable () -> Unit)?) -> Unit,
)
