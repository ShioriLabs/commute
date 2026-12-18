package id.shiorilabs.commute.core.ui.layout

import kotlin.math.pow

/**
 * How far ahead of the rise the large title's slide and shrink run, so it arcs round the back
 * chevron rather than travelling in a straight line to it (One UI, measured; the web's TITLE_ARC).
 */
private const val TITLE_ARC = 2.5f

/** How far scrolling has carried a large title's collapse into its bar: 0 open, 1 collapsed. */
fun collapseProgress(scrolled: Float, distance: Float): Float =
    if (distance <= 0f) 0f else (scrolled / distance).coerceIn(0f, 1f)

/** The slide and shrink at [progress], eased ahead of the rise. */
fun titleLead(progress: Float): Float = 1f - (1f - progress.coerceIn(0f, 1f)).pow(TITLE_ARC)

/**
 * Where a collapse left part way settles once scrolling stops, as M3 and One UI do: the nearer end,
 * or open when the page can't scroll far enough to finish it ([maxScrolled] short of [distance]).
 * Null at either end already.
 */
fun collapseSnapTarget(scrolled: Int, distance: Int, maxScrolled: Int): Int? {
    if (distance <= 0 || scrolled <= 0 || scrolled >= distance) return null
    return if (scrolled * 2 < distance || maxScrolled < distance) 0 else distance
}

/**
 * Room added under a page that scrolls, but not far enough to collapse its title: the snap would
 * otherwise chase a position it can never reach. A page that doesn't scroll at all stays put.
 *
 * @param reach how far the page scrolls without the room.
 */
fun collapseRunway(distance: Int, reach: Int): Int = if (reach in 1 until distance) distance - reach else 0

/**
 * A page header's compact-bar progress (the web's `barProgress`), from where the large title's
 * bottom edge now sits below the page's top: the bar starts fading in once that edge comes within
 * [fadeStart], and is whole [fade] further on.
 */
fun barProgress(titleBottom: Float, fadeStart: Float, fade: Float): Float =
    ((fadeStart - titleBottom) / fade).coerceIn(0f, 1f)
