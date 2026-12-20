package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.offset
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.constants.deprioritizeLines
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.morph.LocalNavAnimatedVisibilityScope
import id.shiorilabs.commute.core.ui.motion.PageEasing
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.sortLineKeysForDisplay
import id.shiorilabs.commute.feature.station.presentation.sharedLineRoundel

/*
 * A station's roundels, the web's `StationRoundels` (station-roundels.tsx): a wrapping row, or from
 * ROUNDEL_DECK_FROM on (a TransJakarta halte carries eight or more) a deck, each overlapping the one
 * before it and ringed in the ground's colour. Keep them in step.
 */

/** From this many, the row overlaps into a deck instead of wrapping. */
private const val ROUNDEL_DECK_FROM = 5

/**
 * The station's lines in display order (the web's `useStationLines`): sorted, thin service last.
 * Only the lines the dictionary has, until it loads.
 */
fun stationLines(stationId: String, lineKeys: List<String>, lines: Map<String, LineInfo>): List<Pair<String, LineInfo>> {
    val operator = stationId.substringBefore('-')
    val code = stationId.substringAfter('-', "")
    val sorted = sortLineKeysForDisplay(lineKeys, operator)
    return deprioritizeLines(sorted, { it }, operator, code).mapNotNull { key -> lines[key]?.let { key to it } }
}

/**
 * [resolved]'s roundels at [size], read out as one list of names. [shared] when a search row
 * opened the page, whose roundels fly in to these; [popIn] has them pop in one after another as the
 * page opens instead. Without [deck] the row always wraps, as the timetable page's plain list does.
 */
@Composable
fun StationRoundelRow(
    stationId: String,
    resolved: List<Pair<String, LineInfo>>,
    size: RoundelSize,
    modifier: Modifier = Modifier,
    shared: Boolean = false,
    popIn: Boolean = false,
    deck: Boolean = true,
) {
    if (resolved.isEmpty()) {
        return
    }
    val description = stringResource(R.string.station_lines_description, resolved.joinToString { it.second.name })
    val semantics = modifier.clearAndSetSemantics { contentDescription = description }

    @Composable
    fun Roundel(index: Int, key: String, line: LineInfo, extra: Modifier = Modifier) {
        LineRoundel(
            code = line.lineCode,
            color = line.colorCode,
            operator = line.operator,
            size = size,
            modifier = extra.then(
                when {
                    shared -> Modifier.sharedLineRoundel(stationId, key)
                    popIn -> Modifier.roundelPopIn(index)
                    else -> Modifier
                },
            ),
        )
    }

    if (!deck || resolved.size < ROUNDEL_DECK_FROM) {
        // flex-wrap gap-1
        FlowRow(
            modifier = semantics,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            resolved.forEachIndexed { index, (key, line) -> Roundel(index, key, line) }
        }
        return
    }

    // -ml-2 (SM) or -ml-3 (MD) each, ring-2 in the ground's colour, the first on top.
    val overlap = if (size == RoundelSize.SM) 8.dp else 12.dp
    val ring = Paper
    val count = resolved.size
    // A negative margin, not an offset: the deck is as wide as it looks.
    Layout(
        modifier = semantics,
        content = {
            resolved.forEachIndexed { index, (key, line) ->
                Roundel(
                    index = index,
                    key = key,
                    line = line,
                    extra = Modifier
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

/** The roundels start popping in as the name is landing, one after another. */
private const val ROUNDEL_DELAY_MILLIS = 150
private const val ROUNDEL_STEP_MILLIS = 40
private const val ROUNDEL_POP_MILLIS = 200

/** Index past which the roundels share a delay, so an interchange's tenth isn't left waiting. */
private const val ROUNDEL_MAX_STAGGER = 6

/**
 * Where the roundels have nothing to fly from, as from the home feed, they pop in on the page as it
 * opens, staggered, and fade with it on the way out.
 */
@Composable
private fun Modifier.roundelPopIn(index: Int): Modifier {
    val visibilityScope = LocalNavAnimatedVisibilityScope.current ?: return this
    val delay = ROUNDEL_DELAY_MILLIS + index.coerceAtMost(ROUNDEL_MAX_STAGGER) * ROUNDEL_STEP_MILLIS
    return with(visibilityScope) {
        this@roundelPopIn.animateEnterExit(
            enter = fadeIn(tween(ROUNDEL_POP_MILLIS, delayMillis = delay, easing = PageEasing)) +
                scaleIn(tween(ROUNDEL_POP_MILLIS, delayMillis = delay, easing = PageEasing), initialScale = 0.6f),
            exit = fadeOut(tween(ROUNDEL_POP_MILLIS / 2)),
        )
    }
}
