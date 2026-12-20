package id.shiorilabs.commute.feature.journey.presentation.savedroute

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.ProblemPanel
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.ext.shadowLg
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.startup.HoldStartupWhile
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.time.rememberJakartaNow
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.domain.UpcomingRow
import id.shiorilabs.commute.feature.journey.domain.boardsAtOf
import id.shiorilabs.commute.feature.journey.domain.formatDepartureLabel
import id.shiorilabs.commute.feature.journey.domain.resumeTimeOf
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.upcomingJourneys
import id.shiorilabs.commute.feature.journey.presentation.SavedRouteCard
import id.shiorilabs.commute.feature.journey.presentation.components.JourneyOptionRow
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Instant
import javax.inject.Inject

/** Rows shown; the rest stay a tap away in Temukan. */
private const val ROWS_SHOWN = 1

/**
 * The web's `SavedRouteCard`: a saved pair's next boarding on home, as Temukan's own option row (a
 * route is not a line, so not a line card), on a shadowed stone box. Once tonight's service is over
 * it shows the trains that start it again under "Udahan, mulai lagi …". The row opens that train's
 * trip page; with nothing to show, the box opens the pair in OTW.
 */
class SavedRouteCardImpl @Inject constructor() : SavedRouteCard {

    @Composable
    override fun Content(fromId: String, toId: String, modifier: Modifier) {
        val viewModel = savedRouteViewModel(fromId, toId)
        val state by viewModel.state.collectAsStateWithLifecycle()
        // With home's feed, the splash waits for this card's rows rather than reveal its skeleton.
        HoldStartupWhile(waiting = state.answer is UIState.Loading)
        val navigator = LocalNavigator.current
        val now = rememberJakartaNow().atZone(JAKARTA).toInstant()

        LaunchedEffect(now) {
            viewModel.onClockTick(now)
        }
        LifecycleResumeEffect(viewModel) {
            viewModel.onClockTick(Instant.now())
            onPauseOrDispose { }
        }

        SavedRouteCardContent(
            state = state,
            now = now,
            onOpen = { row, criteria ->
                // The trip page asks with the row's own criteria, so lands on the card's answer.
                navigator.goTo(
                    if (row != null && criteria != null) {
                        tripRoute(fromId, toId, row.journey, criteria, row.departures.firstOrNull()?.departureAt ?: boardsAtOf(row.journey))
                    } else {
                        Route.Otw(fromId = fromId, toId = toId)
                    },
                )
            },
            onRetry = viewModel::retry,
            modifier = modifier,
        )
    }

    @Composable
    override fun leadLineColor(fromId: String, toId: String): String? {
        val state by savedRouteViewModel(fromId, toId).state.collectAsStateWithLifecycle()
        val now = rememberJakartaNow().atZone(JAKARTA).toInstant()
        val answer = (state.answer as? UIState.Success)?.data ?: return null
        return leadJourney(answer, state.nextAnswer, now)?.rides?.firstOrNull()?.let { state.lines[it.line] }?.colorCode
    }
}

@Composable
private fun savedRouteViewModel(fromId: String, toId: String): SavedRouteViewModel =
    hiltViewModel<SavedRouteViewModel, SavedRouteViewModel.Factory>(
        key = "route:$fromId>$toId",
        creationCallback = { factory -> factory.create(fromId, toId) },
    )

/**
 * The journey the card is coloured by: the soonest row, or once the night is over the route that
 * starts again, so an ended card keeps its line's colour instead of greying.
 */
private fun leadJourney(answer: TripAnswer, next: TripAnswer?, now: Instant): Journey? {
    val rows = upcomingJourneys(answer.journeys, now)
    val shown = rows.ifEmpty { next?.let { upcomingJourneys(it.journeys, now) }.orEmpty() }
    return shown.firstOrNull()?.journey ?: answer.journeys.firstOrNull { it.resumesAt != null }
}

@Composable
private fun SavedRouteCardContent(
    state: SavedRouteUiState,
    now: Instant,
    onOpen: (UpcomingRow?, JourneyCriteria?) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val inset = modifier.padding(horizontal = 16.dp)
    when (val answer = state.answer) {
        is UIState.Idle, is UIState.Loading -> SkeletonBlock(
            modifier = inset
                .fillMaxWidth()
                .height(200.dp),
        )

        is UIState.Error -> ProblemPanel(
            message = stringResource(
                if (answer.isOffline()) R.string.journey_saved_route_offline else R.string.journey_saved_route_failed,
            ),
            retryLabel = stringResource(R.string.journey_saved_route_retry),
            onRetry = onRetry,
            modifier = inset,
        )

        is UIState.Success -> RouteBoard(answer.data, state, now, onOpen, inset)
    }
}

/** rounded-2xl bg-stone-100 overflow-hidden shadow-lg, under the pair's title. */
@Composable
private fun RouteBoard(
    answer: TripAnswer,
    state: SavedRouteUiState,
    now: Instant,
    onOpen: (UpcomingRow?, JourneyCriteria?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val rows = upcomingJourneys(answer.journeys, now)
    val resumesAt = resumeTimeOf(answer.journeys)
    val nextRows = if (rows.isEmpty()) state.nextAnswer?.let { upcomingJourneys(it.journeys, now) }.orEmpty() else emptyList()
    val shownRows = rows.ifEmpty { nextRows }
    val criteria = if (rows.isNotEmpty()) state.criteria else state.nextCriteria
    val shape = RoundedCornerShape(16.dp)
    val description = stringResource(R.string.journey_saved_route_rows_description, answer.from.name, answer.to.name)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .shadowLg(shape)
            .clip(shape)
            .background(Stone100),
    ) {
        if (shownRows.isNotEmpty()) {
            if (rows.isEmpty() && resumesAt != null) {
                // px-4 pt-3 -mb-1 text-xs font-semibold text-slate-600: the row's own py-3 less 4.
                Text(
                    text = stringResource(R.string.journey_saved_route_resumes, formatDepartureLabel(Departure.At(resumesAt), now)),
                    modifier = Modifier
                        .padding(start = 16.dp, end = 16.dp, top = 12.dp)
                        .layout { measurable, constraints ->
                            val placeable = measurable.measure(constraints)
                            val pull = 4.dp.roundToPx()
                            layout(placeable.width, placeable.height - pull) { placeable.place(0, 0) }
                        },
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Slate600,
                )
            }
            Column(Modifier.semantics { contentDescription = description }) {
                shownRows.take(ROWS_SHOWN).forEach { row ->
                    JourneyOptionRow(
                        journey = row.journey,
                        lines = state.lines,
                        now = now,
                        departures = row.departures,
                        onSelect = { onOpen(row, criteria) },
                    )
                }
            }
        } else {
            Ended(resumesAt = resumesAt, onClick = { onOpen(null, null) })
        }
    }
}

/** Nothing left tonight: the same words as a station's line card whose service is over. */
@Composable
private fun Ended(resumesAt: Instant?, onClick: () -> Unit) {
    // px-4 py-3 flex flex-col
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(
            text = stringResource(R.string.journey_saved_route_over),
            style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 22.5.sp),
            fontWeight = FontWeight.Bold,
            color = Slate600,
        )
        Text(
            text = resumesAt?.let { stringResource(R.string.journey_saved_route_restarts, formatClock(it)) }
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
private fun SavedRouteEndedPreview() {
    CommutePreviewScaffold {
        SavedRouteCardContent(
            state = SavedRouteUiState(
                answer = UIState.Success(TripAnswer(JourneyStop("KCI-SUD", "Sudirman"), JourneyStop("KCI-BOO", "Bogor"), emptyList())),
            ),
            now = Instant.parse("2026-10-01T17:00:00Z"),
            onOpen = { _, _ -> },
            onRetry = {},
            modifier = Modifier.padding(vertical = 16.dp),
        )
    }
}
