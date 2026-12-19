package id.shiorilabs.commute.feature.hub.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.type.OtwEnd
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chrisbanes.haze.hazeSource
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.navigation.hubWebLink
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.ProblemPanel
import id.shiorilabs.commute.core.ui.components.ReportIssueLink
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.frost.FrostedHeaderPage
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.hub.R
import id.shiorilabs.commute.feature.hub.domain.Hub
import id.shiorilabs.commute.feature.hub.domain.HubKind
import id.shiorilabs.commute.feature.hub.domain.HubMember
import id.shiorilabs.commute.feature.hub.presentation.components.HubHeader
import id.shiorilabs.commute.feature.hub.presentation.components.HubMemberRow
import id.shiorilabs.commute.feature.hub.presentation.components.HubPlaceHeader
import id.shiorilabs.commute.feature.hub.presentation.components.rememberHubSelection
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.presentation.StationBody

/** The page is white, as on the web, like the station page. */
private val HubBackground: Color
    @Composable get() = MaterialTheme.colorScheme.surfaceContainerLowest

/**
 * A hub's page, the web's `/hubs/{slug}`: its name and kind, then its member stations, each opening
 * its own page. While the hub loads, [placeholderTitle] (the name search showed) stands in for the
 * title.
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

/** The hub page itself, for [HubScreen] and the map's sheet ([HubSheetImpl]). */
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
            onClose = onClose,
            onOpenPage = onOpenPage,
            onOpenStation = onOpenStationId,
            onOtw = onOtw,
            onIsolateLine = onIsolateLine,
            onSelectMember = onSelectMember,
        )
        return
    }
    FrostedHeaderPage(
        surfaceColor = HubBackground,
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
        ) {
            when (val hub = state.hub) {
                is UIState.Idle, is UIState.Loading -> items(count = SKELETON_ROWS, key = { "skeleton:$it" }) {
                    MemberSkeleton()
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
                    // Over a hub loaded before the connection went, or one that couldn't be
                    // refreshed when it was due: either way, how old it is.
                    if (offline || state.isOutdated) {
                        item(key = "offline-banner") {
                            NoticeBanner(
                                message = stringResource(
                                    if (offline) R.string.hub_offline_banner else R.string.hub_outdated_banner,
                                ),
                                detail = state.updatedAt?.let { updatedAgoText(it) },
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                            )
                        }
                    }
                    val members = hub.data.members
                    itemsIndexed(members, key = { _, member -> "member:${member.id}" }) { index, member ->
                        HubMemberRow(
                            member = member,
                            lines = state.lines,
                            showDivider = index < members.lastIndex,
                            onClick = { onOpenStation(member) },
                        )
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
    }
}

/**
 * A place hub (integrated or directional): its operator tiles, sides and lines as the header, and
 * the selected member's own station page as the body, fresh for each member.
 */
@Composable
private fun HubPlaceContent(
    hub: Hub,
    lines: Map<String, LineInfo>,
    innerPadding: PaddingValues,
    initialMemberId: String?,
    stationBody: StationBody,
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
    }
}

/** The web's three skeleton rows: a name's bar over a shorter one for its lines. */
private const val SKELETON_ROWS = 3

@Composable
private fun MemberSkeleton() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 32.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        SkeletonBlock(
            modifier = Modifier
                .width(160.dp)
                .height(20.dp),
            shape = MaterialTheme.shapes.small,
        )
        SkeletonBlock(
            modifier = Modifier
                .width(96.dp)
                .height(20.dp),
            shape = MaterialTheme.shapes.small,
        )
    }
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
