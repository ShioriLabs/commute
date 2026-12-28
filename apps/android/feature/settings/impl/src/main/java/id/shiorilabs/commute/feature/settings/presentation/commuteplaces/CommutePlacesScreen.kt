package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.ActivityCompat
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.PlaceLabel
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.notification.NotificationChannels
import id.shiorilabs.commute.core.notification.rememberNotificationPermissionRequest
import id.shiorilabs.commute.core.ui.components.Segmented
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Amber50
import id.shiorilabs.commute.core.ui.theme.Amber950
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Rose100
import id.shiorilabs.commute.core.ui.theme.Rose700
import id.shiorilabs.commute.core.ui.theme.Rose800
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.presentation.CommutePlaceSheets
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupGap
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupInset
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGutter
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowDetail
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowLabel
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowSide
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsSwitch
import java.time.DayOfWeek
import java.time.format.TextStyle
import java.util.Locale

/** What a sheet is open for. */
private enum class Editing { HOME_STATION, OTHER_STATION, STARTS, ENDS }

/** Where the rider lives and goes, for home's commute card: the web's `commute-places.tsx`. */
@Composable
fun CommutePlacesScreen(
    sheets: CommutePlaceSheets,
    innerPadding: PaddingValues,
    viewModel: CommutePlacesViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    var editing by rememberSaveable { mutableStateOf<Editing?>(null) }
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
        onEdit = { editing = it },
        onMinutes = viewModel::setMinutes,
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

    val places = state?.places ?: return
    val close = { editing = null }
    when (val open = editing) {
        null -> Unit

        Editing.HOME_STATION, Editing.OTHER_STATION -> {
            val end = if (open == Editing.HOME_STATION) PlaceEnd.HOME else PlaceEnd.OTHER
            val name = stringResource(if (end == PlaceEnd.HOME) R.string.settings_places_home else places.label.text())
            sheets.StationSheet(
                title = stringResource(R.string.settings_places_station, name.lowercase()),
                selectedId = (if (end == PlaceEnd.HOME) places.home else places.other)?.stationId,
                onPick = { stationId, station -> viewModel.setStation(end, stationId, station) },
                onDismiss = close,
            )
        }

        Editing.STARTS -> sheets.TimeSheet(
            title = stringResource(R.string.settings_places_starts),
            word = stringResource(R.string.settings_places_starts_word),
            value = places.startsAt,
            onSelect = { minute -> viewModel.update { it.copy(startsAt = minute) } },
            onDismiss = close,
        )

        Editing.ENDS -> sheets.TimeSheet(
            title = stringResource(R.string.settings_places_ends),
            word = stringResource(R.string.settings_places_ends_word),
            value = places.endsAt,
            onSelect = { minute -> viewModel.update { it.copy(endsAt = minute) } },
            onDismiss = close,
        )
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

@StringRes
private fun PlaceLabel.text(): Int = when (this) {
    PlaceLabel.KANTOR -> R.string.settings_places_kantor
    PlaceLabel.SEKOLAH -> R.string.settings_places_sekolah
    PlaceLabel.KAMPUS -> R.string.settings_places_kampus
}

@Composable
private fun CommutePlacesContent(
    state: CommutePlacesUiState?,
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onEdit: (Editing) -> Unit = {},
    onMinutes: (PlaceEnd, Int) -> Unit = { _, _ -> },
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
        val home = stringResource(R.string.settings_places_home)
        val other = stringResource(places.label.text())
        Column(verticalArrangement = Arrangement.spacedBy(SettingsGroupGap)) {
            SettingsGroup {
                row { StationItem(home, places.home, state.names) { onEdit(Editing.HOME_STATION) } }
                places.home?.let { place ->
                    row { MinutesItem(home, place, state.names) { onMinutes(PlaceEnd.HOME, it) } }
                }
            }
            Box(Modifier.padding(horizontal = SettingsGroupInset)) {
                Segmented(
                    options = PlaceLabel.entries.map { it to stringResource(it.text()) },
                    selected = places.label,
                    onSelect = { label -> onChange { it.copy(label = label) } },
                    label = stringResource(R.string.settings_places_destination),
                )
            }
            SettingsGroup {
                row { StationItem(other, places.other, state.names) { onEdit(Editing.OTHER_STATION) } }
                places.other?.let { place ->
                    row { MinutesItem(other, place, state.names) { onMinutes(PlaceEnd.OTHER, it) } }
                }
                row { TimeItem(stringResource(R.string.settings_places_starts), places.startsAt) { onEdit(Editing.STARTS) } }
                row { TimeItem(stringResource(R.string.settings_places_ends), places.endsAt) { onEdit(Editing.ENDS) } }
                row {
                    DaysItem(stringResource(R.string.settings_places_days, other), places.days) { day ->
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
            if (places.isSameStation) SameStation(other)
            if (places.home != null && places.other != null && !places.isSameStation) {
                SettingsGroup {
                    Reminder.entries.forEach { reminder ->
                        row {
                            val on = reminder.isOn(places)
                            SettingsSwitch(
                                title = when (reminder) {
                                    Reminder.OUT -> stringResource(R.string.settings_places_remind_out)
                                    Reminder.HOME -> stringResource(R.string.settings_places_remind_home, other.lowercase())
                                },
                                subtitle = stringResource(
                                    if (refused || (on && !mayNotify)) R.string.settings_places_remind_blocked else R.string.settings_places_remind_detail,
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

/** A row that opens a sheet: `px-4 py-3 min-h-14`, a chevron at its end. */
@Composable
private fun SheetItem(onClick: () -> Unit, content: @Composable RowScope.() -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = SettingsRowSide, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) { content() }
        Icon(imageVector = CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate500)
    }
}

@Composable
private fun StationItem(label: String, place: CommutePlace?, names: Map<String, String>, onClick: () -> Unit) = SheetItem(onClick) {
    Column {
        Text(stringResource(R.string.settings_places_station, label.lowercase()), style = SettingsRowDetail)
        Text(
            text = place?.let { names[it.stationId] ?: it.stationId } ?: stringResource(R.string.settings_places_pick),
            style = SettingsRowLabel,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun TimeItem(label: String, minuteOfDay: Int, onClick: () -> Unit) = SheetItem(onClick) {
    Text(label, modifier = Modifier.weight(1f), style = SettingsRowLabel)
    Text(
        text = "%02d.%02d".format(Locale.ROOT, minuteOfDay / 60, minuteOfDay % 60),
        style = SettingsRowLabel.copy(fontWeight = FontWeight.Bold, fontFeatureSettings = TABULAR),
    )
}

@Composable
private fun MinutesItem(label: String, place: CommutePlace, names: Map<String, String>, onMinutes: (Int) -> Unit) {
    val station = names[place.stationId]?.let { splitSponsor(it).first } ?: stringResource(R.string.settings_places_minutes_station)
    val title = stringResource(R.string.settings_places_minutes, label, station)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(horizontal = SettingsRowSide, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = SettingsRowLabel)
            Text(stringResource(R.string.settings_places_minutes_detail), style = SettingsRowDetail)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            MinutesField(place.minutes, title, onMinutes)
            Text(stringResource(R.string.settings_places_minutes_unit), style = SettingsRowLabel)
        }
    }
}

/** Two digits, saved as they are typed. Left empty, it goes back to what is stored. */
@Composable
private fun MinutesField(minutes: Int, description: String, onMinutes: (Int) -> Unit) {
    /** What is being typed, which may be empty. */
    var draft by remember { mutableStateOf<TextFieldValue?>(null) }
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val focus = LocalFocusManager.current
    val shape = RoundedCornerShape(8.dp)
    val brand = MaterialTheme.colorScheme.primary
    // The whole number is selected, so typing replaces it. From an effect, as the tap that focuses the
    // field puts the cursor down after it.
    LaunchedEffect(focused) {
        draft = if (focused) minutes.toString().let { TextFieldValue(it, TextRange(0, it.length)) } else null
    }
    BasicTextField(
        value = draft ?: TextFieldValue(minutes.toString()),
        onValueChange = { typed ->
            val digits = typed.text.filter(Char::isDigit).take(2)
            // Cut text keeps the cursor at its end rather than past it.
            val next = if (digits == typed.text) typed else TextFieldValue(digits, TextRange(digits.length))
            val changed = digits != (draft?.text ?: minutes.toString())
            draft = next
            if (changed) digits.toIntOrNull()?.let(onMinutes)
        },
        modifier = Modifier
            .width(64.dp)
            .height(40.dp)
            .clip(shape)
            .background(PageGround)
            .then(if (focused) Modifier.border(2.dp, brand.copy(alpha = 0.6f), shape) else Modifier)
            .semantics { contentDescription = description },
        textStyle = SettingsRowLabel.copy(fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, fontFeatureSettings = TABULAR),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
        singleLine = true,
        interactionSource = interaction,
        cursorBrush = SolidColor(brand),
        decorationBox = { inner -> Box(contentAlignment = Alignment.Center) { inner() } },
    )
}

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
private fun SameStation(other: String) {
    Text(
        text = stringResource(R.string.settings_places_same, other.lowercase()),
        modifier = Modifier
            .padding(horizontal = SettingsGroupInset)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Amber50)
            .padding(16.dp)
            .semantics { liveRegion = LiveRegionMode.Assertive },
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.SemiBold,
        color = Amber950,
    )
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
                names = mapOf("KCI-DP" to "Depok", "KCI-SUD" to "Sudirman"),
            ),
            innerPadding = PaddingValues(),
        )
    }
}
