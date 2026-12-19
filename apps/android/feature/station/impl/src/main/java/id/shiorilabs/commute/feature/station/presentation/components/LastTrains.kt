package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteCard
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.ext.Foreground
import id.shiorilabs.commute.core.ui.ext.foreground
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate800
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.LastTrainDestination
import id.shiorilabs.commute.feature.station.domain.LastTrainLine
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.formatClock
import id.shiorilabs.commute.feature.station.domain.shortStationName

// Tailwind's colours, as the web's last-departures card uses them.

/** The "Kereta terakhir" heading, over the cards [LastTrainCard] draws one per line. */
@Composable
fun LastTrainsHeading(modifier: Modifier = Modifier) {
    SectionHeading(stringResource(R.string.station_last_trains_title), modifier)
}

/**
 * One line's last departures, the web's `LastDepartures` card: the line's tint, its roundel and name
 * over a hairline, then a row per terminus: its earlier times small, the very last in a chip of the
 * line's colour.
 */
@Composable
fun LastTrainCard(
    line: LastTrainLine,
    lineInfo: LineInfo?,
    modifier: Modifier = Modifier,
) {
    val lineColor = lineColorOf(lineInfo?.colorCode)
    val name = lineInfo?.name ?: line.lineKey
    val description = stringResource(R.string.station_last_trains_description, name)

    CommuteCard(
        color = lineColor.themedTint(0.065f),
        modifier = modifier.semantics { contentDescription = description },
    ) {
        // px-4 py-1.5 flex items-center gap-2 border-b
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LineRoundel(lineKey = line.lineKey, info = lineInfo, size = RoundelSize.SM)
            Text(
                text = name,
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
        }
        HorizontalDivider(thickness = 1.dp, color = lineColor.themedTint(0.3f))
        Column(modifier = Modifier.padding(vertical = 4.dp)) {
            line.destinations.forEach { destination -> LastTrainRow(destination, lineColor) }
        }
    }
}

/** px-4 py-1.5 flex items-center gap-2: the terminus, its earlier times, the last one's chip. */
@Composable
private fun LastTrainRow(destination: LastTrainDestination, lineColor: Color) {
    val spoken = destination.via?.let { stringResource(R.string.station_last_train_via_description, destination.boundFor, it) }
        ?: destination.boundFor
    val shown = buildAnnotatedString {
        append(shortStationName(destination.boundFor))
        destination.via?.let { via ->
            withStyle(SpanStyle(fontSize = 12.sp, color = Slate600)) {
                append(" ")
                append(stringResource(R.string.station_via, shortStationName(via)))
            }
        }
    }
    val tabular = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = shown,
            modifier = Modifier
                .weight(1f)
                .clearAndSetSemantics { contentDescription = spoken },
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            color = Slate800,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        destination.minutes.dropLast(1).forEach { minute ->
            Text(
                text = formatClock(minute),
                style = tabular.copy(fontSize = 12.sp, lineHeight = 16.sp),
                color = Slate600,
            )
        }
        val last = formatClock(destination.minutes.last())
        val lastDescription = stringResource(R.string.station_last_train_time, last)
        // rounded-md px-1.5 py-0.5 text-sm font-bold, in the line's colour.
        Text(
            text = last,
            modifier = Modifier
                .clip(RoundedCornerShape(6.dp))
                .background(lineColor)
                .padding(horizontal = 6.dp, vertical = 2.dp)
                .clearAndSetSemantics { contentDescription = lastDescription },
            style = tabular.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = if (lineColor.foreground() == Foreground.LIGHT) Color.White else Color(0xFF0F172A),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LastTrainCardPreview() {
    CommutePreviewScaffold {
        LastTrainCard(
            line = LastTrainLine(
                lineKey = "KCI:B",
                destinations = listOf(
                    LastTrainDestination("g:Bogor:", "Bogor", null, listOf(1390, 1420, 15)),
                    LastTrainDestination("g:Depok:", "Depok", "Pasar Minggu", listOf(1350, 1380, 1410)),
                ),
            ),
            lineInfo = LineInfo("Lin Bogor", "B", "#EE3D43", "KCI"),
            modifier = Modifier.padding(16.dp),
        )
    }
}
