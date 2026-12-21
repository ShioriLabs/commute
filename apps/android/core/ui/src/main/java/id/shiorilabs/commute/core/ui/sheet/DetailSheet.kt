package id.shiorilabs.commute.core.ui.sheet

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isSpecified
import id.shiorilabs.commute.core.ui.components.PageHeaderState

/*
 * The map's detail sheet as the features that fill it see it: the web's `BottomSheet` with a
 * floating header (`components/bottom-sheet`). A station's, a hub's or a line's sheet hands the map
 * its parts through [DetailSheetHost]; the map lays them out, drives the sheet, and morphs the
 * parts into one another as it rises into the page.
 */

/** The map's side of a detail sheet: where a feature's sheet puts its parts. */
@Stable
interface DetailSheetHost {

    /**
     * A sheet tinted by [tints], the lines' colours: [header] floats over the map's top, given the
     * animated close; [dock] rides above the sheet, and [body] fills it. With [pageMode] the sheet
     * rises to the top of the screen as the page: [body] then starts with its [SheetPageTitle], on
     * whose [sheetMorph] pieces the header's land.
     */
    @Composable
    fun Sheet(
        tints: List<String>,
        pageMode: Boolean,
        header: @Composable (close: () -> Unit) -> Unit,
        dock: (@Composable () -> Unit)?,
        body: @Composable () -> Unit,
    )
}

/** Where a feature's sheet is shown on the map's phone layout; null anywhere else. */
val LocalDetailSheetHost = staticCompositionLocalOf<DetailSheetHost?> { null }

/** Which of the two ends of a morph a piece belongs to. */
enum class MorphSide { Header, Title }

/** The docked actions, by the page row button each lands on (the web's `data-dock-morph`). */
enum class DockPiece { Otw, Pin, Jadwal }

/** A swap between twins happens in one step here, never a crossfade: two half-faded copies blink. */
const val SHEET_SWAP_AT = 0.9995f

/** 1 once the sheet is past [SHEET_SWAP_AT], else 0: the web's `clamp(0, (p - 0.9995) * 1e9, 1)`. */
fun swapped(p: Float): Float = if (p > SHEET_SWAP_AT) 1f else 0f

/**
 * One open sheet's moving parts, for the pieces drawn in it: how far it has risen and where the
 * morphs' twins stand. [progress] is 0 at the peek (and below) and 1 at full, read in layout and
 * draw only.
 */
@Stable
class SheetChrome(
    val progress: () -> Float,
    val pageMode: Boolean,
) {
    private class Piece(val coordinates: LayoutCoordinates, val fontSizePx: Float, val owner: Any)

    private val header = HashMap<String, Piece>()
    private val title = HashMap<String, Piece>()

    /** The floating header's root: at the screen's top left. */
    var headerRoot: LayoutCoordinates? = null

    /** The page title's root: at the screen's top left once the sheet is at full. */
    internal var titleRoot: LayoutCoordinates? = null

    /** The page title's height: the body is shifted up by what of it the rise hasn't uncovered. */
    var pageTitleHeight by mutableIntStateOf(0)
        internal set

    /** The page title's large name, for the compact bar's progress. */
    val pageHeader = PageHeaderState()

    /** Whether the sheet has settled at full: only then does the page's row take taps. */
    var settledFull by mutableStateOf(false)

    /** The page row's buttons the dock lands on, by piece. */
    internal val dockTargets = mutableStateMapOf<DockPiece, DockTarget>()

    /** Whether OTW's choices are open in the dock, which then fades rather than morphing. */
    var otwOpen by mutableStateOf(false)

    /** Whether the dock has a row to land on: the web's `data-dock-morph-ready`. */
    val dockMorphReady: Boolean get() = DockPiece.Otw in dockTargets || DockPiece.Pin in dockTargets

    /** Whether the dock's pills morph this frame rather than fade. */
    val dockMorphing: Boolean get() = dockMorphReady && !otwOpen

    internal fun place(side: MorphSide, key: String, coordinates: LayoutCoordinates, fontSizePx: Float, owner: Any) {
        (if (side == MorphSide.Header) header else title)[key] = Piece(coordinates, fontSizePx, owner)
    }

    /**
     * Drops [owner]'s piece [key]. Only its own: a list row scrolled away and back is composed
     * afresh, and the old copy may let go after the new one has placed itself.
     */
    internal fun forget(side: MorphSide, key: String, owner: Any) {
        val pieces = if (side == MorphSide.Header) header else title
        if (pieces[key]?.owner === owner) pieces.remove(key)
    }

    /** How header piece [key] travels onto its twin at full, or null without one (it fades). */
    internal fun flip(key: String): Flip? {
        val from = header[key] ?: return null
        val to = title[key] ?: return null
        val fromRoot = headerRoot ?: return null
        val toRoot = titleRoot ?: return null
        if (!from.coordinates.isAttached || !to.coordinates.isAttached || !fromRoot.isAttached || !toRoot.isAttached) return null
        val a = fromRoot.localPositionOf(from.coordinates, Offset.Zero)
        val b = toRoot.localPositionOf(to.coordinates, Offset.Zero)
        // By font size for text, which may wrap differently; else by height.
        val scale = if (from.fontSizePx > 0f && to.fontSizePx > 0f) {
            to.fontSizePx / from.fontSizePx
        } else {
            val h = from.coordinates.size.height
            if (h > 0) to.coordinates.size.height.toFloat() / h else 1f
        }
        return Flip(b.x - a.x, b.y - a.y, scale)
    }

    /**
     * Where row button [piece] stands once the sheet is at full, from the page title's top left,
     * which is then the screen's: or null without that button.
     */
    internal fun dockLanding(piece: DockPiece): DockLanding? {
        val target = dockTargets[piece] ?: return null
        val root = titleRoot ?: return null
        if (!target.coordinates.isAttached || !root.isAttached) return null
        val at = root.localPositionOf(target.coordinates, Offset.Zero)
        val size = target.coordinates.size
        return DockLanding(at.y, size.width.toFloat(), size.height.toFloat(), target.startRadius, target.endRadius)
    }

    internal class Flip(val dx: Float, val dy: Float, val scale: Float)
}

/** A page row button a docked pill lands on: where, and its start and end corners. */
internal class DockTarget(val coordinates: LayoutCoordinates, val startRadius: Dp, val endRadius: Dp, val owner: Any)

/** A row button at full: its top, its size, and its corners. */
internal class DockLanding(val top: Float, val width: Float, val height: Float, val startRadius: Dp, val endRadius: Dp)

/** The open sheet's chrome, for the pieces inside it; null outside a detail sheet. */
val LocalSheetChrome = staticCompositionLocalOf<SheetChrome?> { null }

/** Which end of the morphs the content here is: the floating header or the page title. */
val LocalMorphSide = staticCompositionLocalOf<MorphSide?> { null }

/**
 * The page's large title at the top of a sheet's body (the web's `[data-sheet-page-title]`): the
 * root its [sheetMorph] pieces are measured from, and how far the rise shifts the body. Outside a
 * sheet, just [content].
 */
@Composable
fun SheetPageTitle(content: @Composable () -> Unit) {
    val chrome = LocalSheetChrome.current
    if (chrome == null || !chrome.pageMode) {
        content()
        return
    }
    Box(
        Modifier.onPlaced {
            chrome.titleRoot = it
            chrome.pageTitleHeight = it.size.height
        },
    ) {
        CompositionLocalProvider(LocalMorphSide provides MorphSide.Title) { content() }
    }
}

/**
 * A piece that travels between the floating header and the page title as the sheet rises (the
 * web's `data-morph`): in the header it slides and scales onto its twin [key] in the page title,
 * the twin standing in for it in one step at full; without a twin it fades over the first half.
 * Text gives its [fontSize], which sets the scale; anything else scales by height. Nothing outside
 * a sheet in page mode.
 */
fun Modifier.sheetMorph(key: String, fontSize: TextUnit = TextUnit.Unspecified): Modifier = composed {
    val chrome = LocalSheetChrome.current
    val side = LocalMorphSide.current
    if (chrome == null || side == null || !chrome.pageMode) return@composed this
    val fontSizePx = if (fontSize.isSpecified) with(LocalDensity.current) { fontSize.toPx() } else 0f
    val owner = remember { Any() }
    DisposableEffect(chrome, side, key) { onDispose { chrome.forget(side, key, owner) } }
    this
        .onPlaced { chrome.place(side, key, it, fontSizePx, owner) }
        .graphicsLayer {
            val p = chrome.progress()
            if (side == MorphSide.Title) {
                alpha = swapped(p)
                return@graphicsLayer
            }
            val flip = chrome.flip(key)
            if (flip == null) {
                alpha = (1f - 2f * p).coerceIn(0f, 1f)
                return@graphicsLayer
            }
            transformOrigin = TransformOrigin(0f, 0f)
            translationX = p * flip.dx
            translationY = p * flip.dy
            val scale = 1f + p * (flip.scale - 1f)
            scaleX = scale
            scaleY = scale
            alpha = 1f - swapped(p)
        }
}

/**
 * Header content that has no twin and fades over the first half of the rise (the web's
 * `.floating-header-fade`). Nothing outside a sheet in page mode.
 */
fun Modifier.sheetHeaderFade(): Modifier = composed {
    val chrome = LocalSheetChrome.current
    if (chrome == null || !chrome.pageMode) return@composed this
    graphicsLayer { alpha = (1f - 2f * chrome.progress()).coerceIn(0f, 1f) }
}

/** The page title's backdrop, which the floating header's stands in for until full. */
fun Modifier.sheetTitleBackdrop(): Modifier = composed {
    val chrome = LocalSheetChrome.current
    if (chrome == null || !chrome.pageMode || LocalMorphSide.current != MorphSide.Title) return@composed this
    graphicsLayer { alpha = swapped(chrome.progress()) }
}

/**
 * The header's close (the web's `.floating-header-close`): in page mode it slides 8 dp in as the
 * sheet rises, onto the page's X.
 */
fun Modifier.sheetHeaderClose(): Modifier = composed {
    val chrome = LocalSheetChrome.current
    if (chrome == null || !chrome.pageMode) return@composed this
    val step = with(LocalDensity.current) { 8.dp.toPx() }
    graphicsLayer { translationX = -chrome.progress() * step }
}

/**
 * The header's compact title (the web's `.floating-header-compact`): in over the page's scroll,
 * at the sheet's progress, up 6 dp into place.
 */
fun Modifier.sheetHeaderCompact(): Modifier = composed {
    val chrome = LocalSheetChrome.current ?: return@composed this
    val bar = LocalSheetBarProgress.current
    val rise = with(LocalDensity.current) { 6.dp.toPx() }
    graphicsLayer {
        val b = bar()
        alpha = b * chrome.progress()
        translationY = (1f - b) * rise
    }
}

/**
 * The top the page's compact bar counts the title's scroll from: the host's body, shifted with the
 * rise as the title is, so only the page's own scroll shows the bar.
 */
fun Modifier.sheetPageTop(chrome: SheetChrome): Modifier =
    onGloballyPositioned { chrome.pageHeader.pageTop = it.positionInRoot().y }

/** The page's compact bar showing, 0..1, from its scroll: the web's `--bar-p`. */
val LocalSheetBarProgress = staticCompositionLocalOf<() -> Float> { { 0f } }

/**
 * A page row button a docked pill lands on, with its corners at full (the web's `data-dock-morph`
 * in `data-docked-page-row`): hidden until the pill swaps for it at full, or faded in over the
 * second half while OTW's choices are open in the dock.
 */
fun Modifier.dockTarget(piece: DockPiece, startRadius: Dp, endRadius: Dp): Modifier = composed {
    val chrome = LocalSheetChrome.current ?: return@composed this
    // Only its own entry, as [SheetChrome.forget]: the page row scrolled away and back is a new copy.
    val owner = remember { Any() }
    DisposableEffect(chrome, piece) {
        onDispose { if (chrome.dockTargets[piece]?.owner === owner) chrome.dockTargets.remove(piece) }
    }
    this
        .onPlaced { coordinates ->
            val current = chrome.dockTargets[piece]
            if (current == null || current.owner !== owner || current.coordinates !== coordinates ||
                current.startRadius != startRadius || current.endRadius != endRadius
            ) {
                chrome.dockTargets[piece] = DockTarget(coordinates, startRadius, endRadius, owner)
            }
        }
        .graphicsLayer {
            val p = chrome.progress()
            alpha = if (chrome.dockMorphing) swapped(p) else (2f * p - 1f).coerceIn(0f, 1f)
        }
}

/**
 * A button of the page's docked row that no pill lands on (the web's `[data-docked-page-row]`
 * buttons without `data-dock-morph`): up from 24 dp lower, fading in over the second half.
 */
fun Modifier.dockedRowRest(): Modifier = composed {
    val chrome = LocalSheetChrome.current ?: return@composed this
    val lift = with(LocalDensity.current) { 24.dp.toPx() }
    graphicsLayer {
        val p = chrome.progress()
        translationY = (1f - p) * lift
        alpha = ((p - 0.5f) * 2f).coerceIn(0f, 1f)
    }
}
