package id.shiorilabs.commute.feature.journey.presentation.commute

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.PlaceLabel
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.ProblemPanel
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.ext.shadowLg
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.startup.HoldStartupWhile
import id.shiorilabs.commute.core.ui.theme.Amber800
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.core.ui.time.rememberTimetableNow
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Commute
import id.shiorilabs.commute.feature.journey.domain.CommuteDirection
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.LeavePlan
import id.shiorilabs.commute.feature.journey.domain.LeaveTrip
import id.shiorilabs.commute.feature.journey.domain.boardsAtOf
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDepartureLabel
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.presentation.CommuteCard
import id.shiorilabs.commute.feature.journey.presentation.components.RideChain
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Duration
import java.time.Instant
import javax.inject.Inject

/** Within this the lead counts down in green, with the clock beside it; past it, only the clock. */
private const val LIVE_MINUTES = 60L

/** The web's `CommuteCard`. A tap opens the trip page on the train it names. */
class CommuteCardImpl @Inject constructor() : CommuteCard {

    @Composable
    override fun isShown(): Boolean? {
        val viewModel = hiltViewModel<CommuteCardViewModel>()
        val state by viewModel.state.collectAsStateWithLifecycle()
        // Ticked here, not in the card, which has to come and go by the clock itself.
        val now = rememberTimetableNow().atZone(JAKARTA).toInstant()
        LaunchedEffect(viewModel, now) {
            viewModel.onClockTick(now)
        }
        return when (state) {
            CommuteCardUiState.Loading -> null
            CommuteCardUiState.Hidden -> false
            is CommuteCardUiState.Shown -> true
        }
    }

    @Composable
    override fun Content(modifier: Modifier) {
        val viewModel = hiltViewModel<CommuteCardViewModel>()
        val state by viewModel.state.collectAsStateWithLifecycle()
        val shown = state as? CommuteCardUiState.Shown ?: return
        // With home's feed, the splash waits for the card rather than reveal its skeleton.
        HoldStartupWhile(waiting = shown.trip.isLoading)
        val navigator = LocalNavigator.current

        CommuteCardContent(
            state = shown,
            now = rememberTimetableNow().atZone(JAKARTA).toInstant(),
            onFlip = viewModel::flip,
            onRetry = viewModel::retry,
            onOpen = { plan, departure ->
                val commute = shown.commute
                // Asked with what the card asked, so the page lands on its answer.
                navigator.goTo(
                    tripRoute(
                        fromId = commute.fromId,
                        toId = commute.toId,
                        journey = plan.journey,
                        criteria = shown.criteria.copy(departure = departure),
                        boardsAt = plan.boardsAt ?: boardsAtOf(plan.journey),
                    ),
                )
            },
            modifier = modifier,
        )
    }
}

@StringRes
private fun PlaceLabel.text(): Int = when (this) {
    PlaceLabel.KANTOR -> R.string.journey_commute_kantor
    PlaceLabel.SEKOLAH -> R.string.journey_commute_sekolah
    PlaceLabel.KAMPUS -> R.string.journey_commute_kampus
}

@Composable
internal fun CommuteCardContent(
    state: CommuteCardUiState.Shown,
    now: Instant,
    onFlip: () -> Unit,
    onRetry: () -> Unit,
    onOpen: (LeavePlan, Departure) -> Unit,
    modifier: Modifier = Modifier,
) {
    val other = stringResource(state.places.label.text())
    val home = stringResource(R.string.journey_commute_home)
    val outward = state.direction == CommuteDirection.OUT
    val trip = state.trip
    val inset = Modifier.padding(horizontal = 16.dp).fillMaxWidth()
    Column(modifier.fillMaxWidth()) {
        CommuteTitle(stringResource(R.string.journey_commute_to, if (outward) other else home), onFlip)
        val plan = trip.plan
        val departure = trip.departure
        when {
            plan != null && departure != null -> PlanBox(
                state = state,
                plan = plan,
                place = (if (outward) home else other).lowercase(),
                now = now,
                onClick = { onOpen(plan, departure) },
                modifier = inset,
            )

            trip.isLoading -> SkeletonBlock(inset.height(148.dp), RoundedCornerShape(16.dp))

            trip.answered || trip.resumesAt != null -> Ended(trip.resumesAt, now, inset)

            else -> ProblemPanel(
                message = stringResource(if (trip.isOffline) R.string.journey_saved_route_offline else R.string.journey_saved_route_failed),
                retryLabel = stringResource(R.string.journey_saved_route_retry),
                onRetry = onRetry,
                modifier = inset,
            )
        }
    }
}

/** `px-8 pt-5 pb-3 text-xl leading-6`, the flip button hanging out of its own 40 dp. */
@Composable
private fun CommuteTitle(title: String, onFlip: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 32.dp, end = 20.dp, top = 12.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            modifier = Modifier
                .weight(1f)
                .semantics { heading() },
            style = MaterialTheme.typography.titleLarge.copy(
                fontSize = 20.sp,
                lineHeight = 24.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            ),
        )
        CommuteIconButton(
            onClick = {
                haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                onFlip()
            },
            modifier = Modifier
                .size(40.dp)
                .clip(CircleShape),
        ) {
            Icon(
                imageVector = CommuteIcons.Flip,
                contentDescription = stringResource(R.string.journey_commute_flip),
                modifier = Modifier.size(20.dp),
                tint = Slate600,
            )
        }
    }
}

/** `px-4 py-3 rounded-2xl bg-stone-100 shadow-lg`. */
@Composable
private fun PlanBox(
    state: CommuteCardUiState.Shown,
    plan: LeavePlan,
    place: String,
    now: Instant,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val trip = state.trip
    val shape = RoundedCornerShape(16.dp)
    val warns = trip.resumesAt == null && (trip.missed || trip.late)
    Column(
        modifier = modifier
            .shadowLg(shape)
            .clip(shape)
            .background(Stone100)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(
            text = eyebrow(state, plan, place, now),
            fontSize = 12.sp,
            lineHeight = 16.sp,
            fontWeight = FontWeight.Bold,
            color = if (warns) Amber800 else Slate600,
        )
        Lead(plan, now)
        Ride(plan, state.lines)
        val leaveAt = plan.leaveAt
        if (plan.others.isNotEmpty() && leaveAt != null) {
            Text(
                text = stringResource(
                    if (plan.others.first() < leaveAt) R.string.journey_commute_others_earlier else R.string.journey_commute_others_later,
                    plan.others.joinToString(", ", transform = ::formatClock),
                ),
                modifier = Modifier.padding(top = 4.dp),
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
        }
    }
}

@Composable
private fun eyebrow(state: CommuteCardUiState.Shown, plan: LeavePlan, place: String, now: Instant): String {
    val trip = state.trip
    val at = state.at
    return when {
        trip.resumesAt != null ->
            stringResource(R.string.journey_saved_route_resumes, formatDepartureLabel(Departure.At(trip.resumesAt), now))

        // Said of any trip past the deadline, even when asking for one that makes it failed. The web
        // stays quiet there.
        trip.late -> stringResource(R.string.journey_commute_late)
        trip.missed -> stringResource(R.string.journey_commute_missed)
        else -> {
            val leaves = stringResource(
                when {
                    plan.leaveAt == null -> R.string.journey_commute_trip
                    plan.approx -> R.string.journey_commute_leave_about
                    else -> R.string.journey_commute_leave
                },
                place,
            )
            leaves + when {
                at == null -> ""
                state.direction == CommuteDirection.OUT -> stringResource(R.string.journey_commute_starts, formatClock(at))
                at > now -> stringResource(R.string.journey_commute_ends, formatClock(at))
                else -> ""
            }
        }
    }
}

/** The countdown with the clock beside it. Only the clock when it is over an hour away. */
@Composable
private fun Lead(plan: LeavePlan, now: Instant) {
    val style = MaterialTheme.typography.headlineSmall.copy(
        fontFeatureSettings = TABULAR,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onBackground,
    )
    val big = style.copy(fontSize = 30.sp, lineHeight = 36.sp, letterSpacing = (-0.025).em)
    val leaveAt = plan.leaveAt
    if (leaveAt == null) {
        Text(estimatedDurationOf(plan.journey) ?: stringResource(R.string.journey_commute_untimed), style = big)
        return
    }
    val minutesLeft = Math.floorDiv(Duration.between(now, leaveAt).toMillis(), 60_000L)
    val live = minutesLeft < LIVE_MINUTES
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = when {
                !live -> formatDepartureLabel(Departure.At(leaveAt), now)
                minutesLeft <= 0 -> stringResource(R.string.journey_option_now)
                else -> stringResource(R.string.journey_option_minutes_away, minutesLeft.toInt())
            },
            modifier = Modifier
                .weight(1f)
                .alignByBaseline(),
            style = big,
            color = if (live) Emerald700 else Color.Unspecified,
            maxLines = 1,
        )
        if (live) {
            Text(
                text = formatClock(leaveAt),
                modifier = Modifier.alignByBaseline(),
                style = style.copy(fontSize = 20.sp, lineHeight = 28.sp),
                maxLines = 1,
            )
        }
    }
}

/** What is ridden, under a rule: the lines, then the train to catch and when it gets there. */
@Composable
private fun Ride(plan: LeavePlan, lines: Map<String, LineInfo>) {
    HorizontalDivider(Modifier.padding(top = 8.dp, bottom = 8.dp), thickness = 1.dp, color = Slate300.copy(alpha = 0.6f))
    val style = MaterialTheme.typography.bodyMedium.copy(
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.SemiBold,
        fontFeatureSettings = TABULAR,
        color = Slate700,
    )
    val station = plan.journey.rides.firstOrNull()?.from?.name?.let { splitSponsor(it).first }
    val boardsAt = plan.boardsAt
    WrappingPair(
        first = { RideChain(plan.journey, lines, align = Alignment.Start) },
        second = {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = when {
                        station == null -> ""
                        boardsAt != null -> stringResource(R.string.journey_commute_board, formatClock(boardsAt), station)
                        else -> stringResource(R.string.journey_commute_board_bus, station)
                    },
                    modifier = Modifier.weight(1f),
                    style = style,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                plan.arrivalAt?.let {
                    Text(
                        text = stringResource(R.string.journey_option_arrives, formatClock(it)).replaceFirstChar(Char::uppercase),
                        style = style,
                        maxLines = 1,
                    )
                }
            }
        },
    )
}

/**
 * [first] with [second] filling the row beside it, or under it at full width when they don't both
 * fit: the web's `flex-wrap` with a `grow` child.
 */
@Composable
private fun WrappingPair(first: @Composable () -> Unit, second: @Composable () -> Unit) {
    Layout(contents = listOf(first, second), modifier = Modifier.fillMaxWidth()) { (firsts, seconds), constraints ->
        val width = constraints.maxWidth
        val gap = 8.dp.roundToPx()
        val lead = firsts.first().measure(Constraints(maxWidth = width))
        val rest = seconds.first()
        val beside = lead.width + gap + rest.maxIntrinsicWidth(Constraints.Infinity) <= width
        val filled = rest.measure(Constraints.fixedWidth(if (beside) width - lead.width - gap else width))
        if (beside) {
            val height = maxOf(lead.height, filled.height)
            layout(width, height) {
                lead.place(0, (height - lead.height) / 2)
                filled.place(width - filled.width, (height - filled.height) / 2)
            }
        } else {
            val top = lead.height + 4.dp.roundToPx()
            layout(width, top + filled.height) {
                lead.place(0, 0)
                filled.place(0, top)
            }
        }
    }
}

/** Nothing left to take: the saved route card's words, without its tap. */
@Composable
private fun Ended(resumesAt: Instant?, now: Instant, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = modifier
            .shadowLg(shape)
            .clip(shape)
            .background(Stone100)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(
            text = stringResource(R.string.journey_saved_route_over),
            style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 22.5.sp),
            fontWeight = FontWeight.Bold,
            color = Slate600,
        )
        Text(
            text = resumesAt?.let { stringResource(R.string.journey_saved_route_restarts, formatDepartureLabel(Departure.At(it), now)) }
                ?: stringResource(R.string.journey_saved_route_none_left),
            fontSize = 12.sp,
            lineHeight = 16.sp,
            fontWeight = FontWeight.SemiBold,
            color = Slate600,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun CommuteCardEndedPreview() {
    CommutePreviewScaffold {
        CommuteCardContent(
            state = CommuteCardUiState.Shown(
                places = CommutePlaces(),
                direction = CommuteDirection.HOME,
                at = null,
                commute = Commute("KCI-SUD", "KCI-DP", 5, 15),
                trip = LeaveTrip(answered = true),
                criteria = JourneyCriteria(),
                lines = emptyMap(),
            ),
            now = Instant.parse("2026-12-28T17:00:00Z"),
            onFlip = {},
            onRetry = {},
            onOpen = { _, _ -> },
            modifier = Modifier.padding(vertical = 16.dp),
        )
    }
}
