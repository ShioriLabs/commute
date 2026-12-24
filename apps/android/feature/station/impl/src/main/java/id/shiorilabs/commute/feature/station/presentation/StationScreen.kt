package id.shiorilabs.commute.feature.station.presentation

import id.shiorilabs.commute.core.ui.components.pageBarFade
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.feature.station.presentation.components.StationFloatingHeader
import id.shiorilabs.commute.feature.station.presentation.components.StationDock
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.WindowInsets
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.sheet.SheetPageTitle
import id.shiorilabs.commute.core.ui.sheet.DetailSheetHost
import androidx.compose.ui.layout.layout
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.constants.OPERATOR_TJ
import id.shiorilabs.commute.core.constants.deprioritizeLines
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.navigation.stationWebLink
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.CommuteEmptyState
import id.shiorilabs.commute.core.ui.components.LoadProblem
import id.shiorilabs.commute.core.ui.components.LoadProblemState
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.PageBarHeight
import id.shiorilabs.commute.core.ui.components.PageHeaderScaffold
import id.shiorilabs.commute.core.ui.components.PageTitleBlock
import id.shiorilabs.commute.core.ui.components.ReportIssueLink
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.components.TitleSkeletonShape
import id.shiorilabs.commute.core.ui.components.rememberPageHeaderState
import id.shiorilabs.commute.core.ui.ext.RevealInsertedTop
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.time.rememberTimetableNow
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.Amenity
import id.shiorilabs.commute.feature.station.domain.CrowdLevel
import id.shiorilabs.commute.feature.station.domain.CrowdRange
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.Station
import id.shiorilabs.commute.feature.station.domain.StationBoard
import id.shiorilabs.commute.feature.station.domain.codeOfLineKey
import id.shiorilabs.commute.feature.station.domain.directionalBaseName
import id.shiorilabs.commute.feature.station.domain.isTransJakarta
import id.shiorilabs.commute.feature.station.domain.lastTrains
import id.shiorilabs.commute.feature.station.presentation.components.AmenityList
import id.shiorilabs.commute.feature.station.presentation.components.BekasiTimurMemorial
import id.shiorilabs.commute.feature.station.presentation.components.CrowdBadge
import id.shiorilabs.commute.feature.station.presentation.components.CrowdLegendSheet
import id.shiorilabs.commute.feature.station.presentation.components.HalteFrequencies
import id.shiorilabs.commute.feature.station.presentation.components.JumpBarGap
import id.shiorilabs.commute.feature.station.presentation.components.JumpBarHeight
import id.shiorilabs.commute.feature.station.presentation.components.JumpSection
import id.shiorilabs.commute.feature.station.presentation.components.LastTrainCard
import id.shiorilabs.commute.feature.station.presentation.components.LastTrainsHeading
import id.shiorilabs.commute.feature.station.presentation.components.LineCard
import id.shiorilabs.commute.feature.station.presentation.components.OpenInMapsButton
import id.shiorilabs.commute.feature.station.presentation.components.StationActions
import id.shiorilabs.commute.feature.station.presentation.components.StationExits
import id.shiorilabs.commute.feature.station.presentation.components.StationJumpBar
import id.shiorilabs.commute.feature.station.presentation.components.StationRoundelRow
import id.shiorilabs.commute.feature.station.presentation.components.TransferRow
import id.shiorilabs.commute.feature.station.presentation.components.TransfersHeading
import id.shiorilabs.commute.feature.station.presentation.components.stationLines
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import kotlin.math.roundToInt
import id.shiorilabs.commute.core.ui.R as CoreUiR

/** The page is white, not the app's tinted background, as on web. */
private val StationBackground: Color
    @Composable get() = MaterialTheme.colorScheme.surfaceContainerLowest


/** Bekasi Timur, which carries the memorial. */
private const val BEKASI_TIMUR_ID = "KCI-BKST"

@Composable
fun StationScreen(
    stationId: String,
    innerPadding: PaddingValues,
    placeholderTitle: String? = null,
    placeholderLineKeys: List<String> = emptyList(),
    viewModel: StationViewModel = hiltViewModel<StationViewModel, StationViewModel.Factory>(
        creationCallback = { factory -> factory.create(stationId) },
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val uriHandler = LocalUriHandler.current
    // Whether search opened this page, whose rows carry roundels to fly in. Read once, while the
    // page is still in the stack: on the way back it has already been popped, and its roundels
    // have to fly home all the same.
    val openedFromSearch = rememberSaveable {
        val stack = navigator.backStack
        stack.getOrNull(stack.indexOfLast { it is Route.Station && it.stationId == stationId } - 1) == Route.Search
    }
    val now = rememberTimetableNow()
    val offline by rememberIsOffline()
    LaunchedEffect(now) {
        viewModel.onClockTick(now)
    }

    StationContent(
        state = state,
        now = now,
        offline = offline,
        innerPadding = innerPadding,
        placeholderTitle = placeholderTitle,
        placeholderLineKeys = placeholderLineKeys,
        openedFromSearch = openedFromSearch,
        onToggleSave = viewModel::onToggleSave,
        onClose = { navigator.pop() },
        onRetry = viewModel::retry,
        onOpenMaps = { station -> mapsUrl(station)?.let(uriHandler::openUri) },
        // Plans a trip from or to here: OTW opens with this station as that end, picking the other.
        onOtw = { end -> navigator.goTo(if (end == OtwEnd.FROM) Route.Otw(fromId = stationId) else Route.Otw(toId = stationId)) },
        onOpenTimetable = { title -> navigator.goTo(Route.StationTimetable(stationId, title)) },
        onOpenStation = { id -> navigator.goTo(Route.Station(id)) },
        onOpenAttributions = { navigator.goTo(Route.SettingsDataAttributions) },
        onOpenLine = { key -> lineRoute(key, state.lines)?.let(navigator::goTo) },
    )
}

/**
 * The station page itself, for [StationScreen], the map's sheet ([StationSheetImpl]) and a hub's
 * body ([StationBodyImpl]).
 *
 * The page wears the web's `PageHeader`: a tinted large title that scrolls away with the content,
 * and a compact bar with the name and X fading in over it. On the phone map ([host]) the header
 * floats over the map, a hub's in place of the station's ([sheetHeader]), and the sheet rises into
 * the page.
 */
@Composable
internal fun StationContent(
    state: StationUiState,
    now: LocalDateTime,
    innerPadding: PaddingValues,
    offline: Boolean = false,
    placeholderTitle: String? = null,
    placeholderLineKeys: List<String> = emptyList(),
    openedFromSearch: Boolean = false,
    onToggleSave: () -> Unit = {},
    onClose: () -> Unit = {},
    onRetry: () -> Unit = {},
    onOpenMaps: (Station) -> Unit = {},
    onOtw: (OtwEnd) -> Unit = {},
    onOpenTimetable: (title: String?) -> Unit = {},
    onOpenStation: (stationId: String) -> Unit = {},
    onOpenAttributions: () -> Unit = {},
    onOpenLine: (lineKey: String) -> Unit = {},
    /** A line card's name tapped: its page, or in the map's sheet the line isolated on the map. */
    onOpenLineCard: (lineKey: String) -> Unit = onOpenLine,
    /** A hub page's own title and bar in place of the station's ([StationBodyImpl]). */
    pageHeader: StationPageHeader? = null,
    /** The phone map's sheet, which floats the header and rises into the page ([DockedStation]). */
    host: DetailSheetHost? = null,
    /** In [host], a hub's header and title in place of the station's ([StationBodyImpl]). */
    sheetHeader: StationSheetHeader? = null,
) {
    val board = state.board
    val station = (board.station as? UIState.Success)?.data
    var crowdLegendOpen by rememberSaveable { mutableStateOf(false) }
    if (crowdLegendOpen) {
        CrowdLegendSheet(onDismiss = { crowdLegendOpen = false })
    }
    val actions = StationListActions(
        onToggleSave = onToggleSave,
        onRetry = onRetry,
        onOpenMaps = onOpenMaps,
        onOtw = onOtw,
        onOpenTimetable = { onOpenTimetable(station?.name ?: placeholderTitle) },
        onOpenStation = onOpenStation,
        onOpenAttributions = onOpenAttributions,
        onOpenLine = onOpenLine,
        onOpenLineCard = onOpenLineCard,
        onOpenCrowdLegend = { crowdLegendOpen = true },
    )

    if (host != null) {
        DockedStation(host, state, now, offline, actions, sheetHeader)
    } else {
        StationPage(state, now, offline, innerPadding, placeholderTitle, placeholderLineKeys, openedFromSearch, onClose, actions, pageHeader)
    }
}

/**
 * The phone map's sheet (the web's `StationSheet` docked): the header floats over the map with the
 * crowd under the name, OTW, Jadwal and the pin dock above the sheet, and the sheet rises into the
 * page, its large title first in the list and the actions as the row the dock lands on.
 */
@Composable
private fun DockedStation(
    host: DetailSheetHost,
    state: StationUiState,
    now: LocalDateTime,
    offline: Boolean,
    actions: StationListActions,
    sheetHeader: StationSheetHeader?,
) {
    val board = state.board
    val unservedName = state.unserved?.let { stringResource(it.name) }
    val shown = when (val station = board.station) {
        is UIState.Success -> directionalBaseName(station.data.name) to station.data.lineKeys
        is UIState.Idle, is UIState.Loading, is UIState.Error -> unservedName?.let { it to emptyList() }
    }
    val resolved = remember(board.stationId, shown?.second, state.lines) {
        stationLines(board.stationId, shown?.second.orEmpty(), state.lines)
    }
    val ownTints = remember(resolved) { resolved.map { it.second.colorCode } }
    val tints = sheetHeader?.tints ?: ownTints
    val loading = shown == null && board.station !is UIState.Error
    val crowd = state.crowding?.at(now.hour)
    // The crowd badge as the header's "density" piece, for a hub's header and title to place.
    val crowdPiece: (@Composable () -> Unit)? = crowd?.let { range ->
        {
            Box(Modifier.sheetMorph("density")) {
                CrowdBadge(range = range, onClick = actions.onOpenCrowdLegend, header = true)
            }
        }
    }
    val halte = isTransJakarta(board.stationId)
    val topInset = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val bottomInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

    host.Sheet(
        tints = tints,
        pageMode = true,
        header = { close ->
            if (sheetHeader != null) {
                sheetHeader.header(close, crowdPiece)
                return@Sheet
            }
            StationFloatingHeader(
                stationId = board.stationId,
                resolved = resolved,
                title = shown?.first,
                isLoading = loading,
                crowd = crowd,
                tints = tints,
                onOpenCrowdLegend = actions.onOpenCrowdLegend,
                onClose = close,
            )
        },
        dock = {
            StationDock(
                stationKey = board.stationId,
                onOtw = actions.onOtw,
                onOpenTimetable = if (halte) null else actions.onOpenTimetable,
                saved = state.saved,
                onToggleSave = actions.onToggleSave,
            )
        },
    ) {
        val chrome = LocalSheetChrome.current
        StationList(
            state = state,
            now = now,
            offline = offline,
            listState = rememberLazyListState(),
            contentPadding = PaddingValues(bottom = bottomInset + 32.dp),
            stickyTop = topInset + PageBarHeight,
            crowdInHeader = true,
            actions = actions,
            modifier = Modifier.fillMaxSize(),
            listModifier = Modifier.pageBarFade(chrome?.pageHeader, topInset) { chrome?.progress?.invoke() ?: 1f },
            docked = true,
            title = {
                item(key = "title") {
                    SheetPageTitle {
                        if (sheetHeader != null) {
                            sheetHeader.titleBlock(chrome?.pageHeader, topInset + 32.dp, crowdPiece)
                            return@SheetPageTitle
                        }
                        PageTitleBlock(
                            tints = tints,
                            isLoading = loading,
                            title = shown?.first,
                            state = chrome?.pageHeader,
                            skeleton = TitleSkeletonShape(roundels = 2, lines = 1),
                            topPadding = topInset + 32.dp,
                            eyebrow = {
                                StationRoundelRow(board.stationId, resolved, RoundelSize.MD, morph = "roundels")
                            },
                            children = crowdPiece?.let { piece -> { piece() } },
                        )
                    }
                }
            },
        )
    }
}

/** What the list's rows do, gathered so the hosts pass them down as one. */
private class StationListActions(
    val onToggleSave: () -> Unit,
    val onRetry: () -> Unit,
    val onOpenMaps: (Station) -> Unit,
    val onOtw: (OtwEnd) -> Unit,
    val onOpenTimetable: () -> Unit,
    val onOpenStation: (stationId: String) -> Unit,
    val onOpenAttributions: () -> Unit,
    val onOpenLine: (lineKey: String) -> Unit,
    val onOpenLineCard: (lineKey: String) -> Unit,
    val onOpenCrowdLegend: () -> Unit,
)

/**
 * The standalone page (the web's `routes/station.tsx`): [PageTitleBlock] as the list's first row,
 * tinted by the station's lines with their MD roundels over the name and this hour's crowd under it,
 * and the compact bar with the SM roundels after the name. The jump bar pins under that bar.
 */
@Composable
private fun StationPage(
    state: StationUiState,
    now: LocalDateTime,
    offline: Boolean,
    innerPadding: PaddingValues,
    placeholderTitle: String?,
    placeholderLineKeys: List<String>,
    openedFromSearch: Boolean,
    onClose: () -> Unit,
    actions: StationListActions,
    pageHeader: StationPageHeader? = null,
) {
    val board = state.board
    val unservedName = state.unserved?.let { stringResource(it.name) }
    val shown = when (val station = board.station) {
        is UIState.Success -> directionalBaseName(station.data.name) to station.data.lineKeys
        is UIState.Idle, is UIState.Loading -> (unservedName ?: placeholderTitle)?.let {
            it to if (unservedName != null) emptyList() else placeholderLineKeys
        }
        is UIState.Error -> unservedName?.let { it to emptyList() }
    }
    val resolved = remember(board.stationId, shown?.second, state.lines) {
        stationLines(board.stationId, shown?.second.orEmpty(), state.lines)
    }
    val tints = remember(resolved) { resolved.map { it.second.colorCode } }
    val topInset = innerPadding.calculateTopPadding()
    val headerState = rememberPageHeaderState()
    val crowd = state.crowding?.at(now.hour)

    PageHeaderScaffold(
        state = headerState,
        tints = pageHeader?.tints ?: tints,
        title = if (pageHeader != null) pageHeader.title else shown?.first,
        onClose = pageHeader?.onClose ?: onClose,
        closeLabel = pageHeader?.closeLabel ?: stringResource(R.string.station_close_description),
        modifier = Modifier
            .fillMaxSize()
            .background(StationBackground),
        topInset = topInset,
        compactExtra = if (pageHeader != null) {
            pageHeader.compactExtra
        } else {
            { StationRoundelRow(board.stationId, resolved, RoundelSize.SM) }
        },
    ) {
        StationList(
            state = state,
            now = now,
            offline = offline,
            listState = rememberLazyListState(),
            contentPadding = PaddingValues(bottom = innerPadding.calculateBottomPadding() + 32.dp),
            stickyTop = topInset + PageBarHeight,
            // A hub's title has no room for this station's crowd: it stays in the list, as in a sheet.
            crowdInHeader = pageHeader == null,
            actions = actions,
            modifier = Modifier.fillMaxSize(),
            listModifier = Modifier.pageBarFade(headerState, topInset),
            title = {
                item(key = "title") {
                    if (pageHeader != null) {
                        pageHeader.titleBlock(headerState, topInset + 32.dp)
                        return@item
                    }
                    PageTitleBlock(
                        tints = tints,
                        isLoading = shown == null && board.station !is UIState.Error,
                        title = shown?.first,
                        state = headerState,
                        skeleton = TitleSkeletonShape(roundels = 2, lines = 1),
                        topPadding = topInset + 32.dp,
                        eyebrow = {
                            StationRoundelRow(
                                stationId = board.stationId,
                                resolved = resolved,
                                size = RoundelSize.MD,
                                shared = openedFromSearch,
                                popIn = !openedFromSearch,
                            )
                        },
                        // Lands here from the name the station was opened from, scaling up to this one.
                        nameModifier = Modifier.sharedStationName(board.stationId),
                        children = crowd?.let { range ->
                            { CrowdBadge(range = range, onClick = actions.onOpenCrowdLegend, header = true) }
                        },
                    )
                }
            },
        )
    }
}

/** The list items after the departures, in order: the jump bar's sections and what sits among them. */
private object Keys {
    const val JUMP_BAR = "jump-bar"
    const val AMENITIES = "amenities"
    const val EXITS = "exits"
    const val MAPS = "maps"
    const val TRANSFERS = "transfers-heading"
    const val REPORT = "report-issue"
    fun transfer(id: String) = "transfer:$id"
}

/**
 * Everything under the title: the actions and departures with the last trains, then the station's
 * facilities, exits, location and transfers, which the jump bar ([StationJumpBar]) pinned at
 * [stickyTop] scrolls to.
 */
@Composable
private fun StationList(
    state: StationUiState,
    now: LocalDateTime,
    offline: Boolean,
    listState: LazyListState,
    contentPadding: PaddingValues,
    stickyTop: Dp,
    crowdInHeader: Boolean,
    actions: StationListActions,
    modifier: Modifier = Modifier,
    /** Fades the list out under the compact bar; not the jump bar, which pins there. */
    listModifier: Modifier = Modifier,
    title: (LazyListScope.() -> Unit)? = null,
    /** In the map's sheet rising into the page: the action row is the dock's landing ([dockedRow]). */
    docked: Boolean = false,
) {
    val board = state.board
    val station = (board.station as? UIState.Success)?.data
    val timetableShown = (board.timetable as? UIState.Success)?.data?.isNotEmpty() == true
    listState.RevealInsertedTop(offline && timetableShown)
    val transfers = (state.transfers as? UIState.Success)?.data.orEmpty()
    val hasMaps = station?.latitude != null && station.longitude != null

    // Only the sections that render: exits and transfers are absent at most stations, and a chip
    // that scrolls nowhere is worse than none.
    val sections = buildList {
        add(JumpSection(Keys.AMENITIES, stringResource(R.string.station_amenities_title)))
        if (state.exits.isNotEmpty()) add(JumpSection(Keys.EXITS, stringResource(R.string.station_exits_title)))
        if (transfers.isNotEmpty()) add(JumpSection(Keys.TRANSFERS, stringResource(R.string.station_transfers_title)))
    }
    val jumpBar = station != null && state.unserved == null && sections.size >= 2
    // The rows from the jump bar down, in order: from the end, their index is known without
    // counting what the departures drew above them.
    val trailing = buildList {
        if (jumpBar) add(Keys.JUMP_BAR)
        add(Keys.AMENITIES)
        if (state.exits.isNotEmpty()) add(Keys.EXITS)
        if (hasMaps) add(Keys.MAPS)
        if (transfers.isNotEmpty()) {
            add(Keys.TRANSFERS)
            transfers.forEach { add(Keys.transfer(it.id)) }
        }
        add(Keys.REPORT)
    }

    val density = LocalDensity.current
    val stickyTopPx = with(density) { stickyTop.toPx() }
    val barGapPx = with(density) { JumpBarGap.toPx() }
    val barHeightPx = with(density) { JumpBarHeight.toPx() }
    val scope = rememberCoroutineScope()

    Box(modifier) {
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize().then(listModifier),
            contentPadding = contentPadding,
        ) {
            title?.invoke(this)
            stationRows(state, now, offline, crowdInHeader, actions, jumpBar, title != null, docked)
        }

        if (jumpBar) {
            // The bar is a gap in the list where it scrolls with the page, drawn here, over it, so
            // it can stay pinned under the header once its place has scrolled up past there.
            val barTop by remember(trailing, stickyTopPx) {
                derivedStateOf { jumpBarTop(listState, trailing, barGapPx, stickyTopPx) }
            }
            val active by remember(trailing, sections, stickyTopPx) {
                derivedStateOf {
                    activeSection(listState, trailing, sections, barTop, barHeightPx) { key -> with(density) { litGap(key).toPx() } }
                }
            }
            if (barTop != null) {
                StationJumpBar(
                    sections = sections,
                    active = active,
                    onJump = { section ->
                        scope.launch {
                            val index = listState.layoutInfo.totalItemsCount - trailing.size + trailing.indexOf(section.key)
                            // The heading lands flush under the pinned bar, past the row's own top gap.
                            val target = stickyTopPx + barHeightPx - with(density) { sectionGap(section.key).toPx() }
                            val padding = -listState.layoutInfo.viewportStartOffset
                            listState.animateScrollToItem(index, (padding - target).roundToInt())
                        }
                    },
                    modifier = Modifier.offset { IntOffset(0, (barTop ?: 0f).roundToInt()) },
                )
            }
        }
    }
}

/** Where an item's top is on screen: lazy offsets count from past the list's top padding. */
private fun LazyListState.screenTop(offset: Int): Float = (offset - layoutInfo.viewportStartOffset).toFloat()

/**
 * The jump bar's top on screen: where its gap in the list is, but never above [stickyTop] once that
 * has scrolled up past there; null while the gap is still below the screen.
 */
private fun jumpBarTop(listState: LazyListState, trailing: List<String>, gapPx: Float, stickyTop: Float): Float? {
    val visible = listState.layoutInfo.visibleItemsInfo
    val bar = visible.firstOrNull { it.key == Keys.JUMP_BAR }
    if (bar != null) {
        return maxOf(listState.screenTop(bar.offset) + gapPx, stickyTop)
    }
    // Out of view: pinned if something after it is on screen, else it is still to come.
    return if (visible.any { it.key in trailing }) stickyTop else null
}

/**
 * The section scrolled to: the last whose top has reached the bar's bottom, a pixel of slack for a
 * jump that lands on its edge. Scrolled to the end, the last section counts as reached even though a
 * short closing section never gets up to the bar.
 */
private fun activeSection(
    listState: LazyListState,
    trailing: List<String>,
    sections: List<JumpSection>,
    barTop: Float?,
    barHeight: Float,
    gapOf: (String) -> Float,
): String? {
    barTop ?: return null
    val info = listState.layoutInfo
    val visible = info.visibleItemsInfo
    val firstTrailing = visible.firstOrNull { it.key in trailing }?.let { trailing.indexOf(it.key) }
    val barBottom = barTop + barHeight
    var current: String? = null
    for (section in sections) {
        val item = visible.firstOrNull { it.key == section.key }
        val reached = when {
            // The section starts past its row's top gap, as the web's section starts past its margin.
            item != null -> listState.screenTop(item.offset) + gapOf(section.key) <= barBottom + 1
            // Not on screen: reached if it lies above what is.
            firstTrailing != null -> trailing.indexOf(section.key) < firstTrailing
            else -> false
        }
        if (reached) current = section.key
    }
    val scrolled = listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0
    if (scrolled && !listState.canScrollForward) current = sections.last().key
    return current
}

/** The gap a section's row leaves above its heading: what a jump lands past. */
private fun sectionGap(key: String): Dp = if (key == Keys.AMENITIES) 8.dp else 32.dp

/**
 * How far below its row's top a section counts as reached. The web measures each section's own box,
 * past its margin, except Pintu Keluar: its target is a wrapper whose top includes the gap, so it
 * lights 32dp sooner.
 */
private fun litGap(key: String): Dp = if (key == Keys.EXITS) 0.dp else sectionGap(key)

/**
 * The rows themselves, in the web's order: the retired notice, the departures (or what stands in for
 * them), the memorial, the jump bar's gap, Fasilitas, Pintu Keluar, Google Maps and Integrasi.
 */
private fun LazyListScope.stationRows(
    state: StationUiState,
    now: LocalDateTime,
    offline: Boolean,
    crowdInHeader: Boolean,
    actions: StationListActions,
    jumpBar: Boolean,
    titled: Boolean,
    docked: Boolean,
) {
    val board = state.board
    val station = (board.station as? UIState.Success)?.data
    // Under a title row the content starts mt-4 below it; a floating header's list is padded instead.
    val lead = if (titled) 16.dp else 0.dp

    state.unserved?.let { unserved ->
        // Nothing was fetched: the notice is the page.
        item(key = "unserved") {
            UnservedNotice(unserved, Modifier.padding(start = 16.dp, top = lead, end = 16.dp))
        }
        reportIssue(board.stationId)
        return
    }

    // Above everything, as on the web: it reframes the whole page. The name, lines and facilities
    // below are still true of the building, but no train calls here.
    state.retired?.let { retired ->
        item(key = "retired") {
            NoticeBanner(
                message = stringResource(retired.message),
                linkLabel = retired.redirect?.let { stringResource(it.label) },
                onLinkClick = { retired.redirect?.let { actions.onOpenStation(it.stationId) } },
                modifier = Modifier
                    .padding(horizontal = 16.dp)
                    .padding(top = lead, bottom = 16.dp),
            )
        }
    }
    val top = if (state.retired != null) 0.dp else lead

    val stationState = board.station
    if (stationState is UIState.Error) {
        // Nothing below can be drawn without the station, so one state stands for it all.
        item(key = "station-failed") {
            LoadProblemState(
                problem = if (offline || stationState.isOffline()) LoadProblem.OFFLINE else LoadProblem.ERROR,
                onRetry = actions.onRetry,
                modifier = Modifier.padding(start = 16.dp, top = top, end = 16.dp),
            )
        }
        return
    }

    departures(
        board = board,
        lines = state.lines,
        now = now,
        offline = offline,
        retired = state.retired != null,
        top = top,
        // The clock's hour, so the badge moves on with the page rather than with a refetch.
        crowd = if (crowdInHeader) null else state.crowding?.at(now.hour),
        crowdPending = !crowdInHeader && state.crowdingPending,
        // The actions need only the station, so they show while the board loads.
        stationLoaded = station != null,
        saved = state.saved,
        actions = actions,
        docked = docked,
    )

    if (station == null) {
        return
    }

    if (station.id.equals(BEKASI_TIMUR_ID, ignoreCase = true)) {
        item(key = "memorial") {
            BekasiTimurMemorial(Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp))
        }
    }

    if (jumpBar) {
        // Its place in the page: mt-6 and the bar's own height. The bar itself is drawn over it.
        item(key = Keys.JUMP_BAR) {
            Spacer(Modifier.height(JumpBarGap + JumpBarHeight))
        }
    }

    // Under the jump bar, mt-2 on top of the bar's own py-2 makes the gap the heading has to the grid
    // below. Without a bar it keeps the ordinary section spacing.
    item(key = Keys.AMENITIES) {
        AmenityList(
            amenities = station.amenities,
            modifier = Modifier.padding(start = 16.dp, top = if (jumpBar) 8.dp else 32.dp, end = 16.dp),
        )
    }

    if (state.exits.isNotEmpty()) {
        item(key = Keys.EXITS) {
            StationExits(
                exits = state.exits,
                modifier = Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp),
                onOpenStation = actions.onOpenStation,
                onOpenAttributions = actions.onOpenAttributions,
            )
        }
    }

    // Outside the departures, as on the web: a halte with no timetable still deserves a way there.
    if (station.latitude != null && station.longitude != null) {
        item(key = Keys.MAPS) {
            OpenInMapsButton(
                onClick = { actions.onOpenMaps(station) },
                modifier = Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp),
            )
        }
    }

    // Outside the departures: a TransJakarta halte with no timetable still has its transfers.
    val transfers = (state.transfers as? UIState.Success)?.data.orEmpty()
    if (transfers.isNotEmpty()) {
        item(key = Keys.TRANSFERS) {
            // Inset by the page's gutter like the sections above, then by the section's own.
            TransfersHeading(Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp))
        }
        itemsIndexed(transfers, key = { _, transfer -> Keys.transfer(transfer.id) }) { _, transfer ->
            TransferRow(
                transfer = transfer,
                lines = state.lines,
                modifier = Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp),
                onOpenLine = actions.onOpenLine,
            )
        }
    }

    reportIssue(station.id)
}

/** DOCKED_ROW_PX and DOCKED_ROW_GAP_PX: the docked page row, and the gap a halte's list lacks under it. */
private val DockedRowHeight = 56.dp
private val DockedRowGap = 16.dp

/**
 * The page's action row inside the map's sheet (the web's `DockedPageRow`): what the docked pills
 * land on. It fades in with the rise and moves everything under it down to make room, by the
 * sheet's progress. Over a timetable the cards keep their own gap under it ([halte] lacks one). Its
 * buttons take taps only once the sheet has settled at full ([StationActions]'s `interactive`).
 */
@Composable
private fun DockedRow(top: Dp, halte: Boolean, content: @Composable () -> Unit) {
    val chrome = LocalSheetChrome.current
    Box(
        Modifier
            .padding(start = 16.dp, top = top, end = 16.dp)
            .layout { measurable, constraints ->
                val placeable = measurable.measure(constraints)
                val p = chrome?.progress?.invoke() ?: 1f
                val height = if (halte) {
                    p * (DockedRowHeight + DockedRowGap).toPx()
                } else {
                    p * DockedRowHeight.toPx() + DockedRowGap.toPx()
                }
                layout(placeable.width, height.roundToInt()) { placeable.place(0, 0) }
            },
    ) {
        content()
    }
}

/** "Laporkan masalah" closing the page, lined up with the sections' headings. */
private fun LazyListScope.reportIssue(stationId: String) {
    item(key = Keys.REPORT) {
        ReportIssueLink(
            page = stationWebLink(stationId),
            modifier = Modifier.padding(start = 32.dp, top = 32.dp, end = 32.dp),
        )
    }
}

/**
 * The action row and the line cards, or what stands in for them: a skeleton while the board loads,
 * the web's empty state with a retry when it failed or the device is offline, and for an empty board
 * a halte's frequencies (TransJakarta publishes no timetable), nothing at a [retired] station, or
 * "Jadwal Tidak Tersedia".
 *
 * The action row goes with the board, as the web's `pageActions`: OTW, Jadwal and the pin over a
 * timetable, OTW and the pin over a halte's frequencies, none where neither loaded. It needs only the
 * station, so it shows while the board loads, laid out as the loaded board lays it out.
 *
 * A list item per card rather than one item holding them all, so opening the page builds and
 * measures only the cards on screen. One item had the frame a station opens on lay out every card
 * the station has, an interchange's below the fold included, twice over while the shared transition
 * worked out where everything lands.
 */
private fun LazyListScope.departures(
    board: StationBoard,
    lines: Map<String, LineInfo>,
    now: LocalDateTime,
    offline: Boolean,
    retired: Boolean,
    top: Dp,
    crowd: CrowdRange?,
    crowdPending: Boolean,
    stationLoaded: Boolean,
    saved: Boolean,
    actions: StationListActions,
    docked: Boolean,
) {
    val inset = Modifier.padding(horizontal = 16.dp)
    val halte = isTransJakarta(board.stationId)
    val operator = board.stationId.substringBefore('-')
    val code = board.stationId.substringAfter('-', "")
    var first = true
    // The first row takes the gap under the title; the rest follow on.
    fun lead(): Dp = if (first) top.also { first = false } else 0.dp

    // The web's single h-72 block: the page shows every line, so a per-line skeleton would run
    // screens long at an interchange.
    fun skeleton(gap: Dp) = item(key = "departures-loading") {
        SkeletonBlock(
            modifier = inset
                .padding(top = gap)
                .fillMaxWidth()
                .height(288.dp),
        )
    }

    // Over a real board only, as on the web: a halte's frequencies get none. While the forecast is
    // asked for its row is there already, unseen: the buttons under it don't move from under a thumb
    // when it lands.
    fun crowdRow() {
        if (crowd != null) {
            val gap = lead()
            item(key = "crowd") {
                CrowdBadge(range = crowd, onClick = actions.onOpenCrowdLegend, modifier = inset.padding(top = gap, bottom = 16.dp))
            }
        } else if (crowdPending) {
            val gap = lead()
            item(key = "crowd") {
                Box(modifier = inset.padding(top = gap, bottom = 16.dp).alpha(0f).clearAndSetSemantics {}) {
                    CrowdBadge(range = CrowdPlaceholder, onClick = {})
                }
            }
        }
    }

    // OTW, Jadwal and the pin over a timetable; OTW and the pin over a halte's frequencies (the web
    // leaves the pin out there; the owner wants it).
    // Docked in the map's sheet, only over a loaded board, and as the row the dock lands on.
    fun actionsRow(bottom: Dp, loaded: Boolean = true) {
        if (docked && !loaded) return
        val gap = lead()
        if (docked) {
            item(key = "actions") {
                DockedRow(top = gap, halte = halte) {
                    StationActions(
                        stationKey = board.stationId,
                        onOtw = actions.onOtw,
                        onOpenTimetable = if (halte) null else actions.onOpenTimetable,
                        saved = saved,
                        onToggleSave = actions.onToggleSave,
                        docked = true,
                        interactive = LocalSheetChrome.current?.settledFull != false,
                    )
                }
            }
            return
        }
        item(key = "actions") {
            StationActions(
                stationKey = board.stationId,
                onOtw = actions.onOtw,
                onOpenTimetable = if (halte) null else actions.onOpenTimetable,
                saved = saved,
                onToggleSave = actions.onToggleSave,
                modifier = inset.padding(top = gap, bottom = bottom),
            )
        }
    }

    fun failed(problem: LoadProblem, retry: () -> Unit = {}) {
        val gap = lead()
        item(key = "departures-failed") {
            LoadProblemState(problem = problem, onRetry = retry, modifier = inset.padding(top = gap))
        }
    }

    if (halte) {
        // A halte's frequencies are its board, asked for in place of a timetable that is always a
        // 404, so they come before the offline check, as on the web: cached ones show offline too.
        // A missing schedule is a fact about the operator, so trip planning stays on offer, but not
        // over a failed load, which says nothing yet.
        when (val frequencies = board.frequencies) {
            is UIState.Idle, is UIState.Loading -> {
                if (stationLoaded) actionsRow(bottom = 16.dp, loaded = false)
                skeleton(lead())
            }

            is UIState.Error -> failed(
                if (offline || frequencies.isOffline()) LoadProblem.OFFLINE else LoadProblem.ERROR,
                actions.onRetry,
            )

            is UIState.Success -> {
                // OTW leads, as it does above a timetable: it is the one action here, and the list
                // can run long enough to push it off screen.
                actionsRow(bottom = 16.dp)
                val gap = lead()
                item(key = "departures-frequencies") {
                    HalteFrequencies(frequencies = frequencies.data, lines = lines, modifier = inset.padding(top = gap))
                }
            }
        }
        return
    }

    when (val timetable = board.timetable) {
        is UIState.Idle, is UIState.Loading -> {
            if (stationLoaded) {
                crowdRow()
                actionsRow(bottom = 0.dp, loaded = false)
                skeleton(16.dp)
            } else {
                skeleton(lead())
            }
        }

        is UIState.Error -> failed(
            if (offline || timetable.isOffline()) LoadProblem.OFFLINE else LoadProblem.ERROR,
            actions.onRetry,
        )

        is UIState.Success -> when {
            timetable.data.isNotEmpty() -> {
                // Over a board that may have been loaded before the connection went, as on the web,
                // or one that couldn't be refreshed when it was due: either way, how old it is.
                if (offline || board.isOutdated) {
                    val gap = lead()
                    item(key = "offline-banner") {
                        NoticeBanner(
                            message = stringResource(
                                if (offline) R.string.station_offline_banner else R.string.station_outdated_banner,
                            ),
                            detail = board.updatedAt?.let { updatedAgoText(it) },
                            modifier = inset.padding(top = gap, bottom = 16.dp),
                        )
                    }
                }
                crowdRow()
                actionsRow(bottom = 16.dp)
                // Thin service last (DEPRIORITIZED_LINES), for the boards and the last trains alike.
                val ordered = deprioritizeLines(timetable.data, { it.lineKey }, operator, code)
                itemsIndexed(ordered, key = { _, line -> "line:${line.lineKey}" }) { index, line ->
                    LineCard(
                        line = line,
                        lineInfo = lines[line.lineKey],
                        now = now,
                        nextDayLine = board.nextDayLine(line),
                        stationCode = code.uppercase(),
                        // Its name opens the line's page, as on the web; a corridor has none.
                        onHeaderClick = if (hasLinePage(line.lineKey)) {
                            { actions.onOpenLineCard(line.lineKey) }
                        } else {
                            null
                        },
                        // Lands here from the same card on the home feed.
                        modifier = inset
                            .padding(top = if (index == 0) 0.dp else 8.dp)
                            .sharedLineCard(board.stationId, line.lineKey, joinAfterFirstFrame = true),
                    )
                }
                lastTrains(ordered, lines)
            }

            // Offline before anything else, as on the web: an empty board then says nothing about
            // the station, and a retry once connected may well fill it.
            offline -> failed(LoadProblem.OFFLINE, actions.onRetry)

            // A retired station has no schedule by definition, and its notice above already says
            // so; "Jadwal Tidak Tersedia" under it would read as a failure, as the web notes.
            retired -> Unit

            // Loaded, and empty: no retry, which would only answer the same.
            else -> failed(LoadProblem.NO_DATA)
        }
    }
}

/** Stands in for the forecast while it loads: only its size is used. */
private val CrowdPlaceholder = CrowdRange(CrowdLevel.LENGANG, CrowdLevel.LENGANG)

/** The "Kereta terakhir" cards, one item each, under a heading of their own. */
private fun LazyListScope.lastTrains(timetable: List<LineTimetable>, lines: Map<String, LineInfo>) {
    val lastTrainLines = lastTrains(timetable)
    if (lastTrainLines.isEmpty()) {
        return
    }
    item(key = "last-trains-heading") {
        // Inset by the page's gutter and then the section's own, as the headings further down are.
        LastTrainsHeading(Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp, bottom = 16.dp))
    }
    itemsIndexed(lastTrainLines, key = { _, line -> "last-train:${line.lineKey}" }) { index, line ->
        LastTrainCard(
            line = line,
            lineInfo = lines[line.lineKey],
            modifier = Modifier
                .padding(horizontal = 16.dp)
                .padding(top = if (index == 0) 0.dp else 16.dp),
        )
    }
}

/** The web's EmptyState in its no-data form, worded for the station. */
@Composable
private fun UnservedNotice(unserved: UnservedStation, modifier: Modifier = Modifier) {
    CommuteEmptyState(
        illustration = painterResource(CoreUiR.drawable.img_search_empty),
        illustrationDescription = stringResource(R.string.station_unserved_illustration_description),
        title = stringResource(unserved.title),
        body = AnnotatedString(stringResource(unserved.message)),
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 16.dp),
    )
}


/**
 * Whether the line keyed [lineKey] (`KCI:B`) has a page to open. The web gives TransJakarta
 * corridors none, even those the API has a topology for.
 */
private fun hasLinePage(lineKey: String): Boolean {
    val operator = lineKey.substringBefore(':', "")
    return operator.isNotEmpty() && operator != OPERATOR_TJ && codeOfLineKey(lineKey).isNotEmpty()
}

/** The page of the line keyed [lineKey], with the name and colour the page shows meanwhile. */
internal fun lineRoute(lineKey: String, lines: Map<String, LineInfo>): Route.Line? {
    if (!hasLinePage(lineKey)) {
        return null
    }
    val info = lines[lineKey]
    return Route.Line(
        operator = lineKey.substringBefore(':'),
        lineCode = codeOfLineKey(lineKey),
        title = info?.name,
        colorCode = info?.colorCode,
    )
}

/** The station's pin in Google Maps, labelled with its name, as the web links it. */
internal fun mapsUrl(station: Station): String? {
    val latitude = station.latitude ?: return null
    val longitude = station.longitude ?: return null
    return "https://maps.google.com/maps?q=$latitude,$longitude(${Uri.encode(station.name)})"
}

private val previewLines = mapOf("KCI:B" to LineInfo("Lin Bogor", "B", "#EE3D43", "KCI"))

@Preview(showBackground = true)
@Composable
private fun StationContentPreview() {
    CommutePreviewScaffold {
        StationContent(
            state = StationUiState(
                board = StationBoard.loading("KCI-MRI").copy(
                    station = UIState.Success(
                        Station(
                            id = "KCI-MRI",
                            name = "Manggarai",
                            operator = "KCI",
                            code = "MRI",
                            lineKeys = listOf("KCI:B"),
                            amenities = listOf(Amenity("TOILET", null), Amenity("PRAYING_ROOM", null)),
                            latitude = -6.21,
                            longitude = 106.8498,
                        ),
                    ),
                    timetable = UIState.Success(emptyList()),
                ),
                lines = previewLines,
                saved = false,
            ),
            now = LocalDateTime.of(2026, 10, 1, 8, 0),
            innerPadding = PaddingValues(),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun StationContentLoadingPreview() {
    CommutePreviewScaffold {
        StationContent(
            state = StationUiState(board = StationBoard.loading("KCI-MRI"), lines = emptyMap(), saved = false),
            now = LocalDateTime.of(2026, 10, 1, 8, 0),
            innerPadding = PaddingValues(),
        )
    }
}
