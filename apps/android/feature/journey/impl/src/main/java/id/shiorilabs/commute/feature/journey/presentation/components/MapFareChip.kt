package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.color.lineScrim
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.FoldedPairNames
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatRupiah
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Duration
import java.time.Instant

/** The brand pink, the accent until a ride's line is known: `--color-brand`. */
private const val BRAND_HEX = "#F55875"

/** Under this many minutes away, the lead counts down rather than telling the clock. */
private const val LIVE_MINUTES = 60

/**
 * The drawn route while the OTW sheet is closed (the web's `MapFareChip` body): a strip in the
 * ridden lines' scrim, the folded pair and its X, the option-row summary of [journey] (when it
 * boards, its times, the lines and the fare), and "Lihat rute". The whole card opens the sheet
 * ([onOpen]); the X clears the route ([onClear]).
 */
@Composable
internal fun MapFareChipBody(
    fromName: String?,
    toName: String?,
    journey: Journey?,
    lines: Map<String, LineInfo>,
    isLoading: Boolean,
    hasError: Boolean,
    now: Instant,
    onOpen: () -> Unit,
    onClear: () -> Unit,
) {
    val rides = journey?.rides.orEmpty()
    val tints = remember(journey, lines) { rides.map { ride -> legLines(ride, lines).firstOrNull()?.color ?: LINE_COLOR_FALLBACK } }
    val accentHex = tints.firstOrNull() ?: BRAND_HEX
    val accent = parseHexColor(accentHex)
    val boardsAt = rides.firstNotNullOfOrNull { it.departureAt }
    val minutesAway = boardsAt?.let { Math.floorDiv(Duration.between(now, it).toMillis(), 60_000L) }
    val live = minutesAway != null && minutesAway < LIVE_MINUTES
    val lead = when {
        boardsAt == null -> stringResource(R.string.journey_option_untimed)
        minutesAway!! <= 0 -> stringResource(R.string.journey_option_now)
        live -> stringResource(R.string.journey_option_minutes_away, minutesAway.toInt())
        else -> formatClock(boardsAt)
    }
    val arrivalAt = journey?.arrivalAt
    val duration = journey?.let {
        if (boardsAt != null && arrivalAt != null) formatDuration(boardsAt, arrivalAt).ifEmpty { null } else estimatedDurationOf(it)
    }
    val unavailable = hasError || (!isLoading && journey?.totalFare == null)
    val scrim = remember(tints, accentHex) { lineScrim(tints.ifEmpty { listOf(accentHex) }) }
    val small = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontFeatureSettings = TABULAR)

    Column {
        // h-1.5 in the ridden lines' scrim
        Box(
            Modifier
                .fillMaxWidth()
                .height(6.dp)
                .lineScrim(scrim),
        )
        // px-4 pt-2 pb-3 flex flex-col gap-2
        Column(
            modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Box(
                    Modifier
                        .weight(1f)
                        .clickable(role = Role.Button, onClickLabel = stringResource(R.string.journey_map_chip_open), onClick = onOpen)
                        .padding(top = 4.dp),
                ) {
                    // Held at two lines while the names resolve, so nothing below jumps.
                    if (fromName != null && toName != null) {
                        FoldedPairNames(from = fromName, to = toName, accent = accent)
                    } else {
                        SkeletonBlock(Modifier.width(160.dp).height(48.dp), RoundedCornerShape(8.dp))
                    }
                }
                // w-9 h-9 text-slate-600, a w-4 X
                CommuteIconButton(onClick = onClear, modifier = Modifier.size(36.dp)) {
                    Icon(
                        imageVector = CommuteIcons.Close,
                        contentDescription = stringResource(R.string.journey_map_chip_clear),
                        modifier = Modifier.size(16.dp),
                        tint = Slate600,
                    )
                }
            }

            // flex items-end gap-3, a second way in that a screen reader skips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onOpen,
                    )
                    .clearAndSetSemantics {},
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                when {
                    isLoading -> SkeletonBlock(Modifier.fillMaxWidth().height(48.dp), RoundedCornerShape(8.dp))
                    unavailable -> Text(stringResource(R.string.journey_fare_unknown), style = small, color = Slate600)
                    else -> {
                        Column(Modifier.weight(1f)) {
                            // text-2xl font-bold tabular-nums leading-tight
                            Text(
                                text = lead,
                                style = MaterialTheme.typography.headlineSmall.copy(fontSize = 24.sp, lineHeight = 30.sp, fontFeatureSettings = TABULAR),
                                fontWeight = FontWeight.Bold,
                                color = if (live) Emerald700 else MaterialTheme.colorScheme.onBackground,
                            )
                            // text-sm font-semibold text-slate-600 tabular-nums truncate
                            if (boardsAt != null && arrivalAt != null) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(formatClock(boardsAt), style = small, fontWeight = FontWeight.SemiBold, color = Slate600, maxLines = 1)
                                    Icon(
                                        imageVector = CommuteIcons.ArrowRight,
                                        contentDescription = stringResource(R.string.journey_option_arrives_spoken),
                                        modifier = Modifier.padding(horizontal = 4.dp).size(14.dp),
                                        tint = Slate500,
                                    )
                                    Text(
                                        text = formatClock(arrivalAt) + (duration?.let { " · $it" } ?: ""),
                                        style = small,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Slate600,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            } else if (duration != null) {
                                Text(duration, style = small, fontWeight = FontWeight.SemiBold, color = Slate600, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (journey != null) {
                            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                RideChain(journey, lines)
                                Text(
                                    text = formatRupiah(journey.totalFare!!),
                                    style = small,
                                    fontWeight = FontWeight.Bold,
                                    color = Slate700,
                                )
                            }
                        }
                    }
                }
            }

            // mt-1 rounded-full bg-stone-100 py-2.5 gap-1.5 text-sm font-bold text-slate-700
            Row(
                modifier = Modifier
                    .padding(top = 4.dp)
                    .fillMaxWidth()
                    .clip(CircleShape)
                    .background(Stone100)
                    .clickable(role = Role.Button, onClick = onOpen)
                    .padding(vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(CommuteIcons.MoveUp, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate700)
                Text(
                    text = stringResource(R.string.journey_map_chip_see_route),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                    fontWeight = FontWeight.Bold,
                    color = Slate700,
                )
            }
        }
    }
}
