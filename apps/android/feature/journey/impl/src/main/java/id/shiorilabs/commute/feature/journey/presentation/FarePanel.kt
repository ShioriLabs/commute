package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Amber100
import id.shiorilabs.commute.core.ui.theme.Amber950
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.PickableStation
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.presentation.components.CriteriaBar
import id.shiorilabs.commute.feature.journey.presentation.components.JourneyResult
import id.shiorilabs.commute.feature.journey.presentation.components.OptionPlate
import id.shiorilabs.commute.feature.journey.presentation.components.StationFields
import id.shiorilabs.commute.feature.journey.presentation.components.StationPickerSheet
import java.time.Instant

/** What the panel can be asked to do. */
internal class FarePanelActions(
    val onPick: (PairEnd) -> Unit,
    val onSwap: () -> Unit,
    val onCriteriaChange: (JourneyCriteria) -> Unit,
    val onSelectJourney: (Journey) -> Unit,
    val onRetry: () -> Unit,
    val onPickerQueryChange: (String) -> Unit,
    val onPickStation: (PickableStation) -> Unit,
    val onClosePicker: () -> Unit,
    val onUseLocation: () -> Unit = {},
    /** On the map: an end picked by tapping its station there. */
    val onPickOnMap: ((PairEnd) -> Unit)? = null,
)

internal fun JourneyViewModel.panelActions(
    onSelectJourney: (Journey) -> Unit,
    onPickOnMap: ((PairEnd) -> Unit)? = null,
) = FarePanelActions(
    onPick = ::openPicker,
    onSwap = ::onSwap,
    onCriteriaChange = ::onCriteriaChange,
    onSelectJourney = onSelectJourney,
    onRetry = ::retry,
    onPickerQueryChange = ::onPickerQueryChange,
    onPickStation = ::onPick,
    onClosePicker = ::closePicker,
    onUseLocation = ::onUseLocation,
    onPickOnMap = onPickOnMap,
)

/**
 * The OTW panel: the Dari/Ke fields, the settings, then the answer, with the station picker over it
 * when one end is being chosen. Rendered by search's OTW tab, which scrolls it. The web's
 * `FarePanel`. [footer] follows a loaded answer.
 */
@Composable
internal fun FarePanel(
    state: JourneyUiState,
    picker: PickerUiState,
    /** The picker field's text, as typed: see [JourneyViewModel.pickerText]. */
    pickerText: String,
    now: Instant,
    actions: FarePanelActions,
    modifier: Modifier = Modifier,
    /** Whether an empty pair shows its "pick stations" hint; the host may fill the spot itself. */
    showEmptyHint: Boolean = true,
    /**
     * Whether to draw the Dari/Ke card and its "pick both" hint. Temukan turns this off: its own
     * selector stands in the header, and it only shows this panel once both ends are set. The answer
     * then starts flush with the panel's top.
     */
    fields: Boolean = true,
    footer: @Composable () -> Unit = {},
) {
    val top = if (fields) 24.dp else 0.dp
    Column(modifier = modifier.fillMaxWidth()) {
        if (fields) {
            StationFields(
                origin = state.origin,
                destination = state.destination,
                onPickOrigin = { actions.onPick(PairEnd.ORIGIN) },
                onPickDestination = { actions.onPick(PairEnd.DESTINATION) },
                onSwap = actions.onSwap,
                modifier = Modifier.padding(top = 16.dp),
            )
            CriteriaBar(criteria = state.criteria, now = now, onChange = actions.onCriteriaChange)
        }

        when (val trip = state.trip) {
            TripState.Idle -> if (fields && showEmptyHint && (state.origin == null || state.destination == null)) {
                EmptyPair()
            }

            TripState.Loading -> ResultSkeleton(top = top)

            TripState.NotFound -> Problem(text = stringResource(R.string.journey_not_found), top = top)

            TripState.Failed -> Problem(text = stringResource(R.string.journey_failed), onRetry = actions.onRetry, top = top)

            is TripState.Loaded -> {
                // The last answer held, kept on screen when a fresh one couldn't be had: its times
                // may have moved on, so say how old it is.
                if (trip.isOutdated) {
                    NoticeBanner(
                        message = stringResource(R.string.journey_outdated_banner),
                        detail = trip.updatedAt?.let { updatedAgoText(it) },
                        modifier = Modifier.padding(top = top),
                    )
                }
                JourneyResult(
                    journeys = trip.answer.journeys,
                    lines = state.lines,
                    onSelect = actions.onSelectJourney,
                    modifier = Modifier.padding(top = if (trip.isOutdated) 24.dp else top),
                )
                footer()
            }
        }
    }

    state.picker?.let { end ->
        StationPickerSheet(
            end = end,
            picker = picker,
            text = pickerText,
            selectedId = if (end == PairEnd.ORIGIN) state.pair.fromId else state.pair.toId,
            onQueryChange = actions.onPickerQueryChange,
            onPick = actions.onPickStation,
            onDismiss = actions.onClosePicker,
            onUseLocation = actions.onUseLocation,
            onPickOnMap = actions.onPickOnMap?.let { pick ->
                {
                    actions.onClosePicker()
                    pick(end)
                }
            },
        )
    }
}

@Composable
private fun EmptyPair() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(imageVector = CommuteIcons.Pair, contentDescription = null, modifier = Modifier.size(48.dp), tint = Slate400)
        Text(
            text = stringResource(R.string.journey_empty),
            style = MaterialTheme.typography.bodyLarge,
            color = Slate400,
            textAlign = TextAlign.Center,
        )
    }
}

/** A plate's outline, pulsing, while the answer is worked out. Also the trip page's loading. */
@Composable
internal fun ResultSkeleton(top: Dp = 24.dp) {
    val description = stringResource(R.string.journey_loading_description)
    Column(
        modifier = Modifier
            .padding(top = top)
            .semantics { contentDescription = description },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(OptionPlate, MaterialTheme.shapes.extraSmall)
                .padding(16.dp),
        ) {
            SkeletonBlock(Modifier.fillMaxWidth().height(28.dp), MaterialTheme.shapes.extraSmall)
            Row(modifier = Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SkeletonBlock(Modifier.width(96.dp).height(20.dp), MaterialTheme.shapes.extraSmall)
                SkeletonBlock(Modifier.width(80.dp).height(12.dp), MaterialTheme.shapes.extraSmall)
            }
            SkeletonBlock(Modifier.padding(top = 6.dp).width(160.dp).height(12.dp), MaterialTheme.shapes.extraSmall)
        }
        SkeletonBlock(Modifier.padding(top = 24.dp).width(192.dp).height(16.dp), MaterialTheme.shapes.extraSmall)
        SkeletonBlock(Modifier.padding(top = 8.dp).width(128.dp).height(16.dp), MaterialTheme.shapes.extraSmall)
    }
}

/**
 * The web's amber notice. A failed load can be tried again here; a phone loses signal more often.
 * [actionLabel] names the action, "Coba lagi" unless said otherwise.
 */
@Composable
internal fun Problem(text: String, onRetry: (() -> Unit)? = null, actionLabel: String? = null, top: Dp = 24.dp) {
    Column(
        modifier = Modifier
            .padding(top = top)
            .fillMaxWidth()
            .background(Amber100, MaterialTheme.shapes.medium)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(text = text, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = Amber950)
        if (onRetry != null) {
            Text(
                text = actionLabel ?: stringResource(R.string.journey_retry),
                modifier = Modifier.clickable(role = Role.Button, onClick = onRetry),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
        }
    }
}

@Preview(showBackground = true, heightDp = 1000)
@Composable
private fun FarePanelLoadedPreview() {
    val bogor = JourneyPreviewData.stations[0]
    val sudirman = JourneyPreviewData.stations[2]
    CommutePreviewScaffold {
        FarePanel(
            state = JourneyUiState(
                origin = PairEndpoint(bogor.id, bogor, bogor.name),
                destination = PairEndpoint(sudirman.id, sudirman, sudirman.name),
                trip = TripState.Loaded(
                    answer = TripAnswer(
                        from = JourneyStop(bogor.id, bogor.name),
                        to = JourneyStop(sudirman.id, sudirman.name),
                        journeys = listOf(JourneyPreviewData.journey, JourneyPreviewData.directJourney),
                    ),
                ),
                lines = JourneyPreviewData.lines,
            ),
            picker = PickerUiState(),
            pickerText = "",
            now = JourneyPreviewData.now,
            actions = previewActions,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun FarePanelEmptyPreview() {
    CommutePreviewScaffold {
        FarePanel(
            state = JourneyUiState(),
            picker = PickerUiState(),
            pickerText = "",
            now = JourneyPreviewData.now,
            actions = previewActions,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun ResultSkeletonPreview() {
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(horizontal = 16.dp)) { ResultSkeleton() }
    }
}

@Preview(showBackground = true)
@Composable
private fun ProblemPreview() {
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(horizontal = 16.dp)) {
            Problem(text = "Rute belum bisa dimuat.", onRetry = {})
        }
    }
}

private val previewActions = FarePanelActions(
    onPick = {},
    onSwap = {},
    onCriteriaChange = {},
    onSelectJourney = {},
    onRetry = {},
    onPickerQueryChange = {},
    onPickStation = {},
    onClosePicker = {},
)
