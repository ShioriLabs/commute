package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.ExitBadge
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.TransferIcon
import id.shiorilabs.commute.core.ui.ext.Foreground
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.ringedCircle
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.foreground
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.ext.shadowMd
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Amber100
import id.shiorilabs.commute.core.ui.theme.Amber700
import id.shiorilabs.commute.core.ui.theme.Amber800
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Fixed
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Rose700
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Slate800
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Blocked
import id.shiorilabs.commute.feature.journey.domain.Change
import id.shiorilabs.commute.feature.journey.domain.ChangeHint
import id.shiorilabs.commute.feature.journey.domain.ChangeStep
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.Fee
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.LeaveIn
import id.shiorilabs.commute.feature.journey.domain.LegLine
import id.shiorilabs.commute.feature.journey.domain.LegOption
import id.shiorilabs.commute.feature.journey.domain.TileLead
import id.shiorilabs.commute.feature.journey.domain.TimedLeg
import id.shiorilabs.commute.feature.journey.domain.changeAt
import id.shiorilabs.commute.feature.journey.domain.changeStepsOf
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.exitAfterRide
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatEstimate
import id.shiorilabs.commute.feature.journey.domain.formatKm
import id.shiorilabs.commute.feature.journey.domain.formatFare
import id.shiorilabs.commute.feature.journey.domain.formatRupiah
import id.shiorilabs.commute.feature.journey.domain.hasLeft
import id.shiorilabs.commute.feature.journey.domain.isOnFoot
import id.shiorilabs.commute.feature.journey.domain.leaveInOf
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.tileLeadOf
import id.shiorilabs.commute.feature.journey.domain.walkOnlyLength
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.domain.joinLabels
import id.shiorilabs.commute.feature.station.domain.shortStationName
import id.shiorilabs.commute.feature.station.presentation.components.CarPositionHint
import id.shiorilabs.commute.feature.station.presentation.components.GateMark
import id.shiorilabs.commute.feature.station.presentation.components.NextLine
import id.shiorilabs.commute.feature.station.presentation.components.NextTrain
import java.time.Duration
import java.time.Instant
import kotlin.math.roundToInt

/*
 * The trip as steps on one rail: the web's `fare-sheet/journey-cards.tsx`, with `ConnectionNote` and
 * `optionNote` from `departure-picker.tsx`. Keep them in step.
 */

private const val OPERATOR_TJ = "TJ"

/** `rounded-xl`, the step cards' corners. */
private val CardShape = RoundedCornerShape(12.dp)

/** The trip's rail, centred on the cards' 16 dp padding line. */
private val RailWidth = 8.dp
private val RailInset = 16.dp - RailWidth / 2
private val RailCentre = RailInset + RailWidth / 2

/** The space under every step, inside it so the rail's stretches touch. */
private val StepGap = 12.dp

/** Above a ride's stops: the 2 dp rule and py-3. */
private val ListTop = 14.dp

/** Above a change's steps (py-2), and the middle of its first mark. */
private val ChangeTop = 8.dp
private val FirstMark = ChangeTop + 12.dp

/** The board and alight nodes' size, a stop passed through's, and a step's mark. */
private val StopNode = 16.dp
private val PassNode = 6.dp
private val StepNode = 24.dp

/** `pl-11`: a step's text, clear of the rail. */
private val StepTextStart = 44.dp

/** The line heights of [Body] and [Small]: a row's node sits half of one down. */
private val BodyLine = 24.sp
private val SmallLine = 20.sp

private val Body: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = BodyLine)
private val Small: TextStyle
    @Composable get() = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = SmallLine)
private val Tiny: TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp)

/** A leg's lines with the one being ridden first: on a shared trunk the picked train sets `leg.line`. */
private fun riddenLines(ride: JourneyLeg.Ride, lines: Map<String, LineInfo>): List<LegLine> {
    val all = legLines(ride, lines)
    return all.filter { it.key == ride.line } + all.filter { it.key != ride.line }
}

private fun JourneyLeg.Ride.isTj() = operator == OPERATOR_TJ

private fun minutesOf(gapS: Long) = (gapS / 60f).roundToInt()

/** The lines that run a ride, resolved against the dictionary; a key it lacks still shows its code. */
internal fun legLines(ride: JourneyLeg.Ride, lines: Map<String, LineInfo>): List<LegLine> =
    ride.serviceLines.map { service ->
        val info = lines[service.line]
        LegLine(
            key = service.line,
            code = codeOfLineKey(service.line),
            name = info?.name ?: codeOfLineKey(service.line),
            color = info?.colorCode ?: LINE_COLOR_FALLBACK,
            headsign = service.headsign,
        )
    }

/** The change between two trains, in the times' column and type; only a tight one is named. */
@Composable
internal fun ConnectionNote(change: Change, modifier: Modifier = Modifier) {
    val minutes = minutesOf(change.gapS)
    Text(
        text = stringResource(if (change.tight) R.string.journey_change_gap_tight else R.string.journey_change_gap, minutes),
        modifier = modifier,
        style = Tiny.merge(fontFeatureSettings = TABULAR),
        fontWeight = if (change.tight) FontWeight.Bold else FontWeight.Normal,
        color = if (change.tight) Amber700 else Slate600,
    )
}

/** What a departure leads to, in as few words as it takes: the verdict only when something is wrong. */
internal class OptionNote(val text: String, val tight: Boolean)

@Composable
internal fun optionNote(option: LegOption): OptionNote {
    val gap = option.gapToNextS
    return when {
        option.blocked == Blocked.MISSED -> OptionNote(stringResource(R.string.journey_pick_missed), tight = false)
        option.blocked == Blocked.NO_ONWARD -> OptionNote(stringResource(R.string.journey_pick_no_onward), tight = false)
        gap == null -> OptionNote(stringResource(R.string.journey_pick_arrives, formatClock(option.departure.arrivalAt)), tight = false)
        option.tight -> OptionNote(stringResource(R.string.journey_pick_change_tight, minutesOf(gap)), tight = true)
        else -> OptionNote(stringResource(R.string.journey_pick_change, minutesOf(gap)), tight = false)
    }
}

/** `CARD`: `rounded-xl border-2 border-stone-200/40 bg-stone-100/80`. */
@Composable
internal fun Modifier.stepCard(): Modifier = this
    .clip(CardShape)
    .background(Stone100)
    .border(2.dp, CardOutline, CardShape)

/**
 * Rides grow by their time (published, else the TJ estimate); walks are a fixed three dots, so the
 * bar never implies how long a walk takes.
 */
@Composable
private fun ProportionBar(journey: Journey, lines: Map<String, LineInfo>) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(12.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        journey.legs.forEachIndexed { index, leg ->
            if (leg !is JourneyLeg.Ride) {
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    repeat(3) { Box(Modifier.size(6.dp).clip(CircleShape).background(Slate400)) }
                }
            } else {
                val departs = leg.departureAt
                val arrives = leg.arrivalAt
                val seconds = if (departs != null && arrives != null) {
                    Duration.between(departs, arrives).toMillis() / 1000f
                } else {
                    (journey.estimate?.rideS?.getOrNull(index) ?: 600).toFloat()
                }
                Box(
                    modifier = Modifier
                        .weight(maxOf(60f, seconds))
                        .height(12.dp)
                        .clip(CircleShape)
                        .background(parseHexColor(riddenLines(leg, lines).firstOrNull()?.color ?: LINE_COLOR_FALLBACK).lineStroke()),
                )
            }
        }
    }
}

/** The detail page's head: the row it was opened from, continued. */
@Composable
internal fun JourneySummary(journey: Journey, lines: Map<String, LineInfo>, now: Instant, modifier: Modifier = Modifier) {
    val boardsAt = journey.rides.firstNotNullOfOrNull { it.departureAt }
    val arrivalAt = journey.arrivalAt
    val duration = if (boardsAt != null && arrivalAt != null) formatDuration(boardsAt, arrivalAt) else estimatedDurationOf(journey)
    val leaveIn = boardsAt?.let { leaveInOf(it, now) }
    val leaveBy = journey.leaveBy.takeIf { boardsAt == null }
    // mt-2 px-4 py-3, the border inside on Android
    Column(
        modifier = modifier
            .padding(top = 8.dp)
            .fillMaxWidth()
            .stepCard()
            .padding(horizontal = 18.dp, vertical = 14.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            // The chain wraps in what the fare and the duration leave it.
            Box(Modifier.weight(1f)) { RideChain(journey, lines) }
            journey.totalFare?.let {
                Text(formatFare(it), style = Small, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            }
            Text(
                text = duration ?: walkOnlyLength(journey) ?: "—",
                maxLines = 1,
                softWrap = false,
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontSize = 24.sp,
                    lineHeight = 32.sp,
                    letterSpacing = (-0.025).em,
                    fontFeatureSettings = TABULAR,
                ),
                fontWeight = FontWeight.Bold,
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = when (leaveIn) {
                    LeaveIn.Gone -> stringResource(R.string.journey_left_already)
                    LeaveIn.Now -> stringResource(R.string.journey_leave_now)
                    is LeaveIn.InMinutes -> stringResource(R.string.journey_leave_in, leaveIn.minutes)
                    null -> if (boardsAt != null) {
                        stringResource(R.string.journey_summary_departs, formatClock(boardsAt))
                    } else if (leaveBy != null) {
                        stringResource(if (hasLeft(leaveBy, now)) R.string.journey_summary_leave_by_gone else R.string.journey_summary_leave_by, formatClock(leaveBy))
                    } else if (journey.isOnFoot) {
                        stringResource(R.string.journey_option_on_foot)
                    } else {
                        stringResource(R.string.journey_option_untimed_bus)
                    }
                },
                modifier = Modifier
                    .weight(1f)
                    .alignByBaseline(),
                style = Small,
                fontWeight = FontWeight.SemiBold,
                color = if (leaveIn != null) Emerald700 else MaterialTheme.colorScheme.onBackground,
            )
            if (arrivalAt != null) {
                Text(
                    text = stringResource(R.string.journey_clock_arrives, formatClock(arrivalAt)),
                    modifier = Modifier.alignByBaseline(),
                    style = Small.merge(fontFeatureSettings = TABULAR),
                    fontWeight = FontWeight.SemiBold,
                    color = Slate900,
                )
            }
        }
        // The duration alone would not reach the deadline.
        if (leaveBy != null && duration != null) {
            Text(
                text = stringResource(R.string.journey_summary_spare),
                modifier = Modifier.padding(top = 2.dp),
                style = Small,
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
        }
        Box(Modifier.padding(top = 12.dp)) { ProportionBar(journey, lines) }
    }
}

/** Reports [by] less height than it takes, so what follows overlaps it: the web's `-mb-*`. */
private fun Modifier.overlapBelow(by: Dp): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, (placeable.height - by.roundToPx()).coerceAtLeast(0)) { placeable.place(0, 0) }
}

/** Runs [by] past both sides of the parent, which keeps its own width: the web's `-mx-*`. */
private fun Modifier.bleedSides(by: Dp): Modifier = layout { measurable, constraints ->
    if (!constraints.hasBoundedWidth) {
        val placeable = measurable.measure(constraints)
        return@layout layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
    val extra = by.roundToPx() * 2
    val width = constraints.maxWidth + extra
    val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
    layout(constraints.maxWidth, placeable.height) { placeable.place(-by.roundToPx(), 0) }
}

/**
 * The trains this leg can be ridden on, as tiles on the card's top edge. They are the picker:
 * tapping one re-times the legs after it. The chosen train is its line's colour; the rest its pale tint.
 */
@Composable
private fun DepartureTiles(
    leg: JourneyLeg.Ride,
    timed: TimedLeg?,
    color: Color,
    lines: Map<String, LineInfo>,
    now: Instant,
    onPick: (tripId: String) -> Unit,
) {
    if (timed == null) {
        // relative z-10 -mb-5 flex
        Row(Modifier.overlapBelow(20.dp)) {
            Text(
                text = stringResource(R.string.journey_option_untimed),
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .background(color.themedTint(0.3f))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                style = Small,
                fontWeight = FontWeight.Bold,
                color = Slate900,
            )
        }
        return
    }
    // Each train in its own line's colour: on a shared trunk the tiles mix Bekasi and Cibubur.
    val colorOf = { key: String -> lines[key]?.colorCode?.let { parseHexColor(it) } ?: color }
    val elsewhereOf = { headsign: String? -> headsign?.takeIf { it != leg.headsign } }
    // One tile naming another destination reserves that line on all, so the row keeps one height.
    val anyElsewhere = timed.options.any { elsewhereOf(it.departure.headsign) != null }
    val listDescription = stringResource(R.string.journey_tiles_description)
    Row(
        modifier = Modifier
            .overlapBelow(20.dp)
            .bleedSides(16.dp)
            .semantics { contentDescription = listDescription }
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        timed.options.forEach { option -> DepartureTile(option, leg, colorOf(option.departure.line), elsewhereOf(option.departure.headsign), anyElsewhere, now, onPick) }
    }
}

@Composable
private fun DepartureTile(
    option: LegOption,
    leg: JourneyLeg.Ride,
    tileColor: Color,
    elsewhere: String?,
    anyElsewhere: Boolean,
    now: Instant,
    onPick: (tripId: String) -> Unit,
) {
    val lead = tileLeadOf(option.departure.departureAt, now)
    val note = optionNote(option)
    val blocked = option.blocked != null
    val ink = when {
        !option.selected -> Slate800
        tileColor.foreground() == Foreground.LIGHT -> Color.White
        else -> Fixed.Slate900
    }
    val clock = formatClock(option.departure.departureAt)
    val description = if (elsewhere != null) {
        stringResource(R.string.journey_tile_description_elsewhere, clock, elsewhere, note.text)
    } else {
        stringResource(R.string.journey_tile_description, clock, note.text)
    }
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = Modifier
            .fillMaxHeight()
            // By the lead's own growth: large font scales leave a size like 112 as it is.
            .widthIn(min = 72.dp, max = 112.dp * (18.dp.textScaled() / 18.dp))
            .then(if (option.selected) Modifier.shadowMd(shape) else Modifier)
            .clip(shape)
            .background(if (option.selected) tileColor else tileColor.themedTint(0.25f))
            .clickable(enabled = !blocked, role = Role.Button) { onPick(option.departure.tripId) }
            .semantics {
                contentDescription = description
                selected = option.selected
            }
            .alpha(if (blocked) 0.5f else 1f)
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        val leadText = when (lead) {
            TileLead.Now -> stringResource(R.string.journey_option_now)
            is TileLead.Minutes -> lead.minutes.toString()
            is TileLead.Clock -> formatClock(lead.at)
        }
        val big = lead is TileLead.Minutes
        Text(
            text = leadText,
            style = MaterialTheme.typography.headlineSmall.copy(
                fontSize = if (big) 24.sp else 18.sp,
                lineHeight = if (big) 24.sp else 18.sp,
                fontFeatureSettings = TABULAR,
            ),
            fontWeight = FontWeight.Black,
            color = ink,
            textDecoration = if (blocked) TextDecoration.LineThrough else null,
            maxLines = 1,
        )
        if (big) {
            Text(stringResource(R.string.journey_tile_minutes), fontSize = 10.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold, color = ink)
        }
        if (anyElsewhere) {
            Row(
                // Not fillMaxWidth: the web's w-full is the tile's own content width, while here it
                // would stretch every tile to its 7rem cap.
                modifier = Modifier
                    .padding(top = 2.dp)
                    .alpha(if (elsewhere != null) 1f else 0f),
                horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(CommuteIcons.ArrowCircleRight, contentDescription = null, modifier = Modifier.size(12.dp.textScaled()), tint = ink)
                Text(
                    text = elsewhere?.let(::shortStationName) ?: "—",
                    fontSize = 10.sp,
                    lineHeight = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Text(
            text = note.text,
            modifier = Modifier
                .padding(top = 2.dp)
                .alpha(
                    when {
                        option.selected -> 0.85f
                        note.tight -> 1f
                        else -> 0.7f
                    },
                ),
            style = Tiny.copy(fontSize = 10.sp, lineHeight = 12.5.sp, fontFeatureSettings = TABULAR),
            fontWeight = if (!option.selected && note.tight) FontWeight.Bold else FontWeight.Normal,
            color = if (!option.selected && note.tight) Amber700 else ink,
            maxLines = 1,
            softWrap = false,
        )
        leg.platformCode?.let { code ->
            Text(
                text = stringResource(R.string.journey_tile_platform, formatPlatformCode(code)),
                modifier = Modifier
                    .padding(top = 4.dp)
                    .clip(CircleShape)
                    .background(if (option.selected) Color.White else Color.White.copy(alpha = 0.7f))
                    .padding(horizontal = 6.dp),
                fontSize = 10.sp,
                lineHeight = 15.sp,
                fontWeight = FontWeight.Black,
                color = if (option.selected) Fixed.Slate900 else Fixed.Slate800,
                maxLines = 1,
            )
        }
    }
}

/** A solid stretch of the rail from [top] to [bottom] in px: a line's colour on a ride, grey inside a station. */
private fun DrawScope.rail(color: Color, top: Float, bottom: Float, roundTop: Boolean = false) {
    val x = RailInset.toPx()
    val w = RailWidth.toPx()
    if (bottom <= top) return
    if (roundTop) {
        drawRoundRect(color, Offset(x, top), Size(w, minOf(w, bottom - top)), CornerRadius(w / 2))
        if (bottom - top > w / 2) drawRect(color, Offset(x, top + w / 2), Size(w, bottom - top - w / 2))
    } else {
        drawRect(color, Offset(x, top), Size(w, bottom - top))
    }
}

/**
 * The rail outside a station, dotted, from [top] to [bottom] in px: whole dots, evenly apart, so
 * none shows half from under a mark. Stretches that meet carry on in step, half a space each side.
 */
private fun DrawScope.dots(color: Color, top: Float, bottom: Float) {
    // The web's 5 px dots, 10 px apart.
    val count = ((bottom - top) / 10.dp.toPx()).roundToInt()
    if (count <= 0) return
    val step = (bottom - top) / count
    val x = RailInset.toPx() + RailWidth.toPx() / 2
    repeat(count) { drawCircle(color, 2.75.dp.toPx(), Offset(x, top + step * (it + 0.5f))) }
}

/** A step's mark on the rail: the walker, the ticket, the pin. */
@Composable
private fun RailNode(fill: Color, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(
        modifier = modifier
            .size(StepNode)
            .clip(CircleShape)
            .background(fill),
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** The step's destination, as a ride names its direction: the filled arrow stands in for "ke". */
@Composable
private fun Toward(name: String) {
    val spoken = stringResource(R.string.journey_toward_spoken)
    Row(
        modifier = Modifier
            .padding(top = 2.dp)
            .semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
            Icon(CommuteIcons.ArrowCircleRight, contentDescription = spoken, modifier = Modifier.size(16.dp.textScaled()), tint = Slate900)
        }
        Text(name, style = Small, fontWeight = FontWeight.SemiBold, color = Slate900)
    }
}

/** What the rail does under a ride's last node. */
private enum class AfterRide {
    /** The trip is over: the line's colour runs into the pin. */
    ENDS,

    /** The next train leaves from this same station. */
    STAYS,

    /** Out of the station, on foot. */
    LEAVES,
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RideCard(
    leg: JourneyLeg.Ride,
    timed: TimedLeg?,
    rideS: Int?,
    lines: Map<String, LineInfo>,
    now: Instant,
    next: JourneyLeg.Ride?,
    /** Out of the station it ends at: still inside it, so still on this card. */
    exit: ChangeStep.Gate?,
    after: AfterRide,
    onPick: (tripId: String) -> Unit,
) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val legLines = riddenLines(leg, lines)
    // A picked train settles which line of a shared trunk this is; untimed legs still list them all.
    val picked = legLines.filter { it.key == timed?.chosen?.line }
    val shown = picked.ifEmpty { legLines }
    val color = parseHexColor(shown.firstOrNull()?.color ?: LINE_COLOR_FALLBACK)
    val stroke = color.lineStroke()
    val directions = shown.mapNotNull { it.headsign }.distinct()
    val intermediate = if (leg.stops.size > 2) leg.stops.subList(1, leg.stops.size - 1) else emptyList()
    val summary = listOfNotNull(
        stringResource(if (leg.isTj()) R.string.journey_ride_stops_halte else R.string.journey_ride_stops, leg.stationCount - 1),
        formatKm(leg.distanceM),
        rideS?.let(::formatEstimate),
    ).joinToString(" · ")
    val band = color.themedTint(0.16f)

    Column {
        Box(Modifier.zIndex(1f)) {
            DepartureTiles(leg = leg, timed = timed, color = color, lines = lines, now = now, onPick = onPick)
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(CardShape)
                .background(band)
                .padding(top = 28.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    // Tall enough for the stacked roundels, 24 dp each with 4 dp between.
                    .heightIn(min = (shown.size * 28 + 8).dp)
                    // The rail over the band, from the card's top and under its nodes and roundels.
                    .drawBehind { rail(stroke, -28.dp.toPx(), size.height) }
                    .padding(start = StepTextStart, end = 16.dp, bottom = 12.dp),
            ) {
                // The line's roundel(s), on the band like the first node of the rail.
                Column(
                    modifier = Modifier.layout { measurable, constraints ->
                        val placeable = measurable.measure(constraints.copy(minWidth = 0))
                        layout(0, 0) {
                            placeable.place(RailCentre.roundToPx() - StepTextStart.roundToPx() - placeable.width / 2, 0)
                        }
                    },
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    shown.forEach { line ->
                        LineRoundel(code = line.code, color = line.color, operator = leg.operator, size = RoundelSize.SM)
                    }
                }
                Column {
                    // As tall as the roundel, so the line's name centres on it.
                    FlowRow(
                        modifier = Modifier.heightIn(min = 24.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        // A FlowRow keeps its line at the top of a taller box; the slack would all go under the name.
                        verticalArrangement = Arrangement.Center,
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (leg.isTj()) {
                                stringResource(R.string.journey_board_corridor, shown.joinToString(" / ") { it.code })
                            } else {
                                stringResource(R.string.journey_board_line, shown.joinToString(" / ") { it.name })
                            },
                            style = Body.copy(lineHeight = 20.sp),
                            fontWeight = FontWeight.Bold,
                        )
                        // Missing this one means no leg tonight, not a later one.
                        if (leg.lastService) {
                            Text(
                                text = stringResource(R.string.journey_last_service),
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(Amber100)
                                    .padding(horizontal = 8.dp, vertical = 2.dp),
                                style = Tiny,
                                fontWeight = FontWeight.Bold,
                                color = Amber800,
                            )
                        }
                    }
                    if (shown.size > 1) {
                        Text(
                            text = stringResource(if (leg.isTj()) R.string.journey_board_any_bus else R.string.journey_board_any_train),
                            style = Small,
                            color = Slate900,
                        )
                    }
                    // The filled arrow stands in for "arah".
                    val arah = stringResource(R.string.journey_direction_spoken)
                    Row(
                        modifier = Modifier
                            .padding(top = 2.dp)
                            .semantics(mergeDescendants = true) {},
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        // Level with the first line, however far the names wrap.
                        Box(Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
                            Icon(CommuteIcons.ArrowCircleRight, contentDescription = arah, modifier = Modifier.size(16.dp.textScaled()).arrowAura(), tint = stroke)
                        }
                        Text(
                            text = if (directions.isNotEmpty()) joinLabels(directions) else leg.to.name,
                            style = Small,
                            fontWeight = FontWeight.SemiBold,
                            color = Slate900,
                        )
                    }
                    leg.continuesAs?.let { station ->
                        Text(
                            text = stringResource(R.string.journey_continues_as, shortStationName(station.name)),
                            modifier = Modifier.padding(top = 2.dp),
                            style = Small,
                            color = Slate900,
                        )
                    }
                }
            }

            // Board, ride, alight on the band: hollow where you get on, filled where you get off.
            val divider = color.themedTint(0.3f)
            val grey = Slate400
            // Tops of the last rows inside the list's padding, read while drawing: the line's colour
            // stops at the alight node.
            var alightTop by remember { mutableFloatStateOf(0f) }
            var exitTop by remember { mutableFloatStateOf(0f) }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    // The rail runs on over the rule.
                    .drawBehind {
                        val rule = 2.dp.toPx()
                        drawRect(divider, size = Size(size.width, rule))
                        if (after == AfterRide.ENDS) {
                            rail(stroke, 0f, size.height)
                            return@drawBehind
                        }
                        val alight = ListTop.toPx() + alightTop + BodyLine.toPx() / 2
                        rail(stroke, 0f, alight)
                        if (after == AfterRide.STAYS) {
                            rail(grey, alight, size.height)
                            return@drawBehind
                        }
                        // Solid grey to the gate, dotted past it.
                        val gate = if (exit != null) ListTop.toPx() + exitTop + StepNode.toPx() / 2 else alight
                        rail(grey, alight, gate)
                        dots(grey, gate + (if (exit != null) StepNode else StopNode).toPx() / 2, size.height)
                    }
                    .padding(top = ListTop, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                StopRow(node = { hollowNode(stroke, BodyLine) }) {
                    FlowRow(
                        modifier = Modifier.weight(1f).alignByBaseline(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        itemVerticalAlignment = Alignment.Bottom,
                    ) {
                        Text(leg.from.name, style = Body, fontWeight = FontWeight.SemiBold)
                        leg.platformCode?.let { code ->
                            val spoken = stringResource(R.string.journey_platform_description, code)
                            Text(
                                text = stringResource(R.string.journey_platform, formatPlatformCode(code)),
                                modifier = Modifier
                                    .padding(bottom = 3.dp)
                                    .semantics { contentDescription = spoken },
                                style = Tiny,
                                fontWeight = FontWeight.SemiBold,
                                color = Slate900,
                            )
                        }
                    }
                    Text(
                        text = leg.departureAt?.let(::formatClock).orEmpty(),
                        modifier = Modifier.alignByBaseline(),
                        style = Small.merge(fontFeatureSettings = TABULAR),
                        color = Slate900,
                    )
                }
                if (leg.carPosition != null) {
                    CarPositionHint(
                        carPosition = leg.carPosition,
                        carPositionFor = leg.carPositionFor,
                        operator = leg.operator,
                        departureAt = leg.departureAt,
                        arrivalAt = leg.arrivalAt,
                        next = next?.let { ride ->
                            NextTrain(ride.operator, legLines(ride, lines).map { NextLine(it.code, it.color, it.name) }, sameLine = ride.line == leg.line)
                        },
                        color = color,
                        modifier = Modifier.padding(start = StepTextStart, end = 16.dp),
                    )
                }
                Box(Modifier.padding(start = StepTextStart, end = 16.dp)) {
                    if (intermediate.isNotEmpty()) {
                        val turn by animateFloatAsState(if (expanded) 180f else 0f, label = "stops")
                        Row(
                            modifier = Modifier
                                .clickable(role = Role.Button) { expanded = !expanded },
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(summary, style = Small, fontWeight = FontWeight.SemiBold, color = Slate900)
                            Icon(CommuteIcons.Unfold, contentDescription = null, modifier = Modifier.size(14.dp).rotate(turn), tint = Slate900)
                        }
                    } else {
                        Text(summary, style = Small, color = Slate900)
                    }
                }
                if (expanded) {
                    intermediate.forEachIndexed { index, stop ->
                        StopRow(node = { drawCircle(Color.White, PassNode.toPx() / 2, Offset(RailCentre.toPx(), SmallLine.toPx() / 2)) }) {
                            Text(stop.name, modifier = Modifier.weight(1f).alignByBaseline(), style = Small, color = Slate900)
                            // stopTimes is index-aligned with `stops`; intermediate starts one in.
                            Text(
                                text = leg.stopTimes.getOrNull(index + 1)?.let(::formatClock).orEmpty(),
                                modifier = Modifier.alignByBaseline(),
                                style = Small.merge(fontFeatureSettings = TABULAR),
                                color = Slate900,
                            )
                        }
                    }
                }
                StopRow(node = { filledNode(stroke, BodyLine) }, modifier = Modifier.onPlaced { alightTop = it.positionInParent().y }) {
                    Text(
                        text = stringResource(R.string.journey_alight_at, leg.to.name),
                        modifier = Modifier.weight(1f).alignByBaseline(),
                        style = Body,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = leg.arrivalAt?.let(::formatClock).orEmpty(),
                        modifier = Modifier.alignByBaseline(),
                        style = Small.merge(fontFeatureSettings = TABULAR),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                if (exit != null) {
                    ChangeRow(
                        mark = { GateMark(out = true) },
                        modifier = Modifier.onPlaced { exitTop = it.positionInParent().y },
                    ) { GateTitle(exit) }
                }
            }
        }
    }
}

/** A stop on the band, its node on the rail level with the name's first line: `relative pl-11 pr-4 flex items-baseline gap-3`. */
@Composable
private fun StopRow(node: DrawScope.() -> Unit, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .drawBehind(node)
            .padding(start = StepTextStart, end = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

private fun DrawScope.hollowNode(color: Color, firstLine: TextUnit) {
    val centre = Offset(RailCentre.toPx(), firstLine.toPx() / 2)
    val r = StopNode.toPx() / 2
    ringedCircle(Color.White, color, 4.dp, r, centre)
}

private fun DrawScope.filledNode(color: Color, firstLine: TextUnit) {
    drawCircle(color, StopNode.toPx() / 2, Offset(RailCentre.toPx(), firstLine.toPx() / 2))
}

/** One thing to do between rides, its [mark] on the rail level with its first line. */
@Composable
private fun ChangeRow(
    mark: (@Composable () -> Unit)?,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(modifier.fillMaxWidth()) {
        Column(Modifier.padding(start = StepTextStart, end = 16.dp), content = content)
        if (mark != null) Box(Modifier.offset(x = RailCentre - StepNode / 2)) { mark() }
    }
}

/** A change's words, bold, at least as tall as its mark. */
@Composable
private fun ChangeTitle(text: String) {
    Box(Modifier.heightIn(min = StepNode), contentAlignment = Alignment.CenterStart) {
        Text(text, style = Small, fontWeight = FontWeight.Bold, color = Slate900)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GateTitle(gate: ChangeStep.Gate) {
    FlowRow(
        modifier = Modifier.heightIn(min = StepNode),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.Center,
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = stringResource(
                when {
                    gate.tap && gate.out -> R.string.journey_tap_out
                    gate.tap -> R.string.journey_tap_in
                    gate.out -> R.string.journey_exit_out
                    else -> R.string.journey_exit_in
                },
            ),
            style = Small,
            fontWeight = FontWeight.Bold,
            color = Slate900,
        )
        gate.door?.let { door ->
            ExitBadge(code = door.ref)
            door.name?.let { Text(it, style = Small, fontWeight = FontWeight.SemiBold, color = Slate600) }
        }
    }
}

/** What going through these gates costs, under them. */
@Composable
private fun FeeRow(fee: Fee) {
    Row(Modifier.padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        // Level with the first line, however far the name wraps.
        Box(Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
            Icon(CommuteIcons.Ticket, contentDescription = null, modifier = Modifier.size(16.dp.textScaled()), tint = Rose700)
        }
        val charged = stringResource(R.string.journey_corridor_fare, formatRupiah(fee.fare))
        Text(
            // One run of text, so the fare wraps along with a long name.
            text = buildAnnotatedString {
                append(fee.label)
                append(' ')
                withStyle(SpanStyle(fontFeatureSettings = TABULAR)) { append(charged) }
            },
            style = Small,
            fontWeight = FontWeight.SemiBold,
            color = Rose700,
        )
    }
}

@Composable
private fun GapRow(change: Change) {
    Row(
        modifier = Modifier.padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(CommuteIcons.Clock, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate500)
        Text(stringResource(R.string.journey_change_time), style = Tiny, color = Slate600)
        ConnectionNote(change)
    }
}

@Composable
private fun WalkMark() = RailNode(Slate700) {
    Icon(CommuteIcons.WalkFilled, contentDescription = null, modifier = Modifier.size(14.dp), tint = PageGround)
}

@Composable
private fun walkTitle(walk: ChangeStep.Walk): String =
    if (walk.distanceM > 0) {
        stringResource(R.string.journey_walk_metres, walk.distanceM)
    } else {
        stringResource(R.string.journey_walk_time, formatEstimate(walk.durationS))
    }

@Composable
private fun crossTitle(cross: ChangeStep.Cross): String {
    val above = cross.via == CrossingVia.CONCOURSE
    val platform = cross.platformCode
        ?: return stringResource(if (above) R.string.journey_cross_above else R.string.journey_cross_tracks)
    return stringResource(if (above) R.string.journey_cross_above_to else R.string.journey_cross_tracks_to, formatPlatformCode(platform))
}

/**
 * Changing stations, in order: a mark for every gate and one for setting off on foot. The rail is
 * dotted outside a station and solid grey while in one, switching at each gate.
 */
@Composable
private fun ChangeList(steps: List<ChangeStep>, gap: Change?, afterRide: Boolean) {
    val grey = Slate400
    // Tops of the steps inside the list's padding, read while drawing.
    val tops = remember(steps) { mutableStateListOf<Float>().apply { repeat(steps.size) { add(0f) } } }
    // The change's time belongs to its walk; a paid corridor has three, so the first.
    val walkAt = steps.indexOfFirst { it is ChangeStep.Walk }
    Column(
        modifier = Modifier
            .padding(bottom = StepGap)
            .fillMaxWidth()
            .drawBehind {
                var from = if (afterRide) -StepGap.toPx() else FirstMark.toPx()
                var inside = false
                steps.forEachIndexed { index, step ->
                    if (step !is ChangeStep.Gate && index != walkAt) return@forEachIndexed
                    val mark = ChangeTop.toPx() + tops[index]
                    // The solid rail runs on under a mark; the dots stop at its edges.
                    if (inside) rail(grey, from, mark + StepNode.toPx() / 2) else dots(grey, from, mark)
                    if (step is ChangeStep.Gate) inside = !step.out
                    from = mark + if (inside) StepNode.toPx() / 2 else StepNode.toPx()
                }
                val bottom = size.height + StepGap.toPx()
                // Past the step's end, under the next line's rounded top.
                if (inside) rail(grey, from, bottom + RailWidth.toPx() / 2) else dots(grey, from, bottom)
            }
            .padding(vertical = ChangeTop),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        steps.forEachIndexed { index, step ->
            val placed = Modifier.onPlaced { tops[index] = it.positionInParent().y }
            when (step) {
                is ChangeStep.Gate -> ChangeRow(mark = { GateMark(step.out) }, modifier = placed) {
                    GateTitle(step)
                    step.fee?.let { FeeRow(it) }
                }

                is ChangeStep.Walk -> {
                    val mark: (@Composable () -> Unit)? = if (index == walkAt) ({ WalkMark() }) else null
                    ChangeRow(mark = mark, modifier = placed) {
                        ChangeTitle(walkTitle(step))
                        if (step.from.id == step.to.id) {
                            Text(
                                text = stringResource(R.string.journey_walk_inside, step.to.name),
                                modifier = Modifier.padding(top = 2.dp),
                                style = Small,
                                fontWeight = FontWeight.SemiBold,
                                color = Slate900,
                            )
                        } else {
                            Toward(step.to.name)
                        }
                        if (index == walkAt) gap?.let { GapRow(it) }
                    }
                }

                is ChangeStep.Cross -> ChangeRow(mark = null, modifier = placed) {
                    ChangeTitle(crossTitle(step))
                    if (step.via == CrossingVia.CONCOURSE) {
                        Text(stringResource(R.string.journey_crossing_shut), modifier = Modifier.padding(top = 2.dp), style = Small, color = Amber700)
                    }
                }
            }
        }
    }
}

/** Changing vehicles without leaving the station: solid grey, inside all the way. */
@Composable
private fun SpotChange(leg: JourneyLeg.Ride, gap: Change?) {
    val grey = Slate400
    Column(
        modifier = Modifier
            .padding(bottom = StepGap)
            .fillMaxWidth()
            .drawBehind { rail(grey, -StepGap.toPx(), size.height + StepGap.toPx() + RailWidth.toPx() / 2) }
            .padding(vertical = ChangeTop),
    ) {
        ChangeRow(
            mark = {
                RailNode(Slate700) {
                    TransferIcon(bus = leg.isTj(), modifier = Modifier.size(14.dp), tint = PageGround, arrowsTint = Slate900)
                }
            },
        ) {
            ChangeTitle(stringResource(if (leg.isTj()) R.string.journey_change_bus else R.string.journey_change_train))
            leg.platformCode?.let { Toward(stringResource(R.string.journey_platform, formatPlatformCode(it))) }
            if (leg.regates) {
                Text(
                    text = stringResource(R.string.journey_regate),
                    modifier = Modifier.padding(top = 4.dp),
                    style = Small,
                    fontWeight = FontWeight.SemiBold,
                    color = Slate900,
                )
            }
            leg.spotWalk?.let { walk ->
                Text(
                    text = stringResource(R.string.journey_walk_concourse, formatEstimate(walk.durationS)),
                    modifier = Modifier.padding(top = 4.dp),
                    style = Small,
                    color = Slate900,
                )
            }
            gap?.let { GapRow(it) }
            leg.changeHint?.let { hint ->
                Text(
                    text = stringResource(
                        when (hint) {
                            ChangeHint.ORIGIN_SEAT -> R.string.journey_change_hint_origin_seat
                            ChangeHint.SAME_PLATFORM -> R.string.journey_change_hint_same_platform
                        },
                    ),
                    modifier = Modifier.padding(top = 4.dp),
                    style = Small,
                    color = Slate900,
                )
            }
        }
    }
}

/**
 * The trip as steps on one rail: a card per ride (its trains on top), the walks between, the
 * destination last. Steps touch, spacing being padding inside each, so their stretches join into one line.
 */
@Composable
internal fun JourneyCards(
    journey: Journey,
    timed: List<TimedLeg>,
    lines: Map<String, LineInfo>,
    now: Instant,
    onPick: (legIndex: Int, tripId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val legs = journey.legs
    val colorOf = { ride: JourneyLeg.Ride -> parseHexColor(riddenLines(ride, lines).firstOrNull()?.color ?: LINE_COLOR_FALLBACK) }
    Column(modifier = modifier.padding(top = 16.dp)) {
        legs.forEachIndexed { index, leg ->
            when (leg) {
                is JourneyLeg.Transfer -> {
                    val afterRide = legs.getOrNull(index - 1) is JourneyLeg.Ride
                    val steps = changeStepsOf(leg, legs.getOrNull(index + 1) as? JourneyLeg.Ride)
                    ChangeList(
                        // The ride before shows the way out on its own card.
                        steps = if (afterRide && exitAfterRide(leg) != null) steps.drop(1) else steps,
                        gap = changeAt(legs, timed, index),
                        afterRide = afterRide,
                    )
                }

                is JourneyLeg.Ride -> {
                    if (changesOnSpot(legs, index)) SpotChange(leg, changeAt(legs, timed, index))
                    val color = colorOf(leg).lineStroke()
                    val after = when {
                        index == legs.lastIndex -> AfterRide.ENDS
                        changesOnSpot(legs, index + 1) -> AfterRide.STAYS
                        else -> AfterRide.LEAVES
                    }
                    Box(
                        modifier = Modifier
                            .drawBehind {
                                // Under the card, which ends the colour on its alight node; straight into the
                                // pin when it is the last ride.
                                val foot = if (after == AfterRide.ENDS) 0f else StepGap.toPx() * 2
                                rail(color, 0f, size.height - foot, roundTop = true)
                            }
                            .padding(bottom = StepGap),
                    ) {
                        RideCard(
                            leg = leg,
                            timed = timed.firstOrNull { it.index == index },
                            rideS = journey.estimate?.rideS?.getOrNull(index),
                            lines = lines,
                            now = now,
                            next = legs.drop(index + 1).firstNotNullOfOrNull { it as? JourneyLeg.Ride },
                            exit = (legs.getOrNull(index + 1) as? JourneyLeg.Transfer)?.let(::exitAfterRide),
                            after = after,
                            onPick = { tripId -> onPick(index, tripId) },
                        )
                    }
                }
            }
        }
        val last = legs.lastOrNull()
        if (last != null) {
            // The rail ends on the pin.
            val endColor = (last as? JourneyLeg.Ride)?.let(colorOf)?.lineStroke()
            Box(Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .stepCard()
                        .padding(start = StepTextStart, end = 18.dp, top = 14.dp, bottom = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(last.to.name, modifier = Modifier.weight(1f).alignByBaseline(), style = Body, fontWeight = FontWeight.Bold)
                    Text(
                        text = journey.arrivalAt?.let(::formatClock).orEmpty(),
                        modifier = Modifier.alignByBaseline(),
                        style = Body.merge(fontFeatureSettings = TABULAR),
                        fontWeight = FontWeight.Bold,
                    )
                }
                // Over the card's ground, under the pin, which is level with the name's first line.
                val grey = Slate400
                Box(
                    modifier = Modifier
                        .matchParentSize()
                        .drawBehind {
                            val pin = 14.dp.toPx() + BodyLine.toPx() / 2
                            if (endColor != null) rail(endColor, 0f, pin) else dots(grey, 0f, pin - StepNode.toPx() / 2)
                        },
                )
                RailNode(
                    fill = Color.White,
                    modifier = Modifier.offset {
                        IntOffset(
                            (RailCentre - StepNode / 2).roundToPx(),
                            (14.dp.toPx() + BodyLine.toPx() / 2 - StepNode.toPx() / 2).roundToInt(),
                        )
                    },
                ) {
                    Icon(CommuteIcons.Location, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}

/** Two rides through one station with no walk between. */
private fun changesOnSpot(legs: List<JourneyLeg>, index: Int): Boolean {
    val previous = legs.getOrNull(index - 1) as? JourneyLeg.Ride ?: return false
    val ride = legs.getOrNull(index) as? JourneyLeg.Ride ?: return false
    return previous.to.id == ride.from.id
}
