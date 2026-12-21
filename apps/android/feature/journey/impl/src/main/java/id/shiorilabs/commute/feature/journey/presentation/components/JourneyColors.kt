package id.shiorilabs.commute.feature.journey.presentation.components

import id.shiorilabs.commute.core.ui.theme.themed
import id.shiorilabs.commute.core.ui.theme.StoneLineDark
import id.shiorilabs.commute.core.ui.theme.StoneFillDark
import androidx.compose.runtime.Composable
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.LocalTintedBoxes
import androidx.compose.ui.graphics.Color

/*
 * The fare sheet's see-through stone shades, named after the web's classes. Its opaque Tailwind shades
 * are core:ui's palette.
 */

/**
 * A shade, or in a tinted box (the map's OTW sheet, [LocalTintedBoxes]) black at [tinted]: the
 * web's `data-tinted-boxes` remaps stone-100 to black/7.5 and stone-200 to black/10, under the
 * class's own alpha.
 */
@Composable
private fun shade(light: Color, dark: Color, tinted: Float): Color =
    if (LocalTintedBoxes.current && !LocalDarkTheme.current) Color.Black.copy(alpha = tinted) else themed(light, dark)

/** `bg-stone-100/80`, the fields' and breakdown rows' ground. */
internal val Stone100: Color
    @Composable get() = shade(Color(0xCCF5F5F4), StoneFillDark, tinted = 0.075f * 0.8f)

/** `bg-stone-100/60`, a journey option's plate. */
internal val OptionPlate: Color
    @Composable get() = shade(Color(0x99F5F5F4), StoneFillDark, tinted = 0.075f * 0.6f)

/** `border-stone-200/70`, the chips' and fields' outline. */
internal val Stone200: Color
    @Composable get() = shade(Color(0xB3E7E5E4), StoneLineDark, tinted = 0.1f * 0.7f)

/** `border-stone-200/40`, the Dari/Ke card's and the step cards' frame. */
internal val CardOutline: Color
    @Composable get() = shade(Color(0x66E7E5E4), StoneLineDark, tinted = 0.1f * 0.4f)

/** `divide-stone-200/60`, between a card's rows, and the swap button's ring. */
internal val RowDivider: Color
    @Composable get() = shade(Color(0x99E7E5E4), StoneLineDark, tinted = 0.1f * 0.6f)
