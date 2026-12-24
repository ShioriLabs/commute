package id.shiorilabs.commute.feature.map.presentation

import android.graphics.Bitmap
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.core.EaseOut
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.util.lerp
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.morph.LocalMapCardLink
import id.shiorilabs.commute.core.ui.morph.LocalNavAnimatedVisibilityScope
import id.shiorilabs.commute.core.ui.morph.MapCardLink
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.motion.rememberReducedMotion
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.feature.map.domain.CardRect
import id.shiorilabs.commute.feature.map.domain.cardZoom
import kotlin.math.roundToInt

/*
 * The map's way in out of home's map card and back into it: the web's `map-morph.tsx` (the phone's
 * zoom and its paper fallback) and `map-return.tsx` (`ReturnShrinkOverlay`).
 *
 * The web plays these over the route change in an overlay of its own. Here the map draws them over
 * itself, run off its nav entry's enter/exit transition, which the map's metadata keeps both
 * screens for (`mapZoomMetadata`) and predictive back scrubs. While one runs, the map screen itself
 * isn't drawn: only the frame zooming or shrinking, as the web's overlay shows only its preview.
 *
 *   zoom     out of the card with a frame to show: the clip grows from the thumbnail while the
 *            frame scales out of it, and the card's face fades off over the first 100 ms.
 *   paper    out of the card with nothing to show yet: a paper sheet grows from the card, its white
 *            face fading off after 50 ms, and the map draws itself on it once landed.
 *   shrink   back to home with the card on screen: the zoom run backwards from the map's last frame,
 *            the face fading back over the last 100 ms.
 *   fade     back anywhere else, or with no card or frame: the map fades out.
 */

/** The web's `MORPH_MS` and the return's `SHRINK_MS`. */
private const val ZOOM_MILLIS = 250

/** The card face's fade off the zoom: the web's `FACE_MS`. */
private const val FACE_MILLIS = 100

/** The paper's white face holds this long before fading: the web's `FACE_DELAY_MS`. */
private const val FACE_DELAY_MILLIS = 50

/** The face's fade back onto the shrink, ending with it: the web's `FACE_IN_MS`. */
private const val FACE_IN_MILLIS = 100

/** The way out when there's nothing to shrink into: the web's `FADE_MS`. */
private const val FADE_MILLIS = 200

/** The overlay's ground, the web's `bg-[#FFF8F8]`. */
internal val MapPaper = Color(0xFFFFF8F8)

/**
 * What the map's zoom tells the screen it covers: whether a zoom or shrink runs (the screen isn't
 * drawn meanwhile), whether chrome waits its entrance out, and whether the map draws itself.
 */
@Stable
internal class MapZoomState(
    /** This opening came out of home's card: chrome holds its entrance until the stand-in leaves. */
    val fromCard: Boolean,
    /** No frame to show on the way in: the map draws itself on paper while it loads. */
    val skeleton: Boolean,
    private val morphingNow: () -> Boolean,
) {
    /** The zoom out of the card or the way back runs. */
    fun morphing(): Boolean = morphingNow()

    /** The map's stand-in is still fully up. */
    var standingIn by mutableStateOf(false)

    /** The web's `data-map-morph-holding`: chrome waits out the zoom and the hold after it. */
    fun holdChrome(): Boolean = fromCard && (morphing() || standingIn)
}

internal val LocalMapZoom = compositionLocalOf<MapZoomState?> { null }

/**
 * The root of the map screen [route] opens, drawing its way in out of home's card and back. [standIn]
 * has the frame it zooms out of and shrinks back from.
 */
@Composable
internal fun MapZoomTarget(route: Route.Map, standIn: MapStandIn, content: @Composable () -> Unit) {
    val link = LocalMapCardLink.current
    val transition = LocalNavAnimatedVisibilityScope.current?.transition
    val reduced = rememberReducedMotion()
    if (transition == null) {
        Box(Modifier.fillMaxSize()) { content() }
        return
    }

    // Whether it opened before, saved with the entry: back from a page above, it's revealed, not opened.
    var opened by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(transition.currentState) {
        if (transition.currentState == EnterExitState.Visible) opened = true
    }
    val fromCard = remember { link?.takeArmed() == true && !reduced }
    // The frame the zoom shows, as it is when the card is tapped.
    val openFrame = remember { standIn.frame.value }
    val paper = openFrame == null
    val backStack = LocalNavigator.current.backStack

    val opening = { fromCard && !opened && transition.targetState == EnterExitState.Visible }
    // Not when a page is pushed over the map: that page's own transition covers it.
    val closing = {
        transition.targetState == EnterExitState.PostExit && !reduced &&
            !(route in backStack && backStack.lastOrNull() != route)
    }
    val state = remember {
        MapZoomState(fromCard = fromCard, skeleton = !reduced && !opened && (!fromCard || paper), morphingNow = { opening() || closing() })
    }

    val progress = transition.animateFloat(
        transitionSpec = { tween(ZOOM_MILLIS, easing = IosSpringEasing) },
        label = "mapZoom",
    ) { if (it == EnterExitState.Visible) 1f else 0f }
    val face = transition.animateFloat(
        transitionSpec = {
            if (targetState == EnterExitState.PostExit) {
                tween(FACE_IN_MILLIS, delayMillis = ZOOM_MILLIS - FACE_IN_MILLIS, easing = EaseOut)
            } else {
                tween(FACE_MILLIS, delayMillis = if (paper) FACE_DELAY_MILLIS else 0, easing = EaseOut)
            }
        },
        label = "mapZoomFace",
    ) { if (it == EnterExitState.Visible) 0f else 1f }
    val fade = transition.animateFloat(
        transitionSpec = { tween(FADE_MILLIS, easing = EaseOut) },
        label = "mapZoomFade",
    ) { if (it == EnterExitState.PostExit) 0f else 1f }

    // Out of the card with a frame to zoom, the screen isn't composed until the zoom lands: building
    // it mid-zoom costs frames, and the zoom's last frame is the stand-in it opens on anyway.
    var composed by remember { mutableStateOf(!(fromCard && !paper && !opened)) }
    LaunchedEffect(transition.currentState) {
        if (transition.currentState == EnterExitState.Visible) composed = true
    }
    // Until the screen has composed, the zoom's last frame stays up in its place.
    var contentUp by remember { mutableStateOf(composed) }

    var origin by remember { mutableStateOf(Offset.Zero) }
    var screen by remember { mutableStateOf(IntSize.Zero) }
    Box(
        Modifier.fillMaxSize().onPlaced {
            origin = it.positionInRoot()
            screen = it.size
        },
    ) {
        Box(Modifier.fillMaxSize().drawWithContent { if (!state.morphing()) drawContent() }) {
            if (composed) {
                CompositionLocalProvider(LocalMapZoom provides state) {
                    content()
                }
                SideEffect { contentUp = true }
            }
        }
        if (state.morphing() || !contentUp) {
            val back = closing()
            // Where it's going back to: under a back gesture the map is still on top.
            val at = backStack.indexOf(route)
            val toHome = back && (if (at < 0) backStack.lastOrNull() else backStack.getOrNull(at - 1)) == Route.Home
            // Back, the map's last still frame, as it is now; on the way in, the card's.
            val frame = remember(back) { if (back) standIn.frame.value else openFrame }
            MapZoomLayer(
                link = link,
                origin = { origin },
                frame = frame,
                mode = { zoomMode(back, toHome, link, origin, screen, frame) },
                progress = progress,
                face = face,
                fade = fade,
            )
        }
    }
}

private enum class ZoomMode { ZOOM, PAPER, SHRINK, FADE }

private fun zoomMode(back: Boolean, toHome: Boolean, link: MapCardLink?, origin: Offset, screen: IntSize, frame: Bitmap?): ZoomMode {
    if (!back) {
        return when {
            frame != null && link?.thumb != null -> ZoomMode.ZOOM
            link?.card != null -> ZoomMode.PAPER
            else -> ZoomMode.FADE
        }
    }
    val thumb = link?.thumb ?: return ZoomMode.FADE
    val onScreen = isOnScreen(thumb.translate(-origin), screen)
    return if (toHome && frame != null && link.face != null && onScreen) ZoomMode.SHRINK else ZoomMode.FADE
}

/** The web's `isOnScreen`: a card cut off by the screen's edge is faded to instead. */
private fun isOnScreen(rect: Rect, screen: IntSize): Boolean =
    rect.width > 0 && rect.height > 0 &&
        rect.left >= -1 && rect.top >= -1 && rect.right <= screen.width + 1 && rect.bottom <= screen.height + 1

@Composable
private fun MapZoomLayer(
    link: MapCardLink?,
    origin: () -> Offset,
    frame: Bitmap?,
    mode: () -> ZoomMode,
    progress: State<Float>,
    face: State<Float>,
    fade: State<Float>,
) {
    val image = remember(frame) { frame?.asImageBitmap() }
    val cardFace = Paper
    val dark = LocalDarkTheme.current
    Canvas(Modifier.fillMaxSize()) {
        val p = progress.value
        val o = origin()
        val full = Rect(Offset.Zero, size)
        when (mode()) {
            ZoomMode.ZOOM, ZoomMode.SHRINK -> {
                val thumb = link?.thumb?.translate(-o) ?: return@Canvas
                val zoom = cardZoom(
                    CardRect(thumb.left.toDouble(), thumb.top.toDouble(), thumb.width.toDouble(), thumb.height.toDouble()),
                    size.width.toDouble(),
                    size.height.toDouble(),
                ) ?: return@Canvas
                val clip = lerp(thumb, full, p)
                val radius = lerp(link.thumbRadius, 0f, p)
                val scale = lerp(zoom.scale.toFloat(), 1f, p)
                val tx = lerp(zoom.tx.toFloat(), 0f, p)
                val ty = lerp(zoom.ty.toFloat(), 0f, p)
                clipPath(Path().apply { addRoundRect(RoundRect(clip, CornerRadius(radius))) }) {
                    drawRect(MapPaper)
                    if (image != null) {
                        withTransform({
                            translate(tx, ty)
                            scale(scale, scale, Offset.Zero)
                        }) {
                            drawImage(
                                image = image,
                                dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
                                filterQuality = FilterQuality.Low,
                                // The wash's muting, and the inversion under it on dark, go with the face.
                                colorFilter = cardWash(dark, face.value),
                            )
                        }
                    }
                }
            }

            ZoomMode.PAPER -> {
                val card = link?.card?.translate(-o) ?: return@Canvas
                drawPaper(card, full, link.cardRadius, p, face.value, cardFace)
            }

            ZoomMode.FADE -> {
                val alpha = fade.value
                drawRect(MapPaper, alpha = alpha)
                if (image != null) {
                    drawImage(
                        image = image,
                        dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
                        alpha = alpha,
                        filterQuality = FilterQuality.Low,
                    )
                }
            }
        }
    }
    val faceContent = link?.face
    val faceShown = mode().let { it == ZoomMode.ZOOM || it == ZoomMode.SHRINK }
    if (faceContent != null && faceShown) {
        Box(
            Modifier
                .fillMaxSize()
                .layout { measurable, constraints ->
                    val card = link.card ?: return@layout layout(constraints.maxWidth, constraints.maxHeight) {}
                    val placeable = measurable.measure(Constraints.fixed(card.width.roundToInt(), card.height.roundToInt()))
                    val at = card.topLeft - origin()
                    layout(constraints.maxWidth, constraints.maxHeight) {
                        placeable.place(IntOffset(at.x.roundToInt(), at.y.roundToInt()))
                    }
                }
                .graphicsLayer { alpha = face.value },
        ) {
            faceContent()
        }
    }
}

/**
 * The web's paper path: the overlay scaled down onto the card, non-uniformly, and released to
 * full screen. Its corner is set through that scale so it lands on the card's, which keeps it
 * elliptical on the way; the card's face ([cardFace]) holds over it a moment, then fades.
 */
private fun DrawScope.drawPaper(card: Rect, full: Rect, cardRadius: Float, p: Float, face: Float, cardFace: Color) {
    if (card.width <= 0f || card.height <= 0f) return
    val rect = lerp(card, full, p)
    val sx0 = card.width / full.width
    val sy0 = card.height / full.height
    val corner = CornerRadius(
        x = (1 - p) * (cardRadius / sx0) * lerp(sx0, 1f, p),
        y = (1 - p) * (cardRadius / sy0) * lerp(sy0, 1f, p),
    )
    val shape = Path().apply { addRoundRect(RoundRect(rect, corner)) }
    drawPath(shape, MapPaper)
    drawPath(shape, cardFace, alpha = face)
}
