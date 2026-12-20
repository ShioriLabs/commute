package id.shiorilabs.commute.feature.hub.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chrisbanes.haze.hazeSource
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.navigation.hubWebLink
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.PageHeaderScaffold
import id.shiorilabs.commute.core.ui.components.PageTitleBlock
import id.shiorilabs.commute.core.ui.components.ProblemPanel
import id.shiorilabs.commute.core.ui.components.ReportIssueLink
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.TitleSkeletonShape
import id.shiorilabs.commute.core.ui.components.rememberPageHeaderState
import id.shiorilabs.commute.core.ui.frost.FrostedHeaderPage
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.hub.R
import id.shiorilabs.commute.feature.hub.domain.Hub
import id.shiorilabs.commute.feature.hub.domain.HubKind
import id.shiorilabs.commute.feature.hub.domain.HubMember
import id.shiorilabs.commute.feature.hub.domain.groupByOperator
import id.shiorilabs.commute.feature.hub.presentation.components.HubHeader
import id.shiorilabs.commute.feature.hub.presentation.components.HubMemberGroup
import id.shiorilabs.commute.feature.hub.presentation.components.HubMemberSkeleton
import id.shiorilabs.commute.feature.hub.presentation.components.HubMemberSummary
import id.shiorilabs.commute.feature.hub.presentation.components.HubModeGlyphs
import id.shiorilabs.commute.feature.hub.presentation.components.HubPlaceHeader
import id.shiorilabs.commute.feature.hub.presentation.components.HubPlaceTitle
import id.shiorilabs.commute.feature.hub.presentation.components.HubSelection
import id.shiorilabs.commute.feature.hub.presentation.components.memberLines
import id.shiorilabs.commute.feature.hub.presentation.components.rememberHubSelection
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.presentation.StationBody
import id.shiorilabs.commute.feature.station.presentation.StationPageHeader
import id.shiorilabs.commute.feature.station.presentation.components.StationRoundels

/**
 * A hub's page, the web's `/hubs/{slug}`: its name as the page's tinted title, then its member
 * stations grouped by operator, each opening its own page; a place hub shows its operator tiles and
 * sides as the title and the member picked as the page. While the hub loads, [placeholderTitle] (the
 * name search showed) stands in for the title.
 */
@Composable
fun HubScreen(
    slug: String,
    innerPadding: PaddingValues,
    placeholderTitle: String? = null,
    /** The member a `?m=` link names, or null for the first. */
    initialMemberId: String? = null,
    stationBody: StationBody? = null,
    viewModel: HubViewModel = hiltViewModel<HubViewModel, HubViewModel.Factory>(
        creationCallback = { factory -> factory.create(slug) },
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val offline by rememberIsOffline()

    HubContent(
        state = state,
        slug = slug,
        innerPadding = innerPadding,
        offline = offline,
        placeholderTitle = placeholderTitle,
        initialMemberId = initialMemberId,
        stationBody = stationBody,
        onClose = { navigator.pop() },
        onRetry = viewModel::retry,
        onOpenStation = { member ->
            navigator.goTo(Route.Station(member.id, title = member.name, lineKeys = member.lineKeys))
        },
        onOpenStationId = { id -> navigator.goTo(Route.Station(id)) },
        // Plans a trip here, as the station page's own button does.
        onOtw = { id, end -> navigator.goTo(if (end == OtwEnd.FROM) Route.Otw(fromId = id) else Route.Otw(toId = id)) },
    )
}

/**
 * The hub page itself, for [HubScreen] and, with [sheet], the map's sheet ([HubSheetImpl]).
 *
 * The page wears the web's `PageHeader`: a tinted large title that scrolls away with the content,
 * and a compact bar with the name and X fading in over it. The sheet keeps a header of its own
 * floating over the list.
 */
@Composable
internal fun HubContent(
    state: HubUiState,
    slug: String,
    innerPadding: PaddingValues,
    offline: Boolean = false,
    placeholderTitle: String? = null,
    initialMemberId: String? = null,
    /** Draws a place hub's member under its own header; without it the member list stands in. */
    stationBody: StationBody? = null,
    sheet: Boolean = false,
    onClose: () -> Unit = {},
    onRetry: () -> Unit = {},
    onOpenStation: (HubMember) -> Unit = {},
    /** A transfer tapped inside a place hub's member, by station id. */
    onOpenStationId: (stationId: String) -> Unit = {},
    /** "OTW Ke Sini" on a place hub's member, by station id. */
    onOtw: (stationId: String, end: OtwEnd) -> Unit = { _, _ -> },
    /** A line card's name tapped: false when it can't be handled in place, for its page to open. */
    onIsolateLine: (lineKey: String) -> Boolean = { false },
    /** A place hub's member picked, for a link to it to follow. */
    onSelectMember: (HubMember) -> Unit = {},
    /** In the map's sheet: opens the full page. */
    onOpenPage: (() -> Unit)? = null,
) {
    val hub = (state.hub as? UIState.Success)?.data
    if (hub != null && hub.kind.isPlace && hub.members.isNotEmpty() && stationBody != null) {
        HubPlaceContent(
            hub = hub,
            lines = state.lines,
            innerPadding = innerPadding,
            initialMemberId = initialMemberId,
            stationBody = stationBody,
            sheet = sheet,
            onClose = onClose,
            onOpenPage = onOpenPage,
            onOpenStation = onOpenStationId,
            onOtw = onOtw,
            onIsolateLine = onIsolateLine,
            onSelectMember = onSelectMember,
        )
        return
    }
    val body: LazyListScope.() -> Unit = {
        hubBody(state, slug, offline, onRetry, onOpenStation)
    }
    if (!sheet) {
        HubPage(state, innerPadding, placeholderTitle, onClose, body)
        return
    }
    FrostedHeaderPage(
        surfaceColor = PageGround,
        header = {
            HubHeader(
                hub = state.hub,
                placeholderTitle = placeholderTitle,
                onClose = onClose,
                topInset = innerPadding.calculateTopPadding(),
                onOpenPage = onOpenPage,
            )
        },
    ) { headerHeight, listState, hazeState ->
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .hazeSource(hazeState),
            contentPadding = PaddingValues(
                top = headerHeight,
                bottom = innerPadding.calculateBottomPadding() + 32.dp,
            ),
            content = body,
        )
    }
}

/**
 * A member list's page (the web's `routes/hub.tsx` for a `hub` kind): the name over its kind,
 * tinted by every member's lines, and the compact bar with a mode glyph per operator.
 */
@Composable
private fun HubPage(
    state: HubUiState,
    innerPadding: PaddingValues,
    placeholderTitle: String?,
    onClose: () -> Unit,
    body: LazyListScope.() -> Unit,
) {
    val hub = (state.hub as? UIState.Success)?.data
    val title = hub?.name ?: placeholderTitle?.takeIf { state.hub !is UIState.Error }
    val tints = remember(hub, state.lines) {
        hub?.members.orEmpty().flatMap { member -> memberLines(member, state.lines).map { it.colorCode } }
    }
    val groups = remember(hub) { hub?.let { groupByOperator(it.members) }.orEmpty() }
    val topInset = innerPadding.calculateTopPadding()
    val headerState = rememberPageHeaderState()

    PageHeaderScaffold(
        state = headerState,
        tints = tints,
        title = title,
        onClose = onClose,
        closeLabel = stringResource(R.string.hub_close_description),
        modifier = Modifier
            .fillMaxSize()
            .background(PageGround),
        topInset = topInset,
        compactExtra = if (groups.isEmpty()) null else ({ HubModeGlyphs(groups) }),
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = innerPadding.calculateBottomPadding() + 32.dp),
        ) {
            item(key = "title") {
                PageTitleBlock(
                    tints = tints,
                    // As the web's `isLoading || !hub`: a hub that failed keeps the skeleton.
                    isLoading = title == null,
                    title = title,
                    state = headerState,
                    skeleton = TitleSkeletonShape(lines = 1),
                    topPadding = topInset + 32.dp,
                    children = hub?.let { loaded ->
                        {
                            Text(
                                text = stringResource(kindLabel(loaded.kind)),
                                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                                fontWeight = FontWeight.SemiBold,
                                color = Slate600,
                            )
                        }
                    },
                )
            }
            body()
        }
    }
}

/** The web's HUB_KIND_LABEL. */
internal fun kindLabel(kind: HubKind): Int = when (kind) {
    HubKind.HUB -> R.string.hub_kind_hub
    HubKind.INTEGRATED -> R.string.hub_kind_integrated
    HubKind.DIRECTIONAL -> R.string.hub_kind_directional
}

/** Under the title: the member groups (px-4 gap-4), their skeleton, or what went wrong. */
private fun LazyListScope.hubBody(
    state: HubUiState,
    slug: String,
    offline: Boolean,
    onRetry: () -> Unit,
    onOpenStation: (HubMember) -> Unit,
) {
    when (val hub = state.hub) {
        is UIState.Idle, is UIState.Loading -> item(key = "skeleton") {
            HubMemberSkeleton(Modifier.padding(horizontal = 16.dp))
        }

        is UIState.Error -> item(key = "failed") {
            ProblemPanel(
                message = stringResource(if (hub.isOffline()) R.string.hub_offline else R.string.hub_failed),
                retryLabel = stringResource(R.string.hub_retry),
                onRetry = onRetry,
                modifier = Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp),
            )
        }

        is UIState.Success -> {
            // Over a hub loaded before the connection went, or one that couldn't be refreshed when
            // it was due: either way, how old it is.
            if (offline || state.isOutdated) {
                item(key = "offline-banner") {
                    NoticeBanner(
                        message = stringResource(if (offline) R.string.hub_offline_banner else R.string.hub_outdated_banner),
                        detail = state.updatedAt?.let { updatedAgoText(it) },
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                    )
                }
            }
            val groups = groupByOperator(hub.data.members)
            groups.forEachIndexed { index, group ->
                item(key = "group:${group.operator}") {
                    HubMemberGroup(
                        group = group,
                        lines = state.lines,
                        onOpenStation = onOpenStation,
                        modifier = Modifier.padding(start = 16.dp, top = if (index > 0) 16.dp else 0.dp, end = 16.dp),
                    )
                }
            }
            item(key = "report-issue") {
                // In line with the members' names.
                ReportIssueLink(
                    page = hubWebLink(slug),
                    modifier = Modifier.padding(start = 32.dp, top = 32.dp, end = 32.dp),
                )
            }
        }
    }
}

/**
 * A place hub (integrated or directional): its operator tiles, sides and lines as the title, and the
 * selected member's own station page as the body, fresh for each member. The page's title is tinted
 * by the shown side's lines; the map's sheet floats [HubPlaceHeader] instead.
 */
@Composable
private fun HubPlaceContent(
    hub: Hub,
    lines: Map<String, LineInfo>,
    innerPadding: PaddingValues,
    initialMemberId: String?,
    stationBody: StationBody,
    sheet: Boolean,
    onClose: () -> Unit,
    onOpenPage: (() -> Unit)?,
    onOpenStation: (stationId: String) -> Unit,
    onOtw: (stationId: String, end: OtwEnd) -> Unit,
    onIsolateLine: (lineKey: String) -> Boolean,
    onSelectMember: (HubMember) -> Unit,
) {
    val selection = rememberHubSelection(hub, initialMemberId, onSelectMember)
    val member = selection.member
    key(member.id) {
        if (sheet) {
            stationBody.Content(
                stationId = member.id,
                header = {
                    HubPlaceHeader(
                        selection = selection,
                        lines = lines,
                        onClose = onClose,
                        topInset = innerPadding.calculateTopPadding(),
                        onOpenPage = onOpenPage,
                    )
                },
                innerPadding = innerPadding,
                onOpenStation = onOpenStation,
                onOtw = { end -> onOtw(member.id, end) },
                onIsolateLine = onIsolateLine,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            PlacePage(hub, selection, lines, innerPadding, stationBody, onClose, onOpenStation, onOtw, onIsolateLine)
        }
    }
}

/** A place hub's own page: [selection]'s station under the hub's tinted title, tiles and sides. */
@Composable
private fun PlacePage(
    hub: Hub,
    selection: HubSelection,
    lines: Map<String, LineInfo>,
    innerPadding: PaddingValues,
    stationBody: StationBody,
    onClose: () -> Unit,
    onOpenStation: (stationId: String) -> Unit,
    onOtw: (stationId: String, end: OtwEnd) -> Unit,
    onIsolateLine: (lineKey: String) -> Boolean,
) {
    val member = selection.member
    val resolved = memberLines(member, lines)
    val tints = resolved.map { it.colorCode }
    val roundelsDescription = resolved.joinToString { it.name }
    stationBody.Page(
        stationId = member.id,
        header = StationPageHeader(
            tints = tints,
            title = hub.name,
            closeLabel = stringResource(R.string.hub_close_description),
            onClose = onClose,
            compactExtra = { StationRoundels(resolved, RoundelSize.SM, roundelsDescription) },
            titleBlock = { headerState, topPadding ->
                PageTitleBlock(
                    tints = tints,
                    isLoading = false,
                    title = hub.name,
                    state = headerState,
                    topPadding = topPadding,
                    titleSlot = { HubPlaceTitle(selection) },
                    children = { HubMemberSummary(selection, lines) },
                )
            },
        ),
        innerPadding = innerPadding,
        onOpenStation = onOpenStation,
        onOtw = { end -> onOtw(member.id, end) },
        onIsolateLine = onIsolateLine,
        modifier = Modifier.fillMaxSize(),
    )
}

private val previewHub = Hub(
    slug = "dukuh-atas",
    name = "Dukuh Atas",
    kind = HubKind.HUB,
    members = listOf(
        HubMember("KCI-SUD", "Sudirman", "KCI", listOf("KCI:C")),
        HubMember("KCI-SUDB", "BNI City", "KCI", listOf("KCI:A", "KCI:C")),
        HubMember("MRTJ-DKA", "Dukuh Atas BNI", "MRTJ", listOf("MRTJ:M")),
    ),
)

private val previewLines = mapOf(
    "KCI:C" to LineInfo("Lin Cikarang", "C", "#25B8EB", "KCI"),
    "KCI:A" to LineInfo("Lin Soekarno-Hatta", "A", "#262262", "KCI"),
    "MRTJ:M" to LineInfo("Lin Utara Selatan", "M", "#CA2A51", "MRTJ"),
)

@Preview(showBackground = true)
@Composable
private fun HubContentPreview() {
    CommutePreviewScaffold {
        HubContent(
            slug = "dukuh-atas",
            state = HubUiState(hub = UIState.Success(previewHub), lines = previewLines),
            innerPadding = PaddingValues(),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun HubContentLoadingPreview() {
    CommutePreviewScaffold {
        HubContent(
            slug = "dukuh-atas",
            state = HubUiState(hub = UIState.Loading, lines = emptyMap()),
            innerPadding = PaddingValues(),
            placeholderTitle = "Dukuh Atas",
        )
    }
}
