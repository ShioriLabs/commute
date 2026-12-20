package id.shiorilabs.commute.feature.search.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.StoneFillDark
import id.shiorilabs.commute.core.ui.theme.StoneLineDark
import id.shiorilabs.commute.core.ui.theme.themed

/*
 * The stone box every Temukan list sits in, the web's SEARCH_BOX:
 * `rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y divide-stone-200/70`.
 */

/** `bg-stone-100/80`. */
internal val BoxFill: Color
    @Composable get() = themed(Color(0xCCF5F5F4), StoneFillDark)

/** `border-stone-200/40`. */
internal val BoxOutline: Color
    @Composable get() = themed(Color(0x66E7E5E4), StoneLineDark)

/** `divide-stone-200/70`. */
internal val BoxDivider: Color
    @Composable get() = themed(Color(0xB3E7E5E4), StoneLineDark)

private val BoxRadius = 12.dp
private val BoxBorder = 2.dp

/**
 * One row's share of a stone box laid out row by row in a lazy list: its stretch of fill and frame,
 * rounded at the [first] and [last] rows, and the hairline under every row but the last.
 */
@Composable
internal fun Modifier.searchBoxRow(first: Boolean, last: Boolean): Modifier {
    val fill = BoxFill
    val outline = BoxOutline
    val divider = BoxDivider
    val shape = RoundedCornerShape(
        topStart = if (first) BoxRadius else 0.dp,
        topEnd = if (first) BoxRadius else 0.dp,
        bottomStart = if (last) BoxRadius else 0.dp,
        bottomEnd = if (last) BoxRadius else 0.dp,
    )
    return this
        .drawBehind {
            val radius = BoxRadius.toPx()
            val stroke = BoxBorder.toPx()
            // The box's whole outline, run past the ends this row doesn't own, then cut to the row.
            val top = if (first) 0f else -radius - stroke
            val bottom = if (last) size.height else size.height + radius + stroke
            clipRect {
                val box = Path().apply { addRoundRect(RoundRect(0f, top, size.width, bottom, CornerRadius(radius))) }
                drawPath(box, fill)
                val frame = Path().apply {
                    addRoundRect(
                        RoundRect(stroke / 2, top + stroke / 2, size.width - stroke / 2, bottom - stroke / 2, CornerRadius(radius - stroke / 2)),
                    )
                }
                drawPath(frame, outline, style = Stroke(stroke))
                if (!last) {
                    val y = size.height - 0.5.dp.toPx()
                    drawLine(divider, Offset(stroke, y), Offset(size.width - stroke, y), 1.dp.toPx())
                }
            }
        }
        .clip(shape)
        .padding(
            start = BoxBorder,
            top = if (first) BoxBorder else 0.dp,
            end = BoxBorder,
            // The hairline under the row (divide-y) takes its own pixel, as on the web.
            bottom = if (last) BoxBorder else 1.dp,
        )
}

/** A section's small title, its text lined up with the text inside the boxes below (32dp). */
@Composable
internal fun SectionHeading(title: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 32.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            modifier = Modifier.semantics { heading() },
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = Slate600,
        )
        action?.invoke()
    }
}
