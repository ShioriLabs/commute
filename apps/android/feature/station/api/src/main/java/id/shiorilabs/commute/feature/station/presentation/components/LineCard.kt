package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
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
import com.adamglin.PhosphorIcons
import com.adamglin.phosphoricons.Fill
import com.adamglin.phosphoricons.fill.NavigationArrow
import id.shiorilabs.commute.core.constants.lineDirectionsAt
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.CommuteCard
import id.shiorilabs.commute.core.ui.ext.Foreground
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.foreground
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Slate800
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.station.api.R
import id.shiorilabs.commute.feature.station.domain.CompactDeparture
import id.shiorilabs.commute.feature.station.domain.CompactDirection
import id.shiorilabs.commute.feature.station.domain.CompactEnded
import id.shiorilabs.commute.feature.station.domain.Departure
import id.shiorilabs.commute.feature.station.domain.DepartureLabel
import id.shiorilabs.commute.feature.station.domain.DestinationTimetable
import id.shiorilabs.commute.feature.station.domain.DirectionGroup
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.UpcomingDestination
import id.shiorilabs.commute.feature.station.domain.UpcomingGroup
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.compactDirections
import id.shiorilabs.commute.feature.station.domain.departureLabel
import id.shiorilabs.commute.feature.station.domain.departureSortKey
import id.shiorilabs.commute.feature.station.domain.formatClock
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.domain.isImminentDeparture
import id.shiorilabs.commute.feature.station.domain.joinLabels
import id.shiorilabs.commute.feature.station.domain.mergeDirections
import id.shiorilabs.commute.feature.station.domain.minutesUntilDeparture
import id.shiorilabs.commute.feature.station.domain.shortStationName
import id.shiorilabs.commute.feature.station.domain.upcomingGroups
import java.time.LocalDateTime

// Tailwind's greys, as the web card uses them.

/**
 * One line's departures from a station, the web's `LineCard`: the line's colour as a thick top edge
 * over a pale wash of it, the line's name, then its departures.
 *
 * In full (the station page), one section per direction under its curated name
 * ([mergeDirections]), a row per terminus with the next departure large and the two after it small.
 * [compact] (home's glance) is one row per direction instead, the soonest train only, or the next
 * few in time order when a direction has several termini running ([compactDirections]).
 *
 * Built afresh from [now], so the caller re-renders it as the clock moves. Renders nothing when the
 * line has nothing left to show.
 *
 * @param lineInfo the line's name and colour; null while the dictionary loads.
 * @param nextDayLine the same line on the next service day's board, for "mulai lagi" once a
 *   terminus has finished for the night.
 * @param stationCode picks station-dependent direction names (LINE_DIRECTION_SECTIONS).
 * @param onHeaderClick opens the line's page from the card's name, which then trails a chevron, as
 *   on the web's station page; null leaves the name plain, as on the home feed.
 */
@Composable
fun LineCard(
    line: LineTimetable,
    lineInfo: LineInfo?,
    now: LocalDateTime,
    modifier: Modifier = Modifier,
    nextDayLine: LineTimetable? = null,
    compact: Boolean = false,
    stationCode: String? = null,
    onHeaderClick: (() -> Unit)? = null,
) {
    val groups = remember(line, nextDayLine, now) { upcomingGroups(line, nextDayLine, now) }
    if (groups.isEmpty()) {
        return
    }
    val directions = remember(line.lineKey, stationCode) { lineDirectionsAt(line.lineKey, stationCode) }
    val compactList = remember(compact, groups, now, directions) {
        if (compact) {
            compactDirections(
                groups = groups,
                sortKey = { departureSortKey(it, now) },
                lineDirections = directions,
                minutesUntil = { minutesUntilDeparture(it, now) },
            )
        } else {
            null
        }
    }
    // The full board under the same curated names; destinations no name covers keep their group.
    val boardGroups = remember(compact, groups, directions) {
        if (compact) {
            emptyList()
        } else {
            mergeDirections(groups, directions, byPlatform = false).map { direction ->
                UpcomingGroup(
                    key = direction.key,
                    label = direction.name?.let { listOf(it) } ?: direction.members.first().label,
                    platformCode = direction.platformCode,
                    destinations = direction.destinations,
                )
            }
        }
    }

    val lineName = lineInfo?.name
        ?: codeOfLineKey(line.lineKey).ifEmpty { stringResource(R.string.line_card_fallback_name) }
    val lineColor = lineColorOf(lineInfo?.colorCode)
    val divider = lineColor.themedTint(0.3f)
    val cardDescription = stringResource(R.string.line_card_description, lineName)

    CommuteCard(
        color = lineColor.themedTint(0.065f),
        modifier = modifier.semantics { contentDescription = cardDescription },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(16.dp)
                .background(lineColor.lineStroke()),
        )
        LineCardHeader(lineName, onHeaderClick)
        HorizontalDivider(thickness = 2.dp, color = divider)
        compactList?.forEachIndexed { index, direction ->
            if (index > 0) {
                HorizontalDivider(thickness = 1.dp, color = divider)
            }
            CompactDirectionRows(direction, lineColor, now)
        }
        boardGroups.forEachIndexed { index, group ->
            if (index > 0) {
                HorizontalDivider(thickness = 1.dp, color = divider)
            }
            val groupDescription = stringResource(R.string.line_card_group_description, group.label.joinToString(", "))
            Column(Modifier.semantics { contentDescription = groupDescription }) {
                if (group.showHeader) {
                    GroupHeader(group, lineColor)
                }
                group.destinations.forEach { destination ->
                    DestinationRow(destination, lineColor, now)
                }
            }
        }
    }
}

/**
 * One home-card direction (the web's compact `<li>`): px-4 py-3, a header over the rows when the
 * direction lists several termini, then the rows, its "Udahan" row, and the platform pill.
 */
@Composable
private fun CompactDirectionRows(direction: CompactDirection, lineColor: Color, now: LocalDateTime) {
    val description = stringResource(R.string.line_card_group_description, direction.label)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .semantics { contentDescription = description }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (direction.multi) {
            Text(
                text = direction.label.uppercase(),
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.3.sp,
                color = Slate700,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            direction.departures.forEach { departure ->
                CompactDepartureRow(departure, direction.label, large = !direction.multi, lineColor, now)
            }
            direction.ended?.let { ended -> CompactEndedRow(ended, direction) }
        }
        direction.platformCode?.let { PlatformPill(it, lineColor) }
    }
}

/** "Udahan, mulai lagi 04.05" on one line beside the direction or terminus. */
@Composable
private fun CompactEndedRow(ended: CompactEnded, direction: CompactDirection) {
    val note = endedNote(ended.restart, ended.last)
    val description = stringResource(R.string.line_card_ended_description, note)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clearAndSetSemantics { contentDescription = description },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = shortStationName(if (direction.multi) ended.boundFor.orEmpty() else direction.label),
            modifier = Modifier
                .weight(1f)
                .alignByBaseline(),
            style = MaterialTheme.typography.bodyMedium,
            color = Slate800,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = Slate600)) {
                    append(stringResource(R.string.line_card_over))
                }
                append(", ")
                append(note)
            },
            modifier = Modifier.alignByBaseline(),
            style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR),
            color = Gray600,
            maxLines = 1,
        )
    }
}

/**
 * One train on the home card. Large rows read "Direction (Terminus)" like Transit's single-terminus
 * rows; whatever the direction name already says is skipped. Readers get one sentence per row.
 */
@Composable
private fun CompactDepartureRow(
    departure: CompactDeparture,
    direction: String,
    large: Boolean,
    lineColor: Color,
    now: LocalDateTime,
) {
    val minute = departure.departure.minute
    val label = when (val relative = departureLabel(now, minute)) {
        is DepartureLabel.Now -> stringResource(R.string.line_card_now)
        is DepartureLabel.InMinutes -> stringResource(R.string.line_card_in_minutes, relative.minutes)
        is DepartureLabel.At -> formatClock(relative.minute)
    }
    fun said(stop: String) = direction.contains(stop)
    val name = if (large) direction else departure.boundFor
    val via = departure.via?.takeIf { !said(it) }?.let { stringResource(R.string.line_card_via, shortStationName(it)) }.orEmpty()
    val terminus = if (!large || said(departure.boundFor)) {
        via
    } else {
        "(" + listOf(shortStationName(departure.boundFor), via).filter { it.isNotEmpty() }.joinToString(" ") + ")"
    }
    val spoken = stringResource(
        R.string.line_card_compact_row_description,
        departure.boundFor + (departure.via?.let { " via $it" } ?: ""),
        formatClock(minute),
    )
    // text-base / text-sm: the arrow sits in a box one line tall, so it stays on the first line.
    val nameSize = if (large) 16.sp else 14.sp
    val nameLine = if (large) 24.sp else 20.sp

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clearAndSetSemantics { contentDescription = spoken },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Box(Modifier.height(with(LocalDensity.current) { nameLine.toDp() }), contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = CommuteIcons.ArrowCircleRight,
                    contentDescription = null,
                    modifier = Modifier.size((if (large) 20.dp else 16.dp).textScaled()).arrowAura(),
                    tint = lineColor.lineStroke(),
                )
            }
            Text(
                text = buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = Slate800)) {
                        append(shortStationName(name))
                    }
                    if (terminus.isNotEmpty()) {
                        withStyle(SpanStyle(fontSize = 12.sp, color = Gray600)) {
                            append(" ")
                            append(terminus)
                        }
                    }
                },
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = nameSize, lineHeight = nameLine),
                maxLines = if (large) Int.MAX_VALUE else 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (isImminentDeparture(now, minute)) {
                PidsChevrons(color = lineColor)
            }
            Text(
                text = label,
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontSize = if (large) 24.sp else 18.sp,
                    lineHeight = if (large) 30.sp else 22.5.sp,
                    fontFeatureSettings = TABULAR,
                ),
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
                softWrap = false,
            )
        }
    }
}

/** "mulai lagi" is what a rider can act on; the last time is only the fallback. */
@Composable
private fun endedNote(restart: Departure?, last: Departure): String =
    restart?.let { stringResource(R.string.line_card_restarts, formatClock(it.minute)) }
        ?: stringResource(R.string.line_card_last, formatClock(last.minute))

/** "Peron 3·4" in the line's colour. */
@Composable
private fun PlatformPill(platform: String, lineColor: Color) {
    val formatted = formatPlatformCode(platform)
    val badgeDescription = stringResource(R.string.line_card_platform_description, formatted)
    Text(
        text = stringResource(R.string.line_card_platform, formatted),
        modifier = Modifier
            .clip(CircleShape)
            .background(lineColor)
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .clearAndSetSemantics { contentDescription = badgeDescription },
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.Bold,
        color = if (lineColor.foreground() == Foreground.LIGHT) Color.White else Color(0xFF0F172A),
        maxLines = 1,
    )
}

/** The line's name over the card, and with [onClick] a link to its page, chevron and all. */
@Composable
private fun LineCardHeader(lineName: String, onClick: (() -> Unit)?) {
    val description = stringResource(R.string.line_card_open_line_description, lineName)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .then(
                if (onClick != null) {
                    Modifier
                        .clickable(role = Role.Button, onClick = onClick)
                        .semantics(mergeDescendants = true) { contentDescription = description }
                } else {
                    Modifier
                },
            )
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = lineName,
            modifier = Modifier.weight(1f, fill = false),
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        )
        if (onClick != null) {
            Icon(
                imageVector = CommuteIcons.Chevron,
                contentDescription = null,
                modifier = Modifier.size(16.dp),
                tint = MaterialTheme.colorScheme.onBackground,
            )
        }
    }
}

@Composable
private fun GroupHeader(group: UpcomingGroup, lineColor: Color) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(lineColor.themedTint(0.16f))
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (!group.labelIsRedundant) {
            Icon(
                imageVector = PhosphorIcons.Fill.NavigationArrow,
                contentDescription = null,
                modifier = Modifier
                    .size(12.dp)
                    .rotate(90f),
                tint = lineColor.lineStroke(),
            )
        }
        Text(
            text = if (group.labelIsRedundant) "" else joinLabels(group.label).uppercase(),
            modifier = Modifier.weight(1f),
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 0.3.sp,
            color = Slate700,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        group.platformCode?.let { PlatformPill(it, lineColor) }
    }
}

@Composable
private fun DestinationRow(destination: UpcomingDestination, lineColor: Color, now: LocalDateTime) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            // Wraps rather than cuts: a terminus may carry a sponsor's name, which is shown whole.
            Text(
                text = destination.boundFor,
                style = MaterialTheme.typography.bodyMedium,
                color = Slate800,
            )
            destination.via?.let { via ->
                Text(
                    text = stringResource(R.string.line_card_via, via),
                    fontSize = 12.sp,
                    color = Gray600,
                )
            }
        }
        if (destination.over) {
            OverTimes(destination)
        } else {
            NextTimes(destination.departures, lineColor, now)
        }
    }
}

@Composable
private fun NextTimes(departures: List<Departure>, lineColor: Color, now: LocalDateTime) {
    val lead = departures.first()
    val label = departureLabel(now, lead.minute)
    val text = when (label) {
        is DepartureLabel.Now -> stringResource(R.string.line_card_now)
        is DepartureLabel.InMinutes -> stringResource(R.string.line_card_in_minutes, label.minutes)
        is DepartureLabel.At -> formatClock(label.minute)
    }
    val description = when (label) {
        is DepartureLabel.Now -> stringResource(R.string.line_card_now_description)
        is DepartureLabel.InMinutes -> stringResource(R.string.line_card_in_minutes_description, label.minutes)
        is DepartureLabel.At -> stringResource(R.string.line_card_at_description, formatClock(label.minute))
    }

    Column(horizontalAlignment = Alignment.End) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (isImminentDeparture(now, lead.minute)) {
                PidsChevrons(color = lineColor)
            }
            Text(
                text = text,
                modifier = Modifier.semantics { contentDescription = description },
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontSize = 24.sp,
                    lineHeight = 30.sp,
                    fontFeatureSettings = TABULAR,
                ),
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
        }
        if (departures.size > 1) {
            val later = departures.drop(1).take(2).joinToString(", ") { formatClock(it.minute) }
            val laterDescription = stringResource(R.string.line_card_then_description, later)
            Text(
                text = stringResource(R.string.line_card_then, later),
                // Read out as the web's label has it, rather than the terse "lalu …" on screen.
                modifier = Modifier.semantics { contentDescription = laterDescription },
                style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR),
                color = Gray600,
            )
        }
    }
}

/** Past the last departure: "mulai lagi" when the board knows the restart, else when it ended. */
@Composable
private fun OverTimes(destination: UpcomingDestination) {
    val note = endedNote(destination.restart, destination.departures.first())
    val description = stringResource(R.string.line_card_over_description, destination.boundFor, note)

    Column(
        modifier = Modifier.clearAndSetSemantics { contentDescription = description },
        horizontalAlignment = Alignment.End,
    ) {
        Text(
            text = stringResource(R.string.line_card_over),
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Bold,
            color = Slate600,
        )
        Text(
            text = note,
            style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR),
            color = Gray600,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LineCardPreview() {
    val now = LocalDateTime.of(2026, 10, 1, 8, 0)
    CommutePreviewScaffold {
        LineCard(
            line = LineTimetable(
                lineKey = "KCI:B",
                groups = listOf(
                    DirectionGroup(
                        key = "south",
                        label = listOf("Bogor", "Nambo"),
                        platformCode = "3/4",
                        destinations = listOf(
                            DestinationTimetable("Bogor", null, List(10) { Departure(null, 8 * 60 + 2 + it * 12) }),
                            DestinationTimetable("Nambo", null, List(4) { Departure(null, 8 * 60 + 25 + it * 60) }),
                        ),
                    ),
                ),
            ),
            lineInfo = LineInfo("Lin Bogor", "B", "#EE3D43", "KCI"),
            now = now,
            modifier = Modifier.padding(16.dp),
        )
    }
}
