package id.shiorilabs.commute.feature.trip.presentation

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.platform.LocalContext
import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripPhase
import id.shiorilabs.commute.core.trip.scheduledAtStop
import id.shiorilabs.commute.core.trip.seenAt
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.ExitBadge
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.TimelineNode
import id.shiorilabs.commute.core.ui.components.TimelineRow
import id.shiorilabs.commute.core.ui.components.TimelineStopName
import id.shiorilabs.commute.core.ui.components.TransferIcon
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Fixed
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.presentation.components.LineRoundel
import id.shiorilabs.commute.feature.trip.ActiveTrip
import id.shiorilabs.commute.feature.trip.R
import java.time.Instant
import id.shiorilabs.commute.core.tripcopy.R as CopyR

/*
 * The running trip as steps on one rail, set as the trip details set them (`JourneyCards`): a card
 * in the line's tint per ride, the walks between on a dotted rail, the destination's pin last. Keep
 * the two in step. What's live is laid over it: the rail grey behind the rider, the rider as the
 * board's pink chevron (or a pink node at a stop), the stop they're making for yellow, each stop's
 * time against the timetable, and a long ride's stops that don't matter yet folded into one line.
 */

/** Between steps, the rail running through. */
private val StepGap = 12.dp

private val EndNode = 16.dp
private val PassNode = 6.dp
private val StepNode = 24.dp

/** The board's yellow for the stop it names. */
private val NextStopYellow = Color(0xFFFBBF24)

/** The rail behind the rider. */
private val Behind: Color
    @Composable get() = Slate300

private val Body: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp)
private val Small: TextStyle
    @Composable get() = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp)
private val Tiny: TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp)

/** Every step of [trip], one list item each. */
internal fun LazyListScope.tripSteps(trip: ActiveTrip, lines: Map<String, LineInfo>, copy: TripCopy, now: Instant) {
    val marks = trip.stopMarks()
    val legs = trip.plan.legs
    val inset = Modifier.padding(horizontal = 16.dp)
    legs.forEachIndexed { index, leg ->
        when (leg) {
            is TripLeg.Ride -> item(key = "ride-$index") {
                val previous = legs.getOrNull(index - 1)
                Column(modifier = inset) {
                    if (isSameStationChange(previous, leg)) ChangeStep(bus = leg.isBus)
                    RideStep(
                        trip = trip,
                        legIndex = index,
                        line = lines[leg.line],
                        name = copy.rideName(leg),
                        marks = marks.getValue(index),
                        now = now,
                        first = previous == null,
                        last = index == legs.lastIndex,
                    )
                }
            }
            is TripLeg.Transfer -> item(key = "walk-$index") { WalkStep(leg, modifier = inset) }
        }
    }
    item(key = "destination") {
        val rideIndex = trip.plan.rideIndices.last()
        val ride = trip.plan.ride(rideIndex)
        val endsOnRide = rideIndex == legs.lastIndex
        val arrived = marks.getValue(rideIndex).marks.last().reached
        DestinationStep(
            name = (legs.last() as? TripLeg.Transfer)?.to?.name ?: ride.stops.last().name,
            rail = if (!endsOnRide) null else if (arrived) Behind else lineColorOf(lines[ride.line]?.colorCode).lineStroke(),
            modifier = inset,
        ) {
            // A walk at the end has no time of its own.
            if (endsOnRide) {
                StopTime(
                    scheduled = trip.plan.scheduledAtStop(rideIndex, ride.lastIndex),
                    at = trip.state.seenAt(rideIndex, ride.lastIndex) ?: trip.expectedAtStop(rideIndex, ride.lastIndex, now),
                    color = Slate900,
                    weight = FontWeight.Bold,
                )
            }
        }
    }
}

/** Two rides back to back at one station: no walk between them, a change where they meet. */
private fun isSameStationChange(previous: TripLeg?, ride: TripLeg.Ride): Boolean =
    previous is TripLeg.Ride && previous.stops.last().id == ride.stops.first().id

/**
 * A ride: the line on the card's head, then where to board, the stops and where to get off under a
 * rule, down one rail. [first] and [last] in the trip decide what the rail meets at the card's ends.
 */
@Composable
private fun RideStep(
    trip: ActiveTrip,
    legIndex: Int,
    line: LineInfo?,
    name: String,
    marks: RideMarks,
    now: Instant,
    first: Boolean,
    last: Boolean,
) {
    val ride = trip.plan.ride(legIndex)
    val color = lineColorOf(line?.colorCode)
    val stroke = color.lineStroke()
    val current = legIndex == trip.state.legIndex && trip.state.phase != TripPhase.ARRIVED
    val here = marks.marks.indexOf(StopMark.HERE).takeIf { it >= 0 }
    // The stop the board names: the next one riding; boarding while waiting, unless the rider is
    // seen there already and it's theirs as "Kamu di sini".
    val next = when {
        !current -> null
        trip.state.phase == TripPhase.RIDING -> marks.marks.indexOf(StopMark.UPCOMING).takeIf { it >= 0 }
        here == null -> 0
        else -> null
    }
    var expanded by rememberSaveable { mutableStateOf(false) }
    val rows = timelineRows(ride.stops.size, focus = if (current) here ?: marks.betweenAfter ?: next else null, expanded = expanded)
    // The rail either side of stop i: grey once the rider is past it.
    @Composable fun railBefore(i: Int) = if (marks.marks[i].reached) Behind else stroke
    @Composable fun railAfter(i: Int) = if (marks.marks[i + 1].reached || marks.betweenAfter == i) Behind else stroke
    val divider = color.themedTint(0.3f)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(ActionShape)
            .background(color.themedTint(0.16f)),
    ) {
        RideHead(ride, line, name, stroke, rail = railBefore(0), first = first)
        rows.forEach { row ->
            when (row) {
                is TimelineRow.Stop -> {
                    val i = row.index
                    StopStep(
                        name = ride.stops[i].name,
                        mark = marks.marks[i],
                        next = i == next,
                        scheduled = trip.plan.scheduledAtStop(legIndex, i),
                        // Seen there, or still to come: a stop passed unseen keeps its timetable.
                        at = trip.state.seenAt(legIndex, i)
                            ?: trip.expectedAtStop(legIndex, i, now).takeIf { marks.marks[i] != StopMark.PASSED },
                        color = stroke,
                        board = i == 0,
                        alight = i == ride.lastIndex,
                        platform = ride.platformCode.takeIf { i == 0 },
                        top = railBefore(i),
                        // Past getting off: on into the pin, or the next step's dots.
                        bottom = when {
                            i < ride.lastIndex -> railAfter(i)
                            last -> railBefore(i)
                            else -> null
                        },
                        // border-t-2 between the head and the stops, under the rail.
                        modifier = if (i == 0) {
                            Modifier.drawBehind { drawRect(divider, size = Size(size.width, 2.dp.toPx())) }
                        } else {
                            Modifier
                        },
                    )
                    if (marks.betweenAfter == i) OnTheWayStep(next = ride.stops[i + 1].name, color = stroke)
                }
                is TimelineRow.Folded -> FoldedStep(
                    text = stringResource(if (ride.isBus) R.string.trip_live_more_haltes else R.string.trip_live_more_stations, row.count),
                    rail = if (marks.marks[row.last].reached) Behind else stroke,
                    onClick = { expanded = true },
                )
            }
        }
    }
    if (last) RailGap(railBefore(ride.lastIndex))
}

/** The card's head: the line's roundel on the rail, its name beside it, and which way it goes. */
@Composable
private fun RideHead(ride: TripLeg.Ride, line: LineInfo?, name: String, color: Color, rail: Color, first: Boolean) {
    TimelineRow(
        top = if (first) null else SolidColor(rail),
        bottom = SolidColor(rail),
        node = { LineRoundel(ride.line, line, operator = ride.operator, size = RoundelSize.SM) },
    ) {
        Column(modifier = Modifier.padding(top = 14.dp, end = 16.dp, bottom = 12.dp)) {
            TimelineStopName(
                text = stringResource(R.string.trip_live_board_line, name),
                style = Body.copy(lineHeight = 20.sp),
                fontWeight = FontWeight.Bold,
                color = Slate900,
            )
            rideDirection(ride)?.let { spoken ->
                // The filled arrow stands in for "arah"; lines that part ways keep their "via".
                Toward(name = ride.sharedHeadsign ?: spoken, spoken = spoken, tint = color, aura = true)
            }
        }
    }
}

/** Where a step goes: a filled arrow, then the name. */
@Composable
private fun Toward(name: String, spoken: String, tint: Color, aura: Boolean = false) {
    Row(
        modifier = Modifier
            .padding(top = 2.dp)
            .clearAndSetSemantics { contentDescription = spoken },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
            Icon(
                imageVector = CommuteIcons.ArrowCircleRight,
                contentDescription = null,
                modifier = Modifier.size(16.dp.textScaled()).then(if (aura) Modifier.arrowAura() else Modifier),
                tint = tint,
            )
        }
        Text(text = name, style = Small, fontWeight = FontWeight.SemiBold, color = Slate900)
    }
}

/** A stop: hollow where to board, a white dot passed through, filled where to get off. */
@Composable
private fun StopStep(
    name: String,
    mark: StopMark,
    next: Boolean,
    scheduled: Instant?,
    at: Instant?,
    color: Color,
    board: Boolean,
    alight: Boolean,
    platform: String?,
    top: Color,
    bottom: Color?,
    modifier: Modifier = Modifier,
) {
    val passed = mark == StopMark.PASSED
    val ring = if (passed) Behind else color
    val end = board || alight
    val ink = if (passed) Slate500 else Slate900
    TimelineRow(
        top = SolidColor(top),
        bottom = SolidColor(bottom ?: Fixed.Slate400),
        bottomDotted = bottom == null,
        node = {
            when {
                mark == StopMark.HERE -> TimelineNode(EndNode, fill = MaterialTheme.colorScheme.primary, ring = color)
                next -> TimelineNode(EndNode, fill = NextStopYellow, ring = color)
                board -> TimelineNode(EndNode, fill = Color.White, ring = ring, ringWidth = 4.dp)
                alight -> TimelineNode(EndNode, fill = ring, ring = ring)
                else -> TimelineNode(PassNode, fill = Color.White, ring = Color.White)
            }
        },
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = if (board) 14.dp else 4.dp, end = 16.dp, bottom = if (alight) 12.dp else 4.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                TimelineStopName(
                    text = if (alight) stringResource(R.string.trip_live_alight_at, name) else name,
                    style = if (end) Body else Small,
                    fontWeight = when {
                        alight || next || mark == StopMark.HERE -> FontWeight.Bold
                        board -> FontWeight.SemiBold
                        else -> FontWeight.Normal
                    },
                    color = ink,
                )
                val label = when {
                    mark == StopMark.HERE -> R.string.trip_live_you_are_here
                    next -> R.string.trip_pids_next
                    else -> null
                }
                // Set apart by space and weight rather than a dot.
                if (platform != null || label != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        platform?.let {
                            Text(
                                text = stringResource(CopyR.string.trip_platform, formatPlatformCode(it)),
                                style = Tiny,
                                fontWeight = FontWeight.SemiBold,
                                color = ink,
                            )
                        }
                        label?.let { Text(text = stringResource(it), style = Tiny, fontWeight = FontWeight.SemiBold, color = Slate700) }
                    }
                }
            }
            StopTime(
                scheduled = scheduled,
                at = at,
                color = ink,
                weight = if (next) FontWeight.Bold else if (alight) FontWeight.SemiBold else FontWeight.Normal,
            )
        }
    }
}

@Composable
private fun StopTime(scheduled: Instant?, at: Instant?, color: Color, weight: FontWeight) {
    TimetableTime(
        scheduled = scheduled,
        actual = at,
        style = Small.merge(fontFeatureSettings = TABULAR, fontWeight = weight),
        color = color,
        struck = Slate500,
        late = MaterialTheme.colorScheme.primary,
        // Ahead of the timetable: the rare train that's early.
        early = Emerald700,
    )
}

/** The rider out between two stops: the board's pink chevron on the rail, heading down it. */
@Composable
private fun OnTheWayStep(next: String, color: Color) {
    TimelineRow(top = SolidColor(Behind), bottom = SolidColor(color), node = { RiderChevron() }) {
        Text(
            text = stringResource(R.string.trip_live_on_the_way, next),
            modifier = Modifier.padding(top = 6.dp, end = 16.dp, bottom = 6.dp),
            style = Tiny,
            fontWeight = FontWeight.Bold,
            color = Slate900,
        )
    }
}

/** The board's marker, pink edged in white, pointing down the line. */
@Composable
private fun RiderChevron() {
    val pink = MaterialTheme.colorScheme.primary
    Canvas(modifier = Modifier.size(24.dp)) {
        val s = size.minDimension * 0.3f
        val c = center
        val chevron = Path().apply {
            moveTo(c.x - s, c.y - s * 0.6f)
            lineTo(c.x, c.y + s * 0.6f)
            lineTo(c.x + s, c.y - s * 0.6f)
        }
        drawPath(chevron, Color.White, style = Stroke(width = s * 1.1f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        drawPath(chevron, pink, style = Stroke(width = s * 0.6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** Stops folded away on a long ride; tapping opens the whole ride. */
@Composable
private fun FoldedStep(text: String, rail: Color, onClick: () -> Unit) {
    TimelineRow(rail = SolidColor(rail), modifier = Modifier.clickable(role = Role.Button, onClick = onClick)) {
        Row(
            modifier = Modifier.padding(top = 8.dp, end = 16.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text = text, style = Small, fontWeight = FontWeight.SemiBold, color = Slate900)
            Icon(CommuteIcons.Unfold, contentDescription = null, modifier = Modifier.size(14.dp), tint = Slate900)
        }
    }
}

/** The rail between two steps. */
@Composable
private fun RailGap(rail: Color) {
    TimelineRow(rail = SolidColor(rail)) { Box(Modifier.height(StepGap)) }
}

/** A step off the cards: a mark on the dotted rail, and what to do beside it. */
@Composable
private fun OffCardStep(
    title: String,
    modifier: Modifier = Modifier,
    mark: @Composable () -> Unit,
    detail: @Composable () -> Unit = {},
) {
    val dots = SolidColor(Fixed.Slate400)
    TimelineRow(
        top = dots,
        bottom = dots,
        topDotted = true,
        bottomDotted = true,
        node = { StepMark(Slate700, content = mark) },
        modifier = modifier,
    ) {
        // The gap to the card above, py-2, and the gap to the next.
        Column(modifier = Modifier.padding(top = StepGap + 10.dp, end = 16.dp, bottom = StepGap + 8.dp)) {
            TimelineStopName(text = title, style = Small, fontWeight = FontWeight.Bold, color = Slate900)
            detail()
        }
    }
}

/** A step's mark on the rail: the walker, the change, the pin. */
@Composable
private fun StepMark(fill: Color, size: Dp = StepNode, content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(fill),
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** Two rides through the same station: a change on the spot, set like a walk. */
@Composable
private fun ChangeStep(bus: Boolean) {
    OffCardStep(
        title = stringResource(if (bus) R.string.trip_live_change_bus else R.string.trip_live_change_train),
        mark = { TransferIcon(bus = bus, modifier = Modifier.size(14.dp), tint = PageGround, arrowsTint = Slate900) },
    )
}

/** A walk between rides: how far, where to, and the exit to leave by where one is on record. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WalkStep(walk: TripLeg.Transfer, modifier: Modifier = Modifier) {
    OffCardStep(
        title = if (walk.distanceM > 0) stringResource(R.string.trip_live_walk_metres, walk.distanceM) else stringResource(R.string.trip_live_walk_unmeasured),
        mark = { Icon(CommuteIcons.WalkFilled, contentDescription = null, modifier = Modifier.size(14.dp), tint = PageGround) },
        modifier = modifier,
    ) {
        Toward(name = walk.to.name, spoken = stringResource(R.string.trip_live_toward, walk.to.name), tint = Slate900)
        walk.corridorLabel?.let {
            Text(text = stringResource(R.string.trip_live_walk_corridor, it), modifier = Modifier.padding(top = 2.dp), style = Small, color = Slate900)
        }
        walk.fromExit?.let { exit ->
            FlowRow(
                modifier = Modifier.padding(top = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(CommuteIcons.ExitOut, contentDescription = null, modifier = Modifier.size(16.dp).alpha(0.6f), tint = Slate900)
                Text(text = stringResource(R.string.trip_live_exit_out), style = Small, color = Slate900)
                ExitBadge(code = exit)
            }
        }
    }
}

/** The end of the trip: the rail ([rail], or a walk's dots) running into the pin on its card. */
@Composable
private fun DestinationStep(name: String, rail: Color?, modifier: Modifier = Modifier, time: @Composable () -> Unit) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(ActionShape)
            .background(Stone100)
            .border(2.dp, Slate200.copy(alpha = 0.4f), ActionShape),
    ) {
        TimelineRow(
            top = SolidColor(rail ?: Fixed.Slate400),
            bottom = null,
            topDotted = rail == null,
            node = {
                StepMark(Color.White) {
                    Icon(CommuteIcons.Location, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                }
            },
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 14.dp, end = 16.dp, bottom = 14.dp)
                    .semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.weight(1f)) {
                    TimelineStopName(text = name, style = Body, fontWeight = FontWeight.Bold, color = Slate900)
                }
                time()
            }
        }
    }
}

@Composable
private fun StepsPreview(trip: ActiveTrip) {
    val copy = TripCopy(LocalContext.current.resources, TripPreviewData.lines)
    CommutePreviewScaffold {
        LazyColumn(Modifier.background(PageGround)) { tripSteps(trip, TripPreviewData.lines, copy, Instant.now()) }
    }
}

@Preview(showBackground = true, heightDp = 1000)
@Composable
private fun TripStepsRidingPreview() = StepsPreview(TripPreviewData.riding())

@Preview(showBackground = true, heightDp = 1000)
@Composable
private fun TripStepsWalkingPreview() = StepsPreview(TripPreviewData.walking())
