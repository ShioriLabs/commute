package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.commuteEndsOf
import id.shiorilabs.commute.core.ui.components.CommuteBottomSheet
import id.shiorilabs.commute.core.ui.components.label
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Amber50
import id.shiorilabs.commute.core.ui.theme.Amber950
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Rose800
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.presentation.CommutePlaceSheets
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupInset
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowDetail
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowLabel
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowSide
import java.util.Locale

/** What is open over the sheet. */
private enum class Nested { FROM, TO, SAVED, TIME }

/** Edits one direction, the web's `CommuteRouteSheet`. Nothing is stored until Atur. */
@Composable
internal fun CommuteRouteSheet(
    edit: RouteEdit,
    page: CommutePlacesUiState,
    sheets: CommutePlaceSheets,
    viewModel: CommutePlacesViewModel,
) {
    var nested by rememberSaveable { mutableStateOf<Nested?>(null) }
    val haptics = LocalHapticFeedback.current
    val draft = edit.draft
    val outward = edit.direction == CommuteDirection.OUT
    val title = stringResource(edit.direction.label)
    val ends = commuteEndsOf(draft, edit.direction)
    val timeLabel = stringResource(if (outward) R.string.settings_places_starts else R.string.settings_places_ends)
    val time = if (outward) draft.startsAt else draft.endsAt
    // One whose stations aren't known by name can't be told apart.
    val routes = page.saved.filter { it.fromId in page.names && it.toId in page.names }

    CommuteBottomSheet(
        title = title,
        closeDescription = stringResource(R.string.settings_places_close, title.lowercase()),
        onDismiss = viewModel::onCloseEdit,
    ) { hide ->
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingsGroup {
                row {
                    Column(Modifier.padding(vertical = 6.dp)) {
                        StationItem(stationName(ends.fromId, page.names), RouteEnd.FROM) { nested = Nested.FROM }
                        StationItem(stationName(ends.toId, page.names), RouteEnd.TO) { nested = Nested.TO }
                    }
                }
                ends.fromId?.let { fromId ->
                    row(key = "minutes") {
                        MinutesItem(
                            label = stringResource(
                                if (outward) R.string.settings_places_minutes_home else R.string.settings_places_minutes_other,
                                stationName(fromId, page.names),
                            ),
                            hint = stringResource(R.string.settings_places_minutes_detail),
                            minutes = ends.minutes,
                            onMinutes = viewModel::setMinutes,
                        )
                    }
                }
                draft.other?.takeIf { outward }?.let { other ->
                    row(key = "minutes-after") {
                        MinutesItem(
                            label = stringResource(R.string.settings_places_minutes_after, stationName(other.stationId, page.names)),
                            hint = null,
                            minutes = other.minutes,
                            onMinutes = viewModel::setMinutesAfter,
                        )
                    }
                }
                row(key = "time") {
                    SheetItem(onClick = { nested = Nested.TIME }) {
                        Text(timeLabel, modifier = Modifier.weight(1f), style = SettingsRowLabel)
                        Text(
                            text = formatMinuteOfDay(time),
                            style = SettingsRowLabel.copy(fontWeight = FontWeight.Bold, fontFeatureSettings = TABULAR),
                        )
                    }
                }
            }
            if (ends.isSameStation) SameStation()
            if (routes.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.settings_places_fill),
                    modifier = Modifier
                        .align(Alignment.CenterHorizontally)
                        .clip(CircleShape)
                        .clickable(role = Role.Button) { nested = Nested.SAVED }
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = Rose800,
                )
            }
            SetButton(enabled = !ends.isSameStation) {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                viewModel.saveEdit()
                hide()
            }
        }
    }

    val close = { nested = null }
    when (nested) {
        null -> Unit

        Nested.FROM -> sheets.StationSheet(
            title = stringResource(R.string.settings_places_pick_from, title),
            selectedId = ends.fromId,
            onPick = { stationId, name -> viewModel.setStation(RouteEnd.FROM, stationId, name) },
            onDismiss = close,
        )

        Nested.TO -> sheets.StationSheet(
            title = stringResource(R.string.settings_places_pick_to, title),
            selectedId = ends.toId,
            onPick = { stationId, name -> viewModel.setStation(RouteEnd.TO, stationId, name) },
            onDismiss = close,
        )

        Nested.SAVED -> SavedRouteSheet(routes, page.names, onSelect = viewModel::fillFrom, onDismiss = close)

        Nested.TIME -> sheets.TimeSheet(
            title = timeLabel,
            word = stringResource(if (outward) R.string.settings_places_starts_word else R.string.settings_places_ends_word),
            value = time,
            onSelect = viewModel::setTime,
            onDismiss = close,
        )
    }
}

/** Picks one of the saved routes. */
@Composable
private fun SavedRouteSheet(
    routes: List<SavedEntry.Route>,
    names: Map<String, String>,
    onSelect: (SavedEntry.Route) -> Unit,
    onDismiss: () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    val title = stringResource(R.string.settings_places_saved_routes)
    val name = SettingsRowLabel.copy(fontWeight = FontWeight.Bold)
    CommuteBottomSheet(
        title = title,
        closeDescription = stringResource(R.string.settings_places_close, title.lowercase()),
        onDismiss = onDismiss,
    ) { hide ->
        Column(
            Modifier
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 24.dp),
        ) {
            SettingsGroup {
                routes.forEach { route ->
                    row(key = route) {
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .clickable(role = Role.Button) {
                                    haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                                    onSelect(route)
                                    hide()
                                }
                                .padding(horizontal = SettingsRowSide, vertical = 12.dp),
                        ) {
                            Text(stationName(route.fromId, names), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                ToArrow()
                                Text(stationName(route.toId, names), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
}

/** "09.00", for a minute of the day. */
internal fun formatMinuteOfDay(minute: Int): String = "%02d.%02d".format(Locale.ROOT, minute / 60, minute % 60)

/** A station's name without its sponsor, or its id until the name loads. */
@Composable
internal fun stationName(stationId: String?, names: Map<String, String>): String =
    if (stationId == null) stringResource(R.string.settings_places_pick) else names[stationId]?.let { splitSponsor(it).first } ?: stationId

/** The brand arrow before where a route ends. */
@Composable
internal fun ToArrow() = Icon(
    imageVector = CommuteIcons.ArrowCircleRight,
    contentDescription = stringResource(R.string.settings_places_to),
    modifier = Modifier.size(20.dp),
    tint = MaterialTheme.colorScheme.primary,
)

/** A row that opens a sheet: `px-4 py-3 min-h-14`, a chevron at its end. */
@Composable
internal fun SheetItem(onClick: () -> Unit, content: @Composable RowScope.() -> Unit) {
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
private fun StationItem(name: String, end: RouteEnd, onPick: () -> Unit) {
    val from = stringResource(R.string.settings_places_from)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 44.dp)
            .clickable(role = Role.Button, onClick = onPick)
            .padding(horizontal = SettingsRowSide),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (end == RouteEnd.TO) ToArrow()
        Text(
            text = name,
            modifier = Modifier
                .weight(1f)
                .then(if (end == RouteEnd.FROM) Modifier.semantics { contentDescription = "$from $name" } else Modifier),
            style = SettingsRowLabel.copy(fontWeight = FontWeight.Bold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Icon(imageVector = CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate500)
    }
}

@Composable
private fun MinutesItem(label: String, hint: String?, minutes: Int, onMinutes: (Int) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(horizontal = SettingsRowSide, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = SettingsRowLabel)
            hint?.let { Text(it, style = SettingsRowDetail) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            MinutesField(minutes, label, onMinutes)
            Text(stringResource(R.string.settings_places_minutes_unit), style = SettingsRowLabel)
        }
    }
}

/** Two digits, taken as they are typed. Left empty, it goes back to what it was. */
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

@Composable
private fun SameStation() {
    Text(
        text = stringResource(R.string.settings_places_same),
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

/** `w-full rounded-full bg-brand py-3.5 font-bold`, half gone while it can't be used. */
@Composable
private fun SetButton(enabled: Boolean, onClick: () -> Unit) {
    Text(
        text = stringResource(R.string.settings_places_set),
        modifier = Modifier
            .padding(horizontal = SettingsGroupInset)
            .fillMaxWidth()
            .alpha(if (enabled) 1f else 0.5f)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primary)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(vertical = 14.dp),
        fontSize = 16.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.Bold,
        color = Color.White,
        textAlign = TextAlign.Center,
    )
}
