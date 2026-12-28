package id.shiorilabs.commute.feature.settings.presentation.savedstations

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.constants.OPERATOR_NAMES
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.ConfirmUnpinDialog
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.label
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGutter
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRemoveRed
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowDetail
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowMinHeight
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowSide
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.Station
import id.shiorilabs.commute.feature.station.domain.sortLineKeysForDisplay

/** The arrow between a saved pair's two stations, the web's #F55875. */
private val RouteArrow = Color(0xFFF55875)

/** Rows the page holds while the saved list is read: the web's pulsing placeholders. */

@Composable
fun SavedStationsSettingsScreen(
    innerPadding: PaddingValues,
    viewModel: SavedStationsSettingsViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val lines by viewModel.lines.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()
    ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)

    SavedStationsSettingsContent(
        state = state,
        lines = lines,
        innerPadding = innerPadding,
        onBack = { navigator.pop() },
        onToggle = viewModel::onToggle,
        onMove = viewModel::onMove,
    )
}

@Composable
private fun SavedStationsSettingsContent(
    state: UIState<List<SavedRow>>,
    lines: Map<String, LineInfo>,
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onToggle: (key: String) -> Unit = {},
    onMove: (key: String, offset: Int) -> Unit = { _, _ -> },
) {
    SettingsPage(
        title = stringResource(R.string.settings_saved_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        val rows = (state as? UIState.Success)?.data
        when {
            rows == null -> LoadingRing()

            rows.isEmpty() -> Text(
                text = stringResource(R.string.settings_saved_empty),
                modifier = Modifier.padding(horizontal = SettingsGutter, vertical = 16.dp),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = Slate600,
            )

            else -> {
                SettingsGroup {
                    rows.forEach { savedRow ->
                        if (savedRow is SavedRow.StationRow && savedRow.station is UIState.Error) return@forEach
                        row(key = savedRow.key) {
                            when (savedRow) {
                                is SavedRow.StationRow -> SavedStationRowItem(
                                    row = savedRow,
                                    lines = lines,
                                    onToggle = { onToggle(savedRow.key) },
                                    onMove = { offset -> onMove(savedRow.key, offset) },
                                )

                                is SavedRow.RouteRow -> SavedRouteRowItem(
                                    row = savedRow,
                                    onToggle = { onToggle(savedRow.key) },
                                    onMove = { offset -> onMove(savedRow.key, offset) },
                                )
                            }
                        }
                    }
                }
                Text(
                    text = stringResource(R.string.settings_saved_footnote),
                    modifier = Modifier.padding(start = SettingsGutter, end = SettingsGutter, top = 16.dp),
                    // The web's text-xs at its base weight.
                    style = SettingsRowDetail.copy(fontWeight = FontWeight.Medium),
                )
            }
        }
    }
}

/** From this many, a station's roundels overlap into a deck instead of sitting side by side (the web's). */
private const val ROUNDEL_DECK_FROM = 5

/**
 * A station's roundels beside its name, as the web's `StationRoundels`: side by side, or from
 * [ROUNDEL_DECK_FROM] a deck, each 8 dp over the next with a 2 dp ring, the first on top.
 */
@Composable
private fun SavedRoundels(lines: List<LineInfo>, operator: String) {
    if (lines.isEmpty()) return
    val deck = lines.size >= ROUNDEL_DECK_FROM
    val ring = PageGround
    Row(
        horizontalArrangement = Arrangement.spacedBy(if (deck) (-8).dp else 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        lines.forEachIndexed { index, line ->
            val item = if (deck) {
                Modifier
                    .zIndex((lines.size - index).toFloat())
                    .drawBehind { drawCircle(ring, radius = size.minDimension / 2 + 2.dp.toPx()) }
            } else {
                Modifier
            }
            Box(modifier = item) {
                LineRoundel(code = line.lineCode, color = line.colorCode, operator = operator, size = RoundelSize.SM)
            }
        }
    }
}

/** A station's name, its sponsor on a line of its own, and its operator, with its lines' roundels. */
@Composable
private fun SavedStationRowItem(
    row: SavedRow.StationRow,
    lines: Map<String, LineInfo>,
    onToggle: () -> Unit,
    onMove: (offset: Int) -> Unit,
) {
    val station = (row.station as? UIState.Success)?.data
    if (station == null) {
        SkeletonRow()
        return
    }
    val (place, sponsor) = splitSponsor(station.name)
    EditableRow(
        row = row,
        name = station.name,
        removedName = { RemovedName(place) },
        onToggle = onToggle,
        onMove = onMove,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = place, style = NameStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            sponsor?.let { Text(text = it, style = SettingsRowDetail, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            Text(
                text = OPERATOR_NAMES[station.operator] ?: station.operator,
                style = SettingsRowDetail,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        SavedRoundels(
            lines = sortLineKeysForDisplay(station.lineKeys, station.operator).mapNotNull { lines[it] },
            operator = station.operator,
        )
    }
}

/**
 * A pinned pair: where it starts, then the pink arrow and where it ends, then "Rute". A pair whose
 * station didn't load still shows, by its ids, so it can be removed, as the web's does.
 */
@Composable
private fun SavedRouteRowItem(
    row: SavedRow.RouteRow,
    onToggle: () -> Unit,
    onMove: (offset: Int) -> Unit,
) {
    val from = (row.from as? UIState.Success)?.data
    val to = (row.to as? UIState.Success)?.data
    val missing = row.from is UIState.Error || row.to is UIState.Error
    if (!missing && (from == null || to == null)) {
        SkeletonRow()
        return
    }
    if (from == null || to == null) {
        EditableRow(
            row = row,
            name = stringResource(R.string.settings_saved_route_name, row.fromId, row.toId),
            removedName = { RemovedPair(row.fromId, row.toId) },
            onToggle = onToggle,
            onMove = onMove,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                InlinePair(row.fromId, row.toId, NameStyle)
                Text(text = stringResource(R.string.settings_saved_route_missing), style = SettingsRowDetail)
            }
        }
        return
    }
    val fromName = placeOf(from)
    val toName = placeOf(to)
    EditableRow(
        row = row,
        name = stringResource(R.string.settings_saved_route_name, from.name, to.name),
        removedName = { RemovedPair(fromName, toName) },
        onToggle = onToggle,
        onMove = onMove,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = fromName, style = NameStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    imageVector = CommuteIcons.ArrowCircleRight,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp.textScaled()).arrowAura(),
                    tint = RouteArrow,
                )
                Text(text = toName, style = NameStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(
                text = row.use?.let { stringResource(R.string.settings_saved_route_commute, stringResource(it.label)) }
                    ?: stringResource(R.string.settings_saved_route),
                style = SettingsRowDetail,
            )
        }
    }
}

/** A pair on one line, each name cut short on its own. */
@Composable
private fun InlinePair(from: String, to: String, style: TextStyle, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(from, modifier = Modifier.weight(1f, fill = false), style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Icon(
            imageVector = CommuteIcons.ArrowRight,
            contentDescription = stringResource(R.string.settings_saved_route_to),
            modifier = Modifier.size(16.dp),
            tint = style.color,
        )
        Text(to, modifier = Modifier.weight(1f, fill = false), style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun RowScope.RemovedName(name: String) =
    Text(name, modifier = Modifier.weight(1f, fill = false), style = RemovedStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)

@Composable
private fun RowScope.RemovedPair(from: String, to: String) =
    InlinePair(from, to, RemovedStyle, Modifier.weight(1f, fill = false))

private val RemovedStyle
    @Composable get() = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, color = Slate600)

/** A station's name without its sponsor, as the pair rows and the removed line show it. */
private fun placeOf(station: Station): String = splitSponsor(station.name).first

/** A row's name: the web's font-bold text-base leading-5. */
private val NameStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(
        fontSize = 16.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onBackground,
    )

/**
 * The web's `ItemRow`: [content], then the reorder carets and the remove button, all read out with
 * the row's [name]. A removed row is a line saying so and a button to undo it, until the page is
 * left.
 */
@Composable
private fun EditableRow(
    row: SavedRow,
    name: String,
    removedName: @Composable RowScope.() -> Unit,
    onToggle: () -> Unit,
    onMove: (offset: Int) -> Unit,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = SettingsRowMinHeight)
            // The web's pl-4 pr-2 py-3.
            .padding(start = SettingsRowSide, end = 8.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!row.isSaved) {
            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                removedName()
                Text(stringResource(R.string.settings_saved_removed), style = RemovedStyle, maxLines = 1)
            }
            val undo = stringResource(R.string.settings_saved_undo_description, name)
            Text(
                text = stringResource(R.string.settings_saved_undo),
                modifier = Modifier
                    .heightIn(min = 36.dp)
                    .clickable(role = Role.Button, onClick = onToggle)
                    .semantics { contentDescription = undo }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
            return@Row
        }
        content()
        // The carets and the remove button 8 dp apart, the web's gap-3 less the button's -ml-1.
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // The web's -my-1: the carets reach 4 dp into the row's padding, so a row stays 64 dp tall.
            Column(modifier = Modifier.overlapVertically(4.dp)) {
                MoveButton(
                    icon = CommuteIcons.MoveUp,
                    description = stringResource(R.string.settings_saved_move_up, name),
                    enabled = !row.isFirst,
                    onClick = { onMove(-1) },
                )
                MoveButton(
                    icon = CommuteIcons.MoveDown,
                    description = stringResource(R.string.settings_saved_move_down, name),
                    enabled = !row.isLast,
                    onClick = { onMove(1) },
                )
            }
            CommuteIconButton(onClick = onToggle, modifier = Modifier.size(36.dp)) {
                Icon(
                    imageVector = CommuteIcons.Remove,
                    contentDescription = stringResource(R.string.settings_saved_remove, name),
                    modifier = Modifier.size(24.dp),
                    tint = SettingsRemoveRed,
                )
            }
        }
    }
}

/** Lays this out [by] shorter at top and bottom, drawn where it would be: a negative margin. */
private fun Modifier.overlapVertically(by: Dp): Modifier = layout { measurable, constraints ->
    val inset = by.roundToPx()
    val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
    layout(placeable.width, (placeable.height - 2 * inset).coerceAtLeast(0)) {
        placeable.place(0, -inset)
    }
}

/**
 * The page loading, the web's spinner: a slate ring a quarter open, turning once a second.
 */
@Composable
private fun LoadingRing() {
    val description = stringResource(R.string.settings_saved_loading)
    val ring = Slate600
    val turn by rememberInfiniteTransition(label = "loading").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(durationMillis = 1000, easing = LinearEasing)),
        label = "turn",
    )
    Box(
        modifier = Modifier.fillMaxWidth().padding(32.dp),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(
            modifier = Modifier
                .size(48.dp)
                .semantics { contentDescription = description }
                .graphicsLayer { rotationZ = turn },
        ) {
            val stroke = 4.dp.toPx()
            drawArc(
                color = ring,
                // The web's border-t-transparent: the top quarter, centred on 12 o'clock, left open.
                startAngle = -45f,
                sweepAngle = 270f,
                useCenter = false,
                topLeft = Offset(stroke / 2, stroke / 2),
                size = Size(size.width - stroke, size.height - stroke),
                style = Stroke(width = stroke),
            )
        }
    }
}

/**
 * One of a row's reorder carets, the web's w-8 h-6. A move at the end of the list greys out rather
 * than wrapping around, as on the web.
 */
@Composable
private fun MoveButton(
    icon: ImageVector,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    CommuteIconButton(
        onClick = { if (enabled) onClick() },
        modifier = Modifier
            .width(32.dp)
            .height(24.dp)
            .semantics { if (!enabled) disabled() },
    ) {
        Icon(
            imageVector = icon,
            contentDescription = description,
            modifier = Modifier.size(20.dp),
            tint = if (enabled) Slate600 else Slate300,
        )
    }
}

/** A row still loading, the web's `RowSkeleton`: two pulsing bars and a dot. */
@Composable
private fun SkeletonRow() {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = SettingsRowSide, end = 8.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            SkeletonBlock(Modifier.width(160.dp).height(16.dp), shape = MaterialTheme.shapes.extraSmall)
            SkeletonBlock(Modifier.width(96.dp).height(12.dp), shape = MaterialTheme.shapes.extraSmall)
        }
        SkeletonBlock(Modifier.size(24.dp), shape = CircleShape)
    }
}

@Preview(showBackground = true)
@Composable
private fun SavedStationsSettingsContentPreview() {
    val manggarai = Station("KCI-MRI", "Manggarai", "KCI", "MRI", listOf("KCI:B", "KCI:C"))
    val bundaranHi = Station("MRTJ-BHI", "Bundaran HI Bank DKI", "MRTJ", "BHI", listOf("MRTJ:M"))
    val lines = mapOf(
        "KCI:B" to LineInfo("Bogor", "B", "#E30A16", "KCI"),
        "KCI:C" to LineInfo("Cikarang", "C", "#0084D8", "KCI"),
        "MRTJ:M" to LineInfo("Lin Utara-Selatan", "M", "#0A4DA2", "MRTJ"),
    )
    CommutePreviewScaffold {
        SavedStationsSettingsContent(
            state = UIState.Success(
                listOf(
                    SavedRow.StationRow("KCI-MRI", isSaved = true, UIState.Success(manggarai), isFirst = true, isLast = false),
                    SavedRow.RouteRow(
                        key = "route:KCI-MRI>MRTJ-BHI",
                        isSaved = true,
                        fromId = "KCI-MRI",
                        toId = "MRTJ-BHI",
                        from = UIState.Success(manggarai),
                        to = UIState.Success(bundaranHi),
                        use = CommuteDirection.OUT,
                        isFirst = false,
                        isLast = false,
                    ),
                    SavedRow.StationRow("MRTJ-BHI", isSaved = false, UIState.Success(bundaranHi), isFirst = false, isLast = false),
                    SavedRow.StationRow("KCI-THB", isSaved = true, UIState.Loading, isFirst = false, isLast = true),
                ),
            ),
            lines = lines,
            innerPadding = PaddingValues(),
        )
    }
}
