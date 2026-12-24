package id.shiorilabs.commute.feature.station.presentation.timetable

import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.pageBarFade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.LoadProblem
import id.shiorilabs.commute.core.ui.components.LoadProblemState
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.PageBarHeight
import id.shiorilabs.commute.core.ui.components.PageHeaderScaffold
import id.shiorilabs.commute.core.ui.components.PageHeaderState
import id.shiorilabs.commute.core.ui.components.PageTitleBlock
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.components.TitleSkeletonShape
import id.shiorilabs.commute.core.ui.components.rememberPageHeaderState
import id.shiorilabs.commute.core.ui.ext.Foreground
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.foreground
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.network.rememberIsOffline
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate100
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.core.ui.time.rememberTimetableNow
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.directionalBaseName
import id.shiorilabs.commute.feature.station.domain.formatPlatformCode
import id.shiorilabs.commute.feature.station.presentation.components.StationRoundelRow
import id.shiorilabs.commute.feature.station.presentation.components.rememberPulseAlpha
import id.shiorilabs.commute.feature.station.presentation.components.stationLines
import java.time.LocalDateTime
import kotlin.math.abs
import kotlin.math.max

/*
 * A station's whole timetable for the day, the web's "Jadwal Lengkap" (routes/timetable.tsx and
 * timetable-content/index.tsx): a tab per line and direction under the page header, then that
 * direction's departures as an hour grid, its next one filled in the line's colour. Hours already
 * gone fold away behind "Tampilkan jam sebelumnya". Keep them in step.
 */

/** text-base font-semibold tabular-nums, the grid's minutes. */
private val MinuteStyle: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp, fontFeatureSettings = "tnum")

/** The web's slate-900, the next departure's ink on a light line colour. */
private val NextInkDark = Color(0xFF0F172A)

/** The web's `${lineColor}26`: the line colour at 15%. */
private const val TINT_ALPHA = 0x26 / 255f

/** The service day hands over at 03:00 (`serviceDayMidnight`): until then it is still last night. */
private const val ROLLOVER_HOUR = 3
private const val DAY_SECONDS = 86_400

/**
 * [placeholderTitle] is the station's name as the page it opened from showed it, for the header to
 * stand on until the station loads.
 */
@Composable
fun StationTimetableScreen(
    stationId: String,
    innerPadding: PaddingValues,
    placeholderTitle: String? = null,
    viewModel: StationTimetableViewModel = hiltViewModel<StationTimetableViewModel, StationTimetableViewModel.Factory>(
        creationCallback = { factory -> factory.create(stationId) },
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val offline by rememberIsOffline()

    StationTimetableContent(
        stationId = stationId,
        state = state,
        now = rememberTimetableNow(),
        innerPadding = innerPadding,
        offline = offline,
        placeholderTitle = placeholderTitle,
        onClose = { navigator.pop() },
        onRetry = viewModel::retry,
    )
}

@Composable
private fun StationTimetableContent(
    stationId: String,
    state: StationTimetableUiState,
    now: LocalDateTime,
    innerPadding: PaddingValues,
    offline: Boolean = false,
    placeholderTitle: String? = null,
    onClose: () -> Unit = {},
    onRetry: () -> Unit = {},
) {
    val title = (state.title ?: placeholderTitle)?.let(::directionalBaseName)
    val resolved = remember(stationId, state.lineKeys, state.lines) { stationLines(stationId, state.lineKeys, state.lines) }
    val tints = remember(resolved) { resolved.map { it.second.colorCode } }
    val topInset = innerPadding.calculateTopPadding()
    val headerState = rememberPageHeaderState()

    PageHeaderScaffold(
        state = headerState,
        tints = tints,
        title = title,
        onClose = onClose,
        closeLabel = stringResource(R.string.station_timetable_close_description),
        modifier = Modifier
            .fillMaxSize()
            .background(PageGround),
        topInset = topInset,
        compactExtra = { StationRoundelRow(stationId, resolved, RoundelSize.SM, deck = false) },
    ) {
        TimetableList(
            state = state,
            now = now,
            offline = offline,
            stickyTop = topInset + PageBarHeight,
            bottomInset = innerPadding.calculateBottomPadding(),
            onRetry = onRetry,
            listModifier = Modifier.pageBarFade(headerState, topInset),
            title = {
                item(key = Keys.TITLE) {
                    TitleBlock(stationId, title, tints, resolved, headerState, topInset)
                }
            },
        )
    }
}

/** The name over "Jadwal Lengkap", with the station's roundels above it. */
@Composable
private fun TitleBlock(
    stationId: String,
    title: String?,
    tints: List<String>,
    resolved: List<Pair<String, LineInfo>>,
    headerState: PageHeaderState,
    topInset: Dp,
) {
    PageTitleBlock(
        tints = tints,
        isLoading = title == null,
        title = title,
        state = headerState,
        skeleton = TitleSkeletonShape(roundels = 2, lines = 1),
        topPadding = topInset + 32.dp,
        eyebrow = { StationRoundelRow(stationId, resolved, RoundelSize.MD, deck = false) },
        children = {
            Text(
                text = stringResource(R.string.station_timetable_subtitle),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
        },
    )
}

private object Keys {
    const val TITLE = "title"
    const val BANNER = "banner"
    const val TABS = "tabs"
    const val PANEL = "panel"
    const val MARKS = "marks"
    const val PAST = "past"
    const val HOURS_TOP = "hours-top"
}

/**
 * The page below its header. The tab row is a list item that pins under the compact bar once it
 * gets there, as the web's `sticky` row does: drawn over the list, with a spacer holding its place.
 */
@Composable
private fun TimetableList(
    state: StationTimetableUiState,
    now: LocalDateTime,
    offline: Boolean,
    stickyTop: Dp,
    bottomInset: Dp,
    onRetry: () -> Unit,
    /** Fades the list out under the compact bar; not the tabs, which pin there. */
    listModifier: Modifier,
    title: LazyListScope.() -> Unit,
) {
    val listState = rememberLazyListState()
    val density = LocalDensity.current
    val groups = (state.groups as? UIState.Success)?.data.orEmpty()
    var activeKey by rememberSaveable { mutableStateOf<String?>(null) }
    var showPast by rememberSaveable { mutableStateOf(false) }
    val group = groups.firstOrNull { it.key == activeKey } ?: groups.firstOrNull()
    val banner = group != null && (offline || state.isOutdated)
    var barHeight by remember { mutableIntStateOf(0) }
    val stickyTopPx = with(density) { stickyTop.roundToPx() }
    val tabsIndex = if (banner) 2 else 1
    val barTop by remember(tabsIndex, stickyTopPx) {
        derivedStateOf { tabBarTop(listState, tabsIndex, stickyTopPx) }
    }

    Box(Modifier.fillMaxSize()) {
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize().then(listModifier),
            contentPadding = PaddingValues(bottom = bottomInset + 32.dp),
        ) {
            title()
            when (val loaded = state.groups) {
                is UIState.Idle, is UIState.Loading -> item(key = "skeleton") {
                    // px-4 mt-2, h-72 rounded-lg
                    SkeletonBlock(
                        modifier = Modifier
                            .padding(start = 16.dp, top = 8.dp, end = 16.dp)
                            .fillMaxWidth()
                            .height(288.dp),
                        shape = RoundedCornerShape(8.dp),
                    )
                }

                // Offline first, as on the web: with nothing to show, being offline is the likeliest
                // reason, and a retry once connected the remedy.
                is UIState.Error -> item(key = "problem") {
                    LoadProblemState(
                        problem = if (offline || loaded.isOffline()) LoadProblem.OFFLINE else LoadProblem.ERROR,
                        onRetry = onRetry,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }

                is UIState.Success -> if (group == null) {
                    item(key = "problem") {
                        LoadProblemState(
                            problem = if (offline) LoadProblem.OFFLINE else LoadProblem.NO_DATA,
                            onRetry = onRetry,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                } else {
                    if (banner) {
                        item(key = Keys.BANNER) {
                            NoticeBanner(
                                message = stringResource(
                                    if (offline) R.string.station_offline_banner else R.string.station_outdated_banner,
                                ),
                                detail = state.updatedAt?.let { updatedAgoText(it) },
                                modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp),
                            )
                        }
                    }
                    item(key = Keys.TABS) {
                        Spacer(Modifier.height(with(density) { barHeight.toDp() }))
                    }
                    directionPanel(group, now, showPast) { showPast = !showPast }
                }
            }
        }

        if (group != null) {
            barTop?.let { top ->
                DirectionTabs(
                    groups = groups,
                    active = group.key,
                    onSelect = { key ->
                        activeKey = key
                        showPast = false
                    },
                    modifier = Modifier
                        .offset { IntOffset(0, top) }
                        .onSizeChanged { barHeight = it.height },
                )
            }
        }
    }
}

/** Where the tab row is drawn: at its place in the list, held under the compact bar once it reaches it. */
private fun tabBarTop(listState: LazyListState, tabsIndex: Int, stickyTop: Int): Int? {
    val info = listState.layoutInfo
    val item = info.visibleItemsInfo.firstOrNull { it.key == Keys.TABS }
    return when {
        item != null -> max(item.offset - info.viewportStartOffset, stickyTop)
        listState.firstVisibleItemIndex > tabsIndex -> stickyTop
        else -> null
    }
}

/** The tab row: a pill per line and direction, the picked one tinted and ringed in its line's colour. */
@Composable
private fun DirectionTabs(
    groups: List<GridDirection>,
    active: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val tabsLabel = stringResource(R.string.station_timetable_tabs_description)
    val border = Slate100
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(PageGround)
            // border-b border-slate-100
            .drawBehind {
                val y = size.height - 0.5.dp.toPx()
                drawLine(border, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
            }
            .semantics { contentDescription = tabsLabel }
            .selectableGroup()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        groups.forEach { g -> DirectionTab(g, selected = g.key == active, onClick = { onSelect(g.key) }) }
    }
}

@Composable
private fun DirectionTab(group: GridDirection, selected: Boolean, onClick: () -> Unit) {
    val lineColor = lineColorOf(group.lineColor)
    val stroke = lineColor.lineStroke()
    val spec = tween<Color>(200, easing = IosSpringEasing)
    val ground by animateColorAsState(if (selected) lineColor.copy(alpha = TINT_ALPHA) else Slate100, spec, label = "tabGround")
    val ring by animateColorAsState(if (selected) stroke else stroke.copy(alpha = 0f), spec, label = "tabRing")
    val ink by animateColorAsState(if (selected) Slate900 else Slate600, spec, label = "tabInk")
    val label = stringResource(R.string.station_timetable_tab_description, group.lineName, group.name)
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(ground)
            // inset 0 0 0 1.5px
            .border(1.5.dp, ring, CircleShape)
            .clickable(role = Role.Tab, onClick = onClick)
            .clearAndSetSemantics {
                contentDescription = label
                role = Role.Tab
                this.selected = selected
                onClick { onClick(); true }
            }
            .padding(start = 4.dp, top = 4.dp, end = 12.dp, bottom = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LineRoundel(code = group.lineCode, color = group.lineColor, operator = group.lineKey.substringBefore(':'), size = RoundelSize.SM)
        Text(
            text = group.name,
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.SemiBold,
            color = ink,
            maxLines = 1,
        )
    }
}

/** The picked direction: its header, the destination marks, the fold for hours gone, then the hours. */
private fun LazyListScope.directionPanel(
    group: GridDirection,
    now: LocalDateTime,
    showPast: Boolean,
    onTogglePast: () -> Unit,
) {
    // The grid's clock: seconds into the service day, so 00.30 runs on past 23.59.
    val nowSeconds = now.toLocalTime().toSecondOfDay() + if (now.hour < ROLLOVER_HOUR) DAY_SECONDS else 0
    val cutoff = nowSeconds - 60
    val blocks = hourBlocks(group.rows)
    val next = group.rows.firstOrNull { it.serviceMinute * 60 >= cutoff }
    // Fold leading hours that are fully gone, unless service is over for the day.
    var pastHours = 0
    if (next != null) {
        while (pastHours < blocks.size) {
            val block = blocks[pastHours]
            if (block.hour == now.hour || block.rows.last().serviceMinute * 60 >= cutoff) break
            pastHours++
        }
    }
    val shown = if (showPast) blocks else blocks.drop(pastHours)
    val marks = destinationMarks(group.rows)

    item(key = "${Keys.PANEL}:${group.key}") { PanelHeader(group) }
    if (marks.marks.isNotEmpty()) {
        item(key = "${Keys.MARKS}:${group.key}") { MarksLegend(marks, lineColorOf(group.lineColor).lineStroke()) }
    }
    if (pastHours > 0) {
        item(key = "${Keys.PAST}:${group.key}") { PastToggle(showPast, onTogglePast) }
    }
    item(key = "${Keys.HOURS_TOP}:${group.key}") { HorizontalDivider(color = Slate100) }
    shown.forEach { block ->
        item(key = "hour:${group.key}:${block.hour}:${block.rows.first().key}") {
            HourRow(
                block = block,
                isNowHour = block.hour == now.hour,
                nextKey = next?.key,
                nowSeconds = nowSeconds,
                cutoff = cutoff,
                marks = marks.marks,
                lineColor = lineColorOf(group.lineColor),
            )
        }
    }
}

/** The line's name over the direction, arrow first, and the platform it leaves from. */
@Composable
private fun PanelHeader(group: GridDirection) {
    val lineColor = lineColorOf(group.lineColor)
    val directionLabel = stringResource(R.string.station_timetable_direction_description, group.name)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, top = 12.dp, end = 16.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = group.lineName,
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
            Row(
                modifier = Modifier.clearAndSetSemantics {
                    heading()
                    contentDescription = directionLabel
                },
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.Top,
            ) {
                // h-lh keeps the arrow on the first line when the name wraps.
                Box(Modifier.height(24.dp.textScaled()), contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = CommuteIcons.ArrowCircleRight,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp.textScaled()).arrowAura(),
                        tint = lineColor.lineStroke(),
                    )
                }
                Text(
                    text = group.name,
                    style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp),
                    fontWeight = FontWeight.Bold,
                    color = Slate900,
                )
            }
        }
        group.platformCode?.let { platform ->
            val formatted = formatPlatformCode(platform)
            val description = stringResource(R.string.station_timetable_platform_description, formatted)
            Text(
                text = stringResource(R.string.station_timetable_platform, formatted),
                modifier = Modifier
                    .clip(CircleShape)
                    .background(lineColor.copy(alpha = TINT_ALPHA))
                    .clearAndSetSemantics { contentDescription = description }
                    .padding(horizontal = 8.dp, vertical = 2.dp),
                style = MaterialTheme.typography.labelMedium.copy(fontSize = 12.sp, lineHeight = 16.sp, fontFeatureSettings = "tnum"),
                fontWeight = FontWeight.Bold,
                color = Slate900,
                maxLines = 1,
            )
        }
    }
}

/** "Tanpa tanda: Bogor", then each other destination after its mark in the line's colour. */
@Composable
private fun MarksLegend(marks: DestinationMarks, lineColor: Color) {
    val style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp)
    val unmarked = stringResource(R.string.station_timetable_unmarked)
    val primaryInk = Slate700
    FlowRow(
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            text = buildAnnotatedString {
                append(unmarked)
                withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = primaryInk)) { append(marks.primary.orEmpty()) }
            },
            style = style,
            color = Slate600,
        )
        marks.marks.forEach { (name, mark) ->
            Text(
                text = buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = lineColor)) { append(mark) }
                    append(" ")
                    append(name)
                },
                style = style,
                color = Slate600,
            )
        }
    }
}

/** The fold for the hours already gone. */
@Composable
private fun PastToggle(showPast: Boolean, onToggle: () -> Unit) {
    Column {
        HorizontalDivider(color = Slate100)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button, onClick = onToggle)
                .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = if (showPast) CommuteIcons.MoveUp else CommuteIcons.MoveDown,
                contentDescription = null,
                modifier = Modifier.size(12.dp),
                tint = Slate600,
            )
            Text(
                text = stringResource(if (showPast) R.string.station_timetable_hide_past else R.string.station_timetable_show_past),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )
        }
    }
}

/** One hour: its number, then each departure's minute, the next one filled in the line's colour. */
@Composable
private fun HourRow(
    block: HourBlock,
    isNowHour: Boolean,
    nextKey: String?,
    nowSeconds: Int,
    cutoff: Int,
    marks: Map<String, String>,
    lineColor: Color,
) {
    val hourText = "%02d".format(block.hour)
    val hourLabel = stringResource(R.string.station_timetable_hour_description, hourText)
    // border-black/5 and bg-black/3, on whichever ground the theme has.
    val rule = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.05f)
    val nowGround = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.03f)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (isNowHour) nowGround else Color.Transparent)
            .drawBehind {
                val y = size.height - 0.5.dp.toPx()
                drawLine(rule, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
            }
            .semantics { contentDescription = hourLabel },
    ) {
        Text(
            text = hourText,
            modifier = Modifier
                .width(48.dp)
                .padding(top = 8.dp)
                .clearAndSetSemantics {},
            style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 28.sp, fontFeatureSettings = "tnum"),
            fontWeight = FontWeight.Bold,
            color = Slate900,
            textAlign = TextAlign.Center,
        )
        FlowRow(
            modifier = Modifier.padding(top = 8.dp, end = 12.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            block.rows.forEach { row ->
                val isNext = row.key == nextKey
                MinuteCell(
                    row = row,
                    isPast = row.serviceMinute * 60 < cutoff,
                    isNext = isNext,
                    // isImmediateDeparture: within a minute either side.
                    imminent = isNext && abs(row.serviceMinute * 60 - nowSeconds) <= 60,
                    mark = marks[row.boundFor],
                    lineColor = lineColor,
                )
            }
        }
    }
}

@Composable
private fun MinuteCell(
    row: GridRow,
    isPast: Boolean,
    isNext: Boolean,
    imminent: Boolean,
    mark: String?,
    lineColor: Color,
) {
    val pulse = if (imminent) rememberPulseAlpha() else null
    val ink = when {
        isNext -> if (lineColor.foreground() == Foreground.LIGHT) Color.White else NextInkDark
        isPast -> Slate600
        else -> Slate900
    }
    val markInk = when {
        isPast -> Slate600
        isNext -> ink
        else -> lineColor.lineStroke()
    }
    val label = stringResource(R.string.station_timetable_departure_description, formatHourMinute(row.minute), row.boundFor)
    val description = if (isNext) stringResource(R.string.station_timetable_next_description, label) else label
    val weight = if (isNext) FontWeight.Bold else FontWeight.SemiBold
    Row(
        modifier = Modifier
            .widthIn(min = 28.dp)
            .graphicsLayer { alpha = pulse?.value ?: 1f }
            .clip(RoundedCornerShape(6.dp))
            .background(if (isNext) lineColor else Color.Transparent)
            .clearAndSetSemantics { contentDescription = description }
            .padding(horizontal = if (isNext) 6.dp else 0.dp),
        horizontalArrangement = Arrangement.Center,
    ) {
        Text(
            text = "%02d".format(Math.floorMod(row.minute, 60)),
            modifier = Modifier.alignByBaseline(),
            style = MinuteStyle,
            fontWeight = weight,
            color = ink,
        )
        if (mark != null) {
            // The web's reset sets sup to line-height 0, top -0.5em: raised without growing the row.
            Text(
                text = mark,
                modifier = Modifier
                    .alignByBaseline()
                    .padding(start = 1.dp)
                    // A draw shift, as position: relative is: an offset would move the baseline too.
                    .graphicsLayer { translationY = -6.dp.toPx() },
                style = MinuteStyle.copy(fontSize = 12.sp),
                fontWeight = FontWeight.Bold,
                color = markInk,
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun StationTimetableContentPreview() {
    val rows = (5 * 60..9 * 60 step 12).mapIndexed { index, minute ->
        val boundFor = if (index % 4 == 0) "Nambo" else "Bogor"
        GridRow("$boundFor::$minute", null, boundFor, null, minute, minute)
    }
    val group = GridDirection("KCI:B:south", "KCI:B", "B", "Lin Bogor", "#EE3D43", "Bogor & Nambo", listOf("Bogor"), "11/12", rows)
    CommutePreviewScaffold {
        StationTimetableContent(
            stationId = "KCI-MRI",
            state = StationTimetableUiState(
                title = "Manggarai",
                lineKeys = listOf("KCI:B"),
                groups = UIState.Success(listOf(group, group.copy(key = "KCI:B:north", name = "Jakarta Kota"))),
                lines = mapOf("KCI:B" to LineInfo("Lin Bogor", "B", "#EE3D43", "KCI")),
            ),
            now = LocalDateTime.of(2026, 12, 20, 7, 5),
            innerPadding = PaddingValues(),
        )
    }
}
