package id.shiorilabs.commute.core.ui.components

import androidx.compose.ui.draw.drawWithContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.color.themedLineScrim
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.sheet.sheetTitleBackdrop
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.ui.color.lineInk
import id.shiorilabs.commute.core.ui.color.lineScrim
import id.shiorilabs.commute.core.ui.color.toColor
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.layout.barProgress
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate600

/*
 * The web's `components/page-header.tsx`: a tinted large title that scrolls away with the page, and
 * a compact bar that fades in over it. Keep the numbers in step.
 */

/** The web's PAGE_BAR_PX: the bar's height under the status bar. */
val PageBarHeight = 80.dp

// Past this, a 3xl name wraps to three lines on a phone (Dukuh Atas Bank Syariah Indonesia).
private const val LONG_TITLE_CHARS = 20

// The bar starts fading in once the title's bottom is this close to the top.
private val BarFadeStart = 40.dp
private val BarFade = 24.dp

// The bar's fill, and how far under its edge scrolled content fades out, as the settings pages' does.
private const val BAR_FILL = 0.9f
private val EdgeFade = 24.dp

/**
 * Where the large title's bottom edge sits, so the bar knows how far to fade in. A title scrolled
 * out of a lazy list reads as far above the top.
 */
@Stable
class PageHeaderState {
    internal var titleBottom by mutableFloatStateOf(Float.POSITIVE_INFINITY)
    internal var pageTop by mutableFloatStateOf(0f)

    /** The compact bar's progress, 0..1. Read it in layer and draw blocks only. */
    fun progress(fadeStart: Float, fade: Float): Float = barProgress(titleBottom - pageTop, fadeStart, fade)
}

@Composable
fun rememberPageHeaderState(): PageHeaderState = remember { PageHeaderState() }

/** What the loading title traces: eyebrow roundels, and the rows under the name. */
data class TitleSkeletonShape(val roundels: Int = 0, val lines: Int = 0)

/**
 * A standalone page with the web's `PageHeader`: [content] scrolls under a compact bar that holds
 * the name and a close button. [content] must place a [PageTitleBlock] given [state] first.
 *
 * @param topInset the status bar, which the bar sits under.
 * @param compactExtra after the name in the compact bar: usually SM roundels.
 */
@Composable
fun PageHeaderScaffold(
    state: PageHeaderState,
    tints: List<String>,
    title: String?,
    onClose: () -> Unit,
    closeLabel: String,
    modifier: Modifier = Modifier,
    topInset: Dp = 0.dp,
    compactExtra: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    Box(
        modifier.onGloballyPositioned { state.pageTop = it.boundsInRoot().top },
    ) {
        content()
        PageHeaderBar(state, tints, title, onClose, closeLabel, topInset, compactExtra)
    }
}

/**
 * On a page's scrolling list, which starts at the screen's top: fades it out under the compact bar's
 * edge as the bar comes in, where the web draws a hairline (the owner's call, as on the settings
 * pages). On the list rather than the bar, so a row pinned under the bar stays clear of it.
 *
 * @param risen how much of the bar is up beyond its own progress: a sheet's rise into the page.
 */
@Composable
fun Modifier.pageBarFade(state: PageHeaderState?, topInset: Dp, risen: () -> Float = { 1f }): Modifier {
    if (state == null) return this
    val ground = PageGround
    return drawWithContent {
        drawContent()
        val p = state.progress((topInset + BarFadeStart).toPx(), BarFade.toPx()) * risen()
        if (p <= 0f) return@drawWithContent
        val top = (topInset + PageBarHeight).toPx()
        val fade = EdgeFade.toPx()
        drawRect(
            brush = Brush.verticalGradient(
                colors = listOf(ground.copy(alpha = ground.alpha * BAR_FILL * p), ground.copy(alpha = 0f)),
                startY = top,
                endY = top + fade,
            ),
            topLeft = Offset(0f, top),
            size = Size(size.width, fade),
        )
    }
}

/** The sticky bar: white/90 fading in, no hairline (see [pageBarFade]), the name echoed, the X always there. */
@Composable
private fun PageHeaderBar(
    state: PageHeaderState,
    tints: List<String>,
    title: String?,
    onClose: () -> Unit,
    closeLabel: String,
    topInset: Dp,
    compactExtra: (@Composable RowScope.() -> Unit)?,
) {
    val density = LocalDensity.current
    val fadeStart = with(density) { (topInset + BarFadeStart).toPx() }
    val fade = with(density) { BarFade.toPx() }
    val rise = with(density) { 6.dp.toPx() }
    val ground = PageGround

    Box(
        Modifier
            .fillMaxWidth()
            .height(topInset + PageBarHeight),
    ) {
        // absolute inset-0 bg-white/90, at the bar's progress.
        Box(
            Modifier
                .matchParentSize()
                .drawBehind {
                    val p = state.progress(fadeStart, fade)
                    if (p <= 0f) return@drawBehind
                    drawRect(ground.copy(alpha = ground.alpha * BAR_FILL * p))
                },
        )
        // px-8 pt-8 pb-4 flex items-start gap-4
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 32.dp, end = 32.dp, top = topInset + 32.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.Top,
        ) {
            CompactTitle(
                tints = tints,
                title = title,
                extra = compactExtra,
                modifier = Modifier
                    .weight(1f)
                    .graphicsLayer {
                        val p = state.progress(fadeStart, fade)
                        alpha = p
                        translationY = (1f - p) * rise
                    },
            )
            CommuteIconButton(onClick = onClose, modifier = Modifier.size(32.dp)) {
                Icon(
                    imageVector = CommuteIcons.Close,
                    contentDescription = closeLabel,
                    modifier = Modifier.size(24.dp),
                    tint = MaterialTheme.colorScheme.onBackground,
                )
            }
        }
    }
}

/** The compact bar's name echo (the web's `CompactTitle`): readers get the large heading instead. */
@Composable
fun CompactTitle(
    tints: List<String>,
    title: String?,
    modifier: Modifier = Modifier,
    extra: (@Composable RowScope.() -> Unit)? = null,
) {
    // Same split as the large title: a short sponsor stays on the name line.
    val (name, sponsor) = splitSponsor(title.orEmpty())
    val ink = rememberLineInk(tints)
    // min-w-0 h-8 flex items-center gap-3
    Row(
        modifier = modifier
            .height(32.dp)
            .clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = name,
                style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.Bold,
                color = ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (sponsor != null) {
                Text(
                    text = sponsor,
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 12.sp),
                    fontWeight = FontWeight.SemiBold,
                    color = Slate600,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        extra?.invoke(this)
    }
}

/**
 * The tinted large title that scrolls away with the page (the web's `PageTitleBlock`): the lines'
 * scrim fading to the page's ground, then [eyebrow], the name (a naming-rights sponsor on its own
 * smaller line), and [children]. Loading, it traces [skeleton] instead.
 *
 * @param state the page's header, given only when a compact bar follows this title.
 * @param titleSlot replaces the heading when the title is richer than a name (hub tiles).
 * @param nameModifier on the name's text alone: a shared element flying in from the page's opener.
 * @param topPadding the web's `pt-8` by default; a page under the status bar adds its inset.
 */
@Composable
fun PageTitleBlock(
    tints: List<String>,
    isLoading: Boolean,
    title: String?,
    modifier: Modifier = Modifier,
    state: PageHeaderState? = null,
    skeleton: TitleSkeletonShape = TitleSkeletonShape(),
    topPadding: Dp = 32.dp,
    eyebrow: (@Composable () -> Unit)? = null,
    titleSlot: (@Composable () -> Unit)? = null,
    nameModifier: Modifier = Modifier,
    children: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val ground = PageGround
    val scrim = remember(tints) { lineScrim(tints) }
    val ink = rememberLineInk(tints)
    val (name, sponsor) = splitSponsor(title.orEmpty())

    if (state != null) {
        // Leaving the composition (scrolled out of a lazy list) means scrolled away above.
        DisposableEffect(state) { onDispose { state.titleBottom = Float.NEGATIVE_INFINITY } }
    }

    Box(modifier.fillMaxWidth()) {
        // The backdrop: linear-gradient(to bottom, white/0 55%, white) over the scrim. In a map
        // sheet rising into the page, the floating header's stands in for it until full.
        Box(
            Modifier
                .matchParentSize()
                .sheetTitleBackdrop()
                .drawBehind {
                    drawRect(ground)
                },
        ) {
            Box(
                Modifier
                    .matchParentSize()
                    .themedLineScrim(scrim),
            )
            Box(
                Modifier
                    .matchParentSize()
                    .drawBehind {
                        drawRect(
                            Brush.verticalGradient(
                                0.55f to ground.copy(alpha = 0f),
                                1f to ground,
                            ),
                        )
                    },
            )
        }
        // max-w-3xl mx-auto pl-8 pr-20 pb-6 flex flex-col gap-2
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .widthIn(max = 768.dp)
                .fillMaxWidth()
                .padding(start = 32.dp, end = 80.dp, top = topPadding, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (isLoading) {
                PageTitleSkeleton(skeleton)
            } else {
                eyebrow?.invoke()
                Box(
                    Modifier.onGloballyPositioned { coordinates ->
                        // Unclipped: in a map sheet the title is shifted above the body's clip mid-rise.
                        state?.titleBottom = coordinates.positionInRoot().y + coordinates.size.height
                    },
                ) {
                    if (titleSlot != null) {
                        // The whole slot is the "name" piece, scaled by height.
                        Box(Modifier.sheetMorph("name")) { titleSlot() }
                    } else {
                        val long = name.length > LONG_TITLE_CHARS
                        Column(Modifier.semantics(mergeDescendants = true) { heading() }) {
                            Text(
                                text = name,
                                modifier = nameModifier.sheetMorph("name", if (long) 24.sp else 30.sp),
                                style = MaterialTheme.typography.headlineMedium.copy(
                                    fontSize = if (long) 24.sp else 30.sp,
                                    lineHeight = if (long) 30.sp else 37.5.sp,
                                ),
                                fontWeight = FontWeight.Bold,
                                color = ink,
                            )
                            if (sponsor != null) {
                                // text-lg under the heading's leading-tight: 18 over 22.5.
                                Text(
                                    text = sponsor,
                                    modifier = Modifier.sheetMorph("sponsor", 18.sp),
                                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 22.5.sp),
                                    fontWeight = FontWeight.SemiBold,
                                    color = ink.copy(alpha = ink.alpha * 0.75f),
                                )
                            }
                        }
                    }
                }
                children?.invoke(this)
            }
        }
    }
}

/** The names' ink: the lines' deep tone, or plain text on the dark theme, which has no web design. */
@Composable
fun rememberLineInk(tints: List<String>): Color {
    val plain = MaterialTheme.colorScheme.onBackground
    if (LocalDarkTheme.current) return plain
    val ink = remember(tints) { lineInk(tints)?.toColor() }
    return ink ?: plain
}

@Preview(showBackground = true)
@Composable
private fun PageTitleBlockPreview() {
    CommutePreviewScaffold {
        PageTitleBlock(
            tints = listOf("#EE3D43", "#0084D8"),
            isLoading = false,
            title = "Manggarai",
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun PageTitleBlockSponsorPreview() {
    CommutePreviewScaffold {
        PageTitleBlock(
            tints = listOf("#1F9A47"),
            isLoading = false,
            title = "Dukuh Atas Bank Syariah Indonesia",
        )
    }
}
