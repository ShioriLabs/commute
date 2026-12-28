package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.FoldedPairNames
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100 as Stone100Solid
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.presentation.components.CardOutline
import id.shiorilabs.commute.feature.journey.presentation.components.FareFields
import id.shiorilabs.commute.feature.journey.presentation.components.FareOptions
import id.shiorilabs.commute.feature.journey.presentation.components.FoldedPairSettings
import id.shiorilabs.commute.feature.journey.presentation.components.Stone100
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
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.geometry.Rect
import androidx.compose.runtime.staticCompositionLocalOf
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
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.PickableStation
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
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
 * The OTW panel: the Dari/Ke card with its settings, folded to a summary once both ends are set,
 * then the answer, with the station picker over it when one end is being chosen. The web's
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
     * selector stands in the header, and it only shows this panel once both ends are set.
     */
    fields: Boolean = true,
    /** In an empty pair's spot instead of the "pick stations" hint: the map's OTW shortcuts. */
    empty: (@Composable () -> Unit)? = null,
    footer: @Composable () -> Unit = {},
) {
    val paired = state.origin != null && state.destination != null
    var unfolded by rememberSaveable { mutableStateOf(false) }
    Column(modifier = modifier.fillMaxWidth()) {
        if (fields) {
            if (paired && !unfolded) {
                FoldedPair(
                    state = state,
                    now = now,
                    accent = accentOf(state),
                    onOpen = { unfolded = true },
                )
            } else {
                FareFields(
                    origin = state.origin,
                    destination = state.destination,
                    criteria = state.criteria,
                    now = now,
                    onPick = actions.onPick,
                    onSwap = actions.onSwap,
                    onCriteriaChange = actions.onCriteriaChange,
                )
                if (paired) {
                    Text(
                        text = stringResource(R.string.journey_fold),
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .fillMaxWidth()
                            .clickable(role = Role.Button) { unfolded = false },
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = Slate600,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }

        when (val trip = state.trip) {
            TripState.Idle -> if (fields && !paired) {
                if (empty != null) empty() else if (showEmptyHint) PickBothHint()
            }

            TripState.Loading -> FareResultSkeleton()

            TripState.NotFound -> Problem(text = stringResource(R.string.journey_not_found))

            TripState.Failed -> Problem(text = stringResource(R.string.journey_failed), onRetry = actions.onRetry)

            is TripState.Loaded -> {
                // The last answer held, kept on screen when a fresh one couldn't be had: its times
                // may have moved on, so say how old it is.
                if (trip.isOutdated) {
                    NoticeBanner(
                        message = stringResource(R.string.journey_outdated_banner),
                        detail = trip.updatedAt?.let { updatedAgoText(it) },
                        modifier = Modifier.padding(top = 24.dp),
                    )
                }
                FareOptions(
                    journeys = trip.answer.journeys,
                    lines = state.lines,
                    now = now,
                    onSelect = actions.onSelectJourney,
                    arriveBy = trip.answer.arriveBy,
                    onLeaveNow = { actions.onCriteriaChange(state.criteria.copy(departure = Departure.Now)) },
                )
                footer()
            }
        }
    }

    state.picker?.let { end ->
        StationPickerSheet(
            title = stringResource(if (end == PairEnd.ORIGIN) R.string.journey_picker_from else R.string.journey_picker_to),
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

/** The first ride's line colour, which the folded pair's arrow takes; grey before an answer. */
@Composable
private fun accentOf(state: JourneyUiState): Color {
    val ride = (state.trip as? TripState.Loaded)?.answer?.journeys?.firstOrNull()?.rides?.firstOrNull()
    return parseHexColor(ride?.let { state.lines[it.line]?.colorCode } ?: LINE_COLOR_FALLBACK)
}

/** Both ends set: the card folds to their names and settings, a tap opening it again. */
@Composable
private fun FoldedPair(state: JourneyUiState, now: Instant, accent: Color, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    val morph = LocalChipMorph.current
    // mt-4 w-full flex items-start gap-3 rounded-xl border-2 bg-stone-100/80 px-4 py-3
    Row(
        modifier = Modifier
            .padding(top = 16.dp)
            .chipTwin(morph, card = true)
            .fillMaxWidth()
            .clip(shape)
            .background(Stone100)
            .border(2.dp, CardOutline, shape)
            .clickable(role = Role.Button, onClick = onOpen)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .chipTwin(morph, card = false),
        ) {
            FoldedPairNames(
                from = state.origin?.name.orEmpty(),
                to = state.destination?.name.orEmpty(),
                accent = accent,
            )
            FoldedPairSettings(criteria = state.criteria, now = now)
        }
        Icon(
            imageVector = CommuteIcons.Unfold,
            contentDescription = null,
            modifier = Modifier
                .padding(top = 4.dp)
                .size(16.dp),
            tint = Slate500,
        )
    }
}

/** The map's chip morph, when this panel is the OTW sheet's on the map. */
internal val LocalChipMorph = staticCompositionLocalOf<MapChipMorph?> { null }

/**
 * The folded box ([card]) or its names as the chip's ghost's landing (the web's `data-open-twin`):
 * where it stands down from the sheet's top, taken below the peek, where the body doesn't move
 * against the sheet. The box stays hidden while the ghost stands in for it.
 */
private fun Modifier.chipTwin(morph: MapChipMorph?, card: Boolean): Modifier {
    if (morph == null) return this
    val measured = onGloballyPositioned { coordinates ->
        if (morph.q() >= CHIP_HANDOVER_Q) return@onGloballyPositioned
        val at = coordinates.positionInRoot()
        val top = at.y - morph.sheetTop()
        val rect = Rect(at.x, top, at.x + coordinates.size.width, top + coordinates.size.height)
        if (card) {
            if (morph.twinCard != rect) morph.twinCard = rect
        } else if (morph.twinPair != rect) {
            morph.twinPair = rect
        }
    }
    return if (card) measured.graphicsLayer { alpha = if (morph.morphing()) 0f else 1f } else measured
}

/** The empty pair's hint: the web's `PickBothHint`. */
@Composable
internal fun PickBothHint() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, top = 32.dp, end = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(imageVector = CommuteIcons.Pair, contentDescription = null, modifier = Modifier.size(40.dp), tint = Slate600)
        Text(
            text = stringResource(R.string.journey_empty),
            fontSize = 14.sp,
            lineHeight = 20.sp,
            fontWeight = FontWeight.SemiBold,
            color = Slate600,
            textAlign = TextAlign.Center,
        )
    }
}

/** The answer's outline while it is worked out: the web's `FareResultSkeleton`. Also the trip page's. */
@Composable
internal fun FareResultSkeleton() {
    val description = stringResource(R.string.journey_loading_description)
    val bar = RoundedCornerShape(4.dp)
    val shape = RoundedCornerShape(12.dp)
    Column(
        modifier = Modifier
            .padding(top = 24.dp)
            .fillMaxWidth()
            .semantics { contentDescription = description },
    ) {
        Column(
            modifier = Modifier
                .padding(top = 8.dp)
                .fillMaxWidth()
                .clip(shape)
                .background(Stone100)
                .border(2.dp, CardOutline, shape)
                .padding(horizontal = 18.dp, vertical = 14.dp),
        ) {
            Row(modifier = Modifier.fillMaxWidth().height(32.dp), verticalAlignment = Alignment.CenterVertically) {
                SkeletonBlock(Modifier.size(24.dp), CircleShape)
                Spacer(Modifier.weight(1f))
                SkeletonBlock(Modifier.width(144.dp).height(24.dp), bar)
            }
            Row(
                modifier = Modifier.padding(top = 8.dp).fillMaxWidth().height(20.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                SkeletonBlock(Modifier.width(128.dp).height(14.dp), bar)
                SkeletonBlock(Modifier.width(80.dp).height(14.dp), bar)
            }
            SkeletonBlock(Modifier.padding(top = 12.dp).fillMaxWidth().height(12.dp), CircleShape)
        }
        Row(modifier = Modifier.padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            repeat(4) { i ->
                SkeletonBlock(
                    Modifier.width(96.dp).height(88.dp),
                    RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp),
                    color = if (i == 0) Slate200 else Stone100Solid,
                )
            }
        }
        SkeletonBlock(
            Modifier.fillMaxWidth().height(176.dp),
            RoundedCornerShape(topStart = 0.dp, topEnd = 12.dp, bottomEnd = 12.dp, bottomStart = 12.dp),
            color = Stone100Solid,
        )
        SkeletonBlock(Modifier.padding(top = 12.dp).fillMaxWidth().height(52.dp), shape, color = Stone100Solid)
        Row(
            modifier = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp).height(20.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            listOf(56.dp, 64.dp, 64.dp, 56.dp).forEach { SkeletonBlock(Modifier.width(it).height(14.dp), bar) }
        }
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
        Column(modifier = Modifier.padding(horizontal = 16.dp)) { FareResultSkeleton() }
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
