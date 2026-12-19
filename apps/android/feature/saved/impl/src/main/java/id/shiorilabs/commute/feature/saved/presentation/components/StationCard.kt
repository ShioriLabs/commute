package id.shiorilabs.commute.feature.saved.presentation.components

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.deprioritizeLines
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import id.shiorilabs.commute.core.ui.components.ProblemPanel
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.saved.R
import id.shiorilabs.commute.feature.station.domain.Departure
import id.shiorilabs.commute.feature.station.domain.DestinationTimetable
import id.shiorilabs.commute.feature.station.domain.DirectionGroup
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.Station
import id.shiorilabs.commute.feature.station.domain.StationBoard
import id.shiorilabs.commute.feature.station.domain.isTransJakarta
import id.shiorilabs.commute.feature.station.presentation.StationTitleText
import id.shiorilabs.commute.feature.station.presentation.components.HalteFrequencies
import id.shiorilabs.commute.feature.station.presentation.components.LineCard
import id.shiorilabs.commute.feature.station.presentation.sharedLineCard
import java.time.LocalDateTime

/**
 * At most this many line placeholders while a board loads. An interchange like Manggarai serves
 * enough lines that one each would fill several screens, and a skeleton taller than what replaces it
 * shoves the page the other way when it resolves.
 */
private const val MAX_SKELETON_LINES = 3

/**
 * A saved station's name, the header over its line cards (the web's home `<h1>`): the name, a
 * naming-rights sponsor small and grey under it, and a caret at the far end. On the feed it is a
 * sticky header, so [modifier] carries the backdrop blur that lets the cards scrolling under it show
 * through. Readers hear "Stasiun"/"Halte" before the name, which the screen leaves out.
 *
 * [topInset] is the status bar's height, carried inside the header rather than above the list: a
 * stuck title then reaches up behind the clock with no change of size at the moment it sticks.
 *
 * [onClick] opens the station's page; the whole row is the target, not just the title's width. The
 * name flies into the page's header as a shared element, with [shareName] off for a copy hidden
 * behind the one doing it. [opened] is no longer used; kept so callers need not change.
 *
 * [note] sits muted before the caret: how far a nearby station is.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun StationTitle(
    stationId: String,
    name: String,
    modifier: Modifier = Modifier,
    topInset: Dp = 0.dp,
    shareName: Boolean = true,
    opened: Boolean = false,
    note: String? = null,
    onClick: (() -> Unit)? = null,
    onLongClick: (() -> Unit)? = null,
) {
    val haptics = LocalHapticFeedback.current
    val longClickLabel = stringResource(R.string.saved_title_edit_action)
    val (place, sponsor) = splitSponsor(name)
    val spoken = stringResource(
        if (isTransJakarta(stationId)) R.string.saved_title_halte else R.string.saved_title_station,
        name,
    )
    // h1 px-4 pt-5 pb-3, then the link's own px-4: the name sits 32 in, a step inside the cards.
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = topInset)
            // Under the inset, so a tap behind the clock doesn't open anything.
            .padding(horizontal = 16.dp)
            .then(
                if (onClick != null) {
                    Modifier.combinedClickable(
                        role = Role.Button,
                        onLongClickLabel = longClickLabel.takeIf { onLongClick != null },
                        onLongClick = onLongClick?.let { hold ->
                            {
                                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                hold()
                            }
                        },
                        onClick = onClick,
                    )
                } else {
                    Modifier
                },
            )
            .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 12.dp)
            .semantics(mergeDescendants = true) { heading() },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            StationTitleText(
                stationId = stationId,
                name = place,
                modifier = Modifier.semantics { contentDescription = spoken },
                style = MaterialTheme.typography.titleLarge.copy(
                    fontSize = 20.sp,
                    lineHeight = 24.sp,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground,
                ),
                shared = shareName,
                // The page's name is larger (30 over this 20), so it scales in flight.
                scaleWithFlight = true,
                maxLines = 1,
            )
            if (sponsor != null) {
                Text(
                    text = sponsor,
                    modifier = Modifier.clearAndSetSemantics {},
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                    fontWeight = FontWeight.SemiBold,
                    color = Slate600,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (note != null) {
            Text(
                text = note,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = Slate500,
                maxLines = 1,
            )
        }
        if (onClick != null) {
            Icon(
                imageVector = CommuteIcons.Chevron,
                contentDescription = null,
                modifier = Modifier.size(16.dp),
                tint = Slate500,
            )
        }
    }
}

/**
 * A saved station that hasn't loaded: its skeleton while it loads, or a compact retry card when it
 * failed. Not the feed's empty state, which is the wrong message here: this IS a saved station.
 */
@Composable
fun StationPlaceholder(
    station: UIState<*>,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (station is UIState.Error) {
        val offline = station.isOffline()
        ProblemPanel(
            message = stringResource(if (offline) R.string.saved_station_offline else R.string.saved_station_failed),
            retryLabel = stringResource(R.string.saved_retry),
            onRetry = onRetry,
            modifier = modifier.padding(horizontal = 16.dp).padding(top = 16.dp),
        )
    } else {
        StationSkeleton(modifier)
    }
}

/**
 * A loaded station's departures: a [LineCard] per line that still has departures. The board fails
 * on its own, saying so under the station's name, as does a board that comes back empty. A halte's
 * board is always empty, TransJakarta publishing no timetable, so it shows its frequencies instead.
 */
@Composable
fun StationTimetable(
    card: StationBoard,
    lineCount: Int,
    lines: Map<String, LineInfo>,
    now: LocalDateTime,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val inset = modifier.padding(horizontal = 16.dp)
    when (val timetable = card.timetable) {
        // One placeholder per line the station serves, so the skeleton is roughly the shape of what
        // replaces it. The station resolves first and carries its lines, which is what makes that
        // possible.
        is UIState.Idle, is UIState.Loading -> Column(
            modifier = inset,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // A headway row is one short line, not a departure card.
            val height = if (isTransJakarta(card.stationId)) 64.dp else 240.dp
            repeat(lineCount.coerceIn(1, MAX_SKELETON_LINES)) {
                SkeletonBlock(Modifier.fillMaxWidth().height(height))
            }
        }

        is UIState.Error -> ProblemPanel(
            message = stringResource(R.string.saved_timetable_failed),
            retryLabel = stringResource(R.string.saved_retry),
            onRetry = onRetry,
            modifier = inset,
        )

        is UIState.Success -> if (timetable.data.isEmpty() && isTransJakarta(card.stationId)) {
            when (val frequencies = card.frequencies) {
                is UIState.Idle, is UIState.Loading -> SkeletonBlock(inset.fillMaxWidth().height(64.dp))
                is UIState.Success, is UIState.Error -> HalteFrequencies(
                    frequencies = (frequencies as? UIState.Success)?.data,
                    lines = lines,
                    modifier = inset,
                )
            }
        } else if (timetable.data.isEmpty()) {
            ProblemPanel(
                message = stringResource(R.string.saved_timetable_empty),
                retryLabel = stringResource(R.string.saved_retry),
                onRetry = onRetry,
                modifier = inset,
            )
        } else {
            Column(
                modifier = inset,
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val (operator, code) = card.stationId.split('-', limit = 2).let { it[0] to it.getOrNull(1) }
                deprioritizeLines(timetable.data, { it.lineKey }, operator, code).forEach { line: LineTimetable ->
                    LineCard(
                        line = line,
                        lineInfo = lines[line.lineKey],
                        now = now,
                        nextDayLine = card.nextDayLine(line),
                        compact = true,
                        stationCode = code,
                        modifier = Modifier.sharedLineCard(card.stationId, line.lineKey),
                    )
                }
            }
        }
    }
}

@Composable
private fun StationSkeleton(modifier: Modifier = Modifier) {
    Column(modifier = modifier.padding(horizontal = 16.dp)) {
        SkeletonBlock(
            Modifier
                .padding(start = 16.dp, top = 16.dp)
                .width(256.dp)
                .height(24.dp),
        )
        SkeletonBlock(
            Modifier
                .padding(top = 16.dp)
                .fillMaxWidth()
                .height(320.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun StationTitlePreview() {
    CommutePreviewScaffold {
        Column {
            StationTitle(stationId = "KCI-MRI", name = "Manggarai", onClick = {})
            StationTitle(stationId = "KCI-SUD", name = "Sudirman", note = "350 m", onClick = {})
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun StationPlaceholderPreview() {
    CommutePreviewScaffold {
        Column {
            StationPlaceholder(station = UIState.Loading, onRetry = {})
            StationPlaceholder(station = UIState.Error("gagal"), onRetry = {})
        }
    }
}

@Preview(showBackground = true, heightDp = 600)
@Composable
private fun StationTimetablePreview() {
    val lineKey = "KCI:B"
    val board = StationBoard(
        stationId = "KCI-MRI",
        station = UIState.Success(Station("KCI-MRI", "Manggarai", "KCI", "MRI", listOf(lineKey))),
        timetable = UIState.Success(
            listOf(
                LineTimetable(
                    lineKey = lineKey,
                    groups = listOf(
                        DirectionGroup(
                            key = "south",
                            label = listOf("Bogor"),
                            platformCode = "3/4",
                            destinations = listOf(
                                DestinationTimetable("Bogor", null, List(10) { Departure(null, 8 * 60 + 2 + it * 12) }),
                            ),
                        ),
                    ),
                ),
            ),
        ),
        nextDayBoard = null,
        nextDayDiffers = false,
    )
    CommutePreviewScaffold {
        StationTimetable(
            card = board,
            lineCount = 1,
            lines = mapOf(lineKey to LineInfo("Lin Bogor", "B", "#EE3D43", "KCI")),
            now = LocalDateTime.of(2026, 10, 1, 8, 0),
            onRetry = {},
        )
    }
}
