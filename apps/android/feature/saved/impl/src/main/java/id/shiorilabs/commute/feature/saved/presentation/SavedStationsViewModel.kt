package id.shiorilabs.commute.feature.saved.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.core.query.Refetched
import id.shiorilabs.commute.core.time.ServiceDayName
import id.shiorilabs.commute.core.time.serviceDayOf
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.data.StationRepository
import id.shiorilabs.commute.feature.station.data.board
import id.shiorilabs.commute.feature.station.data.boardHour
import id.shiorilabs.commute.feature.station.data.cachedBoard
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.StationBoard
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.LocalDateTime
import javax.inject.Inject

@HiltViewModel
class SavedStationsViewModel @Inject constructor(
    savedRepository: SavedRepository,
    private val stationRepository: StationRepository,
    private val lineRepository: LineRepository,
    private val journeyRepository: JourneyRepository,
    private val commutePlaces: CommutePlacesRepository,
    private val clock: Clock,
) : ViewModel() {

    private val cards = MutableStateFlow<Map<String, StationBoard>>(emptyMap())

    /** A pull to refresh in flight, and what the last one found until it has been shown. */
    private val pull = MutableStateFlow(Pull())
    private val loads = mutableMapOf<String, Job>()
    private val lines = lineRepository.dictionary

    /** The names of the stations at either end of a pinned pair, by id, as they load. */
    private val names = MutableStateFlow<Map<String, String>>(emptyMap())

    /** The service day each card was loaded for: on cuti bersama operators run different ones. */
    private val loadedDays = mutableMapOf<String, ServiceDayName>()

    /** The hour each loaded board belongs to, by station: a halte's, whose frequencies are the hour's. */
    private val loadedHours = mutableMapOf<String, Int?>()

    private val saved = savedRepository.entries

    /**
     * The pinned list as this session already holds it (the startup warm-up reads it while the
     * splash plays), so the feed's first frame can be built from memory rather than read for.
     */
    private val heldEntries = savedRepository.cachedEntries()

    init {
        // Before the state's first value is taken below: each held card starts from what memory
        // holds of its board, and each held pair from its stations' names.
        heldEntries?.let(::loadNew)
    }

    val state: StateFlow<UIState<SavedStationsUiState>> = combine(
        saved,
        cards,
        names,
        lines,
        pull,
    ) { saved, cards, names, lines, pull -> feed(saved, cards, names, lines, pull) }
        .catch { emit(UIState.Error(cause = it)) }
        .stateIn(
            scope = viewModelScope,
            started = WhileUiSubscribed,
            initialValue = heldEntries?.let { feed(it, cards.value, names.value, lines.value, pull.value) } ?: UIState.Loading,
        )

    init {

        // A newly saved station loads on arrival; one already loaded keeps its card. A pair needs
        // only its stations' names for its title: its card asks for its own trips.
        viewModelScope.launch {
            saved.collect(::loadNew)
        }
    }

    /** Loads the boards and names [entries] needs that aren't loaded yet. */
    private fun loadNew(entries: List<SavedEntry>) {
        entries.filterIsInstance<SavedEntry.Station>()
            .map { it.stationId }
            .filterNot { it in cards.value }
            .forEach { load(it) }
        entries.filterIsInstance<SavedEntry.Route>()
            .flatMap { listOf(it.fromId, it.toId) }
            .filterNot { it in names.value }
            .distinct()
            .forEach(::loadName)
    }

    private fun feed(
        saved: List<SavedEntry>,
        cards: Map<String, StationBoard>,
        names: Map<String, String>,
        lines: Map<String, LineInfo>,
        pull: Pull,
    ): UIState<SavedStationsUiState> = UIState.Success(
        SavedStationsUiState(
            entries = saved.map { entry ->
                when (entry) {
                    is SavedEntry.Station -> HomeEntry.StationEntry(cards[entry.stationId] ?: StationBoard.loading(entry.stationId))
                    is SavedEntry.Route -> HomeEntry.RouteEntry(
                        fromId = entry.fromId,
                        toId = entry.toId,
                        fromName = names[entry.fromId],
                        toName = names[entry.toId],
                    )
                }
            },
            lines = lines,
            isRefreshing = pull.running,
            refreshNotice = pull.notice,
        ),
    )

    /**
     * Called as the screen's clock ticks. The boards are for one service day: when it turns over
     * (03:00, or midnight into a holiday), every card refetches, as the web does when its board URL
     * changes. Driven by the screen rather than a timer of its own, so nothing polls while the feed
     * isn't on screen. A halte's card also refetches on the hour, since its frequencies are the
     * hour's.
     */
    fun onClockTick(now: LocalDateTime) {
        if (loadedDays.isEmpty()) return
        cards.value.keys
            .filter { loadedDays[it].let { day -> day != null && day != serviceDayOf(now, it.substringBefore('-')) } || loadedHours[it] != boardHour(it, now) }
            .forEach { load(it, now) }
    }

    /**
     * The feed's pull to refresh: every pinned station and pair asks again, whatever the age of what
     * it holds (usually for a 304), and the spinner holds until they have all answered. What is on
     * screen stays there meanwhile. Offline it ends at once, the caveat already up.
     */
    fun refresh() {
        if (pull.value.running) return
        pull.value = Pull(running = true)
        viewModelScope.launch {
            var notice: RefreshNotice? = null
            try {
                val found = coroutineScope {
                    saved.first().map { entry ->
                        async {
                            when (entry) {
                                is SavedEntry.Station -> stationRepository.refresh(entry.stationId)
                                is SavedEntry.Route -> journeyRepository.refresh(entry.fromId, entry.toId)
                            }
                        }
                    }.plus(async { refreshCommute() }).awaitAll().filterNotNull()
                }
                notice = RefreshNotice.of(found)
            } finally {
                pull.value = Pull(notice = notice)
            }
        }
    }

    /** The commute card's trips, either way: only what it has on screen is asked again. Null when that is nothing. */
    private suspend fun refreshCommute(): Refetched? {
        val places = commutePlaces.places.first()
        val home = places.home?.stationId ?: return null
        val other = places.other?.stationId ?: return null
        return (journeyRepository.refresh(home, other) + journeyRepository.refresh(other, home)).takeIf { it != Refetched() }
    }

    /** The screen has shown the last refresh's notice. */
    fun onRefreshNoticeShown() {
        pull.update { it.copy(notice = null) }
    }

    fun retry(stationId: String) {
        load(stationId)
        // Still empty (its fetch failed): a retry asks again.
        if (lines.value.isEmpty()) {
            viewModelScope.launch { lineRepository.lines() }
        }
    }

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    private fun loadName(stationId: String) {
        stationRepository.station(stationId).cached()?.let { station ->
            names.update { it + (stationId to station.name) }
            return
        }
        viewModelScope.launch {
            stationRepository.station(stationId).fetch().onRight { station ->
                names.update { it + (stationId to station.name) }
            }
        }
    }

    private fun load(stationId: String, now: LocalDateTime = now()) {
        loadedDays[stationId] = serviceDayOf(now, stationId.substringBefore('-'))
        loadedHours[stationId] = boardHour(stationId, now)
        // A retry or a day turnover replaces a load still in flight, which would otherwise land
        // after it and put the older board back.
        loads[stationId]?.cancel()
        // In place before the load starts, so the card counts as loaded from this call on: what this
        // session already holds when there is any, so a warm start paints boards on its first frame,
        // and the skeleton only when there is nothing.
        val seed = stationRepository.cachedBoard(stationId, now) ?: StationBoard.loading(stationId)
        cards.update { it + (stationId to seed) }
        loads[stationId] = viewModelScope.launch {
            stationRepository.board(stationId, now).collect { board ->
                cards.update { it + (stationId to board) }
            }
        }
    }

    private data class Pull(val running: Boolean = false, val notice: RefreshNotice? = null)
}
