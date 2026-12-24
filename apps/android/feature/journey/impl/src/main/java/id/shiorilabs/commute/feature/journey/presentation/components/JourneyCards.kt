package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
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
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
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
import id.shiorilabs.commute.core.ui.theme.Rose500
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
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.LeaveIn
import id.shiorilabs.commute.feature.journey.domain.LegLine
import id.shiorilabs.commute.feature.journey.domain.LegOption
import id.shiorilabs.commute.feature.journey.domain.TileLead
import id.shiorilabs.commute.feature.journey.domain.TimedLeg
import id.shiorilabs.commute.feature.journey.domain.changeAt
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatEstimate
import id.shiorilabs.commute.feature.journey.domain.formatKm
import id.shiorilabs.commute.feature.journey.domain.formatRupiah
import id.shiorilabs.commute.feature.journey.domain.leaveInOf
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.tileLeadOf
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.domain.joinLabels
import id.shiorilabs.commute.feature.station.domain.shortStationName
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

/** A ride step's alight node, up from the step's bottom: its pb-3, the stop list's py-3, half the row. */
private val AlightNodeFromBottom = 12.dp + 12.dp + 12.dp

/** The step cards' border-2: a node inside one sits that much further in. */
private val CardBorder = 2.dp

/** The board and alight nodes' size, a stop passed through's, and a step's mark. */
private val StopNode = 16.dp
private val PassNode = 6.dp
private val StepNode = 24.dp

/** `pl-11`: a step's text, clear of the rail. */
private val StepTextStart = 44.dp

private val Body: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp)
private val Small: TextStyle
    @Composable get() = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp)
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
    // mt-2 px-4 py-3, the border inside on Android
    Column(
        modifier = modifier
            .padding(top = 8.dp)
            .fillMaxWidth()
            .stepCard()
            .padding(horizontal = 18.dp, vertical = 14.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            RideChain(journey, lines)
            Spacer(Modifier.weight(1f))
            journey.totalFare?.let {
                Text(formatRupiah(it), style = Small, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            }
            Text(
                text = duration ?: "—",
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
            .widthIn(min = 72.dp, max = 112.dp)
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

/** A stretch of the rail: solid in a line's colour, or the walk's grey dots, from [top] to [bottom] in px. */
private fun DrawScope.rail(color: Color?, top: Float, bottom: Float, roundTop: Boolean = false, clipTop: Float = top) {
    val x = RailInset.toPx()
    val w = RailWidth.toPx()
    if (bottom <= top) return
    if (color != null) {
        if (roundTop) {
            drawRoundRect(color, Offset(x, top), Size(w, minOf(w, bottom - top)), CornerRadius(w / 2))
            if (bottom - top > w / 2) drawRect(color, Offset(x, top + w / 2), Size(w, bottom - top - w / 2))
        } else {
            drawRect(color, Offset(x, top), Size(w, bottom - top))
        }
        return
    }
    // radial-gradient(circle, slate-400 2.5px, transparent 3px), 8 × 10 px tiles from the stretch's top.
    val radius = 2.75.dp.toPx()
    val step = 10.dp.toPx()
    val dot = Fixed.Slate400
    clipRect(top = clipTop, bottom = bottom) {
        var y = top + step / 2
        while (y - radius < bottom) {
            drawCircle(dot, radius, Offset(x + w / 2, y))
            y += step
        }
    }
}

/** A step's mark on the rail: the walker, the ticket, the pin. [bordered]: inside a border-2 card. */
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RideCard(
    leg: JourneyLeg.Ride,
    timed: TimedLeg?,
    rideS: Int?,
    lines: Map<String, LineInfo>,
    now: Instant,
    lastLeg: Boolean,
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
                // The rail over the band, under its nodes and roundels.
                .drawBehind {
                    val end = if (lastLeg) size.height else size.height - 24.dp.toPx()
                    rail(stroke, 0f, end)
                }
                .padding(top = 28.dp),
        ) {
            Box(modifier = Modifier.padding(start = StepTextStart, end = 16.dp, bottom = 12.dp)) {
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
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(R.string.journey_board_line, shown.joinToString(" / ") { it.name }),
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
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(CommuteIcons.ArrowCircleRight, contentDescription = arah, modifier = Modifier.size(16.dp.textScaled()).arrowAura(), tint = stroke)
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
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    // The rail runs on over the rule.
                    .drawBehind {
                        val rule = 2.dp.toPx()
                        drawRect(divider, size = Size(size.width, rule))
                        rail(stroke, 0f, rule)
                    }
                    .padding(top = 14.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                StopRow(node = { hollowNode(stroke) }) {
                    FlowRow(
                        modifier = Modifier.weight(1f),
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
                    Text(leg.departureAt?.let(::formatClock).orEmpty(), style = Small.merge(fontFeatureSettings = TABULAR), color = Slate900)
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
                        StopRow(node = { drawCircle(Color.White, PassNode.toPx() / 2, Offset(RailCentre.toPx(), size.height / 2)) }) {
                            Text(stop.name, modifier = Modifier.weight(1f), style = Small, color = Slate900)
                            // stopTimes is index-aligned with `stops`; intermediate starts one in.
                            Text(
                                text = leg.stopTimes.getOrNull(index + 1)?.let(::formatClock).orEmpty(),
                                style = Small.merge(fontFeatureSettings = TABULAR),
                                color = Slate900,
                            )
                        }
                    }
                }
                StopRow(node = { filledNode(stroke) }) {
                    Text(
                        text = stringResource(R.string.journey_alight_at, leg.to.name),
                        modifier = Modifier.weight(1f),
                        style = Body,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = leg.arrivalAt?.let(::formatClock).orEmpty(),
                        style = Small.merge(fontFeatureSettings = TABULAR),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

/** A stop on the band, its node on the rail: `relative pl-11 pr-4 flex items-center gap-3`. */
@Composable
private fun StopRow(node: DrawScope.() -> Unit, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .drawBehind(node)
            .padding(start = StepTextStart, end = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

private fun DrawScope.hollowNode(color: Color) {
    val centre = Offset(RailCentre.toPx(), size.height / 2)
    val r = StopNode.toPx() / 2
    drawCircle(Color.White, r, centre)
    drawCircle(color, r - 2.dp.toPx(), centre, style = androidx.compose.ui.graphics.drawscope.Stroke(4.dp.toPx()))
}

private fun DrawScope.filledNode(color: Color) {
    drawCircle(color, StopNode.toPx() / 2, Offset(RailCentre.toPx(), size.height / 2))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ExitRow(exit: String, name: String?, out: Boolean) {
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = if (out) CommuteIcons.ExitOut else CommuteIcons.ExitIn,
            contentDescription = null,
            modifier = Modifier
                .size(16.dp)
                .alpha(0.6f),
            tint = Slate900,
        )
        Text(stringResource(if (out) R.string.journey_exit_out else R.string.journey_exit_in), style = Small, color = Slate900)
        ExitBadge(code = exit)
        if (name != null) {
            Text(name, modifier = Modifier.alpha(0.7f), style = Small, color = Slate900)
        }
    }
}

@Composable
private fun GapRow(change: Change, modifier: Modifier = Modifier) {
    Row(modifier = modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(CommuteIcons.Clock, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate500)
        ConnectionNote(change)
    }
}

/** Where a step's node sits on the rail: level with the step's first line (`top-2`). */
private fun Modifier.onRailTop(): Modifier = offset(x = RailCentre - StepNode / 2, y = 8.dp)

/**
 * A walk, off the cards: the dotted rail, the walker on it, and what to do beside it, as Transit,
 * Naver and JR East set theirs.
 */
@Composable
private fun WalkCard(leg: JourneyLeg.Transfer, gap: Change?, viaConcourse: Boolean) {
    val fare = leg.fare
    val corridor = leg.corridorLabel
    Box {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = StepTextStart, end = 16.dp, top = 8.dp, bottom = 8.dp),
        ) {
            // A paid corridor (Dukuh Atas via KCI Sudirman) is a ticketed step, not a free walk.
            if (corridor != null && fare != null) {
                Row(
                    modifier = Modifier.heightIn(min = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(corridor, modifier = Modifier.weight(1f, fill = false), style = Small, fontWeight = FontWeight.Bold, color = Rose700)
                    Text(
                        text = stringResource(R.string.journey_corridor_fare, formatRupiah(fare)),
                        style = Small.merge(fontFeatureSettings = TABULAR),
                        fontWeight = FontWeight.Bold,
                        color = Rose700,
                    )
                }
                Toward(leg.to.name)
                if (leg.distanceM > 0) {
                    Text(stringResource(R.string.journey_walk, leg.distanceM), modifier = Modifier.padding(top = 2.dp), style = Small, color = Slate900)
                }
            } else {
                Box(Modifier.heightIn(min = 24.dp), contentAlignment = Alignment.CenterStart) {
                    Text(
                        text = if (leg.distanceM > 0) stringResource(R.string.journey_walk_metres, leg.distanceM) else stringResource(R.string.journey_change_on_spot),
                        style = Small,
                        fontWeight = FontWeight.Bold,
                        color = Slate900,
                    )
                }
                Toward(leg.to.name)
                // In walking order: out of one station, the change's time, into the next.
                if (leg.fromExit != null || leg.toExit != null || gap != null) {
                    Column(modifier = Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        leg.fromExit?.let { ExitRow(it, leg.fromExitName, out = true) }
                        gap?.let { GapRow(it) }
                        leg.toExit?.let { ExitRow(it, leg.toExitName, out = false) }
                    }
                }
                // The level crossing on the far side will be shut for a train: say which way round.
                if (viaConcourse) {
                    Text(stringResource(R.string.journey_transfer_via_concourse), modifier = Modifier.padding(top = 4.dp), style = Small, color = Amber700)
                }
            }
        }
        if (corridor != null && fare != null) {
            RailNode(Rose500, Modifier.onRailTop()) {
                Icon(CommuteIcons.Ticket, contentDescription = null, modifier = Modifier.size(14.dp), tint = Color.White)
            }
        } else {
            RailNode(Slate700, Modifier.onRailTop()) {
                Icon(CommuteIcons.WalkFilled, contentDescription = null, modifier = Modifier.size(14.dp), tint = PageGround)
            }
        }
    }
}

/** Two rides through one station with no walk between: a change on the spot, set like a walk. */
@Composable
private fun ChangeCard(leg: JourneyLeg.Ride, gap: Change?) {
    Box {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = StepTextStart, end = 16.dp, top = 8.dp, bottom = 8.dp),
        ) {
            Box(Modifier.heightIn(min = 24.dp), contentAlignment = Alignment.CenterStart) {
                Text(
                    text = stringResource(if (leg.isTj()) R.string.journey_change_bus else R.string.journey_change_train),
                    style = Small,
                    fontWeight = FontWeight.Bold,
                    color = Slate900,
                )
            }
            leg.platformCode?.let { Toward(stringResource(R.string.journey_platform, formatPlatformCode(it))) }
            gap?.let { GapRow(it, Modifier.padding(top = 6.dp)) }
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
        RailNode(Slate700, Modifier.onRailTop()) {
            TransferIcon(bus = leg.isTj(), modifier = Modifier.size(14.dp), tint = PageGround, arrowsTint = Slate900)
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
                    val next = legs.getOrNull(index + 1)
                    val afterRide = legs.getOrNull(index - 1) is JourneyLeg.Ride
                    Box(
                        modifier = Modifier
                            .padding(bottom = 12.dp)
                            // One stretch from the previous ride's alight node, so the dots never restart.
                            .drawBehind { dottedFromNode(afterRide, size.height + 12.dp.toPx()) },
                    ) {
                        WalkCard(
                            leg = leg,
                            gap = changeAt(legs, timed, index),
                            viaConcourse = next is JourneyLeg.Ride && next.crossingVia == CrossingVia.CONCOURSE,
                        )
                    }
                }

                is JourneyLeg.Ride -> {
                    val previous = legs.getOrNull(index - 1)
                    val sameStation = previous is JourneyLeg.Ride && previous.to.id == leg.from.id
                    if (sameStation) {
                        Box(
                            modifier = Modifier
                                .padding(bottom = 12.dp)
                                .drawBehind { dottedFromNode(true, size.height + 12.dp.toPx()) },
                        ) {
                            ChangeCard(leg, changeAt(legs, timed, index))
                        }
                    }
                    val color = colorOf(leg).lineStroke()
                    val last = index == legs.lastIndex
                    Box(
                        modifier = Modifier
                            .drawBehind {
                                // The line's colour ends on the alight node, the next step's dots reaching up
                                // to meet it; straight into the pin when it is the last ride.
                                val full = size.height
                                rail(color, 0f, if (last) full else full - AlightNodeFromBottom.toPx(), roundTop = true)
                            }
                            .padding(bottom = 12.dp),
                    ) {
                        RideCard(
                            leg = leg,
                            timed = timed.firstOrNull { it.index == index },
                            rideS = journey.estimate?.rideS?.getOrNull(index),
                            lines = lines,
                            now = now,
                            lastLeg = last,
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
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(last.to.name, modifier = Modifier.weight(1f), style = Body, fontWeight = FontWeight.Bold)
                    Text(
                        text = journey.arrivalAt?.let(::formatClock).orEmpty(),
                        style = Body.merge(fontFeatureSettings = TABULAR),
                        fontWeight = FontWeight.Bold,
                    )
                }
                // Over the card's ground, under the pin.
                Box(
                    modifier = Modifier
                        .matchParentSize()
                        .drawBehind { rail(endColor, 0f, size.height / 2) },
                )
                RailNode(
                    fill = Color.White,
                    modifier = Modifier
                        .align(Alignment.CenterStart)
                        .offset(x = RailCentre - StepNode / 2),
                ) {
                    Icon(CommuteIcons.Location, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}

/**
 * A walk's dots, down the whole step (its [height], padding included), reaching up into the ride
 * before it to start at that ride's alight node. Drawn after that ride, so they are clipped to start
 * below the node rather than over it.
 */
private fun DrawScope.dottedFromNode(afterRide: Boolean, height: Float) {
    if (!afterRide) {
        rail(null, 0f, height)
        return
    }
    val top = -AlightNodeFromBottom.toPx()
    rail(null, top, height, clipTop = top + StopNode.toPx() / 2)
}
