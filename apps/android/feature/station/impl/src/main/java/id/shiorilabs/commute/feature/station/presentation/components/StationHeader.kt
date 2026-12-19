package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.Station
import id.shiorilabs.commute.feature.station.domain.directionalBaseName
import id.shiorilabs.commute.feature.station.presentation.StationTitleText

/**
 * The map sheet's header until the sheet takes the web's floating header: the station's roundels
 * over its name, with the open-page and close buttons beside them. The pin is in the action row
 * under it ([StationActions]), as the web's non-docked sheet has it. While the station loads, the
 * name and lines its opener passed ([placeholderTitle], [placeholderLineKeys]) stand in, or a
 * skeleton without them; once it has failed, only the close button is left.
 *
 * [topInset] is the status bar's height, carried inside the header so its background reaches up
 * behind the clock.
 */
@Composable
fun StationHeader(
    stationId: String,
    station: UIState<Station>,
    lines: Map<String, LineInfo>,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    placeholderTitle: String? = null,
    placeholderLineKeys: List<String> = emptyList(),
    topInset: Dp = 0.dp,
    /** In the map's sheet: a button beside close that opens the full page. */
    onOpenPage: (() -> Unit)? = null,
) {
    val shown = when (station) {
        is UIState.Success -> directionalBaseName(station.data.name) to station.data.lineKeys
        is UIState.Idle, is UIState.Loading -> placeholderTitle?.let { it to placeholderLineKeys }
        is UIState.Error -> null
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = topInset)
            // The web's p-8 pb-4.
            .padding(start = 32.dp, top = 32.dp, end = 32.dp, bottom = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (shown != null) {
                val (name, lineKeys) = shown
                StationRoundelRow(stationId, stationLines(stationId, lineKeys, lines), RoundelSize.SM, popIn = true)
                // Flies to the full page's name, which is larger, so it scales.
                StationTitleText(
                    stationId = stationId,
                    name = name,
                    style = MaterialTheme.typography.titleLarge.copy(
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onBackground,
                    ),
                    scaleWithFlight = true,
                    modifier = Modifier.semantics { heading() },
                )
            } else if (station !is UIState.Error) {
                SkeletonBlock(
                    modifier = Modifier
                        .width(256.dp)
                        .height(24.dp),
                    shape = MaterialTheme.shapes.small,
                )
            }
        }

        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.Top,
        ) {
            if (onOpenPage != null) {
                HeaderButton(
                    icon = CommuteIcons.ExternalLink,
                    description = stringResource(R.string.station_open_page_description),
                    onClick = onOpenPage,
                )
            }
            HeaderButton(
                icon = CommuteIcons.Close,
                description = stringResource(R.string.station_close_description),
                onClick = onClose,
            )
        }
    }
}

@Composable
private fun HeaderButton(
    icon: ImageVector,
    description: String,
    onClick: () -> Unit,
) {
    CommuteIconButton(
        onClick = onClick,
        modifier = Modifier.size(32.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = description,
            modifier = Modifier.size(24.dp),
            tint = MaterialTheme.colorScheme.onBackground,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun StationHeaderPreview() {
    CommutePreviewScaffold {
        StationHeader(
            stationId = "KCI-MRI",
            station = UIState.Success(Station("KCI-MRI", "Manggarai", "KCI", "MRI", listOf("KCI:B", "KCI:C"))),
            lines = mapOf(
                "KCI:B" to LineInfo("Lin Bogor", "B", "#EE3D43", "KCI"),
                "KCI:C" to LineInfo("Lin Cikarang", "C", "#0084D8", "KCI"),
            ),
            onClose = {},
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun StationHeaderLoadingPreview() {
    CommutePreviewScaffold {
        StationHeader(
            stationId = "KCI-MRI",
            station = UIState.Loading,
            lines = emptyMap(),
            onClose = {},
        )
    }
}
