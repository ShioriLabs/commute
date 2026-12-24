package id.shiorilabs.commute.feature.trip.presentation

import androidx.compose.ui.tooling.preview.Preview
import id.shiorilabs.commute.core.tripcopy.R as CopyR
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.TABULAR
import androidx.compose.runtime.setValue
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.Instant
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.trip.TripStop
import id.shiorilabs.commute.core.trip.RiderAction
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.trip.headline
import id.shiorilabs.commute.core.trip.laterDepartures
import id.shiorilabs.commute.core.trip.TripPhase
import id.shiorilabs.commute.core.ui.components.CommuteCloseButton
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.CommuteButton
import id.shiorilabs.commute.core.ui.components.CommuteButtonVariant
import id.shiorilabs.commute.core.ui.components.SectionLabel
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Slate100
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.time.rememberNow
import id.shiorilabs.commute.feature.trip.ActiveTrip
import id.shiorilabs.commute.feature.trip.TripReminder
import id.shiorilabs.commute.feature.trip.R

/**
 * The trip being followed, live: what to do next, how the position is known, and every stop of
 * every ride marked passed, here or ahead. Reads the stored trip, so it works offline.
 */
@Composable
fun ActiveTripScreen(innerPadding: PaddingValues, viewModel: ActiveTripViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val manualMarks by viewModel.manualMarks.collectAsStateWithLifecycle()
    val platformMarks by viewModel.platformMarks.collectAsStateWithLifecycle()
    val boardPages by viewModel.boardPages.collectAsStateWithLifecycle()
    val pidsDiagram by viewModel.pidsDiagram.collectAsStateWithLifecycle()
    // Read by the strip alone: it changes twice a second, and the page would recompose with it.
    val motion = viewModel.motion.collectAsStateWithLifecycle()
    val yishunPids by viewModel.yishunPids.collectAsStateWithLifecycle()
    val upload by viewModel.upload.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    // The same style until a setting changes it: a new one each time would redraw the board.
    val pidsStyle = remember(yishunPids, pidsDiagram, boardPages) {
        if (yishunPids) PidsStyle.Yishun else PidsStyle.BekasiRailway(diagram = pidsDiagram, pages = boardPages)
    }

    ActiveTripContent(
        state = state,
        innerPadding = innerPadding,
        onClose = navigator::pop,
        onStop = viewModel::stop,
        onSay = viewModel::say,
        onReminder = viewModel::setReminder,
        onDetails = { trip -> navigator.goTo(trip.origin) },
        onNameHidden = viewModel::onBoardNameHidden,
        onOpenStation = { stop -> navigator.goTo(Route.Station(stop.id, title = stop.name)) },
        onRouteBack = { origin -> navigator.goTo(Route.Otw(fromId = origin.toId, toId = origin.fromId)) },
        // The map draws the running trip, the rider on it.
        onOpenMap = { navigator.goTo(Route.Map()) },
        manualMarks = manualMarks,
        platformMarks = platformMarks,
        onMark = viewModel::mark,
        motion = motion::value,
        pidsStyle = pidsStyle,
        upload = upload,
        onUpload = viewModel::upload,
        onPrivacyPolicy = { navigator.goTo(Route.SettingsPrivacyPolicy) },
    )
}

private val PageBackground: Color
    @Composable get() = MaterialTheme.colorScheme.surfaceContainerLowest

@Composable
private fun ActiveTripContent(
    state: ActiveTripUiState,
    innerPadding: PaddingValues,
    onClose: () -> Unit,
    onStop: () -> Unit,
    onSay: (RiderAction) -> Unit,
    onReminder: (TripReminder) -> Unit,
    onDetails: (ActiveTrip) -> Unit,
    onNameHidden: (Boolean) -> Unit,
    onOpenStation: (TripStop) -> Unit,
    onRouteBack: (Route.Trip) -> Unit,
    onOpenMap: () -> Unit = {},
    manualMarks: Boolean = false,
    platformMarks: Boolean = false,
    onMark: (MarkKind, Pids) -> Unit = { _, _ -> },
    /** "Kecepatan IMU"'s strip, read only where it's drawn. */
    motion: () -> MotionStripState? = { null },
    pidsStyle: PidsStyle = PidsStyle.BekasiRailway(),
    upload: TripUploadState = TripUploadState.IDLE,
    onUpload: () -> Unit = {},
    onPrivacyPolicy: () -> Unit = {},
) {
    val trip = state.trip
    val markRows = if (trip != null) markRows(manual = manualMarks, platform = platformMarks) else emptyList()
    val marking = markRows.isNotEmpty()
    val context = LocalContext.current
    val density = LocalDensity.current
    // The marks' bar and the motion strip under the page, with the system bar when they sit on it.
    var overlayHeight by remember { mutableStateOf(0.dp) }
    val copy = remember(context, state.lines) { TripCopy(context.resources, state.lines) }
    // The board's minutes count down between the trip's own updates.
    val now = rememberNow(CLOCK_TICK_MILLIS)

    // The app's trip bar, over the page, folds the big name into itself once the name has
    // scrolled up under it: past the list's top edge, where the bar ends.
    var listTop by remember { mutableFloatStateOf(0f) }
    var nameBottom by remember { mutableFloatStateOf(Float.POSITIVE_INFINITY) }
    val nameHidden by remember { derivedStateOf { nameBottom <= listTop } }
    LaunchedEffect(nameHidden) { onNameHidden(nameHidden) }
    DisposableEffect(Unit) { onDispose { onNameHidden(false) } }

    Box(modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(PageBackground)
                .onGloballyPositioned { listTop = it.positionInRoot().y },
            // Clear of the marks' bar and the motion strip, while they're up, as of the system bar.
            contentPadding = PaddingValues(bottom = maxOf(innerPadding.calculateBottomPadding(), overlayHeight) + 32.dp),
        ) {
            if (trip == null) {
                val finished = state.finished
                if (finished == null) {
                    item(key = "finished") { Finished(innerPadding, onClose) }
                } else {
                    item(key = "done") {
                        TripFinished(
                            finished = finished,
                            lines = state.lines,
                            copy = copy,
                            topInset = innerPadding.calculateTopPadding(),
                            onClose = onClose,
                            onOpenStation = onOpenStation,
                            onRouteBack = { onRouteBack(finished.trip.origin) },
                            upload = upload,
                            onUpload = onUpload,
                            onPrivacyPolicy = onPrivacyPolicy,
                        )
                    }
                }
                return@LazyColumn
            }
            val pids = trip.pids(now)
            item(key = "board") {
                PidsBoard(
                    style = pidsStyle,
                    pids = pids,
                    lines = state.lines,
                    stationLines = state.stationLines[pids.stationId].orEmpty(),
                    copy = copy,
                    source = copy.source(trip),
                    onNameMoved = { nameBottom = it },
                    strip = if (pidsStyle == PidsStyle.Yishun) trip.yishunStrip(pids, now) else null,
                    allStationLines = state.stationLines,
                )
            }
            // What would be boarded if this one were missed: only while waiting for a train, and a
            // snapshot of the plan, so it shrinks as the trains go rather than show one that has gone.
            val later = trip.state.headline(trip.plan).laterDepartures(now).take(NEXT_LISTED)
            if (later.isNotEmpty()) {
                item(key = "next-departures") {
                    NextDepartures(later, modifier = Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp))
                }
            }
            item(key = "actions") {
                Actions(trip, onStop, onSay, modifier = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp, bottom = 16.dp))
            }
            if (trip.state.phase != TripPhase.ARRIVED) {
                item(key = "reminder") {
                    ReminderButton(
                        reminder = trip.reminder,
                        onChange = onReminder,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
                    )
                }
            }
            if (!trip.state.hasLocation) {
                item(key = "no-location") {
                    NoticeBanner(
                        message = stringResource(if (state.tripFixesOff) R.string.trip_live_location_off else R.string.trip_live_no_location),
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
                    )
                }
            }
            item(key = "all-stops") {
                SectionLabel(
                    text = stringResource(R.string.trip_live_all_stops),
                    modifier = Modifier.padding(start = 32.dp, end = 32.dp, bottom = 12.dp),
                )
            }
            tripSteps(trip, state.lines, copy, now)
            item(key = "details") {
                DetailsRow(
                    text = stringResource(R.string.trip_live_details),
                    onClick = { onDetails(trip) },
                    modifier = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp),
                )
            }
            item(key = "map") {
                DetailsRow(
                    text = stringResource(R.string.trip_live_map),
                    onClick = onOpenMap,
                    modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp),
                )
            }
        }
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .onSizeChanged { overlayHeight = with(density) { it.height.toDp() } },
        ) {
            if (trip != null) {
                MotionStripSlot(motion, bottomInset = if (marking) 0.dp else innerPadding.calculateBottomPadding())
            }
            if (marking) {
                MarkBar(
                    rows = markRows,
                    bottomInset = innerPadding.calculateBottomPadding(),
                    onMark = { kind -> trip?.let { onMark(kind, it.pids(Instant.now())) } },
                )
            }
        }
    }
}

/** The motion strip, when there is one: its own scope, so its twice-a-second readout recomposes only it. */
@Composable
private fun MotionStripSlot(motion: () -> MotionStripState?, bottomInset: Dp) {
    val state = motion() ?: return
    MotionStrip(state = state, bottomInset = bottomInset)
}

/** Often enough that "2" turns into "1" about when it should. */
internal const val CLOCK_TICK_MILLIS = 15_000L

/**
 * What the rider can tell the trip: the next step ("Udah naik", "Udah turun") as the pink button
 * when there is one, and stopping as the slate one beside it, as the station page sets its
 * timetable beside "OTW Ke Sini".
 */
@Composable
private fun Actions(trip: ActiveTrip, onStop: () -> Unit, onSay: (RiderAction) -> Unit, modifier: Modifier = Modifier) {
    val ride = trip.plan.ride(trip.state.legIndex)
    val nearEnd = trip.state.phase == TripPhase.RIDING && trip.state.position >= ride.lastIndex - 1
    val next = when {
        trip.state.phase == TripPhase.WAITING_TO_BOARD -> CopyR.string.trip_action_boarded to RiderAction.BOARDED
        nearEnd -> CopyR.string.trip_action_alighted to RiderAction.ALIGHTED
        else -> null
    }
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        next?.let { (text, action) ->
            CommuteButton(
                text = stringResource(text),
                onClick = { onSay(action) },
                modifier = Modifier.weight(1f).fillMaxHeight(),
                leadingIcon = CommuteIcons.Check,
            )
        }
        CommuteButton(
            text = stringResource(CopyR.string.trip_action_stop),
            onClick = onStop,
            modifier = (if (next == null) Modifier.weight(1f) else Modifier).fillMaxHeight(),
            variant = CommuteButtonVariant.Secondary,
            leadingIcon = CommuteIcons.Close,
        )
    }
}

internal val ActionShape = RoundedCornerShape(12.dp)

/** A way off the trip (the journey's own page, the map), as a row like the app's other links. */
@Composable
private fun DetailsRow(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(ActionShape)
            .background(Slate100)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = text,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
            color = Slate900,
        )
        Icon(imageVector = CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate400)
    }
}

@Composable
private fun Finished(innerPadding: PaddingValues, onClose: () -> Unit) {
    Column(
        modifier = Modifier
            .padding(top = innerPadding.calculateTopPadding())
            .padding(start = 32.dp, top = 32.dp, end = 32.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
            Text(
                text = stringResource(R.string.trip_live_finished),
                modifier = Modifier
                    .weight(1f)
                    .semantics { heading() },
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
            )
            CommuteCloseButton(onClick = onClose, contentDescription = stringResource(R.string.trip_live_close))
        }
        Text(
            text = stringResource(R.string.trip_live_finished_detail),
            modifier = Modifier.padding(top = 8.dp),
            style = MaterialTheme.typography.bodyMedium,
            color = Slate500,
        )
    }
}

/** Later trains listed under the board: enough to see whether a miss costs five minutes or twenty. */
private const val NEXT_LISTED = 4

/** The trains after the one being waited for, so a rider knows what they would board before they miss it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NextDepartures(times: List<Instant>, modifier: Modifier = Modifier) {
    val heading = stringResource(R.string.trip_live_next_departures)
    // One sentence for a screen reader, not a heading and then each time on its own.
    val description = heading + ": " + times.joinToString(", ") { formatClock(it) }
    Column(
        modifier = modifier.semantics(mergeDescendants = true) { contentDescription = description },
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = heading,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = Slate500,
        )
        // Wraps under a big font or on a narrow screen rather than squeezing the last time.
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            times.forEach { time ->
                Text(
                    text = formatClock(time),
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(Slate100)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.titleMedium.merge(fontFeatureSettings = TABULAR),
                    fontWeight = FontWeight.Bold,
                    color = Slate900,
                    softWrap = false,
                )
            }
        }
    }
}

@Preview(showBackground = true, heightDp = 1400)
@Composable
private fun ActiveTripRidingPreview() {
    CommutePreviewScaffold {
        ActiveTripContent(
            state = ActiveTripUiState(
                trip = TripPreviewData.riding(),
                lines = TripPreviewData.lines,
                stationLines = TripPreviewData.stationLines,
            ),
            innerPadding = PaddingValues(),
            onClose = {},
            onStop = {},
            onSay = {},
            onReminder = {},
            onDetails = {},
            onNameHidden = {},
            onOpenStation = {},
            onRouteBack = {},
        )
    }
}

@Preview(showBackground = true, heightDp = 1400)
@Composable
private fun ActiveTripWaitingPreview() {
    CommutePreviewScaffold {
        ActiveTripContent(
            state = ActiveTripUiState(
                trip = TripPreviewData.waiting(),
                lines = TripPreviewData.lines,
                stationLines = TripPreviewData.stationLines,
            ),
            innerPadding = PaddingValues(),
            onClose = {},
            onStop = {},
            onSay = {},
            onReminder = {},
            onDetails = {},
            onNameHidden = {},
            onOpenStation = {},
            onRouteBack = {},
            pidsStyle = PidsStyle.Yishun,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ActiveTripGonePreview() {
    CommutePreviewScaffold {
        ActiveTripContent(
            state = ActiveTripUiState(trip = null),
            innerPadding = PaddingValues(),
            onClose = {},
            onStop = {},
            onSay = {},
            onReminder = {},
            onDetails = {},
            onNameHidden = {},
            onOpenStation = {},
            onRouteBack = {},
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun NextDeparturesPreview() {
    val now = Instant.now()
    CommutePreviewScaffold {
        NextDepartures(times = List(4) { now.plusSeconds((it + 1) * 12 * 60L) }, modifier = Modifier.padding(16.dp))
    }
}
