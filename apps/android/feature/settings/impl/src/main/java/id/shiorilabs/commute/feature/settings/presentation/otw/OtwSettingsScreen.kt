package id.shiorilabs.commute.feature.settings.presentation.otw

import androidx.compose.foundation.layout.PaddingValues
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGutter
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsSwitch
import id.shiorilabs.commute.feature.trip.PreviewTune

/** How the trip page shows a trip under way: whether its board draws the stops ahead, and whether a reminder plays a tune. */
@Composable
fun OtwSettingsScreen(
    innerPadding: PaddingValues,
    viewModel: OtwSettingsViewModel = hiltViewModel(),
) {
    val pidsDiagram by viewModel.pidsDiagram.collectAsStateWithLifecycle()
    val reminderTune by viewModel.reminderTune.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current

    OtwSettingsContent(
        pidsDiagram = pidsDiagram,
        reminderTune = reminderTune,
        innerPadding = innerPadding,
        onBack = { navigator.pop() },
        onPidsDiagram = { viewModel.setPidsDiagram(it) },
        onReminderTune = { viewModel.setReminderTune(it) },
        onPreview = viewModel::preview,
    )
}

@Composable
private fun OtwSettingsContent(
    pidsDiagram: Boolean?,
    reminderTune: Boolean?,
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onPidsDiagram: (Boolean) -> Unit = {},
    onReminderTune: (Boolean) -> Unit = {},
    onPreview: (PreviewTune) -> Unit = {},
) {
    SettingsPage(
        title = stringResource(R.string.settings_otw_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        // Read off disk within a frame or two; nothing is drawn meanwhile, as on Lokasi.
        if (pidsDiagram == null || reminderTune == null) return@SettingsPage
        SettingsGroup {
            row {
                SettingsSwitch(
                    title = stringResource(R.string.settings_otw_pids_diagram),
                    subtitle = stringResource(R.string.settings_otw_pids_diagram_detail),
                    checked = pidsDiagram,
                    onCheckedChange = onPidsDiagram,
                )
            }
            row {
                SettingsSwitch(
                    title = stringResource(R.string.settings_otw_reminder_tune),
                    subtitle = stringResource(R.string.settings_otw_reminder_tune_detail),
                    checked = reminderTune,
                    onCheckedChange = onReminderTune,
                )
            }
        }
        if (reminderTune) {
            Row(
                modifier = Modifier.padding(start = SettingsGutter, end = SettingsGutter, top = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                PreviewButton(R.string.settings_otw_preview_train) { onPreview(PreviewTune.TRAIN) }
                PreviewButton(R.string.settings_otw_preview_bus) { onPreview(PreviewTune.BUS) }
                PreviewButton(R.string.settings_otw_preview_doors) { onPreview(PreviewTune.DOORS) }
            }
        }
    }
}

@Composable
private fun PreviewButton(@StringRes label: Int, onClick: () -> Unit) {
    OutlinedButton(onClick = onClick, contentPadding = PaddingValues(horizontal = 16.dp)) {
        Text(stringResource(label), maxLines = 1)
    }
}

@Preview(showBackground = true)
@Composable
private fun OtwSettingsContentPreview() {
    CommutePreviewScaffold {
        OtwSettingsContent(pidsDiagram = true, reminderTune = true, innerPadding = PaddingValues())
    }
}
