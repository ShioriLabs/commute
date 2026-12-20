package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.StoneLineDark
import id.shiorilabs.commute.core.ui.theme.themed
import id.shiorilabs.commute.core.ui.time.rememberJakartaNow
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.StationPair
import id.shiorilabs.commute.feature.journey.domain.toLinkParams
import id.shiorilabs.commute.feature.journey.presentation.components.CriteriaBar
import id.shiorilabs.commute.feature.journey.presentation.components.FoldingRouteCard
import id.shiorilabs.commute.feature.journey.presentation.components.RouteCard
import id.shiorilabs.commute.feature.journey.presentation.components.Stone100
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute
import javax.inject.Inject

/** Keys Temukan's pair apart from any other journey ViewModel on the search screen's entry. */
private const val ROUTE_FINDER_KEY = "route-finder"

/** `border-stone-200/40`, the footer's boxes. */
private val BoxOutline: Color
    @Composable get() = themed(Color(0x66E7E5E4), StoneLineDark)

private class RouteFinderStateImpl(
    val viewModel: JourneyViewModel,
    private val ui: State<JourneyUiState>,
    private val ids: State<Set<String>>,
) : RouteFinderState {

    val journey: JourneyUiState get() = ui.value

    override val pair: StationPair get() = ui.value.pair

    override val pickableIds: Set<String> get() = ids.value

    override fun fill(stationId: String, end: PairEnd): Boolean = viewModel.fill(stationId, end)

    override fun setPair(fromId: String, toId: String): Boolean = viewModel.fillPair(fromId, toId)

    override fun swap() = viewModel.onSwap()

    override fun reset() = viewModel.resetPair()
}

/** Temukan's route mode, on the same [JourneyViewModel] Cek Tarif runs on. */
class RouteFinderImpl @Inject constructor() : RouteFinder {

    @Composable
    override fun rememberState(): RouteFinderState {
        val viewModel = hiltViewModel<JourneyViewModel, JourneyViewModel.Factory>(
            key = ROUTE_FINDER_KEY,
            creationCallback = { factory -> factory.create(Route.Otw()) },
        )
        val ui = viewModel.state.collectAsStateWithLifecycle()
        val ids = viewModel.pickableIds.collectAsStateWithLifecycle()
        LifecycleResumeEffect(viewModel) {
            viewModel.onResume()
            onPauseOrDispose { }
        }
        return remember(viewModel) { RouteFinderStateImpl(viewModel, ui, ids) }
    }

    @Composable
    override fun Selector(
        state: RouteFinderState,
        armed: PairEnd?,
        query: String,
        onQueryChange: (String) -> Unit,
        onArm: (PairEnd) -> Unit,
        onCancel: () -> Unit,
        onClose: () -> Unit,
        fold: RouteFold?,
        modifier: Modifier,
    ) {
        val impl = state as RouteFinderStateImpl
        val journey = impl.journey
        val origin = journey.origin
        val destination = journey.destination
        val now = rememberJakartaNow().atZone(JAKARTA).toInstant()
        if (fold == null || origin == null || destination == null) {
            RouteCard(
                origin = origin,
                destination = destination,
                armed = armed,
                query = query,
                onQueryChange = onQueryChange,
                onArm = onArm,
                onSwap = impl::swap,
                onClose = onClose,
                modifier = modifier,
            )
            return
        }
        FoldingRouteCard(
            origin = origin,
            destination = destination,
            armed = armed,
            query = query,
            onQueryChange = onQueryChange,
            onArm = onArm,
            onSwap = impl::swap,
            onClose = onClose,
            footer = {
                // Android's criteria chips until P6 ports the web's attached bar.
                CriteriaBar(
                    criteria = journey.criteria,
                    now = now,
                    onChange = impl.viewModel::onCriteriaChange,
                    modifier = Modifier
                        .background(Stone100)
                        .padding(start = 12.dp, end = 12.dp, bottom = 12.dp),
                )
            },
            criteria = journey.criteria,
            now = now,
            accent = accentOf(journey),
            scrolled = fold.scrolled,
            onDistance = fold.onDistance,
            onExpand = fold.onExpand,
            modifier = modifier,
        )
    }

    @Composable
    override fun Answer(state: RouteFinderState, modifier: Modifier) {
        val impl = state as RouteFinderStateImpl
        val viewModel = impl.viewModel
        val journey = impl.journey
        val picker by viewModel.picker.collectAsStateWithLifecycle()
        val pickerText by viewModel.pickerText.collectAsStateWithLifecycle()
        val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
        val navigator = LocalNavigator.current
        val fromId = journey.pair.fromId
        val toId = journey.pair.toId

        FarePanel(
            state = journey,
            picker = picker,
            pickerText = pickerText,
            now = rememberJakartaNow().atZone(JAKARTA).toInstant(),
            fields = false,
            actions = viewModel.panelActions(
                onSelectJourney = { picked ->
                    if (fromId != null && toId != null) {
                        navigator.goTo(tripRoute(fromId, toId, picked, journey.criteria))
                    }
                },
            ),
            modifier = modifier,
            footer = {
                if (fromId != null && toId != null) {
                    Row(
                        modifier = Modifier
                            .padding(top = 16.dp)
                            .height(IntrinsicSize.Min),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OpenFarePage(
                            onClick = {
                                val params = journey.criteria.toLinkParams()
                                navigator.goTo(
                                    Route.Otw(
                                        fromId = fromId,
                                        toId = toId,
                                        paymentMethod = params.paymentMethod,
                                        at = params.at,
                                        modes = params.modes,
                                        walking = params.walking,
                                    ),
                                )
                            },
                            modifier = Modifier.weight(1f),
                        )
                        routeSaved?.let { saved -> SaveRouteSquare(saved = saved, onClick = viewModel::onToggleSaveRoute) }
                    }
                }
            },
        )
    }
}

/** The folded card's arrow: the answer's first ridden line, as the fare sheet's folded box. */
private fun accentOf(journey: JourneyUiState): Color {
    val ride = (journey.trip as? TripState.Loaded)?.answer?.journeys?.firstOrNull()
        ?.legs?.firstNotNullOfOrNull { it as? JourneyLeg.Ride }
    return lineColorOf(ride?.let { journey.lines[it.line]?.colorCode })
}

/** "Buka halaman tarif": the pair on Cek Tarif, the page a pair is shared from. */
@Composable
private fun OpenFarePage(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier = modifier
            .background(Stone100, shape)
            .border(2.dp, BoxOutline, shape)
            .clip(shape)
            .clickable(role = Role.Button, onClick = onClick)
            // px-4 py-3 inside a 2px border, which on web adds to the size.
            .padding(horizontal = 18.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = stringResource(R.string.journey_route_open_fare),
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        )
        Icon(imageVector = CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onBackground)
    }
}

/** The pin beside it, a 52dp square: the web's `SaveRouteButton` with the search page's class. */
@Composable
private fun SaveRouteSquare(saved: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    val haptics = LocalHapticFeedback.current
    val description = stringResource(if (saved) R.string.journey_unsave_route else R.string.journey_save_route)
    Box(
        modifier = Modifier
            .width(52.dp)
            .fillMaxHeight()
            .background(Stone100, shape)
            .border(2.dp, BoxOutline, shape)
            .clip(shape)
            .clickable(role = Role.Button) {
                haptics.performHapticFeedback(if (saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
                onClick()
            }
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = if (saved) CommuteIcons.Pinned else CommuteIcons.Pin,
            contentDescription = null,
            modifier = Modifier.size(24.dp),
            tint = MaterialTheme.colorScheme.onBackground,
        )
    }
}
