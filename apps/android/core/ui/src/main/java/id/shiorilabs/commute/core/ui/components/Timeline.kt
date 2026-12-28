package id.shiorilabs.commute.core.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.HorizontalAlignmentLine
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.node.Ref
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt
import id.shiorilabs.commute.core.ui.ext.ringedCircle
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate500

/*
 * The live trip's rail, measured as the trip details' step cards draw theirs (`JourneyCards`, the
 * web's `journey-cards.tsx`): the rail centred on a card's 16 dp padding line, a node on it for each
 * stop, and the stop's line beside it, clear of the rail.
 */

/** `pl-11`: a row's content, clear of the rail. */
val TimelineTextStart = 44.dp

/** The rail's middle, from the row's start: the cards' 16 dp padding line. */
val TimelineRailCentre = 16.dp

/** The rail's gauge. */
val TimelineRailWidth = 8.dp

/**
 * Where a row's node sits, from the row's content: the middle of a stop name's first line, set by
 * [TimelineStopName]. Of several, the topmost.
 */
private val TimelineAnchor = HorizontalAlignmentLine(::minOf)

/**
 * One row of the timeline: its rail, a [node] on it, and the row's content beside it.
 * The node sits level with the first line of the stop's name, so a name that wraps, or has a label
 * under it, keeps its ring beside the name rather than between the lines; a row without a name puts
 * it on the middle. [top] and [bottom] paint the rail above and below that point, or leave it bare
 * at a line's end.
 */
@Composable
fun TimelineRow(
    top: Brush?,
    bottom: Brush?,
    modifier: Modifier = Modifier,
    node: (@Composable () -> Unit)? = null,
    topDotted: Boolean = false,
    bottomDotted: Boolean = false,
    content: @Composable () -> Unit,
) {
    Layout(
        contents = listOf(
            content,
            { Box(if (top != null) (if (topDotted) Modifier.walkDots(top) else Modifier.background(top)) else Modifier) },
            { Box(if (bottom != null) (if (bottomDotted) Modifier.walkDots(bottom) else Modifier.background(bottom)) else Modifier) },
            { if (node != null) node() },
        ),
        modifier = modifier.fillMaxWidth(),
    ) { (contentMeasurables, topMeasurables, bottomMeasurables, nodeMeasurables), constraints ->
        val start = TimelineTextStart.roundToPx()
        val centre = TimelineRailCentre.roundToPx()
        val line = TimelineRailWidth.roundToPx()
        val width = constraints.maxWidth
        val contents = contentMeasurables.map { it.measure(Constraints(maxWidth = (width - start).coerceAtLeast(0))) }
        val nodes = nodeMeasurables.map { it.measure(Constraints()) }
        val contentHeight = contents.maxOfOrNull { it.height } ?: 0
        val height = maxOf(contentHeight, nodes.maxOfOrNull { it.height } ?: 0, constraints.minHeight)
        val contentY = (height - contentHeight) / 2
        val anchor = contents.firstNotNullOfOrNull { placeable ->
            placeable[TimelineAnchor].takeIf { it != AlignmentLine.Unspecified }
        }
        val center = (anchor?.let { contentY + it } ?: (height / 2)).coerceIn(0, height)
        // A bar runs on under the node; dots stop at its edges, so none shows half from under it.
        val nodeHalf = (nodes.maxOfOrNull { it.height } ?: 0) / 2
        val topEnd = (if (topDotted) center - nodeHalf else center).coerceAtLeast(0)
        val bottomStart = (if (bottomDotted) center + nodeHalf else center).coerceAtMost(height)
        val railTop = topMeasurables.map { it.measure(Constraints.fixed(line, topEnd)) }
        val railBottom = bottomMeasurables.map { it.measure(Constraints.fixed(line, height - bottomStart)) }

        layout(width, height) {
            val railX = centre - line / 2
            railTop.forEach { it.place(railX, 0) }
            railBottom.forEach { it.place(railX, bottomStart) }
            nodes.forEach { it.place(centre - it.width / 2, center - it.height / 2) }
            contents.forEach { it.place(start, contentY) }
        }
    }
}

/**
 * A stop's name in the timeline, which the row's node lines up with: the middle of its first line,
 * however many lines it runs to.
 */
@Composable
fun TimelineStopName(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    fontWeight: FontWeight? = null,
    color: Color = Color.Unspecified,
) {
    // Set while the text measures, read just after: no recomposition needed, so not state.
    val layoutResult = remember { Ref<TextLayoutResult>() }
    Text(
        text = text,
        modifier = modifier.layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            val firstLine = layoutResult.value?.let { (it.getLineTop(0) + it.getLineBottom(0)) / 2 }
            val center = firstLine?.roundToInt() ?: (placeable.height / 2)
            layout(placeable.width, placeable.height, mapOf(TimelineAnchor to center)) { placeable.place(0, 0) }
        },
        style = style,
        fontWeight = fontWeight,
        color = color,
        onTextLayout = { layoutResult.value = it },
    )
}

/** A row the rail runs straight through, one [rail] top to bottom. */
@Composable
fun TimelineRow(rail: Brush?, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    TimelineRow(top = rail, bottom = rail, modifier = modifier, content = content)
}

/** How far apart a walk's dots sit, and their size: the step cards' 10 px tiles of 2.75 px dots. */
private val WalkDotPitch = 10.dp
private val WalkDotRadius = 2.75.dp

/**
 * A walk's rail: dots in [brush] rather than a bar, because a bar says a line runs here and none
 * does. Whole dots, evenly apart; stretches that meet carry on in step, half a space each side.
 */
private fun Modifier.walkDots(brush: Brush): Modifier = drawBehind {
    val count = (size.height / WalkDotPitch.toPx()).roundToInt()
    if (count <= 0) return@drawBehind
    val step = size.height / count
    repeat(count) { drawCircle(brush = brush, radius = WalkDotRadius.toPx(), center = Offset(size.width / 2, step * (it + 0.5f))) }
}

/** A stop on the rail: a disc of [fill] ringed in [ring]. */
@Composable
fun TimelineNode(size: Dp, fill: Color, ring: Color, ringWidth: Dp = 3.dp) {
    Box(Modifier.size(size).ringedCircle(fill, ring, ringWidth))
}

/** A vehicle with the swap arrows on it: a change, by train or by bus. The web's `TransferIcon`. */
@Composable
fun TransferIcon(bus: Boolean, modifier: Modifier = Modifier, tint: Color = Slate500, arrowsTint: Color = PageGround) {
    Box(modifier = modifier) {
        Icon(
            imageVector = if (bus) CommuteIcons.Bus else CommuteIcons.Train,
            contentDescription = null,
            modifier = Modifier.fillMaxWidth().fillMaxHeight(),
            tint = tint,
        )
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 2.dp, y = 1.dp)
                .fillMaxWidth(0.65f)
                .fillMaxHeight(0.65f)
                .clip(CircleShape)
                .background(tint),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = CommuteIcons.Swap,
                contentDescription = null,
                modifier = Modifier.fillMaxWidth(0.8f).fillMaxHeight(0.8f),
                tint = arrowsTint,
            )
        }
    }
}
