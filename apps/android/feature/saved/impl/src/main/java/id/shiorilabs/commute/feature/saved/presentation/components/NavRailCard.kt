package id.shiorilabs.commute.feature.saved.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.ext.insetShadow
import id.shiorilabs.commute.core.ui.ext.shadow2xs
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.icons.KmtSun
import id.shiorilabs.commute.core.ui.morph.NavCardFacePart
import id.shiorilabs.commute.core.ui.morph.navCardFace
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.themed

private val CardWidth = 168.dp
private val CardHeight = 128.dp

/** The card's outline, which a thumbnail sits inside: the web's `border-2`. */
internal val CardBorder = 2.dp

/** The thumbnail's corner: the card's 12 dp less its border. */
internal val ThumbnailRadius = 10.dp

private val ThumbnailShape = RoundedCornerShape(ThumbnailRadius)

/** The map card's wash over its map: the web's `bg-white/85`. */
private const val WASH_ALPHA = 0.85f

/** How far the icon's circle hangs past the card's bottom-end corner before being clipped. */
private val IconOverhang = 20.dp

/** The ROC flag's blue: commonly cited, not checked against a spec. */
private val TaiwanBlue = Color(0xFF000095)

/** The white wash behind the icon on an accent card. */
private const val ACCENT_ICON_WASH_ALPHA = 0.2f

/**
 * One card of the home rail: a bold [title] over a [subtitle], with [icon] in a circle clipped by
 * the bottom-end corner.
 *
 * [accent] fills the face with the brand colour instead of white. The rail holds several cards, so
 * the one action most people came for has to be visibly the primary one.
 *
 * @param taiwan the KMT easter egg: the face goes flag blue, as an accent card's does.
 * @param description what the card does, read out in place of its visible text.
 * @param animateFace whether the face slides out and back as the card morphs: only while the card
 *   is what the screen opens out of, not while the rail just drops away under another page.
 */
@Composable
fun NavRailCard(
    title: String,
    subtitle: String,
    description: String,
    icon: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    animateFace: Boolean = true,
    taiwan: Boolean = false,
    /**
     * Drawn under the face inside the card's border, muted by a wash that is part of the face: the
     * map card's map. [thumbnailModifier] goes on its box.
     */
    thumbnail: (@Composable () -> Unit)? = null,
    thumbnailModifier: Modifier = Modifier,
) {
    val colors = railCardColors(accent, taiwan)
    Box(
        modifier = modifier
            .size(width = CardWidth, height = CardHeight)
            .shadow2xs(MaterialTheme.shapes.medium)
            .clip(MaterialTheme.shapes.medium)
            .background(colors.container)
            .border(CardBorder, colors.border, MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
            .clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                onClick {
                    onClick()
                    true
                }
            },
    ) {
        if (thumbnail != null) {
            Box(
                Modifier
                    .matchParentSize()
                    .padding(CardBorder)
                    .then(thumbnailModifier)
                    .clip(ThumbnailShape),
            ) {
                thumbnail()
            }
        }
        NavRailCardFace(
            title = title,
            subtitle = subtitle,
            icon = icon,
            accent = accent,
            taiwan = taiwan,
            animateFace = animateFace,
            washed = thumbnail != null,
        )
    }
}

/**
 * A rail card's face without its plate: the icon in its corner circle and the words, over the wash
 * that mutes a [washed] card's thumbnail. Fills the card's box. The map draws its card's face on its
 * own over the zoom out of it, as the web clones it.
 */
@Composable
fun NavRailCardFace(
    title: String,
    subtitle: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    taiwan: Boolean = false,
    animateFace: Boolean = false,
    washed: Boolean = false,
) {
    val colors = railCardColors(accent, taiwan)
    Box(modifier.size(width = CardWidth, height = CardHeight)) {
        if (washed) {
            // The web's `bg-white/85 shadow-[inset_0_0_10px_6px_white]`, inside the border;
            // the card's own face on the dark themes.
            Box(
                Modifier
                    .matchParentSize()
                    .padding(CardBorder)
                    .clip(ThumbnailShape)
                    .background(colors.container.copy(alpha = WASH_ALPHA))
                    .insetShadow(radius = ThumbnailRadius, blur = 10.dp, spread = 6.dp, color = colors.container),
            )
        }
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .then(if (animateFace) Modifier.navCardFace(NavCardFacePart.ICON) else Modifier)
                .offset(x = IconOverhang, y = IconOverhang)
                .background(colors.iconWash, CircleShape)
                .padding(16.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(48.dp),
                tint = colors.icon,
            )
        }
        // The card doesn't grow, so its words stop growing where three lines of them still fit:
        // past that a larger font would cut the last one off. A screen reader reads the description.
        val density = LocalDensity.current
        val capped = remember(density) { Density(density.density, density.fontScale.coerceAtMost(MAX_FONT_SCALE)) }
        CompositionLocalProvider(LocalDensity provides capped) {
            Column(
                modifier = Modifier
                    .then(if (animateFace) Modifier.navCardFace(NavCardFacePart.TEXT) else Modifier)
                    .padding(16.dp),
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Bold,
                    color = colors.content,
                )
                Text(
                    text = subtitle,
                    // Tighter than the body default so a two-line subtitle clears the icon, as on web.
                    style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 20.sp),
                    color = colors.content,
                )
            }
        }
    }
}

private class RailCardColors(val container: Color, val content: Color, val border: Color, val iconWash: Color, val icon: Color)

@Composable
private fun railCardColors(accent: Boolean, taiwan: Boolean): RailCardColors {
    val colorScheme = MaterialTheme.colorScheme
    // Dressed as an accent card, in the ROC flag's blue instead of the brand's.
    val filled = accent || taiwan
    return RailCardColors(
        container = when {
            taiwan -> TaiwanBlue
            accent -> colorScheme.primary
            else -> Paper
        },
        content = if (filled) Color.White else colorScheme.onSurface,
        border = when {
            taiwan -> TaiwanBlue
            accent -> colorScheme.primary
            else -> themed(colorScheme.outlineVariant, CardEdgeDark)
        },
        iconWash = if (filled) Color.White.copy(alpha = ACCENT_ICON_WASH_ALPHA) else colorScheme.secondaryContainer,
        icon = if (filled) Color.White else colorScheme.onSecondaryContainer,
    )
}

/** The card's rim on the dark themes: the web's `--color-card-edge`. */
private val CardEdgeDark = Color.White.copy(alpha = 0.08f)

/** The largest font scale at which "Mau ke mana?" keeps to one line of the card. */
private const val MAX_FONT_SCALE = 1.15f

@Preview
@Composable
private fun NavRailCardAccentPreview() {
    CommutePreviewScaffold {
        NavRailCard(
            title = "Mau ke mana?",
            subtitle = "Cari stasiun\n& rute",
            description = "Mau ke mana? Cari stasiun & rute",
            icon = CommuteIcons.Search,
            onClick = {},
            accent = true,
        )
    }
}

@Preview
@Composable
private fun NavRailCardTaiwanPreview() {
    CommutePreviewScaffold {
        NavRailCard(
            title = "KMT",
            subtitle = "Rp88.600",
            description = "Saldo KMT",
            icon = CommuteIcons.KmtSun,
            onClick = {},
            taiwan = true,
        )
    }
}

@Preview
@Composable
private fun NavRailCardPreview() {
    CommutePreviewScaffold {
        NavRailCard(
            title = "Pengaturan",
            subtitle = "Aplikasi",
            description = "Pengaturan Aplikasi",
            icon = CommuteIcons.Settings,
            onClick = {},
        )
    }
}
