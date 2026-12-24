package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.shadowSm
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.StoneLineDark
import id.shiorilabs.commute.core.ui.theme.themed
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.Modes
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.WalkingSpeed
import id.shiorilabs.commute.feature.journey.domain.formatDepartureLabel
import id.shiorilabs.commute.feature.journey.presentation.PairEndpoint
import java.time.Instant

/*
 * Temukan's Dari/Ke card, the web's `RouteSelector` (search-sheet/route-selector.tsx) and the
 * `StationField` it is built from (fare-sheet/station-field.tsx). Keep them in step.
 */

private val CardShape = RoundedCornerShape(12.dp)

/** The base text, bold: a field's station, and the folded summary's names. */
private val NameStyle: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold)

/**
 * One end: "Dari" or "Ke", the stop's roundels, and its name. Armed, the field IS the search input,
 * and the list under the card answers it. [wide] leaves room on the right for the card's two
 * controls, swap and close.
 */
@Composable
internal fun RouteStationField(
    label: String,
    endpoint: PairEndpoint?,
    onClick: () -> Unit,
    armed: Boolean,
    query: String,
    onQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    /** The row's fill: none when the folding card's frame carries it. */
    fill: Color = Stone100,
    enabled: Boolean = true,
    labelModifier: Modifier = Modifier,
    markModifier: Modifier = Modifier,
    nameModifier: Modifier = Modifier,
    /** `pr-28` beside two straddling controls (swap and close); `pr-16` beside the swap alone. */
    endPadding: Dp = 112.dp,
) {
    val labelWidth = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.fontSize.toDp() } * LABEL_WIDTH_EM
    val station = endpoint?.station
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val focusRequester = remember { FocusRequester() }
    // On arming, not on composition: the field is there the whole time, and is becoming the input.
    LaunchedEffect(armed) {
        if (armed) focusRequester.requestFocus()
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(if (armed && focused) PageGround else fill)
            .then(if (!armed) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier)
            .padding(start = 16.dp, top = 10.dp, end = endPadding, bottom = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A fixed width, so the two rows' marks and names start on one line.
        Text(
            text = label,
            modifier = labelModifier.width(labelWidth),
            maxLines = 1,
            softWrap = false,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.SemiBold,
            color = Slate600,
        )
        Box(modifier = markModifier) {
            EndpointMark(lines = station?.lines.orEmpty().takeLast(ENDPOINT_ROUNDELS_MAX), operator = station?.operator)
        }
        if (armed) {
            val ink = MaterialTheme.colorScheme.onBackground
            BasicTextField(
                value = query,
                onValueChange = onQueryChange,
                modifier = Modifier
                    .weight(1f)
                    .focusRequester(focusRequester)
                    .semantics { contentDescription = label },
                textStyle = NameStyle.copy(color = ink),
                singleLine = true,
                keyboardOptions = KeyboardOptions.Default,
                interactionSource = interaction,
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                decorationBox = { inner ->
                    Box {
                        if (query.isEmpty()) {
                            // Armed but not typing in, a field that holds a station reads as filled.
                            val held = endpoint?.name
                            Text(
                                text = held ?: stringResource(R.string.journey_route_type_station),
                                style = NameStyle,
                                fontWeight = if (held != null && !focused) FontWeight.Bold else FontWeight.Normal,
                                color = if (held != null && !focused) ink else Slate500,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        inner()
                    }
                },
            )
        } else if (endpoint != null) {
            Text(
                text = endpoint.name ?: stringResource(R.string.journey_station_loading),
                modifier = nameModifier,
                style = NameStyle,
                color = MaterialTheme.colorScheme.onBackground,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
            )
        } else {
            Text(text = stringResource(R.string.journey_pick_station), style = MaterialTheme.typography.bodyLarge, color = Slate500)
        }
    }
}

/** What the folding card hands its pieces: how far it has folded, and where each piece goes. */
@Stable
private class FoldPieces {
    /** How far the card has folded, 0–1; read where it is drawn, so only drawing follows it. */
    var source: () -> Float = { 0f }
    val progress: Float get() = source()

    // Window positions, measured outside each piece's own movement.
    var fromName by mutableStateOf(Offset.Zero)
    var toName by mutableStateOf(Offset.Zero)
    var fromTwin by mutableStateOf(Offset.Zero)
    var toTwin by mutableStateOf(Offset.Zero)
    var fromTwinWidth by mutableIntStateOf(0)
    var toTwinWidth by mutableIntStateOf(0)
    var mark by mutableStateOf(Offset.Zero)
    var arrow by mutableStateOf(Offset.Zero)
}

private fun LayoutCoordinates.windowCentre(): Offset =
    positionInWindow() + Offset(size.width / 2f, size.height / 2f)

/** `1 - 2p`: what leaves as the card folds. */
private fun outgoing(p: Float) = (1f - 2f * p).coerceIn(0f, 1f)

/** `2p - 1`: what arrives. */
private fun incoming(p: Float) = (2f * p - 1f).coerceIn(0f, 1f)

/**
 * A name moving onto its twin in the folded summary: the web's FLIP, read off [p] at draw and
 * layout, with its width running from the field's to the twin's.
 */
private fun Modifier.flipName(
    pieces: FoldPieces,
    origin: (Offset) -> Unit,
    from: () -> Offset,
    to: () -> Offset,
    twinWidth: () -> Int,
): Modifier = this
    .onGloballyPositioned { origin(it.positionInWindow()) }
    .graphicsLayer {
        val p = pieces.progress
        val d = to() - from()
        translationX = p * d.x
        translationY = p * d.y
    }
    .layout { measurable, constraints ->
        val target = twinWidth()
        val max = if (target > 0) lerp(constraints.maxWidth.toFloat(), target.toFloat(), pieces.progress).toInt() else constraints.maxWidth
        val placeable = measurable.measure(constraints.copy(minWidth = 0, maxWidth = max.coerceAtLeast(0)))
        layout(placeable.width.coerceAtMost(constraints.maxWidth), placeable.height) { placeable.place(0, 0) }
    }

/**
 * The card: Dari and Ke, the swap and close controls straddling their divider, and [footer] (the
 * criteria) as its bottom row.
 */
@Composable
internal fun RouteCard(
    origin: PairEndpoint?,
    destination: PairEndpoint?,
    armed: PairEnd?,
    query: String,
    onQueryChange: (String) -> Unit,
    onArm: (PairEnd) -> Unit,
    onSwap: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    footer: (@Composable () -> Unit)? = null,
) {
    CardBody(
        origin = origin,
        destination = destination,
        armed = armed,
        query = query,
        onQueryChange = onQueryChange,
        onArm = onArm,
        onSwap = onSwap,
        onClose = onClose,
        footer = footer,
        pieces = null,
        modifier = modifier,
    )
}

@Composable
private fun CardBody(
    origin: PairEndpoint?,
    destination: PairEndpoint?,
    armed: PairEnd?,
    query: String,
    onQueryChange: (String) -> Unit,
    onArm: (PairEnd) -> Unit,
    onSwap: () -> Unit,
    onClose: () -> Unit,
    footer: (@Composable () -> Unit)?,
    pieces: FoldPieces?,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val outline = if (pieces != null) Color.Transparent else CardOutline
    val divider = RowDivider
    val fill = if (pieces != null) Color.Transparent else Stone100
    val leaving = Modifier.graphicsLayer { alpha = pieces?.let { outgoing(it.progress) } ?: 1f }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .border(2.dp, outline, CardShape)
            .padding(2.dp)
            .clip12(),
    ) {
        Box {
            Column {
                RouteStationField(
                    label = stringResource(R.string.journey_from),
                    endpoint = origin,
                    onClick = { onArm(PairEnd.ORIGIN) },
                    armed = armed == PairEnd.ORIGIN,
                    query = query,
                    onQueryChange = onQueryChange,
                    fill = fill,
                    enabled = enabled,
                    labelModifier = leaving,
                    markModifier = leaving,
                    nameModifier = pieces?.let { p ->
                        Modifier.flipName(p, { p.fromName = it }, { p.fromName }, { p.fromTwin }, { p.fromTwinWidth })
                    } ?: Modifier,
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(1.dp)
                        .graphicsLayer { alpha = pieces?.let { outgoing(it.progress) } ?: 1f }
                        .background(divider),
                )
                RouteStationField(
                    label = stringResource(R.string.journey_to),
                    endpoint = destination,
                    onClick = { onArm(PairEnd.DESTINATION) },
                    armed = armed == PairEnd.DESTINATION,
                    query = query,
                    onQueryChange = onQueryChange,
                    fill = fill,
                    enabled = enabled,
                    labelModifier = leaving,
                    // Crossfades into the summary's arrow on the way.
                    markModifier = pieces?.let { p ->
                        Modifier
                            .onGloballyPositioned { p.mark = it.windowCentre() }
                            .graphicsLayer {
                                val d = p.arrow - p.mark
                                translationX = p.progress * d.x
                                translationY = p.progress * d.y
                                alpha = (2f - 2f * p.progress).coerceIn(0f, 1f)
                            }
                    } ?: Modifier,
                    nameModifier = pieces?.let { p ->
                        Modifier.flipName(p, { p.toName = it }, { p.toName }, { p.toTwin }, { p.toTwinWidth })
                    } ?: Modifier,
                )
            }
            // Swap acts on the pair and close on the whole selector, so neither belongs to one row.
            Row(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 8.dp)
                    .zIndex(1f)
                    .then(leaving),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .shadowSm(CircleShape)
                        .background(Paper, CircleShape)
                        .border(2.dp, divider, CircleShape)
                        .clip(CircleShape)
                        .clickable(enabled = enabled, role = Role.Button, onClick = onSwap)
                        // p-3 inside a 2px border, which on web adds to the size.
                        .padding(14.dp),
                ) {
                    Icon(
                        imageVector = CommuteIcons.Swap,
                        contentDescription = stringResource(R.string.journey_swap_description),
                        modifier = Modifier.size(20.dp),
                        tint = MaterialTheme.colorScheme.onBackground,
                    )
                }
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clickable(enabled = enabled, role = Role.Button, onClick = onClose),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = CommuteIcons.Close,
                        contentDescription = stringResource(R.string.journey_route_close),
                        modifier = Modifier.size(20.dp),
                        tint = Slate600,
                    )
                }
            }
        }
        if (footer != null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.dp)
                    .then(leaving)
                    .background(divider),
            )
            Box(modifier = leaving) { footer() }
        }
    }
}

private fun Modifier.clip12(): Modifier = this.then(Modifier.drawWithContent {
    val radius = 10.dp.toPx()
    val path = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, CornerRadius(radius))) }
    clipPath(path) { this@drawWithContent.drawContent() }
})

/**
 * The card folding into the pair's summary over the first [onDistance]-reported px of [scrolled]
 * (the web's `Collapsible`). Its layout height never changes, so the answer below doesn't jump: the
 * frame and the clip shrink instead, keeping the card's visible bottom on the answer's top.
 */
@Composable
internal fun FoldingRouteCard(
    origin: PairEndpoint,
    destination: PairEndpoint,
    armed: PairEnd?,
    query: String,
    onQueryChange: (String) -> Unit,
    onArm: (PairEnd) -> Unit,
    onSwap: () -> Unit,
    onClose: () -> Unit,
    footer: (@Composable () -> Unit)?,
    criteria: JourneyCriteria,
    now: Instant,
    accent: Color,
    scrolled: () -> Int,
    onDistance: (Int) -> Unit,
    onExpand: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val pieces = remember { FoldPieces() }
    var full by remember { mutableIntStateOf(0) }
    var folded by remember { mutableIntStateOf(0) }
    val distance = (full - folded).coerceAtLeast(0)
    LaunchedEffect(distance) { onDistance(distance) }
    val currentScrolled by rememberUpdatedState(scrolled)
    // One state for the card's life, reading the measured sizes itself: the pieces read it at draw,
    // and a state swapped in once the card had measured would leave them watching the first one.
    val progress = remember {
        derivedStateOf {
            val d = (full - folded).coerceAtLeast(0)
            if (d > 0) (currentScrolled() / d.toFloat()).coerceIn(0f, 1f) else 0f
        }
    }
    pieces.source = progress::value
    val collapsed by remember { derivedStateOf { progress.value > 0.5f } }
    val frameFill = Stone100
    val frameOutline = CardOutline

    Box(
        modifier = modifier
            .fillMaxWidth()
            .onSizeChanged { full = it.height }
            .drawWithContent {
                val inset = pieces.progress * distance
                val radius = CornerRadius(12.dp.toPx())
                val visible = size.height - inset
                // The frame carries the box's fill, so it stays as the rows and criteria fade.
                drawRoundRect(frameFill, size = Size(size.width, visible), cornerRadius = radius)
                val stroke = 2.dp.toPx()
                drawRoundRect(
                    frameOutline,
                    topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, visible - stroke),
                    cornerRadius = CornerRadius(12.dp.toPx() - stroke / 2),
                    style = Stroke(stroke),
                )
                val clip = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, visible, radius)) }
                clipPath(clip) { this@drawWithContent.drawContent() }
            },
    ) {
        Box(modifier = if (collapsed) Modifier.clearAndSetSemantics { } else Modifier) {
            CardBody(
                origin = origin,
                destination = destination,
                armed = armed,
                query = query,
                onQueryChange = onQueryChange,
                onArm = onArm,
                onSwap = onSwap,
                onClose = onClose,
                footer = footer,
                pieces = pieces,
                enabled = !collapsed,
            )
        }
        FoldedSummary(
            origin = origin.name.orEmpty(),
            destination = destination.name.orEmpty(),
            criteria = criteria,
            now = now,
            accent = accent,
            pieces = pieces,
            collapsed = collapsed,
            onClick = onExpand,
            modifier = Modifier.onSizeChanged { folded = it.height },
        )
    }
}

/** The pair folded: origin, then the destination behind the line-coloured arrow, then the criteria. */
@Composable
private fun FoldedSummary(
    origin: String,
    destination: String,
    criteria: JourneyCriteria,
    now: Instant,
    accent: Color,
    pieces: FoldPieces,
    collapsed: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val twin = Modifier.graphicsLayer { alpha = if (pieces.progress >= 0.9995f) 1f else 0f }
    val arriving = Modifier.graphicsLayer { alpha = incoming(pieces.progress) }
    Row(
        modifier = modifier
            .fillMaxWidth()
            .then(if (collapsed) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier.clearAndSetSemantics { })
            // The card's 2dp border, then px-4 py-3.
            .padding(2.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = origin,
                modifier = Modifier
                    .onGloballyPositioned { pieces.fromTwin = it.positionInWindow() }
                    .layout { measurable, constraints ->
                        pieces.fromTwinWidth = constraints.maxWidth
                        val placeable = measurable.measure(constraints)
                        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                    }
                    .then(twin),
                style = NameStyle,
                color = MaterialTheme.colorScheme.onBackground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = CommuteIcons.ArrowCircleRight,
                    contentDescription = null,
                    modifier = Modifier
                        .size(20.dp.textScaled())
                        .onGloballyPositioned { pieces.arrow = it.windowCentre() }
                        .graphicsLayer {
                            val d = pieces.mark - pieces.arrow
                            val back = 1f - pieces.progress
                            translationX = back * d.x
                            translationY = back * d.y
                            alpha = incoming(pieces.progress)
                        }
                        .arrowAura(),
                    tint = accent.lineStroke(),
                )
                Text(
                    text = destination,
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .onGloballyPositioned { pieces.toTwin = it.positionInWindow() }
                        .layout { measurable, constraints ->
                            pieces.toTwinWidth = constraints.maxWidth
                            val placeable = measurable.measure(constraints)
                            layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                        }
                        .then(twin),
                    style = NameStyle,
                    color = MaterialTheme.colorScheme.onBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            FoldedPairSettings(criteria = criteria, now = now, modifier = arriving)
        }
        Icon(
            imageVector = CommuteIcons.Unfold,
            contentDescription = null,
            modifier = Modifier
                .padding(top = 4.dp)
                .size(16.dp)
                .then(arriving),
            tint = Slate500,
        )
    }
}

/** The criteria under the folded names: payment, anything off its default, then the departure. */
@Composable
internal fun FoldedPairSettings(criteria: JourneyCriteria, now: Instant, modifier: Modifier = Modifier) {
    val walking = if (criteria.walking == WalkingSpeed.AVERAGE) {
        null
    } else {
        stringResource(R.string.journey_route_walking_short, criteria.walking.shortLabel().lowercase())
    }
    val settings = listOfNotNull(
        criteria.paymentMethod.shortLabel(),
        if (criteria.modes == Modes.ALL) null else criteria.modes.label(),
        walking,
    ).joinToString(" · ")
    val style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold)
    Row(
        modifier = modifier.padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = settings, style = style, color = Slate600)
        Text(text = "·", style = style, color = Slate500)
        Icon(imageVector = CommuteIcons.Clock, contentDescription = null, modifier = Modifier.size(14.dp), tint = Slate600)
        Text(text = formatDepartureLabel(criteria.departure, now), style = style, color = Slate600, maxLines = 1, softWrap = false)
    }
}
