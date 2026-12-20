package id.shiorilabs.commute.feature.search.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.SnapPosition
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.FoldedPairNames
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.feature.search.R
import id.shiorilabs.commute.feature.search.domain.Searchable
import id.shiorilabs.commute.feature.search.presentation.HistoryRow
import id.shiorilabs.commute.feature.station.presentation.sharedStationName

/** A pinned tile shows this many roundels, then "+N". */
private const val PIN_ROUNDELS = 4

/**
 * "Disimpan": pinned stations as a sideways row of tiles, tinted from each station's first line.
 * The pencil goes to the settings page, the one place pins are reordered. The web's `PinnedRail`.
 *
 * @param isShared whether a tile is the one the rider opened, whose name flies into its page.
 */
@Composable
internal fun PinnedRail(
    stations: List<Searchable.Station>,
    onClick: (Searchable.Station) -> Unit,
    onEdit: () -> Unit,
    modifier: Modifier = Modifier,
    isShared: (Searchable.Station) -> Boolean = { false },
) {
    if (stations.isEmpty()) return
    Column(modifier = modifier) {
        SectionHeading(title = stringResource(R.string.search_saved_title)) {
            // -m-2 p-2: the pencil's touch target reaches 8dp past the heading's line and padding,
            // without making the row any taller than the title.
            CommuteIconButton(
                onClick = onEdit,
                modifier = Modifier
                    .layout { measurable, constraints ->
                        val bleed = 8.dp.roundToPx()
                        val placeable = measurable.measure(Constraints())
                        layout(placeable.width - 2 * bleed, placeable.height - 2 * bleed) {
                            placeable.place(-bleed, -bleed)
                        }
                    }
                    .size(32.dp),
            ) {
                Icon(
                    imageVector = CommuteIcons.Edit,
                    contentDescription = stringResource(R.string.search_saved_edit),
                    modifier = Modifier.size(16.dp),
                    tint = Slate600,
                )
            }
        }
        val state = rememberLazyListState()
        LazyRow(
            state = state,
            modifier = Modifier.padding(top = 8.dp),
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            // snap-x, scroll-px-4: tiles settle with their start on the 16dp gutter.
            flingBehavior = rememberSnapFlingBehavior(state, SnapPosition.Start),
        ) {
            items(stations, key = { it.key }) { station ->
                PinnedTile(station = station, onClick = { onClick(station) }, shared = isShared(station))
            }
        }
    }
}

@Composable
private fun PinnedTile(station: Searchable.Station, onClick: () -> Unit, shared: Boolean) {
    val lines = station.marks()
    val shape = RoundedCornerShape(12.dp)
    val ground = lines.firstOrNull()?.let { lineColorOf(it.colorCode).themedTint(0.15f) } ?: Stone100
    Column(
        modifier = Modifier
            .width(144.dp)
            .height(96.dp)
            .background(ground, shape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(12.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = station.title,
            modifier = station.stationId?.takeIf { shared }?.let { Modifier.sharedStationName(it) } ?: Modifier,
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Row(
            modifier = Modifier.clearAndSetSemantics { },
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            lines.take(PIN_ROUNDELS).forEach { line ->
                LineRoundel(code = line.lineCode, color = line.colorCode, operator = line.operator, size = RoundelSize.SM)
            }
            if (lines.size > PIN_ROUNDELS) {
                Text(text = "+${lines.size - PIN_ROUNDELS}", fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = Slate600)
            }
        }
    }
}

/** "Terakhir Dicari" over the history box, with its "Hapus". */
@Composable
internal fun HistoryHeading(onClear: () -> Unit, modifier: Modifier = Modifier) {
    SectionHeading(title = stringResource(R.string.search_history_title), modifier = modifier) {
        Text(
            text = stringResource(R.string.search_history_clear),
            modifier = Modifier.clickable(role = Role.Button, onClick = onClear),
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.primary,
        )
    }
}

/**
 * A recent pair in the history: both ends as the folded card names them, filling the route on tap,
 * with the same pin as the station rows. Same row frame as [SearchResultItem], so the two kinds read
 * as one list.
 */
@Composable
internal fun HistoryRouteRow(
    route: HistoryRow.Route,
    onOpen: () -> Unit,
    onTogglePin: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current
    val openDescription = stringResource(R.string.search_route_open, route.from.title, route.to.title)
    val accent = lineColorOf(route.from.lines.firstOrNull()?.colorCode)
    Row(
        modifier = modifier.padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FoldedPairNames(
            from = route.from.title,
            to = route.to.title,
            accent = accent,
            modifier = Modifier
                .weight(1f)
                .heightIn(min = 56.dp)
                .clickable(role = Role.Button, onClick = onOpen)
                .clearAndSetSemantics { contentDescription = openDescription }
                .padding(vertical = 10.dp),
        )
        CommuteIconButton(
            onClick = {
                haptics.performHapticFeedback(if (route.saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
                onTogglePin()
            },
            modifier = Modifier.size(44.dp),
        ) {
            Icon(
                imageVector = if (route.saved) CommuteIcons.Pinned else CommuteIcons.Pin,
                contentDescription = stringResource(
                    if (route.saved) R.string.search_route_unpin else R.string.search_route_pin,
                    route.from.title,
                    route.to.title,
                ),
                modifier = Modifier.size(24.dp),
                tint = if (route.saved) MaterialTheme.colorScheme.primary else Slate500,
            )
        }
    }
}

/**
 * "Daftar Lin": rail lines grouped by operator, each linking to its line page. Fed by the index's
 * LINE entries, which exclude TJ. The web's `LineGroups`.
 */
@Composable
internal fun LineGroups(
    groups: List<Pair<String, List<Searchable.Line>>>,
    onClick: (Searchable.Line) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (groups.isEmpty()) return
    Column(modifier = modifier) {
        SectionHeading(title = stringResource(R.string.search_lines))
        Column(modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp)) {
            groups.forEachIndexed { index, (operator, lines) ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .searchBoxRow(first = index == 0, last = index == groups.lastIndex)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    Text(
                        text = operator,
                        modifier = Modifier.semantics { heading() },
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = Slate600,
                    )
                    FlowRow(
                        modifier = Modifier.padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        lines.forEach { line ->
                            Row(
                                modifier = Modifier
                                    .clickable(role = Role.Button) { onClick(line) }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                LineRoundel(
                                    code = line.line.lineCode,
                                    color = line.line.colorCode,
                                    operator = line.line.operator,
                                    size = RoundelSize.SM,
                                    modifier = Modifier.clearAndSetSemantics { },
                                )
                                Text(
                                    text = line.line.name.removePrefix("Lin "),
                                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onBackground,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The hint under the history, `mt-4 px-8 text-sm text-slate-600`. */
@Composable
internal fun IdleHint(text: String, modifier: Modifier = Modifier) {
    Box(modifier = modifier.padding(start = 32.dp, top = 16.dp, end = 32.dp)) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            color = Slate600,
        )
    }
}
