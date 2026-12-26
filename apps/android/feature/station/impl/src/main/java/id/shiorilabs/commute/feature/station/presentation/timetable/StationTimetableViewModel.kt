package id.shiorilabs.commute.feature.station.presentation.timetable

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.constants.deprioritizeLines
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.core.query.Query
import id.shiorilabs.commute.core.query.toUIState
import id.shiorilabs.commute.core.time.serviceDayOf
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.data.StationRepository
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.Station
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime

/** The full timetable page. */
data class StationTimetableUiState(
    /** The station's name, once known. */
    val title: String?,
    /** The station's lines, for the header's roundels. Empty until the station loads. */
    val lineKeys: List<String>,
    /** The tabs: one per line and direction, in the web's line order. */
    val groups: UIState<List<GridDirection>>,
    /** Keyed `OPERATOR:CODE`. Empty until it loads; roundels render grey until then. */
    val lines: Map<String, LineInfo>,
    /** When the board shown was last confirmed, for the age line under the offline notice. */
    val updatedAt: Instant? = null,
    /** The board shown couldn't be refreshed when it was due. */
    val isOutdated: Boolean = false,
)

/**
 * The full timetable for a station: the board for the service day running now, the same one the
 * station page shows, split into the web's direction tabs (`timetable-content/grid.ts`).
 *
 * Observed through the cache like the station page's board: what is held shows at once, offline
 * too, and is refreshed when it is due, with its age for the offline notice.
 */
@HiltViewModel(assistedFactory = StationTimetableViewModel.Factory::class)
class StationTimetableViewModel @AssistedInject constructor(
    @Assisted private val stationId: String,
    private val stationRepository: StationRepository,
    private val lineRepository: LineRepository,
    private val clock: Clock,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(stationId: String): StationTimetableViewModel
    }

    private val operator = stationId.substringBefore('-')
    private val code = stationId.substringAfter('-', "")
    private val station = MutableStateFlow(stationRepository.station(stationId).cached())
    private val timetable = MutableStateFlow(
        stationRepository.timetable(stationId, serviceDayOf(now(), operator)).cached()?.let { Query(it) }
            ?: Query(isFetching = true),
    )
    private val lines = lineRepository.dictionary
    private var load: Job? = null

    val state: StateFlow<StationTimetableUiState> = combine(station, timetable, lines, ::uiState).stateIn(
        scope = viewModelScope,
        started = WhileUiSubscribed,
        initialValue = uiState(station.value, timetable.value, lines.value),
    )

    init {
        if (station.value == null) {
            viewModelScope.launch {
                stationRepository.station(stationId).fetch().onRight { station.value = it }
            }
        }
        if (lines.value.isEmpty()) {
            loadLines()
        }
        loadTimetable()
    }

    fun retry() {
        loadTimetable()
        if (lines.value.isEmpty()) {
            loadLines()
        }
    }

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    private fun loadLines() {
        viewModelScope.launch {
            lineRepository.lines()
        }
    }

    private fun loadTimetable() {
        // A retry replaces a load still in flight, which would otherwise land after it.
        load?.cancel()
        load = viewModelScope.launch {
            stationRepository.timetable(stationId, serviceDayOf(now(), operator)).observe().collect { timetable.value = it }
        }
    }

    private fun uiState(
        station: Station?,
        timetable: Query<List<LineTimetable>>,
        lines: Map<String, LineInfo>,
    ): StationTimetableUiState = StationTimetableUiState(
        title = station?.name,
        lineKeys = station?.lineKeys.orEmpty(),
        groups = timetable.map { board ->
            deprioritizeLines(buildGroups(board, lines::get, code), { it.lineKey }, operator, code)
        }.toUIState(),
        lines = lines,
        updatedAt = timetable.updatedAt,
        isOutdated = timetable.isOutdated,
    )
}
