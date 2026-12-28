package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.layout.layout
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Pink700
import id.shiorilabs.commute.core.ui.theme.Rose50
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.core.ui.theme.Stone100 as Stone100Solid
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.components.CommuteBottomSheet
import id.shiorilabs.commute.core.ui.components.Segmented
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.DEPARTURE_HOURS
import id.shiorilabs.commute.feature.journey.domain.TimeMode
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.feature.journey.domain.composeDeparture
import id.shiorilabs.commute.feature.journey.domain.departureDays
import id.shiorilabs.commute.feature.journey.domain.formatDepartureDay
import id.shiorilabs.commute.feature.journey.domain.minutesFor
import id.shiorilabs.commute.feature.journey.domain.mode
import id.shiorilabs.commute.feature.journey.domain.nextHalfHour
import id.shiorilabs.commute.feature.journey.domain.pickedAt
import id.shiorilabs.commute.feature.journey.domain.quantiseToSlot
import id.shiorilabs.commute.feature.journey.domain.shiftBySlot
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import java.time.Instant

private val RowHeight = 44.dp

/** Rows above and below the selection, so the first and last can reach the centre. */
private const val PADDING_ROWS = 2

/**
 * When the rider is leaving, or has to be there: a day from chips, then an hour and a minute on two wheels, the minutes
 * on the grid the API answers on (20 minutes to leave, 5 to arrive), so the wheel never shows a time it would floor. Nudges by
 * whole slots or an hour, goes back to now, or sets the picked time. The web's `DepartureSheet`.
 */
@Composable
internal fun DepartureSheet(departure: Departure, onSelect: (Departure) -> Unit, onDismiss: () -> Unit) {
    val now = remember { Instant.now() }
    val days = remember(now) { departureDays(now) }
    var mode by remember { mutableStateOf(departure.mode) }
    var draft by remember { mutableStateOf(quantiseToSlot(departure.pickedAt ?: now, departure.mode.stepMinutes)) }
    val arriving = mode == TimeMode.ARRIVE
    val step = mode.stepMinutes
    val minutes = remember(mode) { minutesFor(mode) }
    val local = draft.atZone(JAKARTA)
    val dayIndex = days.indexOf(local.toLocalDate()).coerceAtLeast(0)
    val title = stringResource(if (arriving) R.string.journey_arrival_title else R.string.journey_departure_title)
    val haptics = LocalHapticFeedback.current
    val nudge = { slots: Int ->
        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
        draft = shiftBySlot(mode.at(draft), slots, Instant.now())
    }

    CommuteBottomSheet(
        title = title,
        closeDescription = stringResource(R.string.journey_sheet_close, title.lowercase()),
        onDismiss = onDismiss,
    ) { hide ->
        Column(
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Segmented(
                options = listOf(
                    TimeMode.DEPART to stringResource(R.string.journey_time_mode_depart),
                    TimeMode.ARRIVE to stringResource(R.string.journey_time_mode_arrive),
                ),
                selected = mode,
                onSelect = { next ->
                    if (next != mode) {
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        mode = next
                        // Keeps a time the rider set. "Now" is no deadline, so that starts ahead of it.
                        val slotted = quantiseToSlot(draft, next.stepMinutes)
                        val current = Instant.now()
                        draft = if (next == TimeMode.ARRIVE && slotted <= current) nextHalfHour(current) else slotted
                    }
                },
                label = stringResource(R.string.journey_time_mode),
            )

            // The day is a tap, not a spin: a handful of days, all visible at once.
            val dayLabel = stringResource(if (arriving) R.string.journey_arrival_day else R.string.journey_departure_day)
            Row(
                modifier = Modifier
                    .layout { measurable, constraints ->
                        // -mx-4 px-4: the chips run out to the sheet's edges.
                        val bleed = 16.dp.roundToPx()
                        val width = constraints.maxWidth + bleed * 2
                        val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
                        layout(constraints.maxWidth, placeable.height) { placeable.place(-bleed, 0) }
                    }
                    .semantics { contentDescription = dayLabel }
                    .selectableGroup()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                days.forEachIndexed { index, day ->
                    val selected = index == dayIndex
                    Text(
                        text = formatDepartureDay(day, now),
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (selected) MaterialTheme.colorScheme.primary else Stone100Solid)
                            .selectable(selected = selected, role = Role.RadioButton) {
                                haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                draft = composeDeparture(days[index], local.hour, local.minute)
                            }
                            .padding(horizontal = 16.dp, vertical = 8.dp),
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (selected) Color.White else Slate600,
                        maxLines = 1,
                    )
                }
            }

            // A wheel of its own per grid: its rows are not the other's.
            key(mode) {
                TimeWheels(
                    hour = local.hour,
                    minute = local.minute,
                    minutes = minutes,
                    hourLabel = stringResource(if (arriving) R.string.journey_arrival_hour else R.string.journey_departure_hour),
                    minuteLabel = stringResource(if (arriving) R.string.journey_arrival_minute else R.string.journey_departure_minute),
                    onHour = { draft = composeDeparture(local.toLocalDate(), it, local.minute) },
                    onMinute = { draft = composeDeparture(local.toLocalDate(), local.hour, it) },
                )
            }

            // Nudges move by whole slots; a smaller step would move the label, not the answer.
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Pill(stringResource(R.string.journey_departure_earlier, step)) { nudge(-1) }
                if (!arriving) {
                    Pill(stringResource(R.string.journey_departure_now), fill = Rose50, ink = Pink700) {
                        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                        onSelect(Departure.Now)
                        hide()
                    }
                }
                Pill(stringResource(R.string.journey_departure_later, step)) { nudge(1) }
                Pill(stringResource(R.string.journey_departure_hour_later)) { nudge(60 / step) }
            }

            SetButton {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onSelect(mode.at(draft))
                hide()
            }
        }
    }
}

/** The hour and the minute, side by side. The web's `TimeWheels`. */
@Composable
internal fun TimeWheels(
    hour: Int,
    minute: Int,
    /** The minutes to offer. */
    minutes: List<Int>,
    hourLabel: String,
    minuteLabel: String,
    onHour: (Int) -> Unit,
    onMinute: (Int) -> Unit,
) {
    // One band behind both columns: they are one value, not two lists.
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Stone100Solid)
            .padding(vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .padding(horizontal = 12.dp)
                .fillMaxWidth()
                .height(RowHeight)
                .clip(RoundedCornerShape(8.dp))
                // White on stone; in dark Paper is the stone itself, so one step up.
                .background(if (LocalDarkTheme.current) MaterialTheme.colorScheme.surfaceContainerHighest else Paper),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(32.dp)) {
            WheelColumn(
                items = DEPARTURE_HOURS,
                selected = hour,
                onSettle = { onHour(DEPARTURE_HOURS[it]) },
                label = hourLabel,
                modifier = Modifier.width(64.dp),
            ) { it.toString().padStart(2, '0') }
            WheelColumn(
                items = minutes,
                selected = minutes.indexOf(minute).coerceAtLeast(0),
                onSettle = { onMinute(minutes[it]) },
                label = minuteLabel,
                modifier = Modifier.width(64.dp),
            ) { it.toString().padStart(2, '0') }
        }
    }
}

/** "Atur": sets what the sheet holds. */
@Composable
internal fun SetButton(onClick: () -> Unit) {
    Text(
        text = stringResource(R.string.journey_departure_set),
        modifier = Modifier
            .padding(top = 4.dp)
            .fillMaxWidth()
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primary)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 14.dp),
        fontSize = 16.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.Bold,
        color = Color.White,
        textAlign = TextAlign.Center,
    )
}

/** `flex-1 rounded-full bg-stone-100 py-2 text-sm font-semibold text-slate-600`. */
@Composable
internal fun RowScope.Pill(text: String, fill: Color = Stone100Solid, ink: Color = Slate600, onClick: () -> Unit) {
    Text(
        text = text,
        modifier = Modifier
            .weight(1f)
            .clip(CircleShape)
            .background(fill)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 8.dp),
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.SemiBold,
        color = ink,
        textAlign = TextAlign.Center,
        maxLines = 1,
        softWrap = false,
    )
}

/**
 * One wheel: a list that snaps a row into the band at its centre. Scrolling settles on a row;
 * tapping one picks it. [selected] drives it from outside, so a nudge turns the wheels too.
 */
@Composable
private fun <T> WheelColumn(
    items: List<T>,
    selected: Int,
    onSettle: (Int) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    render: (T) -> String,
) {
    val state = rememberLazyListState(initialFirstVisibleItemIndex = selected)
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    // Read where the wheel comes to rest, long after this composition: the selection by then is
    // whatever the last settle, a nudge or another wheel made it.
    val currentSelected by rememberUpdatedState(selected)
    val currentOnSettle by rememberUpdatedState(onSettle)

    // Follow the selection when it moves from outside the wheel: a nudge, or another wheel.
    LaunchedEffect(selected) {
        if (!state.isScrollInProgress && state.firstVisibleItemIndex != selected) {
            state.animateScrollToItem(selected)
        }
    }
    // Report where a fling or drag came to rest.
    LaunchedEffect(state) {
        snapshotFlow { state.isScrollInProgress }
            .distinctUntilChanged()
            .filter { scrolling -> !scrolling }
            .collect {
                val settled = state.firstVisibleItemIndex.coerceIn(0, items.lastIndex)
                if (settled != currentSelected) {
                    haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                    currentOnSettle(settled)
                }
            }
    }

    LazyColumn(
        state = state,
        modifier = modifier
            .height(RowHeight * (PADDING_ROWS * 2 + 1))
            .semantics { contentDescription = label },
        contentPadding = PaddingValues(vertical = RowHeight * PADDING_ROWS),
        flingBehavior = rememberSnapFlingBehavior(state),
    ) {
        itemsIndexed(items) { index, item ->
            val isSelected = index == selected
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(RowHeight)
                    .clickable(role = Role.Button) {
                        onSettle(index)
                        scope.launch { state.animateScrollToItem(index) }
                    },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = render(item),
                    modifier = Modifier.padding(horizontal = 8.dp),
                    fontSize = 18.sp,
                    lineHeight = 28.sp,
                    style = MaterialTheme.typography.titleMedium.merge(fontFeatureSettings = TABULAR),
                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                    color = if (isSelected) Slate900 else Slate500,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
