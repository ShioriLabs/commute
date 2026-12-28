package id.shiorilabs.commute.feature.saved.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.CommuteEmptyState
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.ext.KeepTopUntilDrawn
import id.shiorilabs.commute.core.ui.ext.RevealInsertedTop
import id.shiorilabs.commute.core.ui.ext.cardEntrance
import id.shiorilabs.commute.core.ui.ext.landedAboveTop
import id.shiorilabs.commute.core.ui.frost.FrostedTopChromeBackdrop
import id.shiorilabs.commute.core.ui.layout.TitleSlot
import id.shiorilabs.commute.core.ui.layout.stuckTitle
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.startup.HoldStartupWhile
import id.shiorilabs.commute.core.ui.time.rememberTimetableNow
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.card.api.CardRail
import id.shiorilabs.commute.feature.card.api.CardTap
import id.shiorilabs.commute.feature.journey.presentation.CommuteCard
import id.shiorilabs.commute.feature.journey.presentation.SavedRouteCard
import id.shiorilabs.commute.feature.map.presentation.MapCardThumbnail
import id.shiorilabs.commute.feature.map.presentation.MapHome
import id.shiorilabs.commute.feature.map.presentation.NearStation
import id.shiorilabs.commute.feature.saved.R
import id.shiorilabs.commute.feature.saved.presentation.components.ChevronPullIndicator
import id.shiorilabs.commute.feature.saved.presentation.components.HomeNavRail
import id.shiorilabs.commute.feature.saved.presentation.components.LandedAbovePill
import id.shiorilabs.commute.feature.saved.presentation.components.RefreshNoticeHost
import id.shiorilabs.commute.feature.saved.presentation.components.RouteTitle
import id.shiorilabs.commute.feature.saved.presentation.components.StationPlaceholder
import id.shiorilabs.commute.feature.saved.presentation.components.StationTimetable
import id.shiorilabs.commute.feature.saved.presentation.components.StationTitle
import id.shiorilabs.commute.feature.saved.presentation.nearby.MapNearbyList
import id.shiorilabs.commute.feature.saved.presentation.nearby.NearbyHeading
import id.shiorilabs.commute.feature.saved.presentation.nearby.NearbyPromptCard
import id.shiorilabs.commute.feature.saved.presentation.nearby.NearbyUiState
import id.shiorilabs.commute.feature.saved.presentation.nearby.NearbyViewModel
import id.shiorilabs.commute.feature.saved.presentation.nearby.nearbyDistance
import java.time.Instant
import java.time.LocalDateTime
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

@Composable
fun SavedStationsScreen(
    innerPadding: PaddingValues,
    savedRouteCard: SavedRouteCard,
    commuteCard: CommuteCard,
    cardTap: CardTap,
    /** Home on the map (Experimental): the feed goes into its sheet. Null for the list home. */
    mapHome: MapHome? = null,
    /** The map in home's map card. */
    mapThumbnail: MapCardThumbnail? = null,
    viewModel: SavedStationsViewModel = hiltViewModel(),
    nearbyViewModel: NearbyViewModel = hiltViewModel(),
) {
    val loaded by viewModel.state.collectAsStateWithLifecycle()
    val nearby by nearbyViewModel.state.collectAsStateWithLifecycle()
    val raised by nearbyViewModel.raised.collectAsStateWithLifecycle()
    val nearbySettled by nearbyViewModel.settled.collectAsStateWithLifecycle()
    // The rider has likely moved since home was last on screen.
    LifecycleResumeEffect(Unit) {
        nearbyViewModel.refresh()
        onPauseOrDispose {}
    }
    val commuteRoutes = commuteCard.shownRoutes()
    val shownCommute = commuteCard.takeIf { !commuteRoutes.isNullOrEmpty() }
    val state = remember(loaded, commuteRoutes) { loaded.withoutRoutes(commuteRoutes.orEmpty()) }
    // The splash waits for the feed's first content rather than reveal its skeleton, and for the
    // stations near the rider, which would otherwise push the feed down as they land. The activity
    // caps it.
    HoldStartupWhile(waiting = ((state as? UIState.Success)?.data?.isFirstContentLoading ?: true) || !nearbySettled || commuteRoutes == null)
    val navigator = LocalNavigator.current
    val now = rememberTimetableNow()
    val offline by rememberIsOffline()
    LaunchedEffect(now) {
        viewModel.onClockTick(now)
    }

    if (mapHome != null) {
        // The sheet starts below the status bar; its foot is still the screen's.
        val sheetPadding = PaddingValues(bottom = innerPadding.calculateBottomPadding())
        val slidesWithPage = railSlidesWithPage()
        val around by nearbyViewModel.around.collectAsStateWithLifecycle()
        mapHome.Content(
            innerPadding = innerPadding,
            feed = { openStation ->
                SavedStationsContent(
                    state = state,
                    now = now,
                    innerPadding = sheetPadding,
                    offline = offline,
                    onRetry = viewModel::retry,
                    onRefresh = viewModel::refresh,
                    onRefreshNoticeShown = viewModel::onRefreshNoticeShown,
                    onStationClick = openStation,
                    onRouteClick = { fromId, toId -> navigator.goTo(Route.Otw(fromId = fromId, toId = toId)) },
                    onEditClick = { navigator.goTo(Route.SettingsSavedStations) },
                    savedRouteCard = savedRouteCard,
                    commuteCard = shownCommute,
                    cardTap = cardTap,
                    // The stations near the rider are the map's "Sekitar" here; only the card asking
                    // for location stays, which the map opens around too.
                    nearby = nearby.takeIf { it is NearbyUiState.Prompt } ?: NearbyUiState.Hidden,
                    raised = raised,
                    onNearbyPermission = nearbyViewModel::onPermissionResult,
                    onDismissNearby = nearbyViewModel::dismissPrompt,
                    embedded = true,
                )
            },
            nearby = { stationIds, openStation ->
                MapNearbyList(
                    stationIds = stationIds,
                    lines = (state as? UIState.Success)?.data?.lines.orEmpty(),
                    now = now,
                    onStationClick = openStation,
                    bottomInset = innerPadding.calculateBottomPadding(),
                )
            },
            rail = {
                HomeNavRail(
                    onSearchClick = { navigator.goTo(Route.Search) },
                    onSettingsClick = { navigator.goTo(Route.Settings) },
                    onMapClick = null,
                    bottomInset = innerPadding.calculateBottomPadding(),
                    slidesWithPage = slidesWithPage,
                    modifier = Modifier.align(Alignment.BottomCenter),
                    cardTap = cardTap,
                )
            },
            riderNear = around?.map { NearStation(it.station.id, it.distanceM) },
            modifier = Modifier,
        )
        return
    }

    SavedStationsContent(
        state = state,
        now = now,
        innerPadding = innerPadding,
        offline = offline,
        onRetry = viewModel::retry,
        onRefresh = viewModel::refresh,
        onRefreshNoticeShown = viewModel::onRefreshNoticeShown,
        onSearchClick = { navigator.goTo(Route.Search) },
        onMapClick = { navigator.goTo(Route.Map()) },
        onSettingsClick = { navigator.goTo(Route.Settings) },
        onStationClick = { navigator.goTo(Route.Station(it)) },
        onRouteClick = { fromId, toId -> navigator.goTo(Route.Otw(fromId = fromId, toId = toId)) },
        onEditClick = { navigator.goTo(Route.SettingsSavedStations) },
        savedRouteCard = savedRouteCard,
        commuteCard = shownCommute,
        cardTap = cardTap,
        mapThumbnail = mapThumbnail,
        nearby = nearby,
        raised = raised,
        onNearbyPermission = nearbyViewModel::onPermissionResult,
        onDismissNearby = nearbyViewModel::dismissPrompt,
    )
}

@Composable
private fun SavedStationsContent(
    state: UIState<SavedStationsUiState>,
    now: LocalDateTime,
    innerPadding: PaddingValues,
    offline: Boolean = false,
    onRetry: (stationId: String) -> Unit = {},
    onRefresh: () -> Unit = {},
    onRefreshNoticeShown: () -> Unit = {},
    onSearchClick: () -> Unit = {},
    onMapClick: () -> Unit = {},
    onSettingsClick: () -> Unit = {},
    onStationClick: (stationId: String) -> Unit = {},
    onRouteClick: (fromId: String, toId: String) -> Unit = { _, _ -> },
    onEditClick: () -> Unit = {},
    savedRouteCard: SavedRouteCard = NoSavedRouteCard,
    /** Null with no commute to show. */
    commuteCard: CommuteCard? = null,
    cardTap: CardTap = NoCardTap,
    mapThumbnail: MapCardThumbnail? = null,
    /** The running trip's card, `null` while there is none. */
    nearby: NearbyUiState = NearbyUiState.Hidden,
    raised: List<String> = emptyList(),
    onNearbyPermission: (Boolean) -> Unit = {},
    onDismissNearby: () -> Unit = {},
    /** In home's sheet on the map: no rail (the map draws it) and no pull, which the sheet's drag takes. */
    embedded: Boolean = false,
) {
    val coveredByPage = railSlidesWithPage()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        when (state) {
            // Nothing is drawn while the list is read off disk: it resolves within a frame or two,
            // and a spinner that short only reads as a flicker.
            is UIState.Idle, is UIState.Loading -> Unit

            is UIState.Success -> if (state.data.entries.isEmpty() && commuteCard == null) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding),
                ) {
                    if (nearby is NearbyUiState.Prompt) {
                        NearbyPromptCard(
                            onResult = onNearbyPermission,
                            onDismiss = onDismissNearby,
                            modifier = Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp),
                        )
                    }
                    if (offline) {
                        OfflineBanner(Modifier.padding(top = 32.dp))
                    }
                    SavedStationsEmpty(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                    )
                }
            } else {
                StationFeed(
                    feed = state.data,
                    now = now,
                    innerPadding = innerPadding,
                    offline = offline,
                    onRetry = onRetry,
                    onRefresh = onRefresh,
                    onRefreshNoticeShown = onRefreshNoticeShown,
                    onStationClick = onStationClick,
                    onRouteClick = onRouteClick,
                    onEditClick = onEditClick,
                    savedRouteCard = savedRouteCard,
                    commuteCard = commuteCard,
                    nearby = nearby,
                    raised = raised,
                    onNearbyPermission = onNearbyPermission,
                    onDismissNearby = onDismissNearby,
                    coveredByPage = coveredByPage,
                    pullToRefresh = !embedded,
                )
            }

            is UIState.Error -> {
                Text(
                    text = stringResource(R.string.saved_error_message),
                    modifier = Modifier
                        .align(Alignment.Center)
                        .padding(innerPadding)
                        .padding(16.dp),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onBackground,
                    textAlign = TextAlign.Center,
                )
            }
        }

        if (!embedded) HomeNavRail(
            onSearchClick = onSearchClick,
            onMapClick = onMapClick,
            onSettingsClick = onSettingsClick,
            bottomInset = innerPadding.calculateBottomPadding(),
            slidesWithPage = coveredByPage,
            modifier = Modifier.align(Alignment.BottomCenter),
            cardTap = cardTap,
            mapThumbnail = mapThumbnail,
        )
    }
}

/**
 * The content type of an entry's title row (a station's name, a pair's "Dari → Ke") and of the
 * placeholder that stands in for a station's.
 */
private const val TITLE_ROW = "entry-title"

/** What the bar over the feed shows for an entry: a station's name, or a pair's two. */
private sealed interface BarTitle {

    data class Station(val stationId: String, val name: String) : BarTitle

    data class Pair(val fromId: String, val toId: String, val fromName: String?, val toName: String?) : BarTitle
}

/** Which title the editor's morph opens out of, kept apart from the titles' own keys. */
private fun BarTitle.editKey(): String = when (this) {
    is BarTitle.Station -> "station:$stationId"
    is BarTitle.Pair -> "pair:$fromId:$toId"
}

/**
 * The start of the morph into the editor, on the title [active] holds. Switched off for now: the
 * editor slides in like any page. Restore `navCardMorphSource(Route.SettingsSavedStations)` here, with
 * the metadata and `NavCardMorphTarget` at the other end, to bring the morph back.
 */
@Suppress("UnusedParameter")
private fun Modifier.editSource(active: Boolean): Modifier = this

/** A station has a title once it has loaded; a pair always has one, its names filling in. */
private fun HomeEntry.barTitle(): BarTitle? = when (this) {
    is HomeEntry.StationEntry -> (board.station as? UIState.Success)?.data?.let { BarTitle.Station(board.stationId, it.name) }
    is HomeEntry.RouteEntry -> BarTitle.Pair(fromId, toId, fromName, toName)
}

/** Previews have no journey feature to draw a pair's card. */
private object NoSavedRouteCard : SavedRouteCard {

    @Composable
    override fun Content(fromId: String, toId: String, modifier: Modifier) = Unit
}

/** Previews have no card feature to read a card. */
private object NoCardTap : CardTap {

    @Composable
    override fun Content(rail: @Composable (CardRail) -> Unit) = Unit
}

@Composable
private fun StationFeed(
    feed: SavedStationsUiState,
    now: LocalDateTime,
    innerPadding: PaddingValues,
    offline: Boolean,
    onRetry: (stationId: String) -> Unit,
    onRefresh: () -> Unit,
    onRefreshNoticeShown: () -> Unit,
    onStationClick: (stationId: String) -> Unit,
    onRouteClick: (fromId: String, toId: String) -> Unit,
    onEditClick: () -> Unit,
    savedRouteCard: SavedRouteCard,
    commuteCard: CommuteCard?,
    nearby: NearbyUiState,
    raised: List<String>,
    onNearbyPermission: (Boolean) -> Unit,
    onDismissNearby: () -> Unit,
    coveredByPage: Boolean,
    pullToRefresh: Boolean = true,
) {
    val listDescription = stringResource(R.string.saved_station_list_description)
    // The station whose page was last opened from here: its name is the one that flies home. Only
    // while that page is what covers home: coming back from search, nothing flies, and its title
    // must show whole with the rest of the feed.
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }
    val opened = openedId.takeIf { coveredByPage }
    val openStation = { stationId: String ->
        openedId = stationId
        onStationClick(stationId)
    }
    // Offline, or a board shown that couldn't be refreshed when it was due: say how old they are.
    val noticeShown = offline || feed.isOutdated
    val listState = rememberLazyListState()
    val commuteRows = if (commuteCard != null) 1 else 0
    listState.RevealInsertedTop(noticeShown)
    listState.RevealInsertedTop(commuteCard != null)
    val hazeState = rememberHazeState()
    val density = LocalDensity.current
    // Off its rest position, the feed has something under the bar for the frost to blur.
    val scrolled by remember {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0 }
    }
    val statusBar = innerPadding.calculateTopPadding()

    // The rows, in list order, so a row index leads back to its entry. A loaded station is a title
    // row then its cards; one still loading, or failed, is a single placeholder row standing in for
    // its title. A pair is its title row then its card. Either way the first row of an entry is its
    // title row. The offline banner, while it shows, is first of all, as it speaks for every board
    // under it; then the commute card; then what's pinned at the station the rider is at; then the stations near the rider
    // (a heading, then a title and a board each, or the card offering them); then the rest.
    val nearbyRows = when (nearby) {
        NearbyUiState.Hidden -> 0
        NearbyUiState.Prompt -> 1
        is NearbyUiState.Stations -> 1 + 2 * nearby.boards.size
    }
    val ordered = remember(feed.entries, raised) { raiseNearby(feed.entries, raised) }
    // What a fix raises, or the stations near the rider, go above the feed. Landing under the
    // splash, they're where home opens; landing after it (the splash waits for a fix, but only so
    // long), above the row on screen, which the list keeps its place by: nothing the rider is
    // reading moves, and a pill offers the way up to them.
    // Set on the list's first draw, which a held splash holds back: until then nothing is on screen.
    val firstDraw = remember { booleanArrayOf(false) }
    val topKey = "offline-banner".takeIf { noticeShown } ?: "commute".takeIf { commuteCard != null } ?: ordered.front.firstOrNull()?.key ?: when (nearby) {
        NearbyUiState.Hidden -> null
        NearbyUiState.Prompt -> "nearby-prompt"
        is NearbyUiState.Stations -> "nearby-heading"
    }
    listState.KeepTopUntilDrawn(topKey, drawn = { firstDraw[0] })
    val landedAbove by listState.landedAboveTop(topKey, LANDED_PILL_MILLIS, drawn = { firstDraw[0] })
    val scope = rememberCoroutineScope()
    // The last label, kept through the pill's exit.
    var landedLabel by remember { mutableStateOf("") }
    val nearbyTitle = stringResource(R.string.saved_nearby_title)
    val landedName = when (val title = ordered.front.firstOrNull()?.barTitle()) {
        is BarTitle.Station -> title.name
        is BarTitle.Pair -> if (title.fromName != null && title.toName != null) {
            stringResource(R.string.saved_landed_route, title.fromName, title.toName)
        } else {
            nearbyTitle
        }
        null -> nearbyTitle
    }
    if (landedAbove) {
        landedLabel = landedName
    }
    val titleRows = remember(ordered, noticeShown, commuteRows, nearbyRows) {
        var row = (if (noticeShown) 1 else 0) + commuteRows
        fun rowsOf(entries: List<HomeEntry>) = entries.map { entry ->
            val titleRow = row
            row += when (entry) {
                is HomeEntry.StationEntry -> if (entry.board.station is UIState.Success) 2 else 1
                is HomeEntry.RouteEntry -> 2
            }
            titleRow to entry
        }
        val front = rowsOf(ordered.front)
        row += nearbyRows
        front + rowsOf(ordered.rest)
    }

    var barTitleHeight by remember { mutableIntStateOf(0) }
    val stuck by remember(titleRows) {
        derivedStateOf {
            val layout = listState.layoutInfo
            stuckTitle(
                visibleTitles = layout.visibleItemsInfo
                    .filter { it.contentType == TITLE_ROW }
                    .map { TitleSlot(it.index, it.offset) },
                titleIndices = titleRows.map { it.first },
                firstVisibleIndex = listState.firstVisibleItemIndex,
                titleHeight = barTitleHeight,
            )
        }
    }
    val stuckEntry = stuck?.let { current -> titleRows.firstOrNull { it.first == current.index }?.second }
    val stuckTitle = stuckEntry?.barTitle()
    // The title sliding into the bar while it pushes the current one out, if it has one to show.
    val incoming = stuck?.takeIf { it.pushOffset < 0 }
        ?.let { current -> titleRows.firstOrNull { it.first > current.index } }
        ?.takeIf { it.second.barTitle() != null }
    // The title held to open the editor: the one the page morphs out of, and back into on closing.
    // Only the copy on screen carries it, as a morph key may be on one composable at a time.
    var editingKey by rememberSaveable { mutableStateOf<String?>(null) }
    val edit = { key: String ->
        editingKey = key
        onEditClick()
    }
    val editTitle = { title: BarTitle -> edit(title.editKey()) }
    val openTitle = { title: BarTitle ->
        when (title) {
            is BarTitle.Station -> openStation(title.stationId)
            is BarTitle.Pair -> onRouteClick(title.fromId, title.toId)
        }
    }

    // The bar: the status bar, and the stuck title under it once there is one. With no title at the
    // top yet (the offline banner is above them all) it is only the status bar, so neither the frost
    // nor its resting fill covers the banner.
    val barHeight = if (stuck != null) statusBar + with(density) { barTitleHeight.toDp() } else statusBar

    val pullState = rememberPullToRefreshState()
    // A tick as the pull crosses the point where letting go refreshes, and again if it is pulled
    // back and across once more: the platform's own pull. Not while a refresh already spins.
    val haptics = LocalHapticFeedback.current
    val refreshing by rememberUpdatedState(feed.isRefreshing)
    LaunchedEffect(pullState) {
        snapshotFlow { pullState.distanceFraction >= 1f }
            .distinctUntilChanged()
            .drop(1)
            .filter { armed -> armed && !refreshing }
            .collect { haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate) }
    }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pullToRefresh(isRefreshing = feed.isRefreshing, state = pullState, enabled = pullToRefresh, onRefresh = onRefresh),
    ) {
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .drawBehind { firstDraw[0] = true }
                .hazeSource(hazeState)
                .semantics { contentDescription = listDescription },
            // Under the status bar at rest, and clear of the rail at the bottom, which sits over the
            // feed's last card otherwise.
            contentPadding = PaddingValues(
                top = statusBar,
                bottom = innerPadding.calculateBottomPadding() + NavRailClearance,
            ),
        ) {
            // First, so RevealInsertedTop has it to bring into view when it turns up on a screen
            // already open.
            if (noticeShown) {
                item(key = "offline-banner") {
                    OfflineBanner(
                        offline = offline,
                        updatedAt = feed.oldestUpdate,
                        modifier = Modifier.padding(top = 32.dp, bottom = StationGap),
                    )
                }
            }
            if (commuteCard != null) {
                item(key = "commute") {
                    commuteCard.Content(
                        Modifier
                            .cardEntrance(0)
                            .padding(bottom = StationGap),
                    )
                }
            }
            // Between what's raised and the rest.
            val aboveRest: LazyListScope.() -> Unit = {
                when (nearby) {
                    NearbyUiState.Hidden -> Unit
                    NearbyUiState.Prompt -> item(key = "nearby-prompt") {
                        NearbyPromptCard(
                            onResult = onNearbyPermission,
                            onDismiss = onDismissNearby,
                            modifier = Modifier
                                .cardEntrance(0)
                                .padding(start = 16.dp, top = 32.dp, end = 16.dp),
                        )
                    }
                    is NearbyUiState.Stations -> {
                        item(key = "nearby-heading") {
                            NearbyHeading(
                                Modifier
                                    .cardEntrance(0)
                                    .padding(top = 32.dp),
                            )
                        }
                        nearby.boards.forEachIndexed { index, (near, card) ->
                            val station = near.station
                            item(key = "nearby-title:${station.id}") {
                                StationTitle(
                                    stationId = station.id,
                                    name = station.name,
                                    note = nearbyDistance(near.distanceM),
                                    // A pinned station of the same name below owns the flight home.
                                    shareName = false,
                                    onClick = { openStation(station.id) },
                                    onLongClick = { edit("nearby:${station.id}") },
                                    modifier = Modifier
                                        .editSource(editingKey == "nearby:${station.id}")
                                        .cardEntrance(index),
                                )
                            }
                            item(key = "nearby:${station.id}") {
                                StationTimetable(
                                    card = card,
                                    lineCount = station.lineKeys.size,
                                    lines = feed.lines,
                                    now = now,
                                    onRetry = {},
                                    modifier = Modifier
                                        .cardEntrance(index)
                                        .padding(bottom = StationGap),
                                )
                            }
                        }
                    }
                }
            }
            if (ordered.front.isEmpty()) aboveRest()
            titleRows.forEachIndexed { index, (row, entry) ->
                if (index == ordered.front.size && index > 0) aboveRest()
                // The bar shows this title while it is the current one, and while it slides in to
                // take over; drawn twice, the copy in the list would blur behind the bar's. The bar's
                // copy is then the one that flies into the station page.
                val underBar = { (stuckTitle != null && stuck?.index == row) || incoming?.first == row }
                if (entry is HomeEntry.RouteEntry) {
                    item(key = "saved-route-title:${entry.key}", contentType = TITLE_ROW) {
                        RouteTitle(
                            fromName = entry.fromName,
                            toName = entry.toName,
                            arrowColor = savedRouteCard.leadLineColor(entry.fromId, entry.toId),
                            onClick = { onRouteClick(entry.fromId, entry.toId) },
                            onLongClick = { editTitle(BarTitle.Pair(entry.fromId, entry.toId, entry.fromName, entry.toName)) },
                            modifier = Modifier
                                .editSource(editingKey == "pair:${entry.fromId}:${entry.toId}" && !underBar())
                                .cardEntrance(index + commuteRows)
                                .graphicsLayer { alpha = if (underBar()) 0f else 1f },
                        )
                    }
                    item(key = "saved-route:${entry.key}") {
                        savedRouteCard.Content(
                            fromId = entry.fromId,
                            toId = entry.toId,
                            modifier = Modifier
                                .cardEntrance(index + commuteRows)
                                .padding(bottom = StationGap),
                        )
                    }
                    return@forEachIndexed
                }
                val card = (entry as HomeEntry.StationEntry).board
                val station = card.station
                if (station is UIState.Success) {
                    item(key = "saved-station-title:${card.stationId}", contentType = TITLE_ROW) {
                        val hidden = underBar()
                        StationTitle(
                            stationId = card.stationId,
                            name = station.data.name,
                            shareName = !hidden,
                            opened = card.stationId == opened,
                            onClick = { openStation(card.stationId) },
                            onLongClick = { edit("station:${card.stationId}") },
                            modifier = Modifier
                                .editSource(editingKey == "station:${card.stationId}" && !hidden)
                                .cardEntrance(index + commuteRows)
                                .graphicsLayer { alpha = if (hidden) 0f else 1f },
                        )
                    }
                    item(key = "saved-station:${card.stationId}") {
                        StationTimetable(
                            card = card,
                            lineCount = station.data.lineKeys.size,
                            lines = feed.lines,
                            now = now,
                            onRetry = { onRetry(card.stationId) },
                            modifier = Modifier
                                .cardEntrance(index + commuteRows)
                                .padding(bottom = StationGap),
                        )
                    }
                } else {
                    // Keyed as the title that replaces it, not as the timetable. The list holds its
                    // place by the key at the top, so a placeholder sharing the timetable's key
                    // would scroll the feed down past the title the moment the station loads.
                    item(key = "saved-station-title:${card.stationId}", contentType = TITLE_ROW) {
                        StationPlaceholder(
                            station = station,
                            onRetry = { onRetry(card.stationId) },
                            modifier = Modifier
                                .cardEntrance(index + commuteRows)
                                .padding(bottom = StationGap),
                        )
                    }
                }
            }
            if (ordered.front.isNotEmpty() && ordered.rest.isEmpty()) aboveRest()
        }

        // The bar's frost, behind it, the same height throughout: only the names move.
        FrostedTopChromeBackdrop(
            hazeState = hazeState,
            chromeHeight = barHeight,
            surfaceColor = MaterialTheme.colorScheme.background,
            scrolled = scrolled,
        )

        StuckTitleBar(
            title = stuckTitle,
            incoming = incoming?.second?.barTitle(),
            pushOffset = { stuck?.pushOffset ?: 0 },
            titleHeight = { barTitleHeight },
            statusBar = statusBar,
            onTitleHeight = { barTitleHeight = it },
            // The bar covers the list's own copy of the title, so it takes the tap for it.
            opened = (stuckTitle as? BarTitle.Station)?.stationId?.let { it == opened } == true,
            onClick = stuckTitle?.let { title -> { openTitle(title) } },
            onLongClick = stuckTitle?.let { title -> { editTitle(title) } },
            morphSource = stuckTitle != null && editingKey == stuckTitle.editKey(),
            drawn = { firstDraw[0] },
            routeColor = { from, to -> savedRouteCard.leadLineColor(from, to) },
        )

        // What the pull found, just under the bar, over whatever the feed is showing.
        RefreshNoticeHost(
            notice = feed.refreshNotice,
            onShown = onRefreshNoticeShown,
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = barHeight + 12.dp),
        )

        // Scrolling is what takes it away, so a tap needs nothing more.
        LandedAbovePill(
            visible = landedAbove,
            label = landedLabel,
            onClick = { scope.launch { listState.animateScrollToItem(0) } },
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = innerPadding.calculateBottomPadding() + NavRailClearance),
        )

        // Drawn over the feed, but drawing in from under the bar's bottom edge rather than over its
        // title.
        if (pullToRefresh) {
            ChevronPullIndicator(
                state = pullState,
                isRefreshing = feed.isRefreshing,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = barHeight),
            )
        }
    }
}

/**
 * The bar over the feed: the current entry's title, a station's name or a pair's two, reaching up
 * behind the status bar. It draws
 * no surface of its own; the frost behind it ([FrostedTopChromeBackdrop]) blurs the cards passing
 * under it.
 *
 * The bar holds still and only its names move: when the next station's title pushes in, the
 * current name slides up and fades out over the [NAME_FADE] above it, gone by the status bar, while
 * the next ([incomingName]) slides in beneath it, drawn sharp over the frost where its own row is.
 *
 * Drawn over the list rather than as a sticky header in it: a sticky header pins to the very top of
 * the list, so to clear the clock every title would have to carry the status bar's height, and the
 * stations would sit that much further apart.
 *
 */
@Composable
private fun StuckTitleBar(
    title: BarTitle?,
    incoming: BarTitle?,
    pushOffset: () -> Int,
    titleHeight: () -> Int,
    statusBar: Dp,
    onTitleHeight: (Int) -> Unit,
    opened: Boolean,
    onClick: (() -> Unit)?,
    onLongClick: (() -> Unit)?,
    morphSource: Boolean,
    drawn: () -> Boolean,
    routeColor: @Composable (fromId: String, toId: String) -> String? = { _, _ -> null },
) {
    val density = LocalDensity.current
    val statusBarPx = with(density) { statusBar.roundToPx() }
    val fadePx = with(density) { NAME_FADE.toPx() }

    // The name fades on the feed's entrance curve when the bar gains or loses one, rather than
    // popping: the first time a station loads under the bar, and when the feed empties. Before the
    // feed has drawn it takes its place at once: a name gained and lost under the splash, as the
    // list settles on what it opens on, never shows.
    val nameAlpha = remember { Animatable(if (title == null) 0f else 1f) }
    LaunchedEffect(title == null) {
        val target = if (title == null) 0f else 1f
        if (drawn()) {
            nameAlpha.animateTo(target, tween(NAME_FADE_MILLIS, easing = IosSpringEasing))
        } else {
            nameAlpha.snapTo(target)
        }
    }
    // The last title shown, kept through the fade out.
    var shownTitle by remember { mutableStateOf(title) }
    if (title != null) {
        shownTitle = title
    }

    Box(modifier = Modifier.fillMaxWidth()) {
        // Always laid out, so the bar's height is known before the first title reaches it.
        BarTitleRow(
            routeColor = routeColor,
            title = shownTitle,
            topInset = statusBar,
            shareName = title is BarTitle.Station,
            opened = opened,
            onClick = onClick,
            onLongClick = onLongClick,
            modifier = Modifier
                .editSource(morphSource)
                .onSizeChanged { onTitleHeight(it.height - statusBarPx) }
                // Moved where it is placed, not in the layer: a two-line title changes the bar's
                // height in the same frames as the push settles, and a layer translation set then
                // stayed at the push's first value.
                .offset { IntOffset(0, pushOffset()) }
                .graphicsLayer {
                    alpha = nameAlpha.value
                    // Its own layer, for the mask below to cut alpha from.
                    compositingStrategy = CompositingStrategy.Offscreen
                }
                .drawWithContent {
                    drawContent()
                    // Gone by the status bar, fading in over the band above the name's resting
                    // place. The band holds still on screen while the name rises through it, so in
                    // the name's own coordinates it moves down by however far it has been pushed.
                    val clearAt = statusBarPx - pushOffset().toFloat()
                    drawRect(
                        brush = Brush.verticalGradient(
                            0f to Color.Transparent,
                            1f to Color.Black,
                            startY = clearAt,
                            endY = clearAt + fadePx,
                        ),
                        blendMode = BlendMode.DstIn,
                    )
                },
        )
        if (incoming != null) {
            // Where its row in the list is: one title down, less however far it has pushed.
            BarTitleRow(
                title = incoming,
                routeColor = routeColor,
                topInset = statusBar,
                shareName = false,
                modifier = Modifier.graphicsLayer { translationY = (titleHeight() + pushOffset()).toFloat() },
            )
        }
    }
}

/**
 * A title in the bar, set as the feed sets it. Only a station's name flies into its page; with no
 * title yet, an empty station title still lays out, so the bar has a height to measure.
 */
@Composable
private fun BarTitleRow(
    title: BarTitle?,
    routeColor: @Composable (fromId: String, toId: String) -> String? = { _, _ -> null },
    topInset: Dp,
    shareName: Boolean,
    modifier: Modifier = Modifier,
    opened: Boolean = false,
    onClick: (() -> Unit)? = null,
    onLongClick: (() -> Unit)? = null,
) {
    when (title) {
        is BarTitle.Pair -> RouteTitle(
            fromName = title.fromName,
            toName = title.toName,
            arrowColor = routeColor(title.fromId, title.toId),
            modifier = modifier,
            topInset = topInset,
            onClick = onClick,
            onLongClick = onLongClick,
        )

        is BarTitle.Station -> StationTitle(
            stationId = title.stationId,
            name = title.name,
            modifier = modifier,
            topInset = topInset,
            shareName = shareName,
            opened = opened,
            onClick = onClick,
            onLongClick = onLongClick,
        )

        null -> StationTitle(stationId = "", name = "", modifier = modifier, topInset = topInset, shareName = false)
    }
}

/**
 * The band the outgoing name fades out over, above where it rests: the title's own top padding, so
 * a name at rest never dims.
 */
private val NAME_FADE = 16.dp

/** What covered the home screen last, saved so the way back can tell which it was. */
private enum class CoveredBy { MORPH, PAGE }

/**
 * Whether the rail's cards drop off the bottom edge as what's covering the home screen comes and
 * goes: yes for a page, so the rail isn't left fading in place under something that has nothing to
 * do with it; no for search, which opens out of the rail's own card, and that card has to stay put
 * for the morph to start from it and land back on it.
 *
 * Which one it is comes from the top of the stack while home is being covered. On the way back that
 * page has already been popped, so the answer is saved from then: it survives home leaving
 * composition while covered.
 */
@Composable
private fun railSlidesWithPage(): Boolean {
    val top = LocalNavigator.current.backStack.lastOrNull()
    var coveredBy by rememberSaveable { mutableStateOf(CoveredBy.PAGE) }
    val current = when (top) {
        null, Route.Home -> coveredBy
        Route.Search, Route.Card, Route.Settings, is Route.Map -> CoveredBy.MORPH
        else -> CoveredBy.PAGE
    }
    SideEffect { coveredBy = current }
    return current == CoveredBy.PAGE
}

/** How long the way up to what landed above the feed is offered, if the rider doesn't scroll first. */
private const val LANDED_PILL_MILLIS = 8000L

/** The rail's cards plus their padding: what the feed's last card has to scroll clear of. */
private val NavRailClearance = 168.dp

/** Between one station's last card and the next station's name, the web's `gap-5`. */
private val StationGap = 20.dp

/** The bar's name fading in or out, as long as a card's entrance. */
private const val NAME_FADE_MILLIS = 300

/**
 * The web's "Kamu sedang offline" caveat over the feed: what shows may be out of date. Online, the
 * same caveat for boards that couldn't be refreshed. [updatedAt] is the oldest board's, when known.
 */
@Composable
private fun OfflineBanner(
    modifier: Modifier = Modifier,
    offline: Boolean = true,
    updatedAt: Instant? = null,
) {
    NoticeBanner(
        message = stringResource(if (offline) R.string.saved_offline_banner else R.string.saved_outdated_banner),
        detail = updatedAt?.let { updatedAgoText(it) },
        modifier = modifier.padding(horizontal = 16.dp),
    )
}

@Composable
private fun SavedStationsEmpty(
    modifier: Modifier = Modifier,
) {
    val searchLabel = stringResource(R.string.saved_nav_search_title)

    CommuteEmptyState(
        illustration = painterResource(R.drawable.img_station),
        illustrationDescription = stringResource(R.string.saved_empty_illustration_description),
        title = stringResource(R.string.saved_empty_title),
        body = stringResource(R.string.saved_empty_body, searchLabel).withBold(searchLabel),
        // px-8 text-center, the web's smaller empty feed.
        modifier = modifier.padding(horizontal = 32.dp),
        small = true,
    )
}

@Preview(showBackground = true)
@Composable
private fun SavedStationsEmptyPreview() {
    CommutePreviewScaffold {
        SavedStationsContent(
            state = UIState.Success(SavedStationsUiState(entries = emptyList(), lines = emptyMap())),
            now = LocalDateTime.of(2026, 10, 1, 8, 0),
            innerPadding = PaddingValues(),
        )
    }
}
