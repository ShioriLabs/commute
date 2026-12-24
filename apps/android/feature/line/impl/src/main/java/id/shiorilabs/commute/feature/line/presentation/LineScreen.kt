package id.shiorilabs.commute.feature.line.presentation

import id.shiorilabs.commute.core.ui.components.pageBarFade
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.unit.Dp
import id.shiorilabs.commute.core.ui.components.PageHeaderState
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.sheet.SheetPageTitle
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import id.shiorilabs.commute.core.ui.sheet.LocalDetailSheetHost
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.constants.OPERATOR_NAMES
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.LoadProblem
import id.shiorilabs.commute.core.ui.components.LoadProblemState
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.PageHeaderScaffold
import id.shiorilabs.commute.core.ui.components.PageTitleBlock
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.TitleSkeletonShape
import id.shiorilabs.commute.core.ui.components.rememberPageHeaderState
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.line.R
import id.shiorilabs.commute.feature.line.domain.LineDetail
import id.shiorilabs.commute.feature.line.domain.LineSegment
import id.shiorilabs.commute.feature.line.domain.LineStop
import id.shiorilabs.commute.feature.line.domain.SegmentKind
import id.shiorilabs.commute.feature.line.domain.lineStrip
import id.shiorilabs.commute.feature.line.domain.lineSummary
import id.shiorilabs.commute.feature.line.domain.lineTitle
import id.shiorilabs.commute.feature.line.presentation.components.LineHeader
import id.shiorilabs.commute.feature.line.presentation.components.LineStripSkeleton
import id.shiorilabs.commute.feature.line.presentation.components.LineStripView
import id.shiorilabs.commute.feature.station.domain.LineInfo

/** The web's `max-w-md`, which the strip and its skeleton are centred in. */
private val ContentMaxWidth = 448.dp

/**
 * A line's page, the web's `/lines/{operator}/{lineCode}`: its roundel, name and ends as the page's
 * tinted title, then its stations down a rail in its colour. While the line loads,
 * [placeholderTitle] and [placeholderColor] (what the opener showed of it) stand in for the title.
 */
@Composable
fun LineScreen(
    operator: String,
    lineCode: String,
    innerPadding: PaddingValues,
    placeholderTitle: String? = null,
    placeholderColor: String? = null,
    viewModel: LineViewModel = hiltViewModel<LineViewModel, LineViewModel.Factory>(
        creationCallback = { factory -> factory.create(operator, lineCode) },
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val offline by rememberIsOffline()

    LineContent(
        state = state,
        operator = operator,
        lineCode = lineCode,
        innerPadding = innerPadding,
        offline = offline,
        placeholderTitle = placeholderTitle,
        placeholderColor = placeholderColor,
        onClose = { navigator.pop() },
        onRetry = viewModel::retry,
        onShowBranch = viewModel::onShowBranch,
        onOpenStation = { stop -> navigator.goTo(Route.Station(stop.id, title = stop.name)) },
        onOpenLine = { line ->
            navigator.goTo(Route.Line(line.operator, line.lineCode, title = line.name, colorCode = line.colorCode))
        },
    )
}

/**
 * The line page itself, for [LineScreen] and, with [sheet], the map's sheet ([LineSheetImpl]).
 *
 * The page wears the web's `PageHeader`: a tinted large title that scrolls away with the strip, and
 * a compact bar with the name and X fading in over it. On the phone map, the sheet floats its header
 * over the map and rises into the page ([LineHeader], [onBack]).
 */
@Composable
internal fun LineContent(
    state: LineUiState,
    operator: String,
    lineCode: String,
    innerPadding: PaddingValues,
    offline: Boolean = false,
    placeholderTitle: String? = null,
    placeholderColor: String? = null,
    sheet: Boolean = false,
    onClose: () -> Unit = {},
    /** In the map's sheet, opened from a station's: back to it. */
    onBack: (() -> Unit)? = null,
    onRetry: () -> Unit = {},
    onShowBranch: (Int) -> Unit = {},
    onOpenStation: (LineStop) -> Unit = {},
    onOpenLine: (LineInfo) -> Unit = {},
) {
    val body: LazyListScope.() -> Unit = {
        lineBody(state, offline, onRetry, onShowBranch, onOpenStation, onOpenLine)
    }
    val host = LocalDetailSheetHost.current
    if (!sheet || host == null) {
        LinePage(state, operator, lineCode, innerPadding, placeholderTitle, placeholderColor, onClose, body)
        return
    }
    // The phone map's sheet (the web's `LineSheet` floating): the header over the map, rising into
    // the page with its large title first in the list.
    val color = ((state.line as? UIState.Success)?.data?.colorCode ?: placeholderColor?.takeIf { state.line !is UIState.Error })
    val tints = remember(color) { listOfNotNull(color) }
    val topInset = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val bottomInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    host.Sheet(
        tints = tints,
        pageMode = true,
        header = { close ->
            LineHeader(
                line = state.line,
                operator = operator,
                lineCode = lineCode,
                onClose = close,
                placeholderTitle = placeholderTitle,
                placeholderColor = placeholderColor,
                onBack = onBack,
            )
        },
        dock = null,
    ) {
        val chrome = LocalSheetChrome.current
        LazyColumn(
            modifier = Modifier.fillMaxSize().pageBarFade(chrome?.pageHeader, topInset) { chrome?.progress?.invoke() ?: 1f },
            contentPadding = PaddingValues(bottom = bottomInset),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            item(key = "title") {
                SheetPageTitle {
                    LineTitleBlock(
                        state = state,
                        operator = operator,
                        lineCode = lineCode,
                        placeholderTitle = placeholderTitle,
                        placeholderColor = placeholderColor,
                        headerState = chrome?.pageHeader,
                        // The back keeps the bar's row, so the eyebrow starts under it.
                        topPadding = topInset + 32.dp + if (onBack != null) 48.dp else 0.dp,
                    )
                }
            }
            body()
        }
    }
}

/**
 * The standalone page (the web's `routes/line.tsx`): [PageTitleBlock] as the list's first row, the
 * line's MD roundel over its name, its operator and ends under it, tinted in its colour; the compact
 * bar carries its SM roundel after the name.
 */
@Composable
private fun LinePage(
    state: LineUiState,
    operator: String,
    lineCode: String,
    innerPadding: PaddingValues,
    placeholderTitle: String?,
    placeholderColor: String?,
    onClose: () -> Unit,
    body: LazyListScope.() -> Unit,
) {
    val loaded = (state.line as? UIState.Success)?.data
    val placeholder = state.line !is UIState.Error
    val name = loaded?.name ?: placeholderTitle?.takeIf { placeholder }
    val color = loaded?.colorCode ?: placeholderColor?.takeIf { placeholder }
    val title = name?.let { lineTitle(loaded?.operator ?: operator, it, loaded?.lineCode ?: lineCode) }
    val code = loaded?.lineCode ?: lineCode
    val tints = remember(color) { listOfNotNull(color) }
    val summary = remember(loaded) { loaded?.let(::lineSummary) }
    val topInset = innerPadding.calculateTopPadding()
    val headerState = rememberPageHeaderState()

    PageHeaderScaffold(
        state = headerState,
        tints = tints,
        title = title,
        onClose = onClose,
        closeLabel = stringResource(R.string.line_close_description),
        modifier = Modifier
            .fillMaxSize()
            .background(PageGround),
        topInset = topInset,
        compactExtra = color?.let { { LineRoundel(code = code, color = it, operator = operator, size = RoundelSize.SM) } },
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize().pageBarFade(headerState, topInset),
            contentPadding = PaddingValues(bottom = innerPadding.calculateBottomPadding()),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            item(key = "title") {
                LineTitleBlock(state, operator, lineCode, placeholderTitle, placeholderColor, headerState, topInset + 32.dp)
            }
            body()
        }
    }
}

/**
 * The line's large title (the web's `LinePageTitle`): its MD roundel over its name, tinted in its
 * colour, its operator and ends under it. In the map's sheet its pieces are the header's twins.
 */
@Composable
private fun LineTitleBlock(
    state: LineUiState,
    operator: String,
    lineCode: String,
    placeholderTitle: String?,
    placeholderColor: String?,
    headerState: PageHeaderState?,
    topPadding: Dp,
) {
    val loaded = (state.line as? UIState.Success)?.data
    val placeholder = state.line !is UIState.Error
    val name = loaded?.name ?: placeholderTitle?.takeIf { placeholder }
    val color = loaded?.colorCode ?: placeholderColor?.takeIf { placeholder }
    val title = name?.let { lineTitle(loaded?.operator ?: operator, it, loaded?.lineCode ?: lineCode) }
    val code = loaded?.lineCode ?: lineCode
    val tints = remember(color) { listOfNotNull(color) }
    val summary = remember(loaded) { loaded?.let(::lineSummary) }
    PageTitleBlock(
        tints = tints,
        // As the web's `isLoading={!detail}`: a line that failed keeps the skeleton.
        isLoading = title == null,
        title = title,
        state = headerState,
        skeleton = TitleSkeletonShape(roundels = 1, lines = 2),
        topPadding = topPadding,
        eyebrow = color?.let {
            { LineRoundel(code = code, color = it, operator = operator, size = RoundelSize.MD, modifier = Modifier.sheetMorph("roundel")) }
        },
        children = {
            Text(
                text = loaded?.operatorName ?: OPERATOR_NAMES[operator] ?: operator,
                modifier = Modifier.sheetMorph("operator"),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
            if (summary != null) {
                Text(
                    text = summary,
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .sheetMorph("summary"),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                    fontWeight = FontWeight.SemiBold,
                    color = Slate700,
                )
            }
        },
    )
}

/** Under the title: px-4 py-6 pb-12, the strip or its skeleton, or what went wrong. */
private fun LazyListScope.lineBody(
    state: LineUiState,
    offline: Boolean,
    onRetry: () -> Unit,
    onShowBranch: (Int) -> Unit,
    onOpenStation: (LineStop) -> Unit,
    onOpenLine: (LineInfo) -> Unit,
) {
    val padding = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp, bottom = 48.dp)
    when (val line = state.line) {
        is UIState.Idle, is UIState.Loading -> item(key = "loading") { LineStripSkeleton(padding) }

        is UIState.Error -> item(key = "failed") {
            LoadProblemState(
                problem = if (offline || line.isOffline()) LoadProblem.OFFLINE else LoadProblem.ERROR,
                onRetry = onRetry,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }

        is UIState.Success -> {
            // Over a line loaded before the connection went, or one that couldn't be refreshed when
            // it was due: either way, how old it is.
            if (offline || state.isOutdated) {
                item(key = "offline-banner") {
                    NoticeBanner(
                        message = stringResource(if (offline) R.string.line_offline_banner else R.string.line_outdated_banner),
                        detail = state.updatedAt?.let { updatedAgoText(it) },
                        modifier = Modifier
                            .padding(start = 16.dp, top = 16.dp, end = 16.dp)
                            .widthIn(max = ContentMaxWidth),
                    )
                }
            }
            val strip = state.strip ?: return
            // One item: the loop's ring is drawn under the junction's row, which only siblings in
            // one layout can arrange.
            item(key = "strip") {
                LineStripView(
                    strip = strip,
                    colorCode = line.data.colorCode,
                    operator = line.data.operator,
                    lines = state.lines,
                    onOpenStation = onOpenStation,
                    onOpenLine = onOpenLine,
                    onShowBranch = onShowBranch,
                    modifier = padding,
                )
            }
        }
    }
}

private val previewLine = LineDetail(
    operator = "KCI",
    operatorName = "Commuter Line",
    name = "Lin Tangerang",
    lineCode = "T",
    colorCode = "#C15F28",
    segments = listOf(
        LineSegment(
            kind = SegmentKind.TRUNK,
            joinsAtCode = null,
            stations = listOf(
                LineStop("KCI-DU", "DU", "Duri", "T01", true, listOf("KCI:C")),
                LineStop("KCI-GRG", "GRG", "Grogol", "T02", false, emptyList()),
                LineStop("KCI-TNG", "TNG", "Tangerang", "T11", false, emptyList()),
            ),
        ),
    ),
)

@Preview(showBackground = true)
@Composable
private fun LineContentPreview() {
    CommutePreviewScaffold {
        LineContent(
            state = LineUiState(
                line = UIState.Success(previewLine),
                strip = lineStrip(previewLine),
                lines = mapOf("KCI:C" to LineInfo("Lin Cikarang", "C", "#25B8EB", "KCI")),
            ),
            operator = "KCI",
            lineCode = "T",
            innerPadding = PaddingValues(),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LineContentFailedPreview() {
    CommutePreviewScaffold {
        LineContent(
            state = LineUiState(line = UIState.Error()),
            operator = "KCI",
            lineCode = "T",
            innerPadding = PaddingValues(),
        )
    }
}
