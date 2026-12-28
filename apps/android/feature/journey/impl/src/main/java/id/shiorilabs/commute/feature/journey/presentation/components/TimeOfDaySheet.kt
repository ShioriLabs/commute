package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.components.CommuteBottomSheet
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.ARRIVAL_SLOT_MINUTES
import id.shiorilabs.commute.feature.journey.domain.TimeMode
import id.shiorilabs.commute.feature.journey.domain.minutesFor

private const val DAY = 24 * 60
private const val STEP = ARRIVAL_SLOT_MINUTES

/** Pick a time that repeats every day, as a minute of the day. The web's `TimeOfDaySheet`. */
@Composable
internal fun TimeOfDaySheet(title: String, word: String, value: Int, onSelect: (Int) -> Unit, onDismiss: () -> Unit) {
    var draft by remember { mutableIntStateOf(value - value % STEP) }
    val haptics = LocalHapticFeedback.current
    val nudge = { minutes: Int ->
        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
        draft = Math.floorMod(draft + minutes, DAY)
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
            TimeWheels(
                hour = draft / 60,
                minute = draft % 60,
                minutes = remember { minutesFor(TimeMode.ARRIVE) },
                hourLabel = stringResource(R.string.journey_time_hour, word),
                minuteLabel = stringResource(R.string.journey_time_minute, word),
                onHour = { draft = it * 60 + draft % 60 },
                onMinute = { draft = draft - draft % 60 + it },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Pill(stringResource(R.string.journey_departure_earlier, STEP)) { nudge(-STEP) }
                Pill(stringResource(R.string.journey_departure_later, STEP)) { nudge(STEP) }
                Pill(stringResource(R.string.journey_departure_hour_later)) { nudge(60) }
            }
            SetButton {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onSelect(draft)
                hide()
            }
        }
    }
}
