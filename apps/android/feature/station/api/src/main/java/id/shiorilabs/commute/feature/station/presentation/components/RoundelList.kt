package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.feature.station.domain.LineInfo

/*
 * A list of roundels, the web's `roundelList` and `StationRoundels` (station-roundels.tsx): a
 * wrapping row, or from ROUNDEL_DECK_FROM on (a TransJakarta halte carries eight or more) a deck,
 * each overlapping the one before it and ringed in the ground's colour. Keep them in step.
 */

/** From this many, a list overlaps into a deck instead of wrapping. */
const val ROUNDEL_DECK_FROM = 5

/**
 * [count] roundels drawn by [roundel] at [size]: a `flex-wrap gap-1` row, or a deck once there are
 * [ROUNDEL_DECK_FROM] and [deck] allows. [roundel] puts the modifier it's given on its roundel.
 */
@Composable
fun RoundelList(
    count: Int,
    size: RoundelSize,
    modifier: Modifier = Modifier,
    deck: Boolean = true,
    roundel: @Composable (index: Int, modifier: Modifier) -> Unit,
) {
    if (!deck || count < ROUNDEL_DECK_FROM) {
        FlowRow(
            modifier = modifier,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            repeat(count) { index -> roundel(index, Modifier) }
        }
        return
    }

    // -ml-2 (SM) or -ml-3 (MD) each, ring-2 in the ground's colour, the first on top.
    val overlap = if (size == RoundelSize.SM) 8.dp else 12.dp
    val ring = Paper
    // A negative margin, not an offset: the deck is as wide as it looks.
    Layout(
        modifier = modifier,
        content = {
            repeat(count) { index ->
                roundel(
                    index,
                    Modifier
                        .zIndex((count - index).toFloat())
                        .drawBehind { drawCircle(ring, radius = this.size.minDimension / 2 + 2.dp.toPx()) },
                )
            }
        },
    ) { measurables, constraints ->
        val step = overlap.roundToPx()
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = 0, minHeight = 0)) }
        val width = placeables.sumOf { it.width } - step * (placeables.size - 1)
        val height = placeables.maxOf { it.height }
        layout(width, height) {
            var x = 0
            placeables.forEachIndexed { index, placeable ->
                placeable.place(x, (height - placeable.height) / 2, zIndex = (count - index).toFloat())
                x += placeable.width - step
            }
        }
    }
}

/** [lines]' roundels at [size] as a [RoundelList], read out as [description] (their names). */
@Composable
fun StationRoundels(
    lines: List<LineInfo>,
    size: RoundelSize,
    description: String,
    modifier: Modifier = Modifier,
) {
    if (lines.isEmpty()) return
    RoundelList(
        count = lines.size,
        size = size,
        modifier = modifier.clearAndSetSemantics { contentDescription = description },
    ) { index, itemModifier ->
        val line = lines[index]
        LineRoundel(code = line.lineCode, color = line.colorCode, operator = line.operator, size = size, modifier = itemModifier)
    }
}
