package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.ActivityCompat
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.commuteEndsOf
import id.shiorilabs.commute.core.datastore.commuteOf
import id.shiorilabs.commute.core.datastore.isCommuteSaved
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.notification.NotificationChannels
import id.shiorilabs.commute.core.notification.rememberNotificationPermissionRequest
import id.shiorilabs.commute.core.ui.components.label
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Amber800
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Rose100
import id.shiorilabs.commute.core.ui.theme.Rose700
import id.shiorilabs.commute.core.ui.theme.Rose800
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.presentation.CommutePlaceSheets
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupGap
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGutter
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowDetail
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowLabel
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowSide
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsSwitch
import java.time.DayOfWeek
import java.time.format.TextStyle
import java.util.Locale

/** Where the rider lives and goes, for home's commute card: the web's `commute-places.tsx`. */
@Composable
fun CommutePlacesScreen(
    sheets: CommutePlaceSheets,
    innerPadding: PaddingValues,
    viewModel: CommutePlacesViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    // Read again on coming back from the system's page, where the rider may have changed it.
    var mayNotify by remember { mutableStateOf(NotificationChannels.allowed(context)) }
    LifecycleResumeEffect(context) {
        mayNotify = NotificationChannels.allowed(context)
        onPauseOrDispose {}
    }
    /** Refused for good: Android doesn't ask again, so only its settings can turn notifications on. */
    var refused by rememberSaveable { mutableStateOf(false) }
    /** The switch waiting on the permission it asked for. */
    var asking by rememberSaveable { mutableStateOf<Reminder?>(null) }
    val askToNotify = rememberNotificationPermissionRequest { granted ->
        mayNotify = NotificationChannels.allowed(context)
        val reminder = asking
        asking = null
        refused = !granted && !canAskAgain(context)
        if (granted && mayNotify && reminder != null) viewModel.update { reminder.set(it, true) }
    }

    CommutePlacesContent(
        state = state,
        innerPadding = innerPadding,
        onBack = { navigator.pop() },
        onEdit = viewModel::onEdit,
        onChange = viewModel::update,
        mayNotify = mayNotify,
        refused = refused && !mayNotify,
        onRemind = { reminder, on ->
            when {
                !on || mayNotify -> viewModel.update { reminder.set(it, on) }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !refused -> {
                    asking = reminder
                    askToNotify()
                }
                else -> openNotificationSettings(context)
            }
        },
        onClear = viewModel::clear,
    )

    state?.let { page ->
        page.edit?.let { edit -> CommuteRouteSheet(edit, page, sheets, viewModel) }
    }
}

private fun canAskAgain(context: Context): Boolean =
    context is Activity && ActivityCompat.shouldShowRequestPermissionRationale(context, Manifest.permission.POST_NOTIFICATIONS)

private fun openNotificationSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}

/** A way to be reminded of, each its own switch. */
private enum class Reminder { OUT, HOME }

private fun Reminder.isOn(places: CommutePlaces): Boolean = if (this == Reminder.OUT) places.remindOut else places.remindHome

private fun Reminder.set(places: CommutePlaces, on: Boolean): CommutePlaces =
    if (this == Reminder.OUT) places.copy(remindOut = on) else places.copy(remindHome = on)

@Composable
private fun CommutePlacesContent(
    state: CommutePlacesUiState?,
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onEdit: (CommuteDirection) -> Unit = {},
    onChange: ((CommutePlaces) -> CommutePlaces) -> Unit = {},
    onClear: () -> Unit = {},
    mayNotify: Boolean = true,
    refused: Boolean = false,
    onRemind: (Reminder, Boolean) -> Unit = { _, _ -> },
) {
    SettingsPage(
        title = stringResource(R.string.settings_places_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        // Read off disk within a frame or two; nothing is drawn meanwhile, as on Lokasi.
        if (state == null) return@SettingsPage
        val places = state.places
        Column(verticalArrangement = Arrangement.spacedBy(SettingsGroupGap)) {
            SettingsGroup {
                CommuteDirection.entries.forEach { direction ->
                    row { RouteItem(direction, state) { onEdit(direction) } }
                }
            }
            SettingsGroup {
                row {
                    DaysItem(stringResource(R.string.settings_places_days), places.days) { day ->
                        onChange { it.copy(days = if (day in it.days) it.days - day else it.days + day) }
                    }
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_places_holidays),
                        subtitle = null,
                        checked = places.holidays,
                        onCheckedChange = { on -> onChange { it.copy(holidays = on) } },
                    )
                }
            }
            if (isCommuteSaved(places, state.saved.toList())) {
                SettingsGroup {
                    Reminder.entries.forEach { reminder ->
                        row {
                            val on = reminder.isOn(places)
                            SettingsSwitch(
                                title = stringResource(
                                    if (reminder == Reminder.OUT) R.string.settings_places_remind_out else R.string.settings_places_remind_home,
                                ),
                                subtitle = stringResource(
                                    when {
                                        refused || (on && !mayNotify) -> R.string.settings_places_remind_blocked
                                        reminder == Reminder.OUT -> R.string.settings_places_remind_out_detail
                                        else -> R.string.settings_places_remind_home_detail
                                    },
                                ),
                                // On in name only while notifications are off: a tap leads to turning them on.
                                checked = on && mayNotify,
                                onCheckedChange = { onRemind(reminder, it) },
                            )
                        }
                    }
                }
            }
            PrivateNote()
            if (places != CommutePlaces()) {
                SettingsGroup { row { ClearItem(onClear) } }
            }
        }
    }
}

/** One direction at a glance. A tap edits it. */
@Composable
private fun RouteItem(direction: CommuteDirection, state: CommutePlacesUiState, onEdit: () -> Unit) {
    val places = state.places
    val outward = direction == CommuteDirection.OUT
    val ends = commuteEndsOf(places, direction)
    val route = commuteOf(places, direction)?.route
    val detail = listOfNotNull(
        ends.fromId?.let {
            stringResource(if (outward) R.string.settings_places_from_home else R.string.settings_places_to_station, ends.minutes)
        },
        places.other?.takeIf { outward }?.let { stringResource(R.string.settings_places_to_other, it.minutes) },
    ).joinToString(", ")
    val name = SettingsRowLabel.copy(fontWeight = FontWeight.Bold)
    SheetItem(onEdit) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(direction.label), style = SettingsRowDetail)
            Text(stationName(ends.fromId, state.names), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (ends.fromId != null || ends.toId != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    ToArrow()
                    Text(stationName(ends.toId, state.names), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (detail.isNotEmpty()) Text(detail, modifier = Modifier.padding(top = 4.dp), style = SettingsRowDetail)
            if (ends.isSameStation) RouteWarning(stringResource(R.string.settings_places_same_short))
            if (route != null && route !in state.saved) RouteWarning(stringResource(R.string.settings_places_deleted))
        }
        val timeLabel = stringResource(if (outward) R.string.settings_places_starts else R.string.settings_places_ends)
        val time = formatMinuteOfDay(if (outward) places.startsAt else places.endsAt)
        Text(
            text = time,
            modifier = Modifier.semantics { contentDescription = "$timeLabel $time" },
            style = name.copy(fontFeatureSettings = TABULAR),
        )
    }
}

@Composable
private fun RouteWarning(text: String) = Text(
    text = text,
    modifier = Modifier.padding(top = 4.dp),
    style = SettingsRowDetail.copy(fontWeight = FontWeight.Bold),
    color = Amber800,
)

private val INDONESIAN = Locale.forLanguageTag("id-ID")

/** The week, Monday first, each day a toggle. */
@Composable
private fun DaysItem(label: String, days: Set<DayOfWeek>, onToggle: (DayOfWeek) -> Unit) {
    val haptics = LocalHapticFeedback.current
    Column(
        modifier = Modifier.padding(horizontal = SettingsRowSide, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(label, style = SettingsRowLabel)
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            DayOfWeek.entries.forEach { day ->
                val chosen = day in days
                val name = remember(day) { day.getDisplayName(TextStyle.FULL, INDONESIAN) }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (chosen) Rose100 else PageGround)
                        .toggleable(value = chosen, role = Role.Checkbox) {
                            haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                            onToggle(day)
                        }
                        .semantics { contentDescription = name },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = name.take(3),
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (chosen) Rose800 else Slate600,
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
        }
    }
}

@Composable
private fun PrivateNote() {
    Row(
        modifier = Modifier.padding(horizontal = SettingsGutter),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(imageVector = CommuteIcons.Private, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate600)
        Text(stringResource(R.string.settings_places_private), style = SettingsRowDetail)
    }
}

@Composable
private fun ClearItem(onClear: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    Text(
        text = stringResource(R.string.settings_places_clear),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button) {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClear()
            }
            .padding(horizontal = SettingsRowSide, vertical = 14.dp),
        style = SettingsRowLabel,
        color = Rose700,
    )
}

@Preview(showBackground = true, heightDp = 1000)
@Composable
private fun CommutePlacesContentPreview() {
    CommutePreviewScaffold {
        CommutePlacesContent(
            state = CommutePlacesUiState(
                places = CommutePlaces(home = CommutePlace("KCI-DP", 15), other = CommutePlace("KCI-SUD", 5)),
                saved = setOf(SavedEntry.Route("KCI-DP", "KCI-SUD")),
                names = mapOf("KCI-DP" to "Depok", "KCI-SUD" to "Sudirman"),
            ),
            innerPadding = PaddingValues(),
        )
    }
}
