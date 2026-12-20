package id.shiorilabs.commute.feature.map.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.ext.shadowLg
import id.shiorilabs.commute.feature.map.R

/**
 * "Debug Peta", Experimental "Panel Debug Peta": tools for checking Peta Bus on the streets layer,
 * one item under another: how the route lines are drawn ([StreetsLines]), which halte and station
 * marks show ([StreetsDots]), the lines zoomed out bundled or as at street zoom ([StreetsOverview]),
 * lines sharing a lane on their own streets side by side or not ([StreetsApart]), the bundles' lines
 * one path or edge by edge ([StreetsJoins]), how heavy the lines are ([StreetsWeight]), and whose
 * network is drawn ([StreetsCity]).
 */
@Composable
internal fun MapDebugPanel(
    lines: StreetsLines,
    onLines: (StreetsLines) -> Unit,
    dots: StreetsDots,
    onDots: (StreetsDots) -> Unit,
    overview: StreetsOverview,
    onOverview: (StreetsOverview) -> Unit,
    apart: StreetsApart,
    onApart: (StreetsApart) -> Unit,
    joins: StreetsJoins,
    onJoins: (StreetsJoins) -> Unit,
    weight: StreetsWeight,
    onWeight: (StreetsWeight) -> Unit,
    city: StreetsCity,
    onCity: (StreetsCity) -> Unit,
    modifier: Modifier = Modifier,
) {
    val title = stringResource(R.string.map_debug_title)
    Surface(
        modifier = modifier.width(DEBUG_CARD_WIDTH).semantics { paneTitle = title }.shadowLg(RoundedCornerShape(16.dp)),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(text = title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = stringResource(R.string.map_debug_lines), style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        stringResource(R.string.map_debug_lines_raw) to StreetsLines.RAW,
                        stringResource(R.string.map_debug_lines_processed) to StreetsLines.PROCESSED,
                        stringResource(R.string.map_debug_lines_adjusted) to StreetsLines.ADJUSTED,
                    ),
                    picked = lines,
                    onPick = onLines,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = stringResource(R.string.map_debug_dots), style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        stringResource(R.string.map_debug_dots_all) to StreetsDots.ALL,
                        stringResource(R.string.map_debug_dots_haltes) to StreetsDots.HALTES,
                        stringResource(R.string.map_debug_dots_stations) to StreetsDots.STATIONS,
                        stringResource(R.string.map_debug_dots_none) to StreetsDots.NONE,
                    ),
                    picked = dots,
                    onPick = onDots,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "Overview", style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        "Bundled" to StreetsOverview.BUNDLED,
                        "Zoomed in" to StreetsOverview.ROUTES,
                    ),
                    picked = overview,
                    onPick = onOverview,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "Shared lanes", style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        "Separated" to StreetsApart.SEPARATED,
                        "Overlapped" to StreetsApart.OVERLAPPED,
                    ),
                    picked = apart,
                    onPick = onApart,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "Joins", style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        "Continuous" to StreetsJoins.CONTINUOUS,
                        "Pieces" to StreetsJoins.PIECES,
                    ),
                    picked = joins,
                    onPick = onJoins,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "Line weight", style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        "1×" to StreetsWeight.NORMAL,
                        "1.5×" to StreetsWeight.HEAVIER,
                        "2×" to StreetsWeight.DOUBLE,
                    ),
                    picked = weight,
                    onPick = onWeight,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(text = "Data", style = MaterialTheme.typography.labelLarge)
                Choice(
                    options = listOf(
                        "Jakarta" to StreetsCity.JAKARTA,
                        "New York" to StreetsCity.NEW_YORK,
                    ),
                    picked = city,
                    onPick = onCity,
                )
            }
        }
    }
}

/** A few options side by side in one rounded track, the picked one filled: a segmented control. */
@Composable
private fun <T> Choice(options: List<Pair<String, T>>, picked: T, onPick: (T) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(percent = 50))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(3.dp)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        for ((label, value) in options) {
            val on = value == picked
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(percent = 50))
                    .background(if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh)
                    .clickable(role = Role.RadioButton) { onPick(value) }
                    .semantics { selected = on }
                    .padding(vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                    color = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                )
            }
        }
    }
}

private val DEBUG_CARD_WIDTH = 260.dp
