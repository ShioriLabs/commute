package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.OPERATOR_TJ
import id.shiorilabs.commute.core.time.ServiceDayName
import id.shiorilabs.commute.core.ui.R as CoreUiR
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.CommuteCard
import id.shiorilabs.commute.core.ui.components.CommuteEmptyState
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.ext.Foreground
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.foreground
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Fixed
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.station.api.R
import id.shiorilabs.commute.feature.station.domain.DayQualifier
import id.shiorilabs.commute.feature.station.domain.Frequency
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.ServiceHours
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.dayQualifier
import id.shiorilabs.commute.feature.station.domain.dottedTime
import id.shiorilabs.commute.feature.station.domain.groupByCorridor
import id.shiorilabs.commute.feature.station.domain.headwayMinutes

// Tailwind's greys, as the web's frequency card uses them.

/**
 * What stands in for a halte's timetable: how often each corridor passes, or, with nothing to show
 * ([frequencies] null or empty), the note that TransJakarta publishes no schedule. A failed request
 * lands on the note too, as on the web: it is the same answer the page gave before frequencies.
 */
@Composable
fun HalteFrequencies(
    frequencies: List<Frequency>?,
    lines: Map<String, LineInfo>,
    modifier: Modifier = Modifier,
) {
    if (frequencies.isNullOrEmpty()) {
        NoScheduleNote(modifier)
    } else {
        FrequencyList(frequencies, lines, modifier)
    }
}

/**
 * How often each corridor passes a halte: the web's `FrequencyList`. One panel rather than a card per
 * corridor, since a frequency is a short phrase and not a departure board, but each corridor's row is
 * tinted with its own colour, which is how a rider picks theirs out before reading a word.
 *
 * A frequency, never an arrival, and the footnote keeps saying so.
 */
@Composable
fun FrequencyList(
    frequencies: List<Frequency>,
    lines: Map<String, LineInfo>,
    modifier: Modifier = Modifier,
) {
    val corridors = remember(frequencies) { groupByCorridor(frequencies) }
    val description = stringResource(R.string.frequency_description)

    Column(modifier = modifier.semantics { contentDescription = description }) {
        CommuteCard(color = Paper) {
            corridors.forEachIndexed { index, rows ->
                if (index > 0) {
                    HorizontalDivider(thickness = 2.dp, color = Paper)
                }
                CorridorRows(rows, lines[rows.first().lineKey])
            }
        }
        Text(
            text = stringResource(R.string.frequency_disclaimer),
            modifier = Modifier.padding(start = 4.dp, top = 12.dp, end = 4.dp),
            style = MaterialTheme.typography.bodyMedium,
            color = Gray600,
        )
    }
}

/**
 * One corridor (the web's `CorridorRows`): roundel, name and hours on one row, then a row per
 * direction when the API labels them (also a single labelled row: a one-way stop must not read as
 * both ways). "Koridor N" for TJ, since the roundel already carries the code.
 */
@Composable
private fun CorridorRows(rows: List<Frequency>, lineInfo: LineInfo?) {
    val first = rows.first()
    val lineCode = lineInfo?.lineCode ?: codeOfLineKey(first.lineKey)
    val operator = first.lineKey.substringBefore(':', "")
    val lineName = if (operator == OPERATOR_TJ && lineCode.isNotEmpty()) {
        stringResource(R.string.frequency_corridor, lineCode)
    } else {
        lineInfo?.name ?: lineCode.ifEmpty { stringResource(R.string.line_card_fallback_name) }
    }
    val lineColor = lineColorOf(lineInfo?.colorCode)
    val hours = serviceHoursLabel(first.serviceHours)
    val directed = rows.size > 1 || first.boundFor != null

    // px-4 py-2 on the line's 0.1 tint.
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(lineColor.themedTint(0.1f))
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        // flex items-center gap-2 min-h-7
        Row(
            modifier = Modifier.heightIn(min = 28.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LineRoundel(
                lineKey = first.lineKey,
                info = lineInfo,
                operator = lineInfo?.operator ?: OPERATOR_TJ,
                size = RoundelSize.SM,
            )
            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = lineName,
                    modifier = Modifier.weight(1f, fill = false),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (hours != null) {
                    val spoken = stringResource(R.string.frequency_hours_spoken, hours)
                    Row(
                        modifier = Modifier.clearAndSetSemantics { contentDescription = spoken },
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(CommuteIcons.Clock, contentDescription = null, modifier = Modifier.size(14.dp), tint = Slate600)
                        Text(
                            text = hours,
                            style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = TABULAR),
                            color = Slate600,
                            softWrap = false,
                        )
                    }
                }
            }
            if (!directed) {
                FrequencyFigure(first, lineColor)
            }
        }
        if (directed) {
            rows.forEach { row ->
                // flex items-center gap-3 pl-8 pt-1
                Row(
                    modifier = Modifier.padding(start = 32.dp, top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val direction = row.boundFor ?: stringResource(R.string.frequency_all_directions)
                    val spoken = stringResource(R.string.frequency_bound_for, direction)
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clearAndSetSemantics { contentDescription = spoken },
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(CommuteIcons.ArrowCircleRight, contentDescription = null, modifier = Modifier.size(16.dp.textScaled()).arrowAura(), tint = lineColor.lineStroke())
                        Text(
                            text = direction,
                            style = MaterialTheme.typography.bodyMedium,
                            color = Slate700,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    FrequencyFigure(row, lineColor)
                }
            }
        }
    }
}

/**
 * The web's `Frequency`: "tiap ~5 mnt" as a pill in the line's colour, with the days it holds on
 * under it. A corridor that doesn't run on the day shown says when it does run instead.
 */
@Composable
private fun FrequencyFigure(row: Frequency, lineColor: Color) {
    val qualifier = dayQualifier(row.days)
    val headway = row.headwaySeconds
    if (headway == null) {
        Text(
            text = onlyLabel(qualifier),
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
            color = Slate600,
            softWrap = false,
        )
        return
    }
    Column(horizontalAlignment = Alignment.End) {
        Text(
            text = stringResource(R.string.frequency_every, headwayMinutes(headway)),
            modifier = Modifier
                .background(lineColor, RoundedCornerShape(6.dp))
                .padding(horizontal = 6.dp, vertical = 2.dp),
            style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR),
            fontWeight = FontWeight.Bold,
            color = if (lineColor.foreground() == Foreground.LIGHT) Color.White else Fixed.Slate900,
            softWrap = false,
        )
        if (qualifier != null) {
            Text(
                text = qualifierLabel(qualifier),
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp, lineHeight = 16.sp),
                color = Slate600,
                softWrap = false,
            )
        }
    }
}

/** The corridor's window, never "bus terakhir": a halte halfway along sees its last bus later. */
@Composable
private fun serviceHoursLabel(hours: ServiceHours?): String? = when (hours) {
    null -> null
    ServiceHours.AllDay -> stringResource(R.string.frequency_all_day)
    is ServiceHours.Window -> stringResource(R.string.frequency_hours, dottedTime(hours.start), dottedTime(hours.end))
}

@Composable
private fun qualifierLabel(qualifier: DayQualifier): String = stringResource(
    when (qualifier) {
        DayQualifier.WEEKDAYS -> R.string.frequency_weekdays
        DayQualifier.WEEKEND -> R.string.frequency_weekend
        DayQualifier.SATURDAY -> R.string.frequency_saturday
        DayQualifier.SUNDAY -> R.string.frequency_sunday
    },
)

@Composable
private fun onlyLabel(qualifier: DayQualifier?): String = stringResource(
    when (qualifier) {
        null -> R.string.frequency_not_running
        DayQualifier.WEEKDAYS -> R.string.frequency_weekdays_only
        DayQualifier.WEEKEND -> R.string.frequency_weekend_only
        DayQualifier.SATURDAY -> R.string.frequency_saturday_only
        DayQualifier.SUNDAY -> R.string.frequency_sunday_only
    },
)

/**
 * An operator that publishes no timetable (TransJakarta): the web's no-schedule state, a
 * TransJakarta officer by an empty departure board over what to do instead. A fact about the
 * operator, not a failure, so it offers no retry.
 */
@Composable
fun NoScheduleNote(modifier: Modifier = Modifier) {
    CommuteEmptyState(
        illustration = painterResource(CoreUiR.drawable.img_no_schedule),
        illustrationDescription = stringResource(R.string.station_no_schedule_illustration_description),
        title = stringResource(R.string.station_no_schedule_title),
        body = AnnotatedString(stringResource(R.string.station_no_schedule_message)),
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 32.dp),
    )
}

private val previewLines = mapOf(
    "TJ:13" to LineInfo("Ciledug - Tegal Mampang", "13", "#5C2D91", "TJ"),
    "TJ:13B" to LineInfo("Puri Beta - Pancoran", "13B", "#5C2D91", "TJ"),
    "TJ:13E" to LineInfo("Puri Beta - Kuningan", "13E", "#5C2D91", "TJ"),
    "TJ:L13E" to LineInfo("Puri Beta - Latuharhary", "L13E", "#5C2D91", "TJ"),
)

/** Petukangan D'MASIV on a weekday, as the API answers. */
@Preview(showBackground = true)
@Composable
private fun FrequencyListPreview() {
    CommutePreviewScaffold {
        FrequencyList(
            frequencies = listOf(
                Frequency("TJ:13", 186.0, boundFor = "Tegal Mampang", serviceHours = ServiceHours.AllDay),
                Frequency("TJ:13", 121.0, boundFor = "Puri Beta 1", serviceHours = ServiceHours.AllDay),
                Frequency("TJ:13B", 300.0, boundFor = "Pancoran Arah Timur", serviceHours = ServiceHours.Window("05:00", "22:00")),
                Frequency("TJ:13B", 240.0, boundFor = "Puri Beta 2", serviceHours = ServiceHours.Window("05:00", "22:00")),
                Frequency("TJ:13E", null, days = setOf(ServiceDayName.SAT, ServiceDayName.SUN)),
                Frequency("TJ:L13E", 120.0, days = setOf(ServiceDayName.WD), serviceHours = ServiceHours.Window("05:00", "22:00")),
            ),
            lines = previewLines,
            modifier = Modifier.padding(16.dp),
        )
    }
}

/** Before the line dictionary lands: bare codes on grey. */
@Preview(showBackground = true)
@Composable
private fun FrequencyListLoadingLinesPreview() {
    CommutePreviewScaffold {
        FrequencyList(
            frequencies = listOf(Frequency("TJ:1", 300.0), Frequency("TJ:9", 420.0, days = setOf(ServiceDayName.SUN))),
            lines = emptyMap(),
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun NoScheduleNotePreview() {
    CommutePreviewScaffold {
        HalteFrequencies(frequencies = emptyList(), lines = emptyMap())
    }
}
