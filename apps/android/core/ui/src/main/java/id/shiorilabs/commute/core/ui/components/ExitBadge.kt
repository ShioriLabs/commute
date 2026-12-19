package id.shiorilabs.commute.core.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.font.RoundelFontFamily
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.ExitYellow
import id.shiorilabs.commute.core.ui.theme.SignageNavy

/**
 * A station exit as MRTJ and KAI sign it, in the Jak Lingko colour roles: the code in signage navy
 * on exit yellow, set in the roundel face. The web's `ExitBadge`.
 *
 * [code] is shown as stored, which is the signed text (`D`, `Utara`), so a long one stretches the
 * square into a pill rather than being cut down to one letter. A fixed badge, like a roundel: its
 * text is in dp so the system font scale doesn't grow it out of its box.
 */
@Composable
fun ExitBadge(
    code: String,
    modifier: Modifier = Modifier,
    /** For a badge on the yellow sign itself, where a yellow badge would vanish: printed the other way round. */
    inverse: Boolean = false,
) {
    val fontSize = with(LocalDensity.current) { 14.dp.toSp() }
    Box(
        modifier = modifier
            .defaultMinSize(minWidth = 22.dp, minHeight = 22.dp)
            .clip(RoundedCornerShape(6.dp))
            .background(if (inverse) SignageNavy else ExitYellow)
            .padding(horizontal = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = code,
            style = TextStyle(
                fontFamily = RoundelFontFamily,
                fontWeight = FontWeight.Bold,
                fontSize = fontSize,
                lineHeight = 1.em,
                color = if (inverse) ExitYellow else SignageNavy,
                platformStyle = PlatformTextStyle(includeFontPadding = false),
                lineHeightStyle = LineHeightStyle(
                    alignment = LineHeightStyle.Alignment.Center,
                    trim = LineHeightStyle.Trim.Both,
                ),
            ),
            maxLines = 1,
        )
    }
}

/**
 * [code]'s badge set in a run of text (the web's `align-middle`), sized as [ExitBadge] lays itself
 * out: the code in the roundel face at 14, 4 either side, at least 22 square.
 */
@Composable
fun exitBadgeInline(code: String, inverse: Boolean = false): InlineTextContent {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val (width, height) = remember(code, density) {
        with(density) {
            val text = measurer.measure(
                code,
                TextStyle(fontFamily = RoundelFontFamily, fontWeight = FontWeight.Bold, fontSize = 14.dp.toSp()),
                maxLines = 1,
            ).size.width
            maxOf(22.dp.toPx(), text + 8.dp.toPx()).toSp() to 22.dp.toSp()
        }
    }
    return InlineTextContent(Placeholder(width, height, PlaceholderVerticalAlign.Center)) {
        ExitBadge(code = code, inverse = inverse)
    }
}

/**
 * An exit's code huge, for a panel of exit yellow to sign it on: the [ExitBadge]'s face and ink at
 * the size of the station's own sign. A long code (`Utara`) shrinks to the room it's given.
 */
@Composable
fun ExitSignCode(code: String, modifier: Modifier = Modifier) {
    BasicText(
        text = code,
        modifier = modifier,
        style = TextStyle(fontFamily = RoundelFontFamily, fontWeight = FontWeight.Bold, color = SignageNavy),
        maxLines = 1,
        autoSize = TextAutoSize.StepBased(minFontSize = 32.sp, maxFontSize = 88.sp, stepSize = 2.sp),
    )
}

@Preview(showBackground = true)
@Composable
private fun ExitBadgePreview() {
    CommutePreviewScaffold {
        Row(modifier = Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ExitBadge(code = "B")
            ExitBadge(code = "D")
            ExitBadge(code = "Utara")
        }
    }
}
