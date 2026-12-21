package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import id.shiorilabs.commute.core.constants.deprioritizeLines
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.morph.LocalNavAnimatedVisibilityScope
import id.shiorilabs.commute.core.ui.motion.PageEasing
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.sortLineKeysForDisplay
import id.shiorilabs.commute.feature.station.presentation.sharedLineRoundel

/*
 * A station's roundels, the web's `StationRoundels` (station-roundels.tsx), laid out by
 * [RoundelList], with the station page's own entrances.
 */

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
    /** In a map sheet rising into the page: each roundel travels as `morph-CODE` (the web's `morph`). */
    morph: String? = null,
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
            // The morph first, so a deck's ring travels and fades inside the roundel's layer.
            modifier = (if (morph != null) Modifier.sheetMorph("$morph-${line.lineCode}") else Modifier)
                .then(extra)
                .then(
                    when {
                        shared -> Modifier.sharedLineRoundel(stationId, key)
                        popIn -> Modifier.roundelPopIn(index)
                        else -> Modifier
                    },
                ),
        )
    }

    RoundelList(count = resolved.size, size = size, modifier = semantics, deck = deck) { index, itemModifier ->
        val (key, line) = resolved[index]
        Roundel(index, key, line, itemModifier)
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
