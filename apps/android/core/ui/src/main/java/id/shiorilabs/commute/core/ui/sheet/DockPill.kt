package id.shiorilabs.commute.core.ui.sheet

import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import id.shiorilabs.commute.core.ui.ext.insetRingInk
import id.shiorilabs.commute.core.ui.ext.shadowLgToSm
import kotlin.math.roundToInt

/*
 * The docked actions' morph (the web's `[data-dock-*]` rules in app.css, measured by BottomSheet's
 * `measureDock`): as the sheet rises, each pill over the map grows into the page row's button it
 * pairs with, its corners, ring and shadow going over to the button's, and the two swap at full.
 * Without a row to land on, or with OTW's choices open, the dock fades as it rises instead.
 */

/** Where the dock's centre sits, down from the sheet's top: DOCK_CENTRE_PX. */
val DockCentre = 16.dp

/**
 * The dock's root (`[data-dock-root]`): rides down with the rise onto the page row, by how far the
 * first paired button's centre lies below the dock's at full.
 */
fun Modifier.dockRoot(): Modifier = composed {
    val chrome = LocalSheetChrome.current ?: return@composed this
    val centre = with(LocalDensity.current) { DockCentre.toPx() }
    graphicsLayer {
        // Progress first, always: read only past an early return, a frame without a landing would
        // leave this layer deaf to the sheet from then on.
        val p = chrome.progress()
        if (!chrome.dockMorphing) return@graphicsLayer
        val landing = DockPiece.entries.firstNotNullOfOrNull(chrome::dockLanding) ?: return@graphicsLayer
        translationY = p * (landing.top + landing.height / 2f - centre)
    }
}

/**
 * Everything in the dock (`[data-dock-fade]`): still while its pills morph, else fading over the
 * first half of the rise and up 8 dp.
 */
fun Modifier.dockFade(): Modifier = composed {
    val chrome = LocalSheetChrome.current ?: return@composed this
    val step = with(LocalDensity.current) { 8.dp.toPx() }
    graphicsLayer {
        if (chrome.dockMorphing) return@graphicsLayer
        val p = chrome.progress()
        alpha = (1f - 2f * p).coerceIn(0f, 1f)
        translationY = -p * step
    }
}

/**
 * One of the dock's pills, landing on the page row's [piece]: [container] behind [content],
 * [padding] round it. Its corners over the map are [fromStart] and [fromEnd], or half its height
 * where null (a pill); at full, [toStart] and [toEnd], or the row button's own where null. Raised
 * off the map with `inset-ring-black/5 shadow-lg`, going over to the row's `/10` and `shadow-sm`.
 */
@Composable
fun DockPill(
    piece: DockPiece,
    onClick: () -> Unit,
    container: Color,
    padding: PaddingValues,
    modifier: Modifier = Modifier,
    fromStart: Dp? = null,
    fromEnd: Dp? = null,
    toStart: Dp? = null,
    toEnd: Dp? = null,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    description: String? = null,
    minHeight: Dp = 0.dp,
    content: @Composable RowScope.() -> Unit,
) {
    val chrome = LocalSheetChrome.current
    val density = LocalDensity.current
    val ringInk = insetRingInk()
    val morph = remember(chrome, piece) { PillMorph(chrome, piece) }
    val shape = remember(morph, density, fromStart, fromEnd, toStart, toEnd) {
        MorphShape(morph, density, fromStart, fromEnd, toStart, toEnd)
    }
    Box(
        modifier
            .graphicsLayer { alpha = morph.alpha() }
            .shadowLgToSm({ size -> shape.frozen(size) }) { morph.t() }
            .graphicsLayer {
                this.shape = shape.frozen(size)
                clip = true
            }
            .drawBehind {
                val outline = shape.frozen(size).createOutline(size, layoutDirection, this)
                drawOutline(outline, container)
                // inset-ring-1: a hairline just inside the edge.
                val ring = 1.dp.toPx()
                drawOutline(outline, ringInk.copy(alpha = 0.05f + 0.05f * morph.t()), style = Stroke(ring * 2f))
            }
            .clickable(
                interactionSource = interactionSource,
                indication = LocalIndication.current,
                role = Role.Button,
                onClick = onClick,
            )
            .then(
                if (description != null) Modifier.semantics { contentDescription = description } else Modifier,
            )
            .layout { measurable, constraints ->
                // Its own size, until it has a button to grow into.
                val natural = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0))
                val from = morph.from(IntSize(natural.width, natural.height))
                val to = morph.landingSize()
                val t = morph.t()
                val w = if (to == null) natural.width else lerp(from.width.toFloat(), to.width, t).roundToInt()
                val h = if (to == null) natural.height else lerp(from.height.toFloat(), to.height, t).roundToInt()
                morph.size = IntSize(w, h)
                layout(w, h) {
                    natural.place((w - natural.width) / 2, (h - natural.height) / 2)
                }
            },
    ) {
        Row(
            modifier = Modifier
                .heightIn(min = minHeight)
                .padding(padding),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
            content = content,
        )
    }
}

/**
 * The docked Jadwal's label (`[data-dock-label]`): folded away over the map, unfolding into the
 * row's labelled button as the sheet rises: up to 4rem wide, 0.5rem in, in from 40%.
 */
fun Modifier.dockLabel(): Modifier = composed {
    val chrome = LocalSheetChrome.current
    val maxPx = with(LocalDensity.current) { 64.dp.roundToPx() }
    val gapPx = with(LocalDensity.current) { 8.dp.toPx() }
    this
        .graphicsLayer {
            val p = jadwalProgress(chrome)
            alpha = ((p - 0.4f) * 2f).coerceIn(0f, 1f)
        }
        .clipToBounds()
        .layout { measurable, constraints ->
            val p = jadwalProgress(chrome)
            val gap = (p * gapPx).roundToInt()
            val room = (p * maxPx).roundToInt()
            val placeable = measurable.measure(Constraints(maxHeight = constraints.maxHeight))
            val w = minOf(placeable.width, room)
            layout(gap + w, placeable.height) { placeable.place(gap, 0) }
        }
}

/** The docked Jadwal's icon (`svg`): 24 dp over the map, the row's 20 at full. */
fun Modifier.dockIconSize(): Modifier = composed {
    val chrome = LocalSheetChrome.current
    this.layout { measurable, _ ->
        val p = jadwalProgress(chrome)
        val side = (24.dp - 4.dp * p).roundToPx()
        val placeable = measurable.measure(Constraints.fixed(side, side))
        layout(side, side) { placeable.place(0, 0) }
    }
}

/**
 * The sheet's progress while Jadwal has its row button to grow into, else 0. The progress is read
 * either way, so the caller keeps following the sheet through a frame without a landing.
 */
private fun jadwalProgress(chrome: SheetChrome?): Float {
    val p = chrome?.progress() ?: return 0f
    return if (chrome.dockMorphing && chrome.dockLanding(DockPiece.Jadwal) != null) p else 0f
}

/** A pill's share of the morph, read per frame. */
private class PillMorph(private val chrome: SheetChrome?, private val piece: DockPiece) {

    /** Its size over the map: kept from before the rise, as the web's `--from-w` and `--from-h`. */
    private var rest: IntSize = IntSize.Zero

    /** Its size this frame. */
    var size: IntSize = IntSize.Zero

    fun from(natural: IntSize): IntSize {
        if (rest == IntSize.Zero || t() <= 0f) rest = natural
        return rest
    }

    fun landing(): DockLanding? = if (chrome?.dockMorphing == true) chrome.dockLanding(piece) else null

    fun landingSize(): Size? = landing()?.let { Size(it.width, it.height) }

    /** How far into the row button it is: the sheet's progress while it has one, else 0. */
    fun t(): Float {
        // Read first, always, as in [dockRoot].
        val p = chrome?.progress() ?: return 0f
        return if (landing() != null) p else 0f
    }

    /** Whole until the swap; without a button of its own while the rest morph, out over the first half. */
    fun alpha(): Float {
        chrome ?: return 1f
        if (!chrome.dockMorphing) return 1f
        val p = chrome.progress()
        return if (chrome.dockLanding(piece) != null) 1f - swapped(p) else (1f - 2f * p).coerceIn(0f, 1f)
    }
}

/** The pill's corners this frame: from its own over the map to the row button's. */
private class MorphShape(
    private val morph: PillMorph,
    private val density: Density,
    private val fromStart: Dp?,
    private val fromEnd: Dp?,
    private val toStart: Dp?,
    private val toEnd: Dp?,
) {
    fun frozen(size: Size): Shape = with(density) {
        val half = size.height / 2f
        val t = morph.t()
        val landing = morph.landing()
        val fs = fromStart?.toPx() ?: half
        val fe = fromEnd?.toPx() ?: half
        val ts = toStart?.toPx() ?: landing?.startRadius?.toPx() ?: fs
        val te = toEnd?.toPx() ?: landing?.endRadius?.toPx() ?: fe
        val start = lerp(fs, ts, t).coerceIn(0f, half)
        val end = lerp(fe, te, t).coerceIn(0f, half)
        RoundedCornerShape(topStart = start, topEnd = end, bottomEnd = end, bottomStart = start)
    }
}
