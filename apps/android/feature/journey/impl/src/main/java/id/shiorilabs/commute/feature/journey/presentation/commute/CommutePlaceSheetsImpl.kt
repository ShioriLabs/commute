package id.shiorilabs.commute.feature.journey.presentation.commute

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.feature.journey.presentation.CommutePlaceSheets
import id.shiorilabs.commute.feature.journey.presentation.JourneyViewModel
import id.shiorilabs.commute.feature.journey.presentation.components.StationPickerSheet
import id.shiorilabs.commute.feature.journey.presentation.components.TimeOfDaySheet
import javax.inject.Inject

private const val PLACE_PICKER_KEY = "commute-place-picker"

class CommutePlaceSheetsImpl @Inject constructor() : CommutePlaceSheets {

    /** On the planner's own [JourneyViewModel], for its list. Its pair is never set, so it asks for no trips. */
    @Composable
    override fun StationSheet(title: String, selectedId: String?, onPick: (stationId: String, name: String) -> Unit, onDismiss: () -> Unit) {
        val viewModel = hiltViewModel<JourneyViewModel, JourneyViewModel.Factory>(
            key = PLACE_PICKER_KEY,
            creationCallback = { factory -> factory.create(Route.Otw()) },
        )
        val picker by viewModel.picker.collectAsStateWithLifecycle()
        val text by viewModel.pickerText.collectAsStateWithLifecycle()
        LaunchedEffect(viewModel) { viewModel.resetPicker() }
        StationPickerSheet(
            title = title,
            picker = picker,
            text = text,
            selectedId = selectedId,
            onQueryChange = viewModel::onPickerQueryChange,
            onPick = { onPick(it.id, it.name) },
            onDismiss = onDismiss,
            onUseLocation = viewModel::onUseLocation,
        )
    }

    @Composable
    override fun TimeSheet(title: String, word: String, value: Int, onSelect: (Int) -> Unit, onDismiss: () -> Unit) =
        TimeOfDaySheet(title, word, value, onSelect, onDismiss)
}
