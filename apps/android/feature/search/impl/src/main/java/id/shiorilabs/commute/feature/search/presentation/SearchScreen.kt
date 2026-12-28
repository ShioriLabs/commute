package id.shiorilabs.commute.feature.search.presentation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.ConfirmUnpinDialog
import id.shiorilabs.commute.core.ui.ext.rowEntrance
import id.shiorilabs.commute.core.ui.layout.collapseSnapTarget
import id.shiorilabs.commute.core.ui.morph.NAV_CARD_MORPH_MILLIS
import id.shiorilabs.commute.core.ui.morph.NavCardMorphTarget
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.presentation.RouteFinder
import id.shiorilabs.commute.feature.journey.presentation.RouteFinderState
import id.shiorilabs.commute.feature.journey.presentation.RouteFold
import id.shiorilabs.commute.feature.search.R
import id.shiorilabs.commute.feature.search.domain.MIN_QUERY_LENGTH
import id.shiorilabs.commute.feature.search.domain.Searchable
import id.shiorilabs.commute.feature.search.presentation.components.HistoryHeading
import id.shiorilabs.commute.feature.search.presentation.components.HistoryRouteRow
import id.shiorilabs.commute.feature.search.presentation.components.IdleHint
import id.shiorilabs.commute.feature.search.presentation.components.LineGroups
import id.shiorilabs.commute.feature.search.presentation.components.PinnedRail
import id.shiorilabs.commute.feature.search.presentation.components.SearchBar
import id.shiorilabs.commute.feature.search.presentation.components.SearchError
import id.shiorilabs.commute.feature.search.presentation.components.SearchNotFound
import id.shiorilabs.commute.feature.search.presentation.components.SearchResultItem
import id.shiorilabs.commute.feature.search.presentation.components.SearchResultsSkeleton
import id.shiorilabs.commute.feature.search.presentation.components.SearchTitleRow
import id.shiorilabs.commute.feature.search.presentation.components.searchBoxRow
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Where an opened row sat, for telling a pinned tile from the same station's history row. */
private const val SOURCE_PINNED = "pinned"
private const val SOURCE_HISTORY = "history"
private const val SOURCE_RESULT = "result"

/** The sheet the morph opens onto is white, not the app's tinted background, as on web. */
private val SearchBackground: Color
    @Composable get() = MaterialTheme.colorScheme.surfaceContainerLowest

/** The settle after a fold left part way, as the web's `collapseSnap`. */
private const val SNAP_MILLIS = 300

/**
 * Temukan: the web's search page (search-sheet/search-content.tsx). One search bar, which the OTW
 * pill beside it turns into the Dari/Ke pair, filled from the same list below. With both ends set the
 * answer shows under the card, which folds into the pair's summary as the answer scrolls.
 */
@Composable
fun SearchScreen(
    innerPadding: PaddingValues,
    routeFinder: RouteFinder,
    viewModel: SearchViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val query by viewModel.query.collectAsStateWithLifecycle()
    val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()
    val routeState = routeFinder.rememberState()
    val navigator = LocalNavigator.current
    val focusManager = LocalFocusManager.current

    ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)

    // Opened by the home screen's accent card, so this gathers back into its colour.
    NavCardMorphTarget(
        destination = Route.Search,
        cardTint = MaterialTheme.colorScheme.primary,
    ) {
        SearchContent(
            state = state,
            query = query,
            routeFinder = routeFinder,
            routeState = routeState,
            innerPadding = innerPadding,
            onQueryChange = viewModel::onQueryChange,
            onClose = {
                // The keyboard would otherwise slide away against the collapsing screen.
                focusManager.clearFocus()
                navigator.pop()
            },
            onRetry = viewModel::retry,
            // Recorded as a recent search first, as the web does before navigating, then opens the
            // station's, hub's or line's page.
            onOpen = { searchable ->
                viewModel.onResultClick(searchable)
                routeFor(searchable)?.let { route ->
                    focusManager.clearFocus()
                    navigator.goTo(route)
                }
            },
            onTogglePin = viewModel::onToggleSave,
            onToggleSaveRoute = viewModel::onToggleSaveRoute,
            onClearHistory = viewModel::onClearHistory,
            onEditPins = {
                focusManager.clearFocus()
                navigator.goTo(Route.SettingsSavedStations)
            },
        )
    }
}

@Composable
private fun SearchContent(
    state: UIState<SearchUiState>,
    query: String,
    routeFinder: RouteFinder,
    routeState: RouteFinderState,
    innerPadding: PaddingValues,
    onQueryChange: (String) -> Unit,
    onClose: () -> Unit,
    onRetry: () -> Unit,
    onOpen: (Searchable) -> Unit,
    onTogglePin: (stationId: String) -> Unit,
    onToggleSaveRoute: (fromId: String, toId: String) -> Unit,
    onClearHistory: () -> Unit,
    onEditPins: () -> Unit,
) {
    val focusRequester = remember { FocusRequester() }
    // The web's haptic() on every pick, fill and start, as on the row's own buttons.
    val haptics = LocalHapticFeedback.current

    /*
     * Not route mode: the search bar. Route mode: the bar is the Dari/Ke card, and [armedEnd] the
     * end the list below is filling (null once both are set and the answer shows). Not kept between
     * visits: the page always opens on the search bar, OTW one tap away.
     */
    var routeMode by rememberSaveable { mutableStateOf(false) }
    var armedEnd by rememberSaveable { mutableStateOf<PairEnd?>(null) }
    // The station row opened onto "Dari Sini" / "Ke Sini", if any.
    var otwOpenId by rememberSaveable { mutableStateOf<String?>(null) }

    val pair = routeState.pair
    val pairComplete = pair.isComplete
    // A route with an empty end always has one armed: the list below has to be filling something.
    val armed: PairEnd? = when {
        !routeMode -> null
        armedEnd != null -> armedEnd
        pair.fromId == null -> PairEnd.ORIGIN
        pair.toId == null -> PairEnd.DESTINATION
        else -> null
    }
    val picking = armed != null
    val showAnswer = routeMode && !picking && pairComplete
    val pickableIds = routeState.pickableIds

    /*
     * Fill one end, then move on to whichever end is still empty. Picking the other end's station
     * swaps, which leaves both filled, so "the other end" is checked against what it held before.
     */
    val fillEnd = { stationId: String, end: PairEnd ->
        val other = if (end == PairEnd.ORIGIN) pair.toId else pair.fromId
        val same = if (end == PairEnd.ORIGIN) pair.fromId else pair.toId
        if (routeState.fill(stationId, end)) {
            val nextOther = if (other == stationId) same else other
            routeMode = true
            armedEnd = if (nextOther != null) null else if (end == PairEnd.ORIGIN) PairEnd.DESTINATION else PairEnd.ORIGIN
            onQueryChange("")
        }
    }
    val actions = RowActions(
        onOpen = onOpen,
        onTogglePin = onTogglePin,
        onPick = { searchable ->
            val stationId = (searchable as? Searchable.Station)?.stationId
            if (stationId != null && armed != null) {
                haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                fillEnd(stationId, armed)
            }
        },
        onOtw = { stationId -> otwOpenId = if (otwOpenId == stationId) null else stationId },
        onOtwChoose = { stationId, toHere ->
            otwOpenId = null
            fillEnd(stationId, if (toHere) PairEnd.DESTINATION else PairEnd.ORIGIN)
        },
        onRouteFill = { route ->
            haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
            if (routeState.setPair(route.fromId, route.toId)) {
                otwOpenId = null
                routeMode = true
                armedEnd = null
                onQueryChange("")
            }
        },
        onToggleSaveRoute = { route -> onToggleSaveRoute(route.fromId, route.toId) },
    )
    // Carries whatever was typed into Dari: the rider may have been looking for where they start.
    val startRoute = {
        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
        otwOpenId = null
        routeMode = true
        armedEnd = PairEnd.ORIGIN
    }
    val exitRoute = {
        routeState.reset()
        routeMode = false
        armedEnd = null
        onQueryChange("")
    }
    // Backs out of the field, but only to a complete pair: with an end still empty there is nothing
    // to show but the list that fills it. System back is the web's Escape here.
    BackHandler(enabled = picking && pairComplete) {
        onQueryChange("")
        armedEnd = null
    }

    // Focused once the morph has settled, so the keyboard doesn't slide up against the expanding
    // screen; and again on leaving route mode. In route mode the armed field takes the caret itself.
    LaunchedEffect(routeMode) {
        if (!routeMode) {
            delay(NAV_CARD_MORPH_MILLIS.toLong())
            runCatching { focusRequester.requestFocus() }
        }
    }

    // The idle state carries most of this screen's nodes and none of what the tap was for, so it
    // joins one frame after the header rather than in the frame the morph starts on.
    var idleMounted by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        withFrameNanos { }
        idleMounted = true
    }

    // The row the rider last opened, by where it sits as well as what it is: the same station can
    // show twice at once, and only the one tapped flies into the station page, and back.
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val openFrom = { source: String, searchable: Searchable ->
        opened = "$source:${searchable.key}"
        onOpen(searchable)
    }

    val header = @Composable { modifier: Modifier ->
        // Boxes (the bar, the card) sit at 16dp; the title row is text, so it takes another 16.
        Column(modifier = modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp, bottom = 16.dp)) {
            SearchTitleRow(onClose = onClose)
            val boxModifier = Modifier.padding(top = 16.dp)
            if (routeMode) {
                RouteSelectorSlot(routeFinder, routeState, armed, query, onQueryChange, exitRoute, boxModifier) { end ->
                    armedEnd = end
                    onQueryChange("")
                }
            } else {
                SearchBar(
                    query = query,
                    onQueryChange = onQueryChange,
                    onStartRoute = startRoute,
                    focusRequester = focusRequester,
                    modifier = boxModifier,
                )
            }
        }
    }

    val background = SearchBackground
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(background)
            .padding(top = innerPadding.calculateTopPadding()),
    ) {
        if (showAnswer) {
            AnswerPage(routeFinder, routeState, armed, query, onQueryChange, onClose, exitRoute, background) { end ->
                armedEnd = end
                onQueryChange("")
            }
            return@Column
        }
        val searching = query.length >= MIN_QUERY_LENGTH
        // Each query's results start at the top. The list otherwise holds on to its first visible
        // row by key, so once scrolled, a better match ranked in above that row stayed out of sight.
        val listState = rememberLazyListState()
        val resultsQuery = ((state as? UIState.Success)?.data?.results as? SearchResults.Found)?.query
        LaunchedEffect(resultsQuery) {
            if (resultsQuery != null) {
                listState.scrollToItem(0)
            }
        }
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = WindowInsets.ime.union(WindowInsets.navigationBars).asPaddingValues(),
        ) {
            // Sticky, and drawn over the rows it scrolls past.
            stickyHeader(key = "search-header") {
                header(Modifier.fillMaxWidth().drawBehind { headerBackdrop(background, size.height) })
            }
            when (state) {
                is UIState.Idle, is UIState.Loading -> if (searching) {
                    item(key = "search-skeleton") { SearchResultsSkeleton() }
                }

                is UIState.Error -> item(key = "search-error") {
                    SearchError(message = state.message.orEmpty(), onRetry = onRetry)
                }

                is UIState.Success -> when (val results = state.data.results) {
                    is SearchResults.None -> if (idleMounted) {
                        idleContent(
                            idle = state.data.idle,
                            savedStationIds = state.data.savedStationIds,
                            routeMode = routeMode,
                            armed = armed,
                            pairStarted = pair.fromId != null || pair.toId != null,
                            pickableIds = pickableIds,
                            otwOpenId = otwOpenId,
                            actions = actions.copy(onOpen = { openFrom(SOURCE_HISTORY, it) }),
                            onOpenPinned = { openFrom(SOURCE_PINNED, it) },
                            onClearHistory = onClearHistory,
                            onEditPins = onEditPins,
                            opened = opened,
                        )
                    }

                    is SearchResults.Found -> {
                        // Picking an end, only stations that can be one. Filtered after ranking so
                        // the order matches what the same query shows while searching.
                        val visible = if (picking) results.items.filter { it.pickableIn(pickableIds) } else results.items
                        if (visible.isEmpty()) {
                            item(key = "search-not-found") { SearchNotFound() }
                        }
                        itemsIndexed(visible, key = { _, it -> "search-result:${it.key}" }) { index, searchable ->
                            val stationId = (searchable as? Searchable.Station)?.stationId
                            SearchResultItem(
                                searchable = searchable,
                                query = results.query,
                                onClick = { openFrom(SOURCE_RESULT, searchable) },
                                pinned = stationId != null && stationId in state.data.savedStationIds,
                                onTogglePin = onTogglePin,
                                onPick = if (picking) ({ actions.onPick(searchable) }) else null,
                                onOtw = if (routeMode) null else actions.onOtw,
                                otwOpen = !routeMode && stationId != null && otwOpenId == stationId,
                                onOtwChoose = actions.onOtwChoose,
                                // Keyed rows, so a row that stays across a keystroke keeps its
                                // place and only the newcomers rise in.
                                modifier = Modifier
                                    .padding(horizontal = 16.dp)
                                    .searchBoxRow(first = index == 0, last = index == visible.lastIndex)
                                    .rowEntrance(index),
                                shared = opened == "$SOURCE_RESULT:${searchable.key}",
                            )
                        }
                    }

                    is SearchResults.NotFound -> item(key = "search-not-found") {
                        SearchNotFound()
                    }
                }
            }
        }
    }
}

/** What a row can do; one value, so the history and the results share it. */
private data class RowActions(
    val onOpen: (Searchable) -> Unit,
    val onTogglePin: (stationId: String) -> Unit,
    val onPick: (Searchable) -> Unit,
    val onOtw: (stationId: String) -> Unit,
    val onOtwChoose: (stationId: String, toHere: Boolean) -> Unit,
    val onRouteFill: (HistoryRow.Route) -> Unit,
    val onToggleSaveRoute: (HistoryRow.Route) -> Unit,
)

/** Only a station that can be a fare end is offered while an end is armed. */
private fun Searchable.pickableIn(ids: Set<String>): Boolean =
    this is Searchable.Station && stationId != null && stationId in ids

@Composable
private fun RouteSelectorSlot(
    routeFinder: RouteFinder,
    routeState: RouteFinderState,
    armed: PairEnd?,
    query: String,
    onQueryChange: (String) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier,
    fold: RouteFold? = null,
    onArm: (PairEnd) -> Unit,
) {
    routeFinder.Selector(
        state = routeState,
        armed = armed,
        query = query,
        onQueryChange = onQueryChange,
        onArm = onArm,
        onCancel = { onQueryChange("") },
        onClose = onClose,
        fold = fold,
        modifier = modifier,
    )
}

/** Solid behind the card, fading out over the header's bottom padding, so scrolled content isn't cut off. */
private fun DrawScope.headerBackdrop(background: Color, height: Float) {
    val fade = 16.dp.toPx().coerceAtMost(height)
    drawRect(background, size = Size(size.width, height - fade))
    drawRect(
        Brush.verticalGradient(listOf(background, background.copy(alpha = 0f)), startY = height - fade, endY = height),
        topLeft = Offset(0f, height - fade),
        size = Size(size.width, fade),
    )
}

/**
 * Both ends set: the answer under the card, which folds into the pair's summary over the first
 * stretch of scroll. The header keeps its height as it folds, so the answer never jumps; its white
 * stops where the card visibly ends, and a fold left part way settles to the nearer end.
 */
@Composable
private fun AnswerPage(
    routeFinder: RouteFinder,
    routeState: RouteFinderState,
    armed: PairEnd?,
    query: String,
    onQueryChange: (String) -> Unit,
    onClosePage: () -> Unit,
    onExitRoute: () -> Unit,
    background: Color,
    onArm: (PairEnd) -> Unit,
) {
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    var distance by remember { mutableIntStateOf(0) }
    LaunchedEffect(scroll) {
        snapshotFlow { scroll.isScrollInProgress }.collect { moving ->
            if (!moving) {
                collapseSnapTarget(scroll.value, distance, scroll.maxValue)?.let { target ->
                    scroll.animateScrollTo(target, tween(SNAP_MILLIS, easing = IosSpringEasing))
                }
            }
        }
    }
    val fold = remember(scroll) {
        RouteFold(
            scrolled = { scroll.value },
            onDistance = { distance = it },
            onExpand = { scope.launch { scroll.animateScrollTo(0, tween(SNAP_MILLIS, easing = IosSpringEasing)) } },
        )
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scroll),
    ) {
        // Sticky by riding the scroll back, so a drag that starts on it still scrolls the page.
        Column(
            modifier = Modifier
                .zIndex(1f)
                .graphicsLayer { translationY = scroll.value.toFloat() }
                .drawBehind {
                    val p = if (distance > 0) (scroll.value / distance.toFloat()).coerceIn(0f, 1f) else 0f
                    headerBackdrop(background, size.height - p * distance)
                }
                .padding(start = 16.dp, top = 32.dp, end = 16.dp, bottom = 16.dp),
        ) {
            SearchTitleRow(onClose = onClosePage)
            RouteSelectorSlot(routeFinder, routeState, armed, query, onQueryChange, onExitRoute, Modifier.padding(top = 16.dp), fold, onArm)
        }
        routeFinder.Answer(
            state = routeState,
            modifier = Modifier
                .padding(horizontal = 16.dp)
                .padding(bottom = 16.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()),
        )
    }
}

private fun LazyListScope.idleContent(
    idle: IdleContent,
    savedStationIds: Set<String>,
    routeMode: Boolean,
    armed: PairEnd?,
    pairStarted: Boolean,
    pickableIds: Set<String>,
    otwOpenId: String?,
    actions: RowActions,
    onOpenPinned: (Searchable) -> Unit,
    onClearHistory: () -> Unit,
    onEditPins: () -> Unit,
    opened: String?,
) {
    val picking = armed != null
    var first = true
    // The header's own bottom padding spaces the first section; every later one stands 24dp off.
    fun top(): androidx.compose.ui.unit.Dp = if (first) 0.dp.also { first = false } else 24.dp

    if (!routeMode && idle.saved.isNotEmpty()) {
        val pad = top()
        item(key = "search-pinned") {
            PinnedRail(
                stations = idle.saved,
                onClick = onOpenPinned,
                onEdit = onEditPins,
                modifier = Modifier.padding(top = pad),
                isShared = { opened == "$SOURCE_PINNED:${it.key}" },
            )
        }
    }

    // A recent pair would overwrite the end already filled, so only places once one is set; picking,
    // only stations that can be an end.
    val rows = idle.history.filter { row ->
        when (row) {
            is HistoryRow.Route -> !pairStarted
            is HistoryRow.Place -> !picking || row.searchable.pickableIn(pickableIds)
        }
    }
    if (rows.isNotEmpty()) {
        val pad = top()
        item(key = "search-history-heading") {
            HistoryHeading(onClear = onClearHistory, modifier = Modifier.padding(top = pad, bottom = 8.dp))
        }
        itemsIndexed(rows, key = { _, row -> "search-history:${row.key}" }) { index, row ->
            val modifier = Modifier
                .padding(horizontal = 16.dp)
                .searchBoxRow(first = index == 0, last = index == rows.lastIndex)
                .rowEntrance(index)
            when (row) {
                is HistoryRow.Place -> {
                    val searchable = row.searchable
                    val stationId = (searchable as? Searchable.Station)?.stationId
                    SearchResultItem(
                        searchable = searchable,
                        query = "",
                        onClick = { actions.onOpen(searchable) },
                        pinned = stationId != null && stationId in savedStationIds,
                        onTogglePin = actions.onTogglePin,
                        onPick = if (picking) ({ actions.onPick(searchable) }) else null,
                        onOtw = if (picking) null else actions.onOtw,
                        otwOpen = !picking && stationId != null && otwOpenId == stationId,
                        onOtwChoose = actions.onOtwChoose,
                        modifier = modifier,
                        shared = opened == "$SOURCE_HISTORY:${searchable.key}",
                    )
                }

                is HistoryRow.Route -> HistoryRouteRow(
                    route = row,
                    onOpen = { actions.onRouteFill(row) },
                    onTogglePin = { actions.onToggleSaveRoute(row) },
                    modifier = modifier,
                )
            }
        }
    }

    if (!routeMode && idle.history.isEmpty() && idle.saved.isEmpty()) {
        item(key = "search-idle-hint") { IdleHint(stringResource(R.string.search_idle_hint)) }
    }
    // Counted before the pickable filter, as the web counts its history.
    if (routeMode && idle.history.none { !pairStarted || it is HistoryRow.Place }) {
        item(key = "search-type-hint") {
            IdleHint(stringResource(if (armed == PairEnd.ORIGIN) R.string.search_type_origin else R.string.search_type_destination))
        }
    }
    if (!routeMode) {
        val groups = lineGroups(idle.lines)
        if (groups.isNotEmpty()) {
            val pad = top()
            item(key = "search-lines") {
                LineGroups(
                    groups = groups,
                    onClick = actions.onOpen,
                    modifier = Modifier.padding(top = pad, bottom = 32.dp),
                )
            }
        }
    }
}

/**
 * The page a result opens, carrying what its row shows (name, roundels, colour) for the page's
 * first frame; null for an entry too malformed to name one.
 */
internal fun routeFor(searchable: Searchable): Route? = when (searchable) {
    is Searchable.Station -> searchable.stationId?.let { stationId ->
        // A folded directional halte opens its hub, on the side the row names.
        val slug = searchable.hubSlug
        if (slug != null) {
            Route.Hub(slug, title = searchable.title, memberId = stationId)
        } else {
            Route.Station(stationId = stationId, title = searchable.title, lineKeys = searchable.lines.map { it.key })
        }
    }

    // The slug is the hub's `hub-id`, or else the tail of its `/hubs/{slug}` link.
    is Searchable.Hub -> (searchable.hubId ?: searchable.to.substringAfter("/hubs/", "").ifEmpty { null })
        ?.let { slug -> Route.Hub(slug, title = searchable.title) }

    is Searchable.Line -> Route.Line(
        operator = searchable.operator,
        lineCode = searchable.line.lineCode,
        title = searchable.line.name,
        colorCode = searchable.line.colorCode,
    )
}
