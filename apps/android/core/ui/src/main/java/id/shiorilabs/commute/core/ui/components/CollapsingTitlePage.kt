package id.shiorilabs.commute.core.ui.components

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.layout.collapseProgress
import id.shiorilabs.commute.core.ui.layout.collapseRunway
import id.shiorilabs.commute.core.ui.layout.collapseSnapTarget
import id.shiorilabs.commute.core.ui.layout.titleLead
import id.shiorilabs.commute.core.ui.motion.rememberReducedMotion
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.roundToInt
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.filter

// The web's bar: pt-8 pb-3 round a w-8 h-8 chevron, px-4 at the sides, gap-2 to the title.
private val BarTop = 32.dp
private val BarBottom = 12.dp
private val BarButton = 32.dp
private val BarSide = 16.dp
private val BarGap = 8.dp

// How far under the bar's edge scrolled content fades out.
private val EdgeFade = 24.dp

// The large title's px-8 pb-4.
private val TitleSide = 32.dp
private val TitleBottom = 16.dp

// text-3xl over text-xl, both leading-tight: the large title lands at the bar's size.
private val LargeSize = 30.sp
private val LargeLine = 37.5.sp
private val BarSize = 20.sp
private val BarLine = 25.sp
private const val BAR_SCALE = 20f / 30f

// The web's collapse snap: --ease-ios-spring over 300 ms.
private const val SNAP_MS = 300
private val IosSpring = CubicBezierEasing(0.36f, 0.66f, 0.04f, 1f)

/**
 * A page with a Material / One UI large title, the web's `BackTitlePage`: the title sits under a
 * bar and scrolling carries it up into the bar beside the back chevron, sliding and shrinking ahead
 * of the rise so it arcs round the chevron. The bar's fill fades in as it goes, the content fading
 * out under its edge instead of a hairline, and a
 * collapse left part way settles to the nearer end once scrolling stops. A title that wraps can't
 * shrink onto the bar's one line, so the two crossfade instead.
 *
 * Scrolling is read only in layer and draw blocks, so it doesn't recompose the page.
 *
 * @param onBack the bar's back chevron; without it there is none, and the title lands at the bar's
 *   start.
 * @param contentPadding the window insets the page draws inside: top above the bar, bottom under
 *   the content.
 * @param trailing the bar's end, a sheet's close button for one.
 */
@Composable
fun CollapsingTitlePage(
    title: String,
    onBack: (() -> Unit)?,
    modifier: Modifier = Modifier,
    backDescription: String? = null,
    contentPadding: PaddingValues = PaddingValues(),
    trailing: (@Composable () -> Unit)? = null,
    background: Color = PageGround,
    scrollState: ScrollState = rememberScrollState(),
    content: @Composable ColumnScope.() -> Unit,
) {
    val density = LocalDensity.current
    val reducedMotion = rememberReducedMotion()
    val topInset = contentPadding.calculateTopPadding()
    val barHeight = topInset + BarTop + BarButton + BarBottom

    // Measured: the large title's place in the scrolling content, and the bar title's on the page.
    var titleLeft by remember { mutableFloatStateOf(0f) }
    var titleTop by remember { mutableFloatStateOf(0f) }
    var twinLeft by remember { mutableFloatStateOf(0f) }
    var twinTop by remember { mutableFloatStateOf(0f) }
    var wrapped by remember { mutableStateOf(false) }
    var runway by remember { mutableIntStateOf(0) }
    val barHeightPx = with(density) { barHeight.toPx() }
    // How far the page scrolls before the large title sits where the bar's does.
    val distance by remember(barHeightPx) {
        derivedStateOf { (barHeightPx + titleTop - twinTop).coerceAtLeast(0f) }
    }
    fun progress() = collapseProgress(scrollState.value.toFloat(), distance)

    // A page that scrolls, but not far enough to collapse, gets the room it lacks.
    LaunchedEffect(scrollState) {
        snapshotFlow { scrollState.maxValue to distance.roundToInt() }.collect { (max, d) ->
            if (max == Int.MAX_VALUE) return@collect
            runway = collapseRunway(distance = d, reach = max - runway)
        }
    }
    // Left part way, the collapse settles to the nearer end; a touch takes the scroll back.
    LaunchedEffect(scrollState, reducedMotion) {
        snapshotFlow { scrollState.isScrollInProgress }.filter { !it }.collect {
            val target = collapseSnapTarget(scrollState.value, distance.roundToInt(), scrollState.maxValue)
                ?: return@collect
            try {
                if (reducedMotion) {
                    scrollState.scrollTo(target)
                } else {
                    scrollState.animateScrollTo(target, tween(SNAP_MS, easing = IosSpring))
                }
            } catch (e: CancellationException) {
                // A drag interrupted the settle: keep listening, unless the page itself is gone.
                currentCoroutineContext().ensureActive()
            }
        }
    }

    val ink = MaterialTheme.colorScheme.onBackground
    val base = MaterialTheme.typography.headlineSmall
    val largeStyle = base.copy(fontSize = LargeSize, lineHeight = LargeLine, fontWeight = FontWeight.Bold, color = ink)
    val barStyle = base.copy(fontSize = BarSize, lineHeight = BarLine, fontWeight = FontWeight.Bold, color = ink)

    Box(modifier.fillMaxSize().background(background)) {
        // The bar sits above the scrolling content rather than over it, so nothing scrolled under it
        // can be tapped through it.
        Column(Modifier.fillMaxSize()) {
            Spacer(Modifier.height(barHeight))
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    // Content scrolled up to the bar fades out under its edge, as much as the bar
                    // has faded in, instead of meeting a hairline.
                    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                    .drawWithContent {
                        drawContent()
                        val p = progress()
                        if (p > 0f) {
                            val fade = EdgeFade.toPx()
                            drawRect(
                                brush = Brush.verticalGradient(
                                    colors = listOf(Color.Black.copy(alpha = 1f - p), Color.Black),
                                    startY = 0f,
                                    endY = fade,
                                ),
                                size = Size(size.width, fade),
                                blendMode = BlendMode.DstIn,
                            )
                        }
                    }
                    .verticalScroll(scrollState),
            ) {
                // The heading readers get. Its copy above the bar is the one drawn. Not drawn here by
                // skipping the draw, not alpha 0: Compose leaves a transparent node out of the tree.
                Text(
                    text = title,
                    style = largeStyle,
                    onTextLayout = { wrapped = it.lineCount > 1 },
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = TitleSide, end = TitleSide, bottom = TitleBottom)
                        .onGloballyPositioned {
                            val at = it.positionInParent()
                            titleLeft = at.x
                            titleTop = at.y
                        }
                        .drawWithContent {}
                        .semantics { heading() },
                )
                content()
                Spacer(Modifier.height(contentPadding.calculateBottomPadding()))
                Spacer(Modifier.height(with(density) { runway.toDp() }))
            }
        }

        // The bar's fill, faded in with the collapse.
        Box(
            Modifier
                .fillMaxWidth()
                .height(barHeight)
                .drawBehind {
                    val p = progress()
                    if (p > 0f) drawRect(background.copy(alpha = background.alpha * 0.9f * p))
                },
        )

        // The large title as drawn: over the bar, carried up by the scroll and slid and shrunk onto
        // the bar's title.
        Text(
            text = title,
            style = largeStyle,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = TitleSide)
                .graphicsLayer {
                    val p = progress()
                    translationY = barHeightPx + titleTop - scrollState.value
                    if (wrapped) {
                        alpha = 1f - p
                    } else {
                        val lead = titleLead(p)
                        transformOrigin = TransformOrigin(0f, 0f)
                        translationX = (twinLeft - titleLeft) * lead
                        scaleX = lerp(1f, BAR_SCALE, lead)
                        scaleY = scaleX
                        alpha = if (p < 1f) 1f else 0f
                    }
                }
                .clearAndSetSemantics {},
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = topInset + BarTop, start = BarSide, end = BarSide, bottom = BarBottom)
                .height(BarButton),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BarGap),
        ) {
            if (onBack != null) {
                CommuteIconButton(onClick = onBack, modifier = Modifier.size(BarButton)) {
                    Icon(
                        imageVector = CommuteIcons.Back,
                        contentDescription = backDescription,
                        modifier = Modifier.size(24.dp),
                        tint = ink,
                    )
                }
            }
            // The bar's echo of the title, shown once the large one has landed on it.
            Text(
                text = title,
                style = barStyle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .weight(1f)
                    .padding(start = if (onBack == null) BarSide else 0.dp)
                    .onGloballyPositioned {
                        val at = it.positionInParent()
                        twinLeft = with(density) { BarSide.toPx() } + at.x
                        twinTop = with(density) { (topInset + BarTop).toPx() } + at.y
                    }
                    .graphicsLayer {
                        val p = progress()
                        alpha = if (wrapped) p else if (p < 1f) 0f else 1f
                    }
                    .clearAndSetSemantics {},
            )
            trailing?.invoke()
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun CollapsingTitlePagePreview() {
    CommutePreviewScaffold {
        CollapsingTitlePage(title = "Atur Data", onBack = {}) {
            repeat(20) { Text("Baris $it", modifier = Modifier.padding(horizontal = 32.dp, vertical = 12.dp)) }
        }
    }
}
