package id.shiorilabs.commute.feature.journey.presentation

import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.components.ConfirmUnpinDialog
import id.shiorilabs.commute.core.ui.components.rememberLineInk
import id.shiorilabs.commute.core.ui.ext.insetRing
import id.shiorilabs.commute.core.ui.theme.Paper
import kotlin.math.abs
import java.time.Instant
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.journey.presentation.components.MapFareChipGhost
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Offset
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import id.shiorilabs.commute.feature.journey.presentation.components.OtwShortcuts
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.journeyKey
import id.shiorilabs.commute.feature.journey.domain.fareShareUrl
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.LocalTintedBoxes
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import id.shiorilabs.commute.core.ui.sheet.LocalDetailSheetHost
import id.shiorilabs.commute.core.ui.sheet.DetailSheetHost
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import androidx.compose.ui.unit.sp
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.remember
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.Icon
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.fillMaxSize
import id.shiorilabs.commute.feature.journey.presentation.components.MapFareChipBody
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.ui.components.CommuteCloseButton
import id.shiorilabs.commute.core.ui.ext.shadowXl
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.time.rememberJakartaNow
import id.shiorilabs.commute.feature.card.api.CardFareCheck
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.formatRupiah
import id.shiorilabs.commute.feature.journey.presentation.components.RecentRoutes
import id.shiorilabs.commute.feature.journey.presentation.components.SaveRoutePlate
import id.shiorilabs.commute.feature.journey.presentation.trip.TripContent
import id.shiorilabs.commute.feature.journey.presentation.trip.TripPageState
import id.shiorilabs.commute.feature.journey.presentation.trip.TripViewModel
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute
import javax.inject.Inject

/** Keys the map's planner apart from any other ViewModel on the map's entry. */
private const val MAP_ROUTE_KEY = "map-route"

/**
 * The planner and the trip page in the map's sheet. The planner's ViewModel lives as long as the map
 * does, so folding the sheet away to the chip and back keeps the pair, the settings and the answer.
 */
class MapRouteSheetImpl @Inject constructor(private val cardFareCheck: CardFareCheck) : MapRouteSheet {

    @Composable
    override fun Content(
        fromId: String?,
        toId: String?,
        journey: Route.Trip?,
        onPairChange: (fromId: String?, toId: String?) -> Unit,
        onOpenJourney: (Route.Trip) -> Unit,
        onCloseJourney: () -> Unit,
        onShown: (MapRouteShown) -> Unit,
        onPickOnMap: (PairEnd) -> Unit,
        onTripStarted: () -> Unit,
        onClose: () -> Unit,
        modifier: Modifier,
        morph: MapChipMorph?,
    ) {
        val viewModel = hiltViewModel<JourneyViewModel, JourneyViewModel.Factory>(
            key = MAP_ROUTE_KEY,
            creationCallback = { factory -> factory.create(Route.Otw(fromId = fromId, toId = toId)) },
        )
        val pairChange by rememberUpdatedState(onPairChange)
        val shown by rememberUpdatedState(onShown)
        LaunchedEffect(viewModel, fromId, toId) { viewModel.setPair(fromId, toId) }
        LaunchedEffect(viewModel) { viewModel.riderPairs.collect { pairChange(it.fromId, it.toId) } }
        LifecycleResumeEffect(viewModel) {
            viewModel.onResume()
            onPauseOrDispose { }
        }
        val state by viewModel.state.collectAsStateWithLifecycle()
        val answeredPair by viewModel.answeredPair.collectAsStateWithLifecycle()
        val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()
        ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)

        if (journey == null) {
            // The first option, once the answer on screen is this pair's.
            val first = (state.trip as? TripState.Loaded)?.answer?.journeys?.firstOrNull()?.takeIf { answeredPair == state.pair }
            val reported = MapRouteShown(state.pair.fromId, state.pair.toId, state.origin?.name, state.destination?.name, first)
            LaunchedEffect(reported) { shown(reported) }
            val host = LocalDetailSheetHost.current
            if (host != null) {
                CompositionLocalProvider(LocalChipMorph provides morph) {
                    OtwSheet(host, viewModel, state, first, onOpenJourney, onPickOnMap)
                }
            } else {
                PlannerPage(
                    viewModel = viewModel,
                    state = state,
                    onOpenJourney = onOpenJourney,
                    onPickOnMap = onPickOnMap,
                    onClose = onClose,
                    modifier = modifier,
                )
            }
        } else {
            key(journey) {
                JourneyPage(
                    route = journey,
                    fromName = state.origin?.name,
                    toName = state.destination?.name,
                    onShown = { shown(it) },
                    onBack = onCloseJourney,
                    onTripStarted = onTripStarted,
                    onClose = onClose,
                    modifier = modifier,
                )
            }
        }
    }

    /**
     * The web's `MapFareSheet` on the phone's map: its header ("OTW", the page's save and share
     * fading in over the rise's second half, the close) floats over the map in the shown route's
     * colours, or the brand's; save and share dock above the sheet once there is a pair. Its boxes
     * take the tint, and an empty pair offers [OtwShortcuts].
     */
    @Composable
    private fun OtwSheet(
        host: DetailSheetHost,
        viewModel: JourneyViewModel,
        state: JourneyUiState,
        first: Journey?,
        onOpenJourney: (Route.Trip) -> Unit,
        onPickOnMap: (PairEnd) -> Unit,
    ) {
        val picker by viewModel.picker.collectAsStateWithLifecycle()
        val pickerText by viewModel.pickerText.collectAsStateWithLifecycle()
        val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
        val shortcuts by viewModel.otwShortcuts.collectAsStateWithLifecycle()
        val context = LocalContext.current
        val shareTitle = stringResource(R.string.journey_share_title)
        val fromId = state.pair.fromId
        val toId = state.pair.toId
        val hasPair = fromId != null && toId != null && fromId != toId
        // The shown journey's ridden lines, a colour once per run of it.
        val tints = remember(first, state.lines) {
            val colours = mutableListOf<String>()
            first?.rides?.forEach { ride ->
                val colour = state.lines[ride.line]?.colorCode
                if (colour != null && colours.lastOrNull() != colour) colours += colour
            }
            colours.ifEmpty { listOf(BRAND_TINT) }
        }
        val shareUrl = fareShareUrl(fromId, toId, state.criteria, first?.let(::journeyKey))
        val share: (() -> Unit)? = shareUrl?.let { url ->
            {
                val send = Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, url)
                    .putExtra(Intent.EXTRA_TITLE, shareTitle)
                context.startActivity(Intent.createChooser(send, shareTitle))
            }
        }
        val saved = routeSaved.takeIf { hasPair }

        host.Sheet(
            tints = tints,
            pageMode = false,
            header = { close ->
                OtwSheetHeader(
                    tints = tints,
                    saved = saved,
                    onToggleSave = viewModel::onToggleSaveRoute,
                    onShare = share,
                    onClose = close,
                )
            },
            dock = if (hasPair) {
                {
                    // flex gap-2 justify-end
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        saved?.let { DockSaveButton(it, viewModel::onToggleSaveRoute) }
                        share?.let { DockShareButton(it) }
                    }
                }
            } else {
                null
            },
        ) {
            val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 32.dp
            // px-4 pb-8, the boxes tinted.
            CompositionLocalProvider(LocalTintedBoxes provides true) {
                Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(start = 16.dp, end = 16.dp, bottom = bottom),
                ) {
                    FarePanel(
                        state = state,
                        picker = picker,
                        pickerText = pickerText,
                        now = rememberJakartaNow().atZone(JAKARTA).toInstant(),
                        actions = viewModel.panelActions(
                            onSelectJourney = { journey ->
                                if (fromId != null && toId != null) onOpenJourney(tripRoute(fromId, toId, journey, state.criteria))
                            },
                            onPickOnMap = onPickOnMap,
                        ),
                        empty = {
                            OtwShortcuts(
                                routes = shortcuts,
                                hasOrigin = state.origin != null,
                                onPickOnMap = onPickOnMap,
                                onPick = viewModel::onOpenRecent,
                            )
                        },
                    )
                }
            }
        }
    }

    @Composable
    private fun PlannerPage(
        viewModel: JourneyViewModel,
        state: JourneyUiState,
        onOpenJourney: (Route.Trip) -> Unit,
        onPickOnMap: (PairEnd) -> Unit,
        onClose: () -> Unit,
        modifier: Modifier,
    ) {
        val picker by viewModel.picker.collectAsStateWithLifecycle()
        val pickerText by viewModel.pickerText.collectAsStateWithLifecycle()
        val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
        val recentRoutes by viewModel.recentRoutes.collectAsStateWithLifecycle()
        val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 32.dp

        Column(modifier = modifier.verticalScroll(rememberScrollState())) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 32.dp, top = 32.dp, end = 32.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.journey_map_sheet_title),
                    modifier = Modifier
                        .weight(1f)
                        .semantics { heading() },
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
                CommuteCloseButton(onClick = onClose, contentDescription = stringResource(R.string.journey_map_sheet_close))
            }
            FarePanel(
                state = state,
                picker = picker,
                pickerText = pickerText,
                showEmptyHint = recentRoutes.isEmpty(),
                now = rememberJakartaNow().atZone(JAKARTA).toInstant(),
                actions = viewModel.panelActions(
                    onSelectJourney = { journey ->
                        val fromId = state.pair.fromId
                        val toId = state.pair.toId
                        if (fromId != null && toId != null) onOpenJourney(tripRoute(fromId, toId, journey, state.criteria))
                    },
                    onPickOnMap = onPickOnMap,
                ),
                modifier = Modifier.padding(horizontal = 16.dp),
                footer = {
                    routeSaved?.let { saved ->
                        SaveRoutePlate(saved = saved, onClick = viewModel::onToggleSaveRoute, modifier = Modifier.padding(top = 16.dp))
                    }
                },
            )
            if (state.pair.fromId == null || state.pair.toId == null) {
                RecentRoutes(
                    routes = recentRoutes,
                    onOpen = viewModel::onOpenRecent,
                    onTogglePin = viewModel::onToggleRecentRoute,
                    onClear = viewModel::onClearRecentRoutes,
                    modifier = Modifier.padding(start = 32.dp, top = 24.dp, end = 32.dp),
                )
            }
            Box(Modifier.padding(bottom = bottom))
        }
    }

    @Composable
    private fun JourneyPage(
        route: Route.Trip,
        fromName: String?,
        toName: String?,
        onShown: (MapRouteShown) -> Unit,
        onBack: () -> Unit,
        onTripStarted: () -> Unit,
        onClose: () -> Unit,
        modifier: Modifier,
    ) {
        // One per journey shown, in the map's own store: back to the options and in again keeps it.
        val viewModel = hiltViewModel<TripViewModel, TripViewModel.Factory>(
            key = "map-trip:${route.journeyKey}:${route.boardingClock}",
            creationCallback = { factory -> factory.create(route) },
        )
        val state by viewModel.state.collectAsStateWithLifecycle()
        val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
        val tripStart by viewModel.tripStart.collectAsStateWithLifecycle()
        val tripAsksLocation by viewModel.tripAsksLocation.collectAsStateWithLifecycle()
        val cardFare by viewModel.cardFare.collectAsStateWithLifecycle()
        val navigator = LocalNavigator.current
        val context = LocalContext.current
        val shareTitle = stringResource(R.string.journey_share_title)
        val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()
        ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)

        val journey = (state.trip as? TripPageState.Loaded)?.journey
        val reported = MapRouteShown(route.fromId, route.toId, fromName, toName, journey)
        LaunchedEffect(reported) { onShown(reported) }

        Box(modifier) {
            TripContent(
                state = state,
                innerPadding = PaddingValues(),
                routeSaved = routeSaved,
                onToggleSaveRoute = viewModel::onToggleSaveRoute,
                tripStart = tripStart,
                tripAsksLocation = tripAsksLocation,
                cardFare = cardFare,
                cardFareCheck = cardFareCheck,
                onStartTrip = {
                    viewModel.startTrip()
                    onTripStarted()
                },
                onOpenTrip = { navigator.goTo(Route.ActiveTrip) },
                onPickDeparture = viewModel::onPickDeparture,
                onRetry = viewModel::retry,
                onClose = onClose,
                onSeeOptions = onBack,
                onBack = onBack,
                onShare = { url ->
                    val send = Intent(Intent.ACTION_SEND)
                        .setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, url)
                        .putExtra(Intent.EXTRA_TITLE, shareTitle)
                    context.startActivity(Intent.createChooser(send, shareTitle))
                },
            )
        }
    }

    @Composable
    override fun Chip(
        shown: MapRouteShown,
        onOpen: () -> Unit,
        onClear: () -> Unit,
        modifier: Modifier,
        morph: MapChipMorph?,
        onSeeRoute: () -> Unit,
        onDragStart: () -> Unit,
        onDragMove: (risenPx: Float) -> Unit,
        onDragEnd: (velocity: Float) -> Unit,
    ) {
        val chip = chipInputs(shown)
        val shape = RoundedCornerShape(24.dp)
        // Where the card, its names and its X stand, for the ghost and for where a drag starts.
        val rects = remember { ChipRects() }
        val leave = {
            morph?.chipCard = rects.card
            morph?.chipPair = rects.pair
        }
        val opened = {
            leave()
            onOpen()
        }
        val seeRoute = {
            leave()
            onSeeRoute()
        }
        val start by rememberUpdatedState(onDragStart)
        val move by rememberUpdatedState(onDragMove)
        val end by rememberUpdatedState(onDragEnd)
        // bg-white rounded-3xl shadow-xl overflow-hidden
        Box(
            modifier
                .onGloballyPositioned { rects.card = it.rootRect() }
                .pointerInput(Unit) {
                    val slop = DRAG_START.toPx()
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        val card = rects.card
                        val clear = rects.clear
                        if (card != null && clear != null && clear.contains(card.topLeft + down.position)) return@awaitEachGesture
                        val tracker = VelocityTracker()
                        tracker.addPosition(down.uptimeMillis, down.position)
                        var active = false
                        try {
                            while (true) {
                                val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                                tracker.addPosition(change.uptimeMillis, change.position)
                                val dy = change.position.y - down.position.y
                                if (!change.pressed) {
                                    if (active) {
                                        change.consume()
                                        active = false
                                        end(tracker.calculateVelocity().y)
                                    }
                                    break
                                }
                                if (!active) {
                                    if (dy < -slop) {
                                        active = true
                                        change.consume()
                                        leave()
                                        start()
                                        move(-dy)
                                    } else if (abs(dy) > slop) {
                                        break
                                    }
                                } else {
                                    change.consume()
                                    move(-dy)
                                }
                            }
                        } finally {
                            if (active) end(0f)
                        }
                    }
                }
                .shadowXl(shape)
                .clip(shape)
                .background(MaterialTheme.colorScheme.surfaceContainerLowest),
        ) {
            MapFareChipBody(
                fromName = chip.fromName,
                toName = chip.toName,
                journey = chip.journey,
                lines = chip.lines,
                isLoading = chip.isLoading,
                hasError = chip.hasError,
                now = chip.now,
                onOpen = opened,
                onSeeRoute = seeRoute,
                onClear = onClear,
                pairModifier = Modifier.onGloballyPositioned { rects.pair = it.rootRect() },
                clearModifier = Modifier.onGloballyPositioned { rects.clear = it.rootRect() },
            )
        }
    }

    @Composable
    override fun ChipGhost(shown: MapRouteShown, morph: MapChipMorph) {
        val showing by remember(morph) { derivedStateOf { morph.morphing() } }
        if (!showing) return
        val chip = chipInputs(shown)
        Box(
            Modifier
                .fillMaxSize()
                .clearAndSetSemantics {},
        ) {
            MapFareChipGhost(
                morph = morph,
                fromName = chip.fromName,
                toName = chip.toName,
                journey = chip.journey,
                lines = chip.lines,
                isLoading = chip.isLoading,
                hasError = chip.hasError,
                now = chip.now,
                criteria = chip.criteria,
            )
        }
    }

    /** What the chip and its ghost show: the planner's own answer, as the sheet's. */
    @Composable
    private fun chipInputs(shown: MapRouteShown): ChipInputs {
        // The planner's own, as the sheet's: its line dictionary and whether its answer is in.
        val viewModel = hiltViewModel<JourneyViewModel, JourneyViewModel.Factory>(
            key = MAP_ROUTE_KEY,
            creationCallback = { factory -> factory.create(Route.Otw(fromId = shown.fromId, toId = shown.toId)) },
        )
        LaunchedEffect(viewModel, shown.fromId, shown.toId) { viewModel.setPair(shown.fromId, shown.toId) }
        val state by viewModel.state.collectAsStateWithLifecycle()
        val answeredPair by viewModel.answeredPair.collectAsStateWithLifecycle()
        val trip = state.trip
        val current = answeredPair == state.pair
        val first = (trip as? TripState.Loaded)?.answer?.journeys?.firstOrNull()?.takeIf { current }
        return ChipInputs(
            fromName = shown.fromName ?: state.origin?.name,
            toName = shown.toName ?: state.destination?.name,
            journey = shown.journey ?: first,
            lines = state.lines,
            isLoading = trip is TripState.Loading || (trip is TripState.Loaded && !current),
            hasError = trip !is TripState.Idle && trip !is TripState.Loading && trip !is TripState.Loaded,
            now = rememberJakartaNow().atZone(JAKARTA).toInstant(),
            criteria = state.criteria,
        )
    }
}

/** How far up a press must go before it drags the sheet: the web's DRAG_START_PX. */
private val DRAG_START = 8.dp

private class ChipRects {
    var card: Rect? = null
    var pair: Rect? = null
    var clear: Rect? = null
}

private class ChipInputs(
    val fromName: String?,
    val toName: String?,
    val journey: Journey?,
    val lines: Map<String, LineInfo>,
    val isLoading: Boolean,
    val hasError: Boolean,
    val now: Instant,
    val criteria: JourneyCriteria,
)

/** Where this stands in the root, unclipped. */
private fun LayoutCoordinates.rootRect(): Rect {
    val at = positionInRoot()
    return Rect(at, androidx.compose.ui.geometry.Size(size.width.toFloat(), size.height.toFloat()))
}

/** Keep in step with the brand colour: the OTW sheet's tint until a route is drawn. */
private const val BRAND_TINT = "#F55875"

/**
 * The OTW sheet's floating header: "OTW" in the tint's ink, sliding 8 dp in as the sheet rises; the
 * page's save and share (36 dp, 24 dp icons) faded in over the rise's second half and inert until
 * the sheet has settled full; and the close (36 dp, a 20 dp X).
 */
@Composable
private fun OtwSheetHeader(
    tints: List<String>,
    saved: Boolean?,
    onToggleSave: () -> Unit,
    onShare: (() -> Unit)?,
    onClose: () -> Unit,
) {
    val chrome = LocalSheetChrome.current
    val ink = rememberLineInk(tints)
    // flex items-center justify-between gap-3
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // floating-header-lead floating-name-ink flex-1 min-w-0 font-bold text-xl
        Text(
            text = stringResource(R.string.journey_map_sheet_title),
            modifier = Modifier
                .weight(1f)
                .graphicsLayer { translationX = (chrome?.progress?.invoke() ?: 0f) * 8.dp.toPx() }
                .semantics { heading() },
            style = MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, lineHeight = 25.sp),
            fontWeight = FontWeight.Bold,
            color = ink,
        )
        if (saved != null || onShare != null) {
            val settled = chrome?.settledFull != false
            // flex gap-1 shrink-0, at 2p - 1
            Row(
                modifier = Modifier
                    .graphicsLayer { alpha = (2f * (chrome?.progress?.invoke() ?: 1f) - 1f).coerceIn(0f, 1f) }
                    .then(if (settled) Modifier else Modifier.inert()),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                saved?.let { HeaderSaveButton(it, onToggleSave) }
                onShare?.let { share ->
                    HeaderButton(onClick = share) {
                        Icon(CommuteIcons.Share, stringResource(R.string.journey_share_description), Modifier.size(24.dp), tint = Slate700)
                    }
                }
            }
        }
        HeaderButton(onClick = onClose) {
            Icon(CommuteIcons.Close, stringResource(R.string.journey_map_sheet_close), Modifier.size(20.dp), tint = Slate700)
        }
    }
}

/** HEADER_BUTTON: rounded-full w-9 h-9 text-slate-700. */
@Composable
private fun HeaderButton(onClick: () -> Unit, content: @Composable () -> Unit) {
    CommuteIconButton(onClick = onClick, modifier = Modifier.size(36.dp), content = content)
}

/** The web's `SaveRouteButton` in the header: the pin, filled once saved. */
@Composable
private fun HeaderSaveButton(saved: Boolean, onToggle: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    HeaderButton(
        onClick = {
            haptics.performHapticFeedback(if (saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
            onToggle()
        },
    ) {
        Icon(
            imageVector = if (saved) CommuteIcons.Pinned else CommuteIcons.Pin,
            contentDescription = stringResource(if (saved) R.string.journey_unsave_route else R.string.journey_save_route),
            modifier = Modifier.size(24.dp),
            tint = Slate700,
        )
    }
}

/** DOCK_PILL: rounded-full p-3 bg-white text-brand inset-ring-1 inset-ring-black/5, a 24 dp icon. */
@Composable
private fun DockPillButton(onClick: () -> Unit, icon: ImageVector, description: String) {
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(Paper)
            .insetRing(CircleShape, 0.05f)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(12.dp),
    ) {
        Icon(icon, description, Modifier.size(24.dp), tint = MaterialTheme.colorScheme.primary)
    }
}

@Composable
private fun DockSaveButton(saved: Boolean, onToggle: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    DockPillButton(
        onClick = {
            haptics.performHapticFeedback(if (saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
            onToggle()
        },
        icon = if (saved) CommuteIcons.Pinned else CommuteIcons.Pin,
        description = stringResource(if (saved) R.string.journey_unsave_route else R.string.journey_save_route),
    )
}

@Composable
private fun DockShareButton(onShare: () -> Unit) {
    DockPillButton(onClick = onShare, icon = CommuteIcons.Share, description = stringResource(R.string.journey_share_description))
}

/** HTML's `inert`: no taps reach it and it is out of the accessibility tree. */
private fun Modifier.inert(): Modifier =
    clearAndSetSemantics {}.pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) {
                awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
            }
        }
    }
