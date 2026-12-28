package id.shiorilabs.commute.feature.settings.presentation.managedata

import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.ConfirmClearDialog
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRemoveRed
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowDetail
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowLabel
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowMinHeight
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsRowSide

/** The web's red-400 on the clear buttons. */

@Composable
fun ManageDataScreen(
    innerPadding: PaddingValues,
    viewModel: ManageDataViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current

    ManageDataContent(
        state = state,
        innerPadding = innerPadding,
        onBack = { navigator.pop() },
        onClearRecentSearches = viewModel::clearRecentSearches,
        onClearSavedStations = viewModel::clearSavedStations,
        onClearCommutePlaces = viewModel::clearCommutePlaces,
        onClearOfflineData = viewModel::clearOfflineData,
    )
}

@Composable
private fun ManageDataContent(
    state: UIState<StoredData>,
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onClearRecentSearches: () -> Unit = {},
    onClearSavedStations: () -> Unit = {},
    onClearCommutePlaces: () -> Unit = {},
    onClearOfflineData: () -> Unit = {},
) {
    var confirmingSavedStations by rememberSaveable { mutableStateOf(false) }
    var confirmingCommutePlaces by rememberSaveable { mutableStateOf(false) }
    var confirmingOfflineData by rememberSaveable { mutableStateOf(false) }

    SettingsPage(
        title = stringResource(R.string.settings_data_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        // Read off disk within a frame or two; nothing is drawn meanwhile, as on the home screen.
        val data = (state as? UIState.Success)?.data
        if (data != null) {
            SettingsGroup {
                row {
                    DataEntry(
                        title = stringResource(R.string.settings_data_recents),
                        subtitle = if (data.recentSearches > 0) {
                            stringResource(R.string.settings_data_recents_count, data.recentSearches)
                        } else {
                            stringResource(R.string.settings_data_recents_empty)
                        },
                        canClear = data.recentSearches > 0,
                        // Recent searches go without asking, as on the web: they cost nothing to
                        // rebuild.
                        onClear = onClearRecentSearches,
                    )
                }
                row {
                    DataEntry(
                        title = stringResource(R.string.settings_data_saved),
                        subtitle = if (data.savedStations > 0) {
                            stringResource(R.string.settings_data_saved_count, data.savedStations)
                        } else {
                            stringResource(R.string.settings_data_saved_empty)
                        },
                        canClear = data.savedStations > 0,
                        onClear = { confirmingSavedStations = true },
                    )
                }
                row {
                    DataEntry(
                        title = stringResource(R.string.settings_places_title),
                        subtitle = stringResource(if (data.hasCommutePlaces) R.string.settings_data_places_set else R.string.settings_data_places_empty),
                        canClear = data.hasCommutePlaces,
                        onClear = { confirmingCommutePlaces = true },
                    )
                }
                row {
                    DataEntry(
                        title = stringResource(R.string.settings_data_offline),
                        subtitle = if (data.offlineBytes > 0) {
                            stringResource(
                                R.string.settings_data_offline_size,
                                Formatter.formatShortFileSize(LocalContext.current, data.offlineBytes),
                            )
                        } else {
                            stringResource(R.string.settings_data_offline_empty)
                        },
                        canClear = data.offlineBytes > 0,
                        // Asked first, as the web asks before clearing its cache: the copies come
                        // back as stations are opened online, but until then saved stations don't
                        // open offline.
                        onClear = { confirmingOfflineData = true },
                    )
                }
            }
        }
    }

    if (confirmingSavedStations) {
        ConfirmClearDialog(
            message = stringResource(R.string.settings_data_clear_saved_confirm),
            onConfirm = onClearSavedStations,
            onDismiss = { confirmingSavedStations = false },
        )
    }
    if (confirmingCommutePlaces) {
        ConfirmClearDialog(
            message = stringResource(R.string.settings_data_clear_places_confirm),
            onConfirm = onClearCommutePlaces,
            onDismiss = { confirmingCommutePlaces = false },
        )
    }
    if (confirmingOfflineData) {
        ConfirmClearDialog(
            message = stringResource(R.string.settings_data_clear_offline_confirm),
            onConfirm = onClearOfflineData,
            onDismiss = { confirmingOfflineData = false },
        )
    }
}

/** One kind of stored data: what it is, how much there is, and a button to clear it while there's any. */
@Composable
private fun DataEntry(
    title: String,
    subtitle: String,
    canClear: Boolean,
    onClear: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = SettingsRowMinHeight)
            // The web's pl-4 pr-2 py-3.
            .padding(start = SettingsRowSide, end = 8.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, style = SettingsRowLabel)
            Text(text = subtitle, style = SettingsRowDetail)
        }
        if (canClear) {
            CommuteIconButton(onClick = onClear, modifier = Modifier.size(36.dp)) {
                Icon(
                    imageVector = CommuteIcons.Delete,
                    contentDescription = stringResource(R.string.settings_data_clear, title),
                    modifier = Modifier.size(20.dp),
                    tint = SettingsRemoveRed,
                )
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun ManageDataContentPreview() {
    CommutePreviewScaffold {
        ManageDataContent(
            state = UIState.Success(StoredData(recentSearches = 3, savedStations = 0, offlineBytes = 1_800_000)),
            innerPadding = PaddingValues(),
        )
    }
}
