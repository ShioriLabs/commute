package id.shiorilabs.commute.core.ui.components

import androidx.compose.animation.core.InfiniteRepeatableSpec
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate200

/** Placeholder blocks, the web's `bg-slate-200`. */
private val SkeletonColor: Color
    @Composable get() = Slate200

/** A placeholder block pulsing like the web's `animate-pulse`. [modifier] gives it its size. */
@Composable
fun SkeletonBlock(
    modifier: Modifier = Modifier,
    shape: Shape = MaterialTheme.shapes.medium,
    color: Color = SkeletonColor,
) {
    val transition = rememberInfiniteTransition(label = "skeletonPulse")
    val alpha by transition.animateFloat(
        initialValue = 1f,
        targetValue = 1f,
        animationSpec = PulseSpec,
        label = "skeletonPulseAlpha",
    )
    Box(
        modifier
            .graphicsLayer { this.alpha = alpha }
            .background(color, shape),
    )
}

/**
 * The web's `PageTitleSkeleton`: [PageTitleBlock]'s stack traced, roundels, a text-3xl name, then
 * its text-sm rows, on the block's gap-2, in `bg-slate-200/70`.
 */
@Composable
fun PageTitleSkeleton(shape: TitleSkeletonShape, modifier: Modifier = Modifier) {
    val color = SkeletonColor.copy(alpha = 0.7f)
    Column(
        modifier = modifier
            .sheetMorph("skeleton")
            .clearAndSetSemantics {},
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (shape.roundels > 0) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(shape.roundels) { SkeletonBlock(Modifier.size(36.dp), CircleShape, color) }
            }
        }
        SkeletonBlock(Modifier.width(224.dp).height(37.5.dp), RoundedCornerShape(8.dp), color)
        repeat(shape.lines) { i ->
            Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) {
                SkeletonBlock(Modifier.width(if (i == 0) 160.dp else 128.dp).height(14.dp), RoundedCornerShape(4.dp), color)
            }
        }
    }
}

/** Tailwind's `animate-pulse`: down to half opacity and back over two seconds. */
private val PulseSpec: InfiniteRepeatableSpec<Float> = infiniteRepeatable(
    animation = keyframes {
        durationMillis = 2000
        1f at 0 using LinearEasing
        0.5f at 1000 using LinearEasing
        1f at 2000
    },
    repeatMode = RepeatMode.Restart,
)

@Preview(showBackground = true)
@Composable
private fun SkeletonBlockPreview() {
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SkeletonBlock(Modifier.fillMaxWidth().height(24.dp))
            SkeletonBlock(Modifier.fillMaxWidth(0.6f).height(16.dp))
        }
    }
}
