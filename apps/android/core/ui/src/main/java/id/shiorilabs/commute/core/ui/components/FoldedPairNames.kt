package id.shiorilabs.commute.core.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold

/** `font-bold leading-snug` at the base size: 16/22. */
private val PairNameStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(
        fontSize = 16.sp,
        lineHeight = 22.sp,
        fontWeight = FontWeight.Bold,
        lineBreak = LineBreak.Paragraph,
    )

/**
 * A route's two ends as two lines: origin, then the destination behind an arrow in [accent]. Names
 * wrap, never truncate. The web's `FoldedPairNames` (fare-sheet/folded-pair-names.tsx), shared by
 * Temukan's history rows and its folded Dari/Ke card.
 */
@Composable
fun FoldedPairNames(from: String, to: String, accent: Color, modifier: Modifier = Modifier) {
    Column(modifier = modifier) {
        Text(text = from, style = PairNameStyle, color = MaterialTheme.colorScheme.onBackground)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            // `h-lh`: the arrow centred on the name's first line.
            Box(modifier = Modifier.height(22.dp.textScaled()), contentAlignment = Alignment.Center) {
                Icon(imageVector = CommuteIcons.ArrowCircleRight, contentDescription = null, modifier = Modifier.size(20.dp.textScaled()).arrowAura(), tint = accent.lineStroke())
            }
            Text(text = to, style = PairNameStyle, color = MaterialTheme.colorScheme.onBackground)
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun FoldedPairNamesPreview() {
    CommutePreviewScaffold {
        FoldedPairNames(from = "Bogor", to = "Dukuh Atas Bank Syariah Indonesia", accent = Color(0xFFEE3D43))
    }
}
