package id.shiorilabs.commute.feature.trip.presentation

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.platform.LocalContext
import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripChangeHint
import id.shiorilabs.commute.core.trip.TripCrossing
import id.shiorilabs.commute.core.trip.TripPhase
import id.shiorilabs.commute.core.trip.TripChangeStep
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
import id.shiorilabs.commute.core.ui.theme.Amber700
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.core.ui.theme.Rose700
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.presentation.components.CarPositionHint
import id.shiorilabs.commute.feature.station.presentation.components.GateMark
import id.shiorilabs.commute.feature.station.presentation.components.NextLine
import id.shiorilabs.commute.feature.station.presentation.components.NextTrain
import id.shiorilabs.commute.feature.station.presentation.components.LineRoundel
import id.shiorilabs.commute.feature.trip.ActiveTrip
import id.shiorilabs.commute.feature.trip.R
import java.time.Instant
import id.shiorilabs.commute.core.tripcopy.R as CopyR

/*
 * The running trip as steps on one rail, set as the trip details set them (`JourneyCards`): a card
 * in the line's tint per ride, the changes between (a mark for every gate, the rail dotted outside a
 * station and solid grey in one), the destination's pin last. Keep the two in step. What's live is laid over it: the rail grey behind the rider, the rider as the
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
                    if (isSameStationChange(previous, leg)) {
                        SpotChange(leg, rail = stationRail(passed = marks.getValue(index).marks.first().reached))
                    }
                    RideStep(
                        trip = trip,
                        legIndex = index,
                        line = lines[leg.line],
                        name = copy.rideName(leg),
                        marks = marks.getValue(index),
                        now = now,
                        first = previous == null,
                        after = when {
                            index == legs.lastIndex -> AfterRide.ENDS
                            isSameStationChange(leg, legs[index + 1]) -> AfterRide.STAYS
                            else -> AfterRide.LEAVES
                        },
                        wayOut = (legs.getOrNull(index + 1) as? TripLeg.Transfer)?.wayOut(),
                        // Changed already once they're seen where the next ride leaves from.
                        changed = trip.plan.nextRideAfter(index)?.let { marks.getValue(it).marks.first().reached } == true,
                        next = trip.plan.nextRideAfter(index)?.let { nextTrain(trip.plan.ride(it), leg, lines) },
                    )
                }
            }
            is TripLeg.Transfer -> item(key = "walk-$index") {
                ChangeList(
                    walk = leg,
                    next = legs.getOrNull(index + 1) as? TripLeg.Ride,
                    afterRide = legs.getOrNull(index - 1) is TripLeg.Ride,
                    passed = trip.plan.nextRideAfter(index)?.let { marks.getValue(it).marks.first().reached } == true,
                    modifier = inset,
                )
            }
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
private fun isSameStationChange(previous: TripLeg?, next: TripLeg): Boolean =
    previous is TripLeg.Ride && next is TripLeg.Ride && previous.stops.last().id == next.stops.first().id

/** What the rail does under a ride's last stop, as the trip details' `AfterRide`. */
private enum class AfterRide {
    /** The trip is over: the line's colour runs into the pin. */
    ENDS,

    /** The next train leaves from this same station. */
    STAYS,

    /** Out of the station, on foot. */
    LEAVES,
}

/** The rail between rides: grey, and paler once behind the rider. */
@Composable
private fun stationRail(passed: Boolean): Color = if (passed) Behind else Slate400

/** A line the dictionary lacks still shows its code, on grey. */
private const val LINE_COLOR_FALLBACK = "#888888"

/** What the car position names as the train changed to. */
private fun nextTrain(next: TripLeg.Ride, from: TripLeg.Ride, lines: Map<String, LineInfo>) = NextTrain(
    operator = next.operator,
    lines = next.lineKeys.map { key ->
        val code = codeOfLineKey(key)
        NextLine(code, lines[key]?.colorCode ?: LINE_COLOR_FALLBACK, lines[key]?.name ?: code)
    },
    sameLine = next.line == from.line,
)

/**
 * A ride: the line on the card's head, then where to board, the stops and where to get off under a
 * rule, down one rail, then the [wayOut] of that station: still inside it, so still on this card.
 * [first] in the trip and what comes [after] decide what the rail meets at the card's ends.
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
    after: AfterRide,
    wayOut: TripChangeStep.Gate?,
    changed: Boolean,
    next: NextTrain?,
) {
    val ride = trip.plan.ride(legIndex)
    val color = lineColorOf(line?.colorCode)
    val stroke = color.lineStroke()
    val current = legIndex == trip.state.legIndex && trip.state.phase != TripPhase.ARRIVED
    val here = marks.marks.indexOf(StopMark.HERE).takeIf { it >= 0 }
    // The stop the board names: the next one riding; boarding while waiting, unless the rider is
    // seen there already and it's theirs as "Kamu di sini".
    val nextStop = when {
        !current -> null
        trip.state.phase == TripPhase.RIDING -> marks.marks.indexOf(StopMark.UPCOMING).takeIf { it >= 0 }
        here == null -> 0
        else -> null
    }
    var expanded by rememberSaveable { mutableStateOf(false) }
    val rows = timelineRows(ride.stops.size, focus = if (current) here ?: marks.betweenAfter ?: nextStop else null, expanded = expanded)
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
                        next = i == nextStop,
                        scheduled = trip.plan.scheduledAtStop(legIndex, i),
                        // Seen there, or still to come: a stop passed unseen keeps its timetable.
                        at = trip.state.seenAt(legIndex, i)
                            ?: trip.expectedAtStop(legIndex, i, now).takeIf { marks.marks[i] != StopMark.PASSED },
                        color = stroke,
                        board = i == 0,
                        alight = i == ride.lastIndex,
                        platform = ride.platformCode.takeIf { i == 0 },
                        top = railBefore(i),
                        // Past getting off: on into the pin, or grey on to the gates or the next
                        // train, dotted where nothing says how the station is left.
                        bottom = when {
                            i < ride.lastIndex -> railAfter(i)
                            after == AfterRide.ENDS -> railBefore(i)
                            else -> stationRail(changed)
                        },
                        bottomDotted = i == ride.lastIndex && after == AfterRide.LEAVES && wayOut == null,
                        lastRow = i == ride.lastIndex && wayOut == null,
                        // border-t-2 between the head and the stops, under the rail.
                        modifier = if (i == 0) {
                            Modifier.drawBehind { drawRect(divider, size = Size(size.width, 2.dp.toPx())) }
                        } else {
                            Modifier
                        },
                    )
                    // Until they get off: aboard, there's still walking down the train to the spot.
                    if (i == 0 && ride.carPosition != null && legIndex >= trip.state.legIndex && trip.state.phase != TripPhase.ARRIVED) {
                        TimelineRow(rail = SolidColor(railAfter(0))) {
                            CarPositionHint(
                                carPosition = ride.carPosition,
                                carPositionFor = ride.carPositionFor,
                                operator = ride.operator,
                                departureAt = ride.departureAt,
                                arrivalAt = ride.arrivalAt,
                                next = next,
                                color = color,
                                modifier = Modifier.padding(top = 4.dp, end = 16.dp, bottom = 4.dp),
                            )
                        }
                    }
                    if (marks.betweenAfter == i) OnTheWayStep(next = ride.stops[i + 1].name, color = stroke)
                }
                is TimelineRow.Folded -> FoldedStep(
                    text = stringResource(if (ride.isBus) R.string.trip_live_more_haltes else R.string.trip_live_more_stations, row.count),
                    rail = if (marks.marks[row.last].reached) Behind else stroke,
                    onClick = { expanded = true },
                )
            }
        }
        if (wayOut != null) {
            val rail = stationRail(changed)
            ChangeRow(
                rail = rail,
                insideBefore = true,
                insideAfter = false,
                mark = { GateMark(out = true) },
                modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
            ) { GateTitle(wayOut) }
        }
    }
    if (after == AfterRide.ENDS) RailGap(railBefore(ride.lastIndex))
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
@OptIn(ExperimentalLayoutApi::class)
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
    bottom: Color,
    bottomDotted: Boolean,
    lastRow: Boolean,
    modifier: Modifier = Modifier,
) {
    val passed = mark == StopMark.PASSED
    val ring = if (passed) Behind else color
    val end = board || alight
    val ink = if (passed) Slate500 else Slate900
    TimelineRow(
        top = SolidColor(top),
        bottom = SolidColor(bottom),
        bottomDotted = bottomDotted,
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
                .padding(top = if (board) 14.dp else 4.dp, end = 16.dp, bottom = if (lastRow) 12.dp else 4.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(modifier = Modifier.weight(1f).alignByBaseline()) {
                val spokenPlatform = platform?.let { stringResource(CopyR.string.trip_platform, formatPlatformCode(it)) }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.Bottom) {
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
                    spokenPlatform?.let {
                        Text(text = it, modifier = Modifier.padding(bottom = 3.dp), style = Tiny, fontWeight = FontWeight.SemiBold, color = ink)
                    }
                }
                val label = when {
                    mark == StopMark.HERE -> R.string.trip_live_you_are_here
                    next -> R.string.trip_pids_next
                    else -> null
                }
                label?.let { Text(text = stringResource(it), style = Tiny, fontWeight = FontWeight.SemiBold, color = Slate700) }
            }
            StopTime(
                scheduled = scheduled,
                at = at,
                color = ink,
                weight = if (next) FontWeight.Bold else if (alight) FontWeight.SemiBold else FontWeight.Normal,
                modifier = Modifier.alignByBaseline(),
            )
        }
    }
}

@Composable
private fun StopTime(scheduled: Instant?, at: Instant?, color: Color, weight: FontWeight, modifier: Modifier = Modifier) {
    TimetableTime(
        scheduled = scheduled,
        actual = at,
        style = Small.merge(fontFeatureSettings = TABULAR, fontWeight = weight),
        color = color,
        struck = Slate500,
        late = MaterialTheme.colorScheme.primary,
        // Ahead of the timetable: the rare train that's early.
        early = Emerald700,
        modifier = modifier,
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

/**
 * One thing to do between rides, its [mark] on the rail level with its first line. The rail is
 * solid inside a station and dotted outside, either side of the mark; [top] false leaves it bare
 * above, where the trip starts on foot. Dots or bar, it runs through [modifier]'s padding.
 */
@Composable
private fun ChangeRow(
    rail: Color,
    insideBefore: Boolean,
    insideAfter: Boolean,
    mark: (@Composable () -> Unit)?,
    modifier: Modifier = Modifier,
    top: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    val brush = SolidColor(rail)
    TimelineRow(
        top = brush.takeIf { top },
        bottom = brush,
        topDotted = !insideBefore,
        bottomDotted = !insideAfter,
        node = mark,
    ) { Column(modifier = modifier.padding(end = 16.dp), content = content) }
}

/** A change's words, bold, at least as tall as its mark. */
@Composable
private fun ChangeTitle(text: String) {
    Box(Modifier.heightIn(min = StepNode), contentAlignment = Alignment.CenterStart) {
        TimelineStopName(text = text, style = Small, fontWeight = FontWeight.Bold, color = Slate900)
    }
}

/** What to do at a gate, and the signed door. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GateTitle(gate: TripChangeStep.Gate) {
    FlowRow(
        modifier = Modifier.heightIn(min = StepNode),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.Center,
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        TimelineStopName(
            text = stringResource(
                when {
                    gate.tap && gate.out -> R.string.trip_live_tap_out
                    gate.tap -> R.string.trip_live_tap_in
                    gate.out -> R.string.trip_live_exit_out
                    else -> R.string.trip_live_exit_in
                },
            ),
            style = Small,
            fontWeight = FontWeight.Bold,
            color = Slate900,
        )
        gate.door?.let { door ->
            ExitBadge(code = door)
            gate.doorName?.let { Text(it, style = Small, fontWeight = FontWeight.SemiBold, color = Slate600) }
        }
    }
}

/** What going through these gates costs, under them. */
@Composable
private fun FeeRow(fee: Int, label: String) {
    Row(Modifier.padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
            Icon(CommuteIcons.Ticket, contentDescription = null, modifier = Modifier.size(16.dp.textScaled()), tint = Rose700)
        }
        val charged = stringResource(R.string.trip_live_corridor_fare, rupiah(fee))
        Text(
            // One run of text, so the fare wraps along with a long name.
            text = buildAnnotatedString {
                append(label)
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
private fun walkTitle(walk: TripChangeStep.Walk): String = when {
    walk.distanceM > 0 -> stringResource(R.string.trip_live_walk_metres, walk.distanceM)
    walk.durationS > 0 -> stringResource(R.string.trip_live_walk_time, walkMinutes(walk.durationS))
    else -> stringResource(R.string.trip_live_walk_unmeasured)
}

@Composable
private fun crossTitle(via: TripCrossing, platformCode: String?): String {
    val above = via == TripCrossing.CONCOURSE
    val platform = platformCode
        ?: return stringResource(if (above) R.string.trip_live_cross_above else R.string.trip_live_cross_tracks)
    return stringResource(if (above) R.string.trip_live_cross_above_to else R.string.trip_live_cross_tracks_to, formatPlatformCode(platform))
}

/** The rider on foot. */
@Composable
private fun WalkMark() = StepMark(Slate700) {
    Icon(CommuteIcons.WalkFilled, contentDescription = null, modifier = Modifier.size(14.dp), tint = PageGround)
}

/**
 * Changing stations, in order: a mark for every gate and one for setting off on foot. The rail is
 * dotted outside a station and solid grey while in one, switching at each gate. The way out of the
 * station just ridden to is on that ride's card, not here.
 */
@Composable
private fun ChangeList(walk: TripLeg.Transfer, next: TripLeg.Ride?, afterRide: Boolean, passed: Boolean, modifier: Modifier = Modifier) {
    val rail = stationRail(passed)
    val rows = walk.changeRows(afterRide)
    val cross = next?.crossingVia
    // py-2 and the gap to the card, the rail through both; 6 dp between steps.
    @Composable fun spaced(index: Int, last: Boolean) =
        Modifier.padding(top = if (index > 0) 3.dp else if (afterRide) StepGap + 8.dp else 8.dp, bottom = if (last) StepGap + 8.dp else 3.dp)
    Column(modifier) {
        rows.forEachIndexed { index, row ->
            val step = row.step
            ChangeRow(
                rail = rail,
                insideBefore = row.insideBefore,
                insideAfter = row.insideAfter,
                mark = when {
                    step is TripChangeStep.Gate -> ({ GateMark(step.out) })
                    row.setsOff -> ({ WalkMark() })
                    else -> null
                },
                modifier = spaced(index, last = index == rows.lastIndex && cross == null),
                top = afterRide || index > 0,
            ) {
                when (step) {
                    is TripChangeStep.Gate -> {
                        GateTitle(step)
                        step.fee?.let { FeeRow(it, step.feeLabel.orEmpty()) }
                    }
                    is TripChangeStep.Walk -> {
                        ChangeTitle(walkTitle(step))
                        if (step.inside) {
                            Text(
                                text = stringResource(R.string.trip_live_walk_inside, step.toName),
                                modifier = Modifier.padding(top = 2.dp),
                                style = Small,
                                fontWeight = FontWeight.SemiBold,
                                color = Slate900,
                            )
                        } else {
                            Toward(name = step.toName, spoken = stringResource(R.string.trip_live_toward, step.toName), tint = Slate900)
                        }
                        // A trip from before the gates were kept names the corridor here instead.
                        walk.corridorLabel?.takeIf { walk.steps.isEmpty() }?.let {
                            Text(text = stringResource(R.string.trip_live_walk_corridor, it), modifier = Modifier.padding(top = 2.dp), style = Small, color = Slate900)
                        }
                    }
                }
            }
        }
        if (cross != null) {
            val inside = rows.lastOrNull()?.insideAfter == true
            ChangeRow(rail = rail, insideBefore = inside, insideAfter = inside, mark = null, modifier = spaced(rows.size, last = true)) {
                ChangeTitle(crossTitle(cross, next.platformCode))
                if (cross == TripCrossing.CONCOURSE) {
                    Text(stringResource(R.string.trip_live_crossing_shut), modifier = Modifier.padding(top = 2.dp), style = Small, color = Amber700)
                }
            }
        }
    }
}

/** Changing vehicles without leaving the station: solid grey, inside all the way. */
@Composable
private fun SpotChange(ride: TripLeg.Ride, rail: Color) {
    ChangeRow(
        rail = rail,
        insideBefore = true,
        insideAfter = true,
        mark = {
            StepMark(Slate700) { TransferIcon(bus = ride.isBus, modifier = Modifier.size(14.dp), tint = PageGround, arrowsTint = Slate900) }
        },
        modifier = Modifier.padding(top = StepGap + 8.dp, bottom = StepGap + 8.dp),
    ) {
        ChangeTitle(stringResource(if (ride.isBus) R.string.trip_live_change_bus else R.string.trip_live_change_train))
        ride.platformCode?.let {
            val platform = stringResource(CopyR.string.trip_platform, formatPlatformCode(it))
            Toward(name = platform, spoken = stringResource(R.string.trip_live_toward, platform), tint = Slate900)
        }
        if (ride.regates) SpotNote(stringResource(R.string.trip_live_regate), FontWeight.SemiBold)
        ride.spotWalk?.let { SpotNote(stringResource(R.string.trip_live_walk_concourse, walkMinutes(it.durationS))) }
        ride.changeHint?.let {
            SpotNote(
                stringResource(
                    when (it) {
                        TripChangeHint.ORIGIN_SEAT -> R.string.trip_live_change_hint_origin_seat
                        TripChangeHint.SAME_PLATFORM -> R.string.trip_live_change_hint_same_platform
                    },
                ),
            )
        }
    }
}

@Composable
private fun SpotNote(text: String, weight: FontWeight = FontWeight.Normal) {
    Text(text = text, modifier = Modifier.padding(top = 4.dp), style = Small, fontWeight = weight, color = Slate900)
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
            top = SolidColor(rail ?: Slate400),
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

@Preview(showBackground = true, heightDp = 1600)
@Composable
private fun TripStepsChangesPreview() = StepsPreview(TripPreviewData.changes())
