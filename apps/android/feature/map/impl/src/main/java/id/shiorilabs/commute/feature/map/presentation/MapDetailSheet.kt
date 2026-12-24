package id.shiorilabs.commute.feature.map.presentation

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.color.lineScrim
import id.shiorilabs.commute.core.ui.color.sheetBackground
import id.shiorilabs.commute.core.ui.color.sheetWash
import id.shiorilabs.commute.core.ui.color.themedLineScrim
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.motion.rememberReducedMotion
import id.shiorilabs.commute.core.ui.sheet.DetailSheetHost
import id.shiorilabs.commute.core.ui.sheet.DockCentre
import id.shiorilabs.commute.core.ui.sheet.LocalMorphSide
import id.shiorilabs.commute.core.ui.sheet.LocalSheetBarProgress
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import id.shiorilabs.commute.core.ui.sheet.MorphSide
import id.shiorilabs.commute.core.ui.sheet.SHEET_SWAP_AT
import id.shiorilabs.commute.core.ui.sheet.SheetChrome
import id.shiorilabs.commute.core.ui.sheet.dockFade
import id.shiorilabs.commute.core.ui.sheet.sheetPageTop
import id.shiorilabs.commute.core.ui.sheet.swapped
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.feature.map.domain.Viewport
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/*
 * The web's `BottomSheet` with a floating header, as the phone map shows a station, a hub or a
 * line (`components/bottom-sheet/index.tsx` and `floating.tsx`): the header floats over the map's
 * top in the lines' scrim, the sheet under it paints its own feathered tint, the actions dock
 * above the sheet, and in page mode the sheet rises to the top of the screen as the page, the
 * header's pieces landing on the page title's. Keep the numbers in step.
 *
 * The sheet's drag and settle are the map's own ([MapSheet]), as before the rework.
 */

/** FULL_FRACTION: the sheet's full height without a page to rise into. */
private const val FULL_FRACTION = 0.9

/** SHEET_FADE_PX: the drag strip the body rises over. */
private val SheetFade = 32.dp

/** SCRIM_FADE_PX: the header's scrim fading out past its foot. */
private val ScrimFade = 48.dp

/** FEATHER_PX and FEATHER_LIFT_PX: the sheet's tint feathering in over its top. */
private val Feather = 96.dp
private val FeatherLift = 48.dp

/** The black scrim over the map at full. */
private const val SCRIM_ALPHA = 0.35f

/** duration-300 ease-ios-spring: the header and the dock coming and going. */
private const val OPEN_MILLIS = 300

/** EASED_ALPHA: ease-in-out alpha stops; a linear ramp shows a visible edge. */
private val EasedAlpha = floatArrayOf(
    0f, 0f, 0.081f, 0.013f, 0.155f, 0.049f, 0.225f, 0.104f, 0.29f, 0.175f,
    0.352f, 0.259f, 0.412f, 0.352f, 0.471f, 0.45f, 0.529f, 0.55f, 0.588f, 0.648f,
    0.648f, 0.741f, 0.71f, 0.825f, 0.775f, 0.896f, 0.845f, 0.951f, 0.919f, 0.987f, 1f, 1f,
)

/**
 * The map's host for a station's, hub's or line's sheet. [closing] while the selection has gone and
 * the sheet slides away with what it showed; [onFloatingHeaderHeight] reports the header for the
 * camera to keep the selection out from under.
 */
@Stable
internal class MapDetailHost(
    private val state: MapSheetState,
) : DetailSheetHost {
    var screenHeight by mutableStateOf(0.dp)
    var topInset by mutableStateOf(0.dp)
    var closing by mutableStateOf(false)
    var onClose: () -> Unit = {}
    var onFloatingHeaderHeight: (Dp) -> Unit = {}

    /**
     * The header and dock in, 0..1: in from nothing as a sheet opens (the web's `starting:`
     * opacity-0, -translate-y-2), out as it closes. Kept here rather than in the sheet, so one
     * station swapped for another stays in.
     */
    val shown = Animatable(0f)

    @Composable
    override fun Sheet(
        tints: List<String>,
        pageMode: Boolean,
        header: @Composable (close: () -> Unit) -> Unit,
        dock: (@Composable () -> Unit)?,
        body: @Composable () -> Unit,
    ) {
        MapDetailSheet(this, state, tints, pageMode, header, dock, body)
    }
}

/** Peek and full, in pixels of sheet height, kept for the per-frame reads. */
private class SheetGeometry {
    var screenPx = 0f
    var peekPx = 0f
    var fullPx = 0f
}

@Composable
private fun MapDetailSheet(
    host: MapDetailHost,
    state: MapSheetState,
    tints: List<String>,
    pageMode: Boolean,
    header: @Composable (close: () -> Unit) -> Unit,
    dock: (@Composable () -> Unit)?,
    body: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val screenHeight = host.screenHeight
    val topInset = host.topInset
    var headerPx by remember { mutableIntStateOf(0) }

    // fullPx: the screen in page mode; else 90%, or what the header leaves once measured.
    val geometry = remember { SheetGeometry() }
    with(density) {
        geometry.screenPx = screenHeight.toPx()
        geometry.peekPx = (geometry.screenPx * Viewport.PEEK_FRACTION.toFloat()).roundToInt().toFloat()
        geometry.fullPx = when {
            pageMode -> geometry.screenPx
            headerPx > 0 -> min(geometry.screenPx * FULL_FRACTION.toFloat(), geometry.screenPx - headerPx)
            else -> geometry.screenPx * FULL_FRACTION.toFloat()
        }.roundToInt().toFloat()
    }
    val fullHeight = with(density) { geometry.fullPx.toDp() }

    val progress = remember(state, geometry) {
        {
            val h = geometry.screenPx - state.offset
            ((h - geometry.peekPx) / max(1f, geometry.fullPx - geometry.peekPx)).coerceIn(0f, 1f)
        }
    }
    val chrome = remember(pageMode) { SheetChrome(progress, pageMode) }
    SideEffect { chrome.settledFull = state.stop == SheetStop.Full && state.isAtStop }
    val fadeStart = with(density) { (topInset + 40.dp).toPx() }
    val fade = with(density) { 24.dp.toPx() }
    val barProgress = remember(chrome, fadeStart, fade) { { chrome.pageHeader.progress(fadeStart, fade) } }

    val reduced = rememberReducedMotion()
    LaunchedEffect(host, host.closing) {
        host.shown.animateTo(
            targetValue = if (host.closing) 0f else 1f,
            animationSpec = if (reduced) snap() else tween(OPEN_MILLIS, easing = IosSpringEasing),
        )
    }
    val shown = host.shown.value
    val close = host.onClose

    CompositionLocalProvider(LocalSheetChrome provides chrome, LocalSheetBarProgress provides barProgress) {
        // Clipped to the screen: at full the sheet's colour feathers in from above its top, which is off
        // the display on the web but over the trip bar here while a trip runs.
        Box(Modifier.fillMaxSize().clipToBounds()) {
            // bg-black at 0.35 of the rise: tapped at full, it closes the sheet.
            Box(
                Modifier
                    .fillMaxSize()
                    .graphicsLayer { alpha = progress() * SCRIM_ALPHA }
                    .background(Color.Black)
                    .then(
                        if (state.stop == SheetStop.Full) {
                            Modifier.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = close)
                        } else {
                            Modifier
                        },
                    ),
            )

            MapSheet(
                state = state,
                screenHeight = screenHeight,
                height = fullHeight,
                peek = with(density) { geometry.peekPx.toDp() },
                fullTop = screenHeight - fullHeight,
                shape = RectangleShape,
                color = Color.Transparent,
                floating = true,
            ) {
                SheetColour(tints, progress)
                // The body rises over the drag strip as the sheet fills, and reaches as far past the
                // foot, so at full it still ends at the screen's bottom edge.
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(fullHeight)
                        .offset { IntOffset(0, ((1f - progress()) * SheetFade.toPx()).roundToInt()) }
                        .clipToBounds(),
                ) {
                    Box(
                        Modifier
                            .fillMaxSize()
                            // Shifted, not collapsed, so the rise never re-lays the list out: at the
                            // peek the page title sits above the body's top.
                            .then(
                                if (pageMode) {
                                    Modifier.offset { IntOffset(0, ((progress() - 1f) * chrome.pageTitleHeight).roundToInt()) }
                                } else {
                                    Modifier
                                },
                            )
                            .sheetPageTop(chrome),
                    ) {
                        body()
                    }
                }
            }

            if (dock != null) {
                DockSlot(state, chrome, progress, shown, dock)
            }

            FloatingHeader(
                tints = tints,
                pageMode = pageMode,
                topInset = topInset,
                headerPx = headerPx,
                sheetTop = { state.offset },
                progress = progress,
                barProgress = barProgress,
                shown = shown,
                chrome = chrome,
                onMeasured = { px ->
                    headerPx = px
                    host.onFloatingHeaderHeight(with(density) { px.toDp() })
                },
            ) {
                header(close)
            }
        }
    }
}

/**
 * The dock over the sheet (the web's dock slot): centred 16 dp under the sheet's top, px-4, and
 * only its buttons take taps. Gone once the pills have swapped for the page's row at full, which
 * they would otherwise lie over.
 */
@Composable
private fun DockSlot(
    state: MapSheetState,
    chrome: SheetChrome,
    progress: () -> Float,
    shown: Float,
    dock: @Composable () -> Unit,
) {
    Box(
        Modifier
            .fillMaxWidth()
            .layout { measurable, constraints ->
                val placeable = measurable.measure(constraints.copy(minHeight = 0))
                layout(constraints.maxWidth, placeable.height) {
                    val p = progress()
                    // Past the swap the dock is all faded out, and lies over the row it became.
                    val y = if (p > SHEET_SWAP_AT && chrome.pageMode) {
                        -10 * placeable.height - constraints.maxHeight
                    } else {
                        (state.offset + DockCentre.toPx() - placeable.height / 2f).roundToInt()
                    }
                    placeable.place(0, y)
                }
            }
            .graphicsLayer { alpha = shown }
            .padding(horizontal = 16.dp),
    ) {
        Box(Modifier.dockFade()) { dock() }
    }
}

/**
 * The web's `SheetColour`: the lines' pastel (or white), and white over it at the rise's progress,
 * both feathered in over 96 dp from 48 dp above the sheet, which the rise lifts another 48.
 */
@Composable
private fun BoxScope.SheetColour(tints: List<String>, progress: () -> Float) {
    val ground = PageGround
    val paper = Paper
    val dark = LocalDarkTheme.current
    val pastel = remember(tints, paper, dark) { sheetBackground(tints, paper, dark) }
    Box(
        Modifier
            .matchParentSize()
            .drawBehind {
                val lift = FeatherLift.toPx()
                val top = -lift - progress() * lift
                val height = size.height + 2 * lift
                translate(0f, top) {
                    feathered(Size(size.width, height)) {
                        if (pastel == null) {
                            drawRect(ground, size = Size(size.width, height))
                        } else {
                            drawRect(Brush.horizontalGradient(pastel), size = Size(size.width, height))
                            // The ground, thinning to clear at 60%.
                            drawRect(
                                Brush.verticalGradient(
                                    0f to ground.copy(alpha = sheetWash(dark)),
                                    0.6f to ground.copy(alpha = 0f),
                                    endY = height,
                                ),
                                size = Size(size.width, height),
                            )
                        }
                        drawRect(ground.copy(alpha = progress()), size = Size(size.width, height))
                    }
                }
            },
    )
}

/** Draws [content] into [size] faded in from the top by the eased-alpha stops over [Feather]. */
private fun DrawScope.feathered(size: Size, content: DrawScope.() -> Unit) {
    val bounds = Rect(Offset.Zero, size)
    drawIntoCanvas { canvas ->
        canvas.saveLayer(bounds, Paint())
        content()
        val stops = Array(EasedAlpha.size / 2) { i -> EasedAlpha[2 * i] to Color.Black.copy(alpha = EasedAlpha[2 * i + 1]) }
        drawRect(
            Brush.verticalGradient(*stops, startY = 0f, endY = Feather.toPx()),
            size = size,
            blendMode = BlendMode.DstIn,
        )
        canvas.restore()
    }
}

/**
 * The web's `FloatingHeader`, fixed over the map's top: the lines' scrim fading as the sheet rises,
 * white coming down to the sheet's top, in page mode the page title's backdrop and the compact bar
 * over the page's scroll, and the header itself, px-6 pb-3 pt-8 under the status bar.
 */
@Composable
private fun FloatingHeader(
    tints: List<String>,
    pageMode: Boolean,
    topInset: Dp,
    headerPx: Int,
    sheetTop: () -> Float,
    progress: () -> Float,
    barProgress: () -> Float,
    shown: Float,
    chrome: SheetChrome,
    onMeasured: (Int) -> Unit,
    content: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val base = remember { lineScrim(emptyList()) }
    val scrim = remember(tints) { lineScrim(tints) }
    val tinted by animateFloatAsState(
        if (tints.isEmpty()) 0f else 1f,
        tween(OPEN_MILLIS, easing = IosSpringEasing),
        label = "headerTint",
    )
    val ground = PageGround
    // pt-8 under the status bar, as Android's pages pad their titles, so the name lines up at full.
    val top = topInset + 32.dp

    Box(
        Modifier
            .fillMaxWidth()
            .graphicsLayer {
                alpha = shown
                translationY = (shown - 1f) * 8.dp.toPx()
            }
            .onPlaced { chrome.headerRoot = it },
    ) {
        // The scrim, faded out over 48 dp past the header's foot.
        Box(
            Modifier
                .fillMaxWidth()
                .height(with(density) { headerPx.toDp() } + ScrimFade)
                .graphicsLayer {
                    alpha = 1f - progress()
                    compositingStrategy = CompositingStrategy.Offscreen
                }
                .drawWithContent {
                    drawContent()
                    val fadeFrom = ((size.height - ScrimFade.toPx()) / size.height).coerceIn(0f, 1f)
                    drawRect(
                        Brush.verticalGradient(fadeFrom to Color.Black, 1f to Color.Transparent),
                        blendMode = BlendMode.DstIn,
                    )
                },
        ) {
            Box(Modifier.matchParentSize().themedLineScrim(base))
            Box(Modifier.matchParentSize().graphicsLayer { alpha = tinted }.themedLineScrim(scrim))
        }
        // White down to the sheet's top, from the header's foot fading out, at the rise's progress.
        Box(
            Modifier
                .fillMaxWidth()
                .layout { measurable, constraints ->
                    val h = sheetTop().coerceAtLeast(0f).roundToInt()
                    val placeable = measurable.measure(constraints.copy(minHeight = h, maxHeight = h))
                    layout(placeable.width, 0) { placeable.place(0, 0) }
                }
                .graphicsLayer {
                    alpha = progress()
                    compositingStrategy = CompositingStrategy.Offscreen
                }
                .drawBehind {
                    val solid = if (size.height > 0f) (headerPx / size.height).coerceIn(0f, 1f) else 1f
                    drawRect(Brush.verticalGradient(0f to ground, solid to ground, 1f to ground.copy(alpha = 0f)))
                },
        )
        if (pageMode) {
            // The page title's backdrop at its full-rise size, so the rising sheet shows no seam:
            // stands in for the title's own until full, where it lies exactly on it.
            Box(
                Modifier
                    .fillMaxWidth()
                    .layout { measurable, constraints ->
                        val h = chrome.pageTitleHeight
                        val placeable = measurable.measure(constraints.copy(minHeight = h, maxHeight = h))
                        layout(placeable.width, 0) { placeable.place(0, 0) }
                    }
                    .graphicsLayer {
                        val p = progress()
                        alpha = min(p, 1f - swapped(p))
                        compositingStrategy = CompositingStrategy.Offscreen
                    }
                    .drawWithContent {
                        drawContent()
                        drawRect(
                            Brush.verticalGradient(0.55f to Color.Black, 1f to Color.Transparent),
                            blendMode = BlendMode.DstIn,
                        )
                    },
            ) {
                Box(Modifier.matchParentSize().themedLineScrim(scrim))
            }
            // The compact bar: white/90 over the page's scroll at full, which fades out under it (pageBarFade).
            Box(
                Modifier
                    .fillMaxWidth()
                    .layout { measurable, constraints ->
                        val h = (top + 48.dp).roundToPx()
                        val placeable = measurable.measure(constraints.copy(minHeight = h, maxHeight = h))
                        layout(placeable.width, 0) { placeable.place(0, 0) }
                    }
                    .drawBehind {
                        val a = barProgress() * progress()
                        if (a <= 0f) return@drawBehind
                        drawRect(ground.copy(alpha = 0.9f * a))
                    },
            )
        }
        Box(
            Modifier
                .fillMaxWidth()
                .onSizeChanged { onMeasured(it.height) }
                .padding(start = 24.dp, end = 24.dp, top = top, bottom = 12.dp),
        ) {
            CompositionLocalProvider(LocalMorphSide provides MorphSide.Header) { content() }
        }
    }
}
