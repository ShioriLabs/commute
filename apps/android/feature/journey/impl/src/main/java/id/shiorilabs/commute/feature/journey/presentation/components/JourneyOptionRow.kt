package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.TransferIcon
import id.shiorilabs.commute.core.ui.ext.insetRing
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Amber800
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Fixed
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.theme.StoneFillDark
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.core.ui.theme.themed
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyDeparture
import id.shiorilabs.commute.feature.journey.domain.JourneyLabel
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatFare
import id.shiorilabs.commute.feature.journey.domain.hasLeft
import id.shiorilabs.commute.feature.journey.domain.isLastTrain
import id.shiorilabs.commute.feature.journey.domain.isOnFoot
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.sortJourneyLabels
import id.shiorilabs.commute.feature.journey.domain.walkOnlyLength
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Duration
import java.time.Instant

/*
 * The web's `JourneyOptionRow` (fare-sheet/fare-result-card.tsx) and `RideChain`
 * (fare-sheet/journey-chain.tsx): one option in Temukan's list, and the row home's saved pairs show.
 */

/** A label's name, as the legend and the token's spoken name say it. */
@Composable
internal fun JourneyLabel.text(): String = stringResource(
    when (this) {
        JourneyLabel.CHEAPEST -> R.string.journey_label_cheapest
        JourneyLabel.FEWEST_CHANGES -> R.string.journey_label_fewest_changes
        JourneyLabel.LEAST_WALKING -> R.string.journey_label_least_walking
        JourneyLabel.SHORTEST_WAIT -> R.string.journey_label_shortest_wait
    },
)

/** The "why" as glyph tokens, after JR East's 早/楽/安: icon and fill per label. */
internal data class Token(val icon: ImageVector, val fill: Color)

internal val LABEL_TOKENS = mapOf(
    JourneyLabel.CHEAPEST to Token(CommuteIcons.TokenCheapest, Color(0xFFFBBF24)),
    JourneyLabel.FEWEST_CHANGES to Token(CommuteIcons.TokenFewestChanges, Color(0xFF10B981)),
    JourneyLabel.LEAST_WALKING to Token(CommuteIcons.TokenLeastWalking, Color(0xFF0EA5E9)),
    JourneyLabel.SHORTEST_WAIT to Token(CommuteIcons.TokenShortestWait, Color(0xFF8B5CF6)),
)
internal val LAST_TRAIN_TOKEN = Token(CommuteIcons.TokenLastTrain, Color(0xFFB45309))

/** Within this, the lead counts down ("8 mnt lagi") in green; past it, the clock. */
private const val LIVE_MINUTES = 60

/**
 * One option: leads with when to go ("8 mnt lagi" within the hour, else the clock), after Transit;
 * the lines and fare on the right; where it boards and the later trains, after Citymapper; transfers
 * and the "why" tokens at the foot.
 *
 * @param arriveBy the deadline, on an answer to one: the row then says when to go at the latest and
 *   never counts down, as the trip is planned by the clock.
 * @param departures live boardings, soonest first (home's saved routes): the answer is cached per
 *   slot, so the journey's own train may have left; the row leads with the first instead.
 */
@Composable
internal fun JourneyOptionRow(
    journey: Journey,
    lines: Map<String, LineInfo>,
    now: Instant,
    onSelect: () -> Unit,
    modifier: Modifier = Modifier,
    departures: List<JourneyDeparture>? = null,
    arriveBy: Instant? = null,
) {
    val labels = sortJourneyLabels(journey.labels)
    val rides = journey.rides
    val live0 = departures?.firstOrNull()
    val boardsAt = live0?.departureAt ?: rides.firstNotNullOfOrNull { it.departureAt }
    val arrivalAt = if (live0 != null) live0.arrivalAt else journey.arrivalAt
    val duration = if (boardsAt != null && arrivalAt != null) formatDuration(boardsAt, arrivalAt).ifEmpty { null } else estimatedDurationOf(journey)
    val fareText = journey.totalFare?.let(::formatFare)
    val minutesAway = boardsAt?.let { Math.floorDiv(Duration.between(now, it).toMillis(), 60_000L) }
    val live = arriveBy == null && minutesAway != null && minutesAway < LIVE_MINUTES
    val lead = when {
        boardsAt == null -> journey.leaveBy?.let(::formatClock) ?: duration ?: walkOnlyLength(journey) ?: stringResource(R.string.journey_option_untimed)
        arriveBy != null -> formatClock(boardsAt)
        minutesAway!! <= 0 -> stringResource(R.string.journey_option_now)
        live -> stringResource(R.string.journey_option_minutes_away, minutesAway.toInt())
        else -> formatClock(boardsAt)
    }
    // When to be at the stop for a bus, which has no time of its own.
    val leaveBy = journey.leaveBy.takeIf { boardsAt == null }
    val goAt = boardsAt ?: leaveBy
    val left = arriveBy != null && goAt != null && hasLeft(goAt, now)
    // With a deadline these are earlier ones, so the ones that left are no use.
    val later = (departures?.drop(1) ?: journey.moreDepartures)
        .filter { arriveBy == null || !hasLeft(it.departureAt, now) }
        .take(2)
        .map { formatClock(it.departureAt) }
    val eyebrow = when {
        arriveBy == null || goAt == null -> null
        journey.late -> stringResource(R.string.journey_option_first_train)
        leaveBy != null -> stringResource(if (left) R.string.journey_option_leave_by_gone else R.string.journey_option_leave_by)
        else -> stringResource(if (left) R.string.journey_option_board_by_gone else R.string.journey_option_board_by)
    }
    // A bus never gets an arrival, only how long the trip usually takes.
    val busNote = when {
        arriveBy == null || goAt == null || arrivalAt != null -> null
        duration == null -> stringResource(R.string.journey_option_untimed_bus)
        leaveBy != null -> stringResource(R.string.journey_option_spare, duration)
        else -> stringResource(R.string.journey_option_then_bus, duration)
    }
    val from = rides.firstOrNull()?.from?.name

    // w-full text-left px-4 py-3
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onSelect)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        // Over the full width: a long chain of lines leaves little room beside it.
        if (eyebrow != null) {
            Text(
                text = eyebrow,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Bold,
                color = if (left || journey.late) Amber800 else Slate600,
            )
        }
        LeadRow(
            lead = {
                Text(
                    text = lead,
                    maxLines = 1,
                    softWrap = false,
                    style = MaterialTheme.typography.headlineSmall.copy(
                        fontSize = 24.sp,
                        lineHeight = 30.sp,
                        letterSpacing = (-0.025).em,
                        fontFeatureSettings = TABULAR,
                    ),
                    fontWeight = FontWeight.Bold,
                    color = when {
                        live -> Emerald700
                        left -> Slate500
                        else -> MaterialTheme.colorScheme.onBackground
                    },
                )
            },
            under = {
                if (busNote != null) return@LeadRow
                // mt-0.5 text-sm font-semibold text-slate-600
                Row(
                    modifier = Modifier.padding(top = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val small = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontFeatureSettings = TABULAR)
                    if (boardsAt != null && live) {
                        Text(formatClock(boardsAt), style = small, fontWeight = FontWeight.SemiBold, color = Slate600)
                        if (arrivalAt != null) {
                            val arrives = stringResource(R.string.journey_option_arrives_spoken)
                            Icon(
                                imageVector = CommuteIcons.ArrowRight,
                                contentDescription = arrives,
                                modifier = Modifier.padding(horizontal = 4.dp).size(14.dp),
                                tint = Slate500,
                            )
                            Text(formatClock(arrivalAt), style = small, fontWeight = FontWeight.SemiBold, color = Slate600)
                        }
                        if (duration != null) {
                            Text(" · $duration", style = small, fontWeight = FontWeight.SemiBold, color = Slate600)
                        }
                    } else {
                        val text = if (boardsAt != null) {
                            // The lead is already the clock: say when it lands instead.
                            listOfNotNull(arrivalAt?.let { stringResource(R.string.journey_option_arrives, formatClock(it)) }, duration).joinToString(" · ")
                        } else if (journey.isOnFoot) {
                            stringResource(R.string.journey_option_on_foot)
                        } else if (arriveBy != null) {
                            stringResource(R.string.journey_option_untimed_bus_deadline)
                        } else if (duration != null) {
                            stringResource(R.string.journey_option_untimed_bus_estimate)
                        } else {
                            stringResource(R.string.journey_option_untimed_bus)
                        }
                        Text(text, style = small, fontWeight = FontWeight.SemiBold, color = Slate600)
                    }
                }
            },
            side = {
                RideChain(journey, lines)
                Text(
                    textAlign = TextAlign.End,
                    text = fareText ?: stringResource(R.string.journey_fare_unknown),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontFeatureSettings = TABULAR),
                    fontWeight = FontWeight.Bold,
                    color = Slate900,
                )
            },
        )
        if (busNote != null) {
            Text(
                text = busNote,
                modifier = Modifier.padding(top = 4.dp),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontFeatureSettings = TABULAR),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
        }
        if (from != null) {
            val laterText = if (arriveBy != null) R.string.journey_earlier_departures else R.string.journey_next_departures
            Text(
                text = (if (later.isNotEmpty()) stringResource(laterText, later.joinToString(", ")) + " " else "") +
                    stringResource(R.string.journey_option_from, from),
                modifier = Modifier.padding(top = 4.dp),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        // mt-2 flex items-center gap-2
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Dark on the light theme; a step up from the card on the dark ones.
            val chip = themed(Fixed.Slate800, Slate200)
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(chip)
                    .padding(horizontal = 8.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // White badge on the dark chip: the arrows take the chip's colour.
                TransferIcon(bus = false, modifier = Modifier.size(12.dp), tint = Color.White, arrowsTint = chip)
                Text(
                    text = if (journey.transferCount == 0) {
                        stringResource(R.string.journey_option_direct)
                    } else {
                        stringResource(R.string.journey_option_changes, journey.transferCount)
                    },
                    fontSize = 11.sp,
                    lineHeight = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                )
            }
            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (journey.isLastTrain) TokenBadge(LAST_TRAIN_TOKEN, stringResource(R.string.journey_last_train))
                labels.forEach { label -> TokenBadge(LABEL_TOKENS.getValue(label), label.text()) }
            }
        }
    }
}

/**
 * An option's head: [lead] over [under] on the left, [side] on the right. The lead is never cut or
 * wrapped: [side] gets what is left beside it and wraps its line chain instead. The web's
 * `flex-1 min-w-min` beside `min-w-0`.
 */
@Composable
private fun LeadRow(lead: @Composable () -> Unit, under: @Composable () -> Unit, side: @Composable () -> Unit) {
    Layout(
        contents = listOf(
            lead,
            { Column { under() } },
            { Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) { side() } },
        ),
        modifier = Modifier.fillMaxWidth(),
    ) { (leads, unders, sides), constraints ->
        val width = constraints.maxWidth
        val gap = 12.dp.roundToPx()
        val loose = Constraints(maxWidth = width)
        val leadPart = leads.first().measure(loose)
        val underPart = unders.first()
        val sidePart = sides.first().measure(loose.copy(maxWidth = (width - gap - leadPart.width).coerceAtLeast(0)))
        val underPlaced = underPart.measure(loose.copy(maxWidth = (width - gap - sidePart.width).coerceAtLeast(leadPart.width)))
        layout(width, maxOf(leadPart.height + underPlaced.height, sidePart.height)) {
            leadPart.place(0, 0)
            underPlaced.place(0, leadPart.height)
            sidePart.place(width - sidePart.width, 0)
        }
    }
}

/** A w-6 token, named for readers. */
@Composable
private fun TokenBadge(token: Token, name: String) {
    Box(
        modifier = Modifier
            .size(24.dp)
            .clip(CircleShape)
            .background(token.fill)
            .semantics { contentDescription = name },
        contentAlignment = Alignment.Center,
    ) {
        Icon(imageVector = token.icon, contentDescription = null, modifier = Modifier.size(14.dp), tint = Color.White)
    }
}

/** `rounded-2xl` around the lines of one shared trunk. */
private val GroupShape = RoundedCornerShape(16.dp)

/** The lines ridden, in order, chevron-joined; a shared trunk is one chip ("1 / 6B"). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RideChain(
    journey: Journey,
    lines: Map<String, LineInfo>,
    modifier: Modifier = Modifier,
    align: Alignment.Horizontal = Alignment.End,
) {
    FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(4.dp, align),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        journey.rides.forEachIndexed { index, ride ->
            val legLines = legLines(ride, lines)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (index > 0) {
                    Icon(CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(12.dp), tint = Slate500)
                }
                // Many corridors on one road wrap inside their plate, so its corners stay a plate's.
                FlowRow(
                    modifier = if (legLines.size > 1) {
                        Modifier
                            .clip(GroupShape)
                            .background(themed(Color.White.copy(alpha = 0.8f), StoneFillDark))
                            .insetRing(GroupShape, 0.05f)
                            .padding(2.dp)
                    } else {
                        Modifier
                    },
                    horizontalArrangement = Arrangement.spacedBy(2.dp, align),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    legLines.forEachIndexed { i, line ->
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (i > 0) {
                                Text("/", fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = Slate400)
                            }
                            LineRoundel(
                                code = line.code,
                                color = line.color,
                                operator = ride.operator,
                                size = RoundelSize.SM,
                                modifier = Modifier.semantics { contentDescription = line.name },
                            )
                        }
                    }
                }
            }
        }
    }
}
