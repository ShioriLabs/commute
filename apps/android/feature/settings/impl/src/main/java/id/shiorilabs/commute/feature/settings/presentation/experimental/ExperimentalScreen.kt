package id.shiorilabs.commute.feature.settings.presentation.experimental

import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.DeveloperPreferencesRepository
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.ConfirmClearDialog
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupGap
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGutter
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsItem
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsSwitch
import id.shiorilabs.commute.feature.trip.SensorDataExport
import id.shiorilabs.commute.feature.trip.TripLogExport
import javax.inject.Inject
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

@HiltViewModel
class ExperimentalViewModel @Inject constructor(
    private val preferences: DeveloperPreferencesRepository,
    private val tripLog: TripLogExport,
    private val sensorData: SensorDataExport,
) : ViewModel() {

    val forceTripStart: StateFlow<Boolean> = preferences.forceTripStart.stateIn(viewModelScope, WhileUiSubscribed, false)
    val frostTuner: StateFlow<Boolean> = preferences.frostTuner.stateIn(viewModelScope, WhileUiSubscribed, false)
    val manualMarks: StateFlow<Boolean> = preferences.manualMarks.stateIn(viewModelScope, WhileUiSubscribed, false)
    val platformMarks: StateFlow<Boolean> = preferences.platformMarks.stateIn(viewModelScope, WhileUiSubscribed, false)
    val boardPages: StateFlow<Boolean> = preferences.boardPages.stateIn(viewModelScope, WhileUiSubscribed, false)
    val imuSpeed: StateFlow<Boolean> = preferences.imuSpeed.stateIn(viewModelScope, WhileUiSubscribed, false)
    val detailedRecording: StateFlow<Boolean> = preferences.detailedRecording.stateIn(viewModelScope, WhileUiSubscribed, false)
    val yishunPids: StateFlow<Boolean> = preferences.yishunPids.stateIn(viewModelScope, WhileUiSubscribed, false)
    val mapHitboxes: StateFlow<Boolean> = preferences.mapHitboxes.stateIn(viewModelScope, WhileUiSubscribed, false)
    val mapHome: StateFlow<Boolean> = preferences.mapHome.stateIn(viewModelScope, WhileUiSubscribed, false)
    val mapStreets: StateFlow<Boolean> = preferences.mapStreets.stateIn(viewModelScope, WhileUiSubscribed, false)
    val mapDebug: StateFlow<Boolean> = preferences.mapDebug.stateIn(viewModelScope, WhileUiSubscribed, false)

    val watchAutoOpen: StateFlow<Boolean> = preferences.watchAutoOpen.stateIn(viewModelScope, WhileUiSubscribed, true)

    fun setWatchAutoOpen(enabled: Boolean) = viewModelScope.launch { preferences.setWatchAutoOpen(enabled) }

    fun setForceTripStart(enabled: Boolean) = viewModelScope.launch { preferences.setForceTripStart(enabled) }

    fun setFrostTuner(enabled: Boolean) = viewModelScope.launch { preferences.setFrostTuner(enabled) }

    fun setManualMarks(enabled: Boolean) = viewModelScope.launch { preferences.setManualMarks(enabled) }

    fun setPlatformMarks(enabled: Boolean) = viewModelScope.launch { preferences.setPlatformMarks(enabled) }

    fun setBoardPages(enabled: Boolean) = viewModelScope.launch { preferences.setBoardPages(enabled) }

    fun setImuSpeed(enabled: Boolean) = viewModelScope.launch { preferences.setImuSpeed(enabled) }

    fun setDetailedRecording(enabled: Boolean) = viewModelScope.launch { preferences.setDetailedRecording(enabled) }

    fun setYishunPids(enabled: Boolean) = viewModelScope.launch { preferences.setYishunPids(enabled) }

    fun setMapHitboxes(enabled: Boolean) = viewModelScope.launch { preferences.setMapHitboxes(enabled) }

    fun setMapHome(enabled: Boolean) = viewModelScope.launch { preferences.setMapHome(enabled) }
    fun setMapStreets(enabled: Boolean) = viewModelScope.launch { preferences.setMapStreets(enabled) }
    fun setMapDebug(enabled: Boolean) = viewModelScope.launch { preferences.setMapDebug(enabled) }

    /** The trip log's share sheet, or `null` with nothing logged yet. */
    fun shareTripLog(onReady: (Intent?) -> Unit) = viewModelScope.launch { onReady(tripLog.share()) }

    /** The sensor recordings' share sheet, or `null` with none recorded yet. */
    fun shareSensorData(onReady: (Intent?) -> Unit) = viewModelScope.launch { onReady(sensorData.share()) }

    /** The trip log and the sensor recordings deleted, but a recording a ride is still writing. */
    fun clearLogs(onDone: () -> Unit) = viewModelScope.launch {
        tripLog.clear()
        sensorData.clear()
        onDone()
    }

    /** Takes the page back out of settings; the seven taps bring it back. */
    fun hide() = viewModelScope.launch { preferences.setExperimentalUnlocked(false) }
}

/**
 * Switches for trying the app out. Always listed in a debug build; in any other, once the version
 * under settings is tapped seven times, and then it can be hidden again from here.
 */
@Composable
fun ExperimentalScreen(
    innerPadding: PaddingValues,
    debug: Boolean,
    viewModel: ExperimentalViewModel = hiltViewModel(),
) {
    val forceTripStart by viewModel.forceTripStart.collectAsStateWithLifecycle()
    val frostTuner by viewModel.frostTuner.collectAsStateWithLifecycle()
    val manualMarks by viewModel.manualMarks.collectAsStateWithLifecycle()
    val platformMarks by viewModel.platformMarks.collectAsStateWithLifecycle()
    val boardPages by viewModel.boardPages.collectAsStateWithLifecycle()
    val imuSpeed by viewModel.imuSpeed.collectAsStateWithLifecycle()
    val detailedRecording by viewModel.detailedRecording.collectAsStateWithLifecycle()
    val yishunPids by viewModel.yishunPids.collectAsStateWithLifecycle()
    val mapHome by viewModel.mapHome.collectAsStateWithLifecycle()
    val mapStreets by viewModel.mapStreets.collectAsStateWithLifecycle()
    val mapDebug by viewModel.mapDebug.collectAsStateWithLifecycle()
    val mapHitboxes by viewModel.mapHitboxes.collectAsStateWithLifecycle()
    val watchAutoOpen by viewModel.watchAutoOpen.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    val empty = stringResource(R.string.settings_experimental_trip_log_empty)
    val noSensorData = stringResource(R.string.settings_experimental_sensor_data_empty)
    val cleared = stringResource(R.string.settings_experimental_clear_logs_done)

    ExperimentalContent(
        innerPadding = innerPadding,
        forceTripStart = forceTripStart,
        frostTuner = frostTuner,
        manualMarks = manualMarks,
        platformMarks = platformMarks,
        boardPages = boardPages,
        imuSpeed = imuSpeed,
        detailedRecording = detailedRecording,
        yishunPids = yishunPids,
        mapHome = mapHome,
        mapStreets = mapStreets,
        mapDebug = mapDebug,
        mapHitboxes = mapHitboxes,
        watchAutoOpen = watchAutoOpen,
        canHide = !debug,
        sensorData = debug,
        onBack = { navigator.pop() },
        onForceTripStart = { viewModel.setForceTripStart(it) },
        onFrostTuner = { viewModel.setFrostTuner(it) },
        onManualMarks = { viewModel.setManualMarks(it) },
        onPlatformMarks = { viewModel.setPlatformMarks(it) },
        onBoardPages = { viewModel.setBoardPages(it) },
        onImuSpeed = { viewModel.setImuSpeed(it) },
        onDetailedRecording = { viewModel.setDetailedRecording(it) },
        onYishunPids = { viewModel.setYishunPids(it) },
        onMapHome = { viewModel.setMapHome(it) },
        onMapStreets = { viewModel.setMapStreets(it) },
        onMapDebug = { viewModel.setMapDebug(it) },
        onMapHitboxes = { viewModel.setMapHitboxes(it) },
        onWatchAutoOpen = { viewModel.setWatchAutoOpen(it) },
        onShareTripLog = {
            viewModel.shareTripLog { intent ->
                if (intent != null) context.startActivity(intent) else Toast.makeText(context, empty, Toast.LENGTH_SHORT).show()
            }
        },
        onShareSensorData = {
            viewModel.shareSensorData { intent ->
                if (intent != null) context.startActivity(intent) else Toast.makeText(context, noSensorData, Toast.LENGTH_SHORT).show()
            }
        },
        onCardDumper = { navigator.goTo(Route.CardDumper) },
        onClearLogs = {
            viewModel.clearLogs { Toast.makeText(context, cleared, Toast.LENGTH_SHORT).show() }
        },
        onHide = {
            viewModel.hide()
            navigator.pop()
        },
    )
}

@Composable
private fun ExperimentalContent(
    innerPadding: PaddingValues,
    forceTripStart: Boolean,
    frostTuner: Boolean,
    canHide: Boolean,
    sensorData: Boolean = false,
    manualMarks: Boolean = false,
    platformMarks: Boolean = false,
    boardPages: Boolean = false,
    imuSpeed: Boolean = false,
    detailedRecording: Boolean = false,
    yishunPids: Boolean = false,
    mapHome: Boolean = false,
    mapStreets: Boolean = false,
    mapDebug: Boolean = false,
    mapHitboxes: Boolean = false,
    watchAutoOpen: Boolean = true,
    onBack: () -> Unit = {},
    onForceTripStart: (Boolean) -> Unit = {},
    onFrostTuner: (Boolean) -> Unit = {},
    onManualMarks: (Boolean) -> Unit = {},
    onPlatformMarks: (Boolean) -> Unit = {},
    onBoardPages: (Boolean) -> Unit = {},
    onImuSpeed: (Boolean) -> Unit = {},
    onDetailedRecording: (Boolean) -> Unit = {},
    onYishunPids: (Boolean) -> Unit = {},
    onMapHome: (Boolean) -> Unit = {},
    onMapStreets: (Boolean) -> Unit = {},
    onMapDebug: (Boolean) -> Unit = {},
    onMapHitboxes: (Boolean) -> Unit = {},
    onWatchAutoOpen: (Boolean) -> Unit = {},
    onShareTripLog: () -> Unit = {},
    onShareSensorData: () -> Unit = {},
    onCardDumper: () -> Unit = {},
    onClearLogs: () -> Unit = {},
    onHide: () -> Unit = {},
) {
    var confirmingClear by rememberSaveable { mutableStateOf(false) }

    SettingsPage(
        title = stringResource(R.string.settings_experimental_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        Text(
            text = stringResource(R.string.settings_experimental_hint),
            modifier = Modifier.padding(start = SettingsGutter, end = SettingsGutter, bottom = 16.dp),
            style = MaterialTheme.typography.bodyMedium,
            color = Slate600,
        )
        Column(verticalArrangement = Arrangement.spacedBy(SettingsGroupGap)) {
            SettingsGroup {
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_force_trip),
                        subtitle = stringResource(R.string.settings_experimental_force_trip_detail),
                        checked = forceTripStart,
                        onCheckedChange = onForceTripStart,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_frost_tuner),
                        subtitle = stringResource(R.string.settings_experimental_frost_tuner_detail),
                        checked = frostTuner,
                        onCheckedChange = onFrostTuner,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_manual_marks),
                        subtitle = stringResource(R.string.settings_experimental_manual_marks_detail),
                        checked = manualMarks,
                        onCheckedChange = onManualMarks,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_platform_marks),
                        subtitle = stringResource(R.string.settings_experimental_platform_marks_detail),
                        checked = platformMarks,
                        onCheckedChange = onPlatformMarks,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_board_pages),
                        subtitle = stringResource(R.string.settings_experimental_board_pages_detail),
                        checked = boardPages,
                        onCheckedChange = onBoardPages,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_yishun_pids),
                        subtitle = stringResource(R.string.settings_experimental_yishun_pids_detail),
                        checked = yishunPids,
                        onCheckedChange = onYishunPids,
                    )
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_map_home),
                        subtitle = stringResource(R.string.settings_experimental_map_home_detail),
                        checked = mapHome,
                        onCheckedChange = onMapHome,
                    )
                }
                // Debug builds only: release leaves the streets layer out.
                if (sensorData) {
                    row {
                        SettingsSwitch(
                            title = stringResource(R.string.settings_experimental_map_streets),
                            subtitle = stringResource(R.string.settings_experimental_map_streets_detail),
                            checked = mapStreets,
                            onCheckedChange = onMapStreets,
                        )
                    }
                    row {
                        SettingsSwitch(
                            title = stringResource(R.string.settings_experimental_map_debug),
                            subtitle = null,
                            checked = mapDebug,
                            onCheckedChange = onMapDebug,
                        )
                    }
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_imu_speed),
                        subtitle = stringResource(R.string.settings_experimental_imu_speed_detail),
                        checked = imuSpeed,
                        onCheckedChange = onImuSpeed,
                    )
                }
                // Debug builds only, as the recordings it adds to.
                if (sensorData) {
                    row {
                        SettingsSwitch(
                            title = stringResource(R.string.settings_experimental_detailed_recording),
                            subtitle = stringResource(R.string.settings_experimental_detailed_recording_detail),
                            checked = detailedRecording,
                            onCheckedChange = onDetailedRecording,
                        )
                    }
                }
                // Debug builds only: it's for checking the web's tap targets against the artwork.
                if (sensorData) {
                    row {
                        SettingsSwitch(
                            title = stringResource(R.string.settings_experimental_map_hitboxes),
                            subtitle = stringResource(R.string.settings_experimental_map_hitboxes_detail),
                            checked = mapHitboxes,
                            onCheckedChange = onMapHitboxes,
                        )
                    }
                }
                row {
                    SettingsSwitch(
                        title = stringResource(R.string.settings_experimental_watch_auto_open),
                        subtitle = stringResource(R.string.settings_experimental_watch_auto_open_detail),
                        checked = watchAutoOpen,
                        onCheckedChange = onWatchAutoOpen,
                    )
                }
            }
            SettingsGroup {
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_experimental_trip_log),
                        detail = stringResource(R.string.settings_experimental_trip_log_detail),
                        onClick = onShareTripLog,
                    )
                }
                // Debug builds only: a release never records the sensors, unlocked menu or not.
                if (sensorData) {
                    row {
                        SettingsItem(
                            label = stringResource(R.string.settings_experimental_sensor_data),
                            detail = stringResource(R.string.settings_experimental_sensor_data_detail),
                            onClick = onShareSensorData,
                        )
                    }
                    // Same gate: only a debug build asks for NFC (its manifest is the debug source set's).
                    row {
                        SettingsItem(
                            label = stringResource(R.string.settings_experimental_card_dumper),
                            detail = stringResource(R.string.settings_experimental_card_dumper_detail),
                            onClick = onCardDumper,
                        )
                    }
                }
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_experimental_clear_logs),
                        detail = stringResource(
                            if (sensorData) R.string.settings_experimental_clear_logs_detail_sensors else R.string.settings_experimental_clear_logs_detail,
                        ),
                        // Asked first: what's gone can't be sent or uploaded any more.
                        onClick = { confirmingClear = true },
                    )
                }
            }
            if (canHide) {
                SettingsGroup {
                    row {
                        SettingsItem(
                            label = stringResource(R.string.settings_experimental_hide),
                            onClick = onHide,
                        )
                    }
                }
            }
        }
    }

    if (confirmingClear) {
        ConfirmClearDialog(
            message = stringResource(
                if (sensorData) R.string.settings_experimental_clear_logs_confirm_sensors else R.string.settings_experimental_clear_logs_confirm,
            ),
            onConfirm = onClearLogs,
            onDismiss = { confirmingClear = false },
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ExperimentalContentPreview() {
    CommutePreviewScaffold {
        ExperimentalContent(innerPadding = PaddingValues(), forceTripStart = true, frostTuner = false, canHide = true)
    }
}
