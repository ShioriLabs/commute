package id.shiorilabs.commute.feature.saved.presentation.components

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.ext.NAV_STAGGER_OFFSET_MILLIS
import id.shiorilabs.commute.core.ui.ext.NAV_STAGGER_STEP_MILLIS
import id.shiorilabs.commute.core.ui.ext.navEntrance
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.icons.KmtSun
import id.shiorilabs.commute.core.ui.morph.LocalMapCardLink
import id.shiorilabs.commute.core.ui.morph.LocalNavAnimatedVisibilityScope
import id.shiorilabs.commute.core.ui.morph.LocalSharedTransitionScope
import id.shiorilabs.commute.core.ui.morph.navCardMorphSource
import id.shiorilabs.commute.core.ui.motion.PageEasing
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.card.api.CardTap
import id.shiorilabs.commute.feature.map.presentation.MapCardThumbnail
import id.shiorilabs.commute.feature.saved.R

/** Where the rail's backdrop turns from transparent to the solid page background. */
private const val BACKDROP_SOLID_FROM = 0.5f

/**
 * The home screen's bottom rail of entry points, over a backdrop that fades the list out beneath
 * it. It scrolls horizontally so it keeps working once it holds more cards than fit a phone.
 *
 * The cards rise in one after another the first time the screen shows, as on the web. Only the
 * card a screen opened out of moves its face with that screen's morph: the rail remembers which
 * one it was, as the feed does for the station whose title flies, since by the time that screen
 * closes it is no longer on the back stack to ask. With
 * [slidesWithPage] they also drop off the bottom edge one after another as a page covers the home
 * screen, and come back the same way; meanwhile the rail draws above the shared elements in flight,
 * so a line card that was under it on the feed leaves from under it and lands back under it.
 *
 * @param bottomInset the system navigation bar's height, kept clear below the cards.
 */
@Composable
fun HomeNavRail(
    onSearchClick: () -> Unit,
    onSettingsClick: () -> Unit,
    modifier: Modifier = Modifier,
    /** Opens the integration map; its card sits after search, as on the web. None without it. */
    onMapClick: (() -> Unit)? = {},
    bottomInset: Dp = 0.dp,
    slidesWithPage: Boolean = true,
    /** Where the card button before settings comes from; none without it. */
    cardTap: CardTap? = null,
    /** The map in the map card, which the map zooms out of; a plain card without it. */
    mapThumbnail: MapCardThumbnail? = null,
) {

    val background = MaterialTheme.colorScheme.background
    val railDescription = stringResource(R.string.saved_nav_rail_description)
    var opened by rememberSaveable { mutableStateOf<RailCard?>(null) }

    Row(
        modifier = modifier
            .then(if (slidesWithPage) Modifier.aboveSharedElements() else Modifier)
            .fillMaxWidth()
            .background(
                Brush.verticalGradient(
                    0f to Color.Transparent,
                    BACKDROP_SOLID_FROM to background,
                    1f to background,
                ),
            )
            .semantics { contentDescription = railDescription }
            .horizontalScroll(rememberScrollState())
            .padding(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 16.dp + bottomInset),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Each card rides a wrapper rather than its own modifiers: the search card's chain starts
        // with its morph, which has to measure the card where it really stands.
        Box(Modifier.navEntrance(0).navRailCardTransition(0, enabled = slidesWithPage)) {
            NavRailCard(
                title = stringResource(R.string.saved_nav_search_title),
                subtitle = stringResource(R.string.saved_nav_search_subtitle),
                // No label of its own, as on the web: readers hear the card's face.
                description = spokenFace(R.string.saved_nav_search_title, R.string.saved_nav_search_subtitle),
                icon = CommuteIcons.Search,
                onClick = {
                    opened = RailCard.SEARCH
                    onSearchClick()
                },
                // First in the card's chain, so the bounds the morph starts from are the card's own.
                modifier = Modifier.navCardMorphSource(Route.Search),
                accent = true,
                animateFace = !slidesWithPage && opened == RailCard.SEARCH,
            )
        }
        if (onMapClick != null) Box(Modifier.navEntrance(1).navRailCardTransition(1, enabled = slidesWithPage)) {
            val mapTitle = stringResource(R.string.saved_nav_map_title)
            val mapSubtitle = stringResource(R.string.saved_nav_map_subtitle)
            // The map zooms out of this card and shrinks back into it, drawing the card's face over
            // itself as it goes: it needs to know where the card is, and how to draw the face.
            val link = LocalMapCardLink.current
            val density = LocalDensity.current
            val cardShape = MaterialTheme.shapes.medium
            val washed = mapThumbnail != null
            val face: @Composable () -> Unit = {
                NavRailCardFace(
                    title = mapTitle,
                    subtitle = mapSubtitle,
                    icon = CommuteIcons.Map,
                    modifier = Modifier.clip(cardShape),
                    washed = washed,
                )
            }
            if (link != null) {
                SideEffect {
                    link.face = face
                    link.cardRadius = with(density) { MapCardCorner.toPx() }
                    link.thumbRadius = with(density) { ThumbnailRadius.toPx() }
                }
            }
            NavRailCard(
                title = mapTitle,
                subtitle = mapSubtitle,
                // No label of its own, as on the web: readers hear the card's face.
                description = spokenFace(R.string.saved_nav_map_title, R.string.saved_nav_map_subtitle),
                icon = CommuteIcons.Map,
                onClick = {
                    opened = RailCard.MAP
                    link?.arm()
                    onMapClick()
                },
                modifier = if (link != null) Modifier.onGloballyPositioned { link.card = Rect(it.positionInRoot(), it.size.toSize()) } else Modifier,
                animateFace = false,
                thumbnail = mapThumbnail?.let { thumbnail -> { thumbnail.Content(Modifier.fillMaxSize()) } },
                thumbnailModifier = if (link != null) Modifier.onGloballyPositioned { link.thumb = Rect(it.positionInRoot(), it.size.toSize()) } else Modifier,
            )
        }
        cardTap?.Content { card ->
            Box(Modifier.navEntrance(2).navRailCardTransition(2, enabled = slidesWithPage)) {
                NavRailCard(
                    title = card.title,
                    subtitle = card.subtitle,
                    description = card.description,
                    icon = if (card.taiwan) CommuteIcons.KmtSun else CommuteIcons.Payment,
                    taiwan = card.taiwan,
                    onClick = {
                        opened = RailCard.CARD
                        card.onClick()
                    },
                    modifier = Modifier.navCardMorphSource(Route.Card),
                    animateFace = !slidesWithPage && opened == RailCard.CARD,
                )
            }
        }
        Box(Modifier.navEntrance(3).navRailCardTransition(3, enabled = slidesWithPage)) {
            NavRailCard(
                title = stringResource(R.string.saved_nav_settings_title),
                subtitle = stringResource(R.string.saved_nav_settings_subtitle),
                // No label of its own, as on the web: readers hear the card's face.
                description = spokenFace(R.string.saved_nav_settings_title, R.string.saved_nav_settings_subtitle),
                icon = CommuteIcons.Settings,
                onClick = {
                    opened = RailCard.SETTINGS
                    onSettingsClick()
                },
                modifier = Modifier.navCardMorphSource(Route.Settings),
                animateFace = !slidesWithPage && opened == RailCard.SETTINGS,
            )
        }
    }
}

/**
 * Draws the rail in the shared-transition overlay while a transition runs, above the elements in
 * flight, which draw there too and would otherwise cover it. Up there the home screen's own fade no
 * longer reaches it, so the rail fades itself, backdrop included: out as quickly as the home screen
 * does, so it doesn't hang over the card climbing out from under it as a ghost, and back in as the
 * home screen returns.
 *
 * Not for search's morph, whose card has to stay underneath the screen it opens into.
 */
@Composable
private fun Modifier.aboveSharedElements(): Modifier {
    val sharedScope = LocalSharedTransitionScope.current ?: return this
    val visibilityScope = LocalNavAnimatedVisibilityScope.current ?: return this
    return with(sharedScope) {
        with(visibilityScope) {
            this@aboveSharedElements
                .renderInSharedTransitionScopeOverlay(zIndexInOverlay = RAIL_OVERLAY_Z)
                .animateEnterExit(
                    enter = fadeIn(tween(CARD_SLIDE_MILLIS, easing = PageEasing)),
                    exit = fadeOut(tween(RAIL_FADE_OUT_MILLIS)),
                )
        }
    }
}

/** The home screen's own fade-out in a fade-through (PageTransition's FADE_OUT_MILLIS). */
private const val RAIL_FADE_OUT_MILLIS = 120

/** Above the shared elements, which sit at 0. */
private const val RAIL_OVERLAY_Z = 1f

/** How long a rail card takes to drop off the edge, or come back. */
private const val CARD_SLIDE_MILLIS = 300

/**
 * One rail card dropping off the bottom edge as a page covers the home screen and rising back as
 * it goes, [index] places after the first: the web's nav stagger, run both ways. Coming back it
 * waits the web's offset too, so the page has mostly cleared before the rail returns.
 */
@Composable
private fun Modifier.navRailCardTransition(index: Int, enabled: Boolean): Modifier {
    if (!enabled) {
        return this
    }
    val visibilityScope = LocalNavAnimatedVisibilityScope.current ?: return this
    // Clear of the backdrop's padding and the navigation bar, whatever the card's height.
    val offscreen = { height: Int -> height * 2 }
    val step = index.coerceAtMost(NAV_MAX_STAGGER) * NAV_STAGGER_STEP_MILLIS
    return with(visibilityScope) {
        this@navRailCardTransition.animateEnterExit(
            enter = slideInVertically(
                tween(CARD_SLIDE_MILLIS, delayMillis = NAV_STAGGER_OFFSET_MILLIS + step, easing = PageEasing),
                offscreen,
            ),
            exit = slideOutVertically(tween(CARD_SLIDE_MILLIS, delayMillis = step, easing = PageEasing), offscreen),
        )
    }
}

/** The map card's corner, the web's `rounded-xl`, which the zoom grows out of. */
private val MapCardCorner = 12.dp

/** The rail's cards that open a screen out of themselves. */
private enum class RailCard { SEARCH, MAP, CARD, SETTINGS }

/** Past this many cards they share a delay, as the web caps NAV_STAGGER. */
private const val NAV_MAX_STAGGER = 4

@Preview(showBackground = true)
@Composable
private fun HomeNavRailPreview() {
    CommutePreviewScaffold {
        HomeNavRail(
            onSearchClick = {},
            onSettingsClick = {},
        )
    }
}

/** A rail card's face read as one line: its title, then its subtitle with the break as a space. */
@Composable
private fun spokenFace(title: Int, subtitle: Int): String =
    stringResource(title) + " " + stringResource(subtitle).replace('\n', ' ')
