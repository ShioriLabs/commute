package id.shiorilabs.commute.feature.journey.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.CommuteUnpin
import id.shiorilabs.commute.core.datastore.RoutePins
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.ext.WhileUiSubscribed
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.domain.PickableStation
import id.shiorilabs.commute.feature.journey.domain.StationPair
import id.shiorilabs.commute.feature.journey.domain.isStaleDeparture
import id.shiorilabs.commute.feature.journey.domain.quickPickStations
import id.shiorilabs.commute.feature.journey.domain.rankStations
import id.shiorilabs.commute.feature.journey.domain.resolveStationId
import id.shiorilabs.commute.feature.journey.domain.toCriteria
import id.shiorilabs.commute.feature.journey.domain.toPickableStations
import id.shiorilabs.commute.feature.journey.domain.toStored
import id.shiorilabs.commute.feature.journey.domain.untilDepartureStale
import id.shiorilabs.commute.feature.journey.domain.withLink
import id.shiorilabs.commute.feature.search.data.SearchRepository
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.data.StationDirectory
import id.shiorilabs.commute.feature.station.domain.nearbyStations
import id.shiorilabs.commute.feature.journey.domain.nearbyPicks
import id.shiorilabs.commute.core.location.LocationClient
import id.shiorilabs.commute.core.datastore.LocationPreferencesRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Clock

/**
 * The OTW search: the pair, the settings and the answer's options, each opening on its own trip page.
 * A port of the web's `use-fare-query.ts`.
 *
 * [seed] is how search was opened: a station's "OTW Ke Sini" brings only a destination, a shared
 * link may bring criteria too, and home's "Mau ke mana?" brings nothing.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel(assistedFactory = JourneyViewModel.Factory::class)
class JourneyViewModel @AssistedInject constructor(
    @Assisted private val seed: Route.Otw,
    private val journeyRepository: JourneyRepository,
    private val searchRepository: SearchRepository,
    private val lineRepository: LineRepository,
    private val farePreferences: FarePreferencesRepository,
    private val savedRepository: SavedRepository,
    private val pins: RoutePins,
    private val clock: Clock,
    private val location: LocationClient,
    private val directory: StationDirectory,
    private val locationPreferences: LocationPreferencesRepository,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(seed: Route.Otw): JourneyViewModel
    }

    private data class Session(
        val pair: StationPair,
        val picker: PairEnd?,
    )

    // A to-only start is a rider who has just said where they are going, so the origin picker opens
    // straight away, once, as the web's /fare?to= does; a from-only one ("Dari Sini") opens the
    // destination's.
    private val session = MutableStateFlow(
        Session(
            pair = StationPair(seed.fromId, seed.toId),
            picker = when {
                seed.toId != null && seed.fromId == null -> PairEnd.ORIGIN
                seed.fromId != null && seed.toId == null -> PairEnd.DESTINATION
                else -> null
            },
        ),
    )

    /** `null` until stored settings are read: nothing is fetched under the wrong payment method. */
    private val criteria = MutableStateFlow<JourneyCriteria?>(null)
    private val stations = MutableStateFlow<List<PickableStation>?>(null)
    private val lines = lineRepository.dictionary
    private val trip = MutableStateFlow<TripState>(TripState.Idle)

    /**
     * The pair as the rider changed it here, by the picker, the swap or a recent pair: for a host
     * holding the pair itself, as the map does, to follow. Never [setPair]'s.
     */
    val riderPairs: SharedFlow<StationPair> get() = riderPairChanges
    private val riderPairChanges = MutableSharedFlow<StationPair>(extraBufferCapacity = 1)

    /**
     * The pair the answer on screen was given for, which trails the pair for a moment after it
     * changes: a host drawing the answer, as the map does, holds off until the two agree.
     */
    val answeredPair: StateFlow<StationPair?> get() = answered
    private val answered = MutableStateFlow<StationPair?>(null)

    private val retries = MutableStateFlow(0)
    private val pickerQuery = MutableStateFlow("")
    private val nearby = MutableStateFlow<NearbyPicks>(NearbyPicks.Idle)

    /**
     * What the rider has typed into the picker, straight back with no ranking in between. The field
     * must read this rather than [PickerUiState.query]: a value that comes back late resets the
     * keyboard's word in progress, which scrambles typing on composing keyboards (Gboard's 12-key).
     */
    val pickerText: StateFlow<String> = pickerQuery.asStateFlow()

    val state: StateFlow<JourneyUiState> = combine(session, criteria, trip, stations, lines) { session, criteria, trip, stations, lines ->
        val answer = (trip as? TripState.Loaded)?.answer
        JourneyUiState(
            pair = session.pair,
            origin = session.pair.fromId?.let { endpoint(it, stations, answer?.from?.takeIf { stop -> stop.id == it }?.name) },
            destination = session.pair.toId?.let { endpoint(it, stations, answer?.to?.takeIf { stop -> stop.id == it }?.name) },
            criteria = criteria ?: JourneyCriteria(),
            trip = trip,
            picker = session.picker,
            lines = lines,
        )
    }.stateIn(viewModelScope, WhileUiSubscribed, JourneyUiState(pair = session.value.pair, picker = session.value.picker))

    /**
     * Whether the pair on screen is pinned to home: the pin beside share. `null` until both ends are
     * set, and different, as the web's button renders nothing until then. Directional, so after a
     * swap it reads unpinned until the return trip is pinned too.
     */
    val routeSaved: StateFlow<Boolean?> = combine(
        session.map { it.pair }.distinctUntilChanged(),
        savedRepository.entries,
    ) { pair, entries ->
        val fromId = pair.fromId
        val toId = pair.toId
        if (fromId == null || toId == null || fromId == toId) null else SavedEntry.Route(fromId, toId) in entries
    }.stateIn(viewModelScope, WhileUiSubscribed, null)

    /**
     * The pairs that last answered, for search's "Rute terakhir": named from the station index, so
     * none shows before it loads, and a pair whose station has left it is dropped, as on the web.
     */
    val recentRoutes: StateFlow<List<RecentRouteRow>> = combine(
        farePreferences.recentRoutes,
        stations,
        savedRepository.entries,
    ) { routes, stations, entries ->
        if (stations == null) {
            return@combine emptyList()
        }
        routes.mapNotNull { route ->
            val from = resolveStationId(stations, route.fromId) ?: return@mapNotNull null
            val to = resolveStationId(stations, route.toId) ?: return@mapNotNull null
            RecentRouteRow(
                fromId = route.fromId,
                toId = route.toId,
                fromName = from.name,
                toName = to.name,
                saved = SavedEntry.Route(route.fromId, route.toId) in entries,
            )
        }
    }.stateIn(viewModelScope, WhileUiSubscribed, emptyList())

    /**
     * The OTW sheet's shortcuts (the web's `OtwShortcuts`): the rider's saved routes, then recent
     * pairs not among them, each only when both ends are in the station index.
     */
    val otwShortcuts: StateFlow<OtwShortcutRoutes> = combine(
        farePreferences.recentRoutes,
        stations,
        savedRepository.entries,
    ) { routes, stations, entries ->
        if (stations == null) {
            return@combine OtwShortcutRoutes()
        }
        fun row(fromId: String, toId: String, saved: Boolean): RecentRouteRow? {
            val from = resolveStationId(stations, fromId) ?: return null
            val to = resolveStationId(stations, toId) ?: return null
            return RecentRouteRow(fromId = fromId, toId = toId, fromName = from.name, toName = to.name, saved = saved)
        }
        val saved = entries.filterIsInstance<SavedEntry.Route>()
            .mapNotNull { row(it.fromId, it.toId, saved = true) }
            .take(OTW_SAVED_SHOWN)
        val savedKeys = saved.mapTo(HashSet()) { it.fromId to it.toId }
        val recent = routes
            .filter { (it.fromId to it.toId) !in savedKeys }
            .mapNotNull { row(it.fromId, it.toId, saved = false) }
            .take(OTW_RECENT_SHOWN)
        OtwShortcutRoutes(saved, recent)
    }.stateIn(viewModelScope, WhileUiSubscribed, OtwShortcutRoutes())

    /** "Pakai lokasi kamu" unless the rider turned it off in Pengaturan → Lokasi. */
    private val nearbyOffered = combine(nearby, locationPreferences.use) { nearby, use ->
        if (use.allowsPickerNearby) nearby else NearbyPicks.Off
    }

    val picker: StateFlow<PickerUiState> = combine(
        pickerQuery,
        stations,
        farePreferences.recentStationIds,
        nearbyOffered,
    ) { query, stations, recents, nearby -> Pair(Triple(query, stations, recents), nearby) }
        // Ranking runs the fuzzy matcher over every station, so off the main thread, as search's
        // does; mapLatest drops a ranking still running when the next keystroke lands.
        .mapLatest { (ask, nearby) ->
            val (query, stations, recents) = ask
            withContext(Dispatchers.Default) {
                PickerUiState(
                    query = query,
                    stations = stations?.let { rankStations(it, query) }.orEmpty(),
                    quickPicks = stations?.let { quickPickStations(it, recents) }.orEmpty(),
                    loaded = stations != null,
                    nearby = nearby,
                )
            }
        }
        .stateIn(viewModelScope, WhileUiSubscribed, PickerUiState())

    init {
        viewModelScope.launch {
            val now = clock.instant()
            criteria.value = farePreferences.criteria.first().toCriteria(now)
                .withLink(seed.paymentMethod, seed.at, seed.modes, seed.walking, seed.arriveBy, now)
        }
        loadStations()
        viewModelScope.launch { fetchTrips() }
        viewModelScope.launch { followDeparture() }
    }

    fun openPicker(end: PairEnd) {
        resetPicker()
        session.update { it.copy(picker = end) }
    }

    /** The picker starts over: nothing typed, nothing located. */
    fun resetPicker() {
        pickerQuery.value = ""
        nearby.value = NearbyPicks.Idle
    }

    fun closePicker() {
        session.update { it.copy(picker = null) }
    }

    /**
     * "Pakai lokasi kamu": one fix, then the stations around it. Only on the rider's tap, with the
     * permission already asked for; without it there's simply no fix.
     */
    fun onUseLocation() {
        viewModelScope.launch {
            if (!locationPreferences.use.first().allowsPickerNearby) return@launch
            nearby.value = NearbyPicks.Locating
            val fix = location.current()
            val directory = directory.cached() ?: directory.all().getOrNull()
            val pickable = stations.value
            nearby.value = when {
                fix == null || directory == null || pickable == null -> NearbyPicks.Unavailable
                else -> nearbyPicks(nearbyStations(fix.point, directory, limit = NEARBY_PICKS), pickable)
                    .takeIf { it.isNotEmpty() }
                    ?.let(NearbyPicks::Found)
                    ?: NearbyPicks.NoneNearby
            }
        }
    }

    fun onPickerQueryChange(query: String) {
        pickerQuery.value = query
    }

    /** The pair a host holding it set: asked for at once, the picker left as it was. */
    fun setPair(fromId: String?, toId: String?) {
        session.update { it.copy(pair = StationPair(fromId, toId)) }
    }

    private fun riderSetPair(pair: StationPair) {
        session.update { it.copy(pair = pair, picker = null) }
        riderPairChanges.tryEmit(pair)
    }

    /** Sets the end the picker is open for; picking the other end's station swaps the two. */
    fun onPick(station: PickableStation) {
        val end = session.value.picker ?: return
        riderSetPair(session.value.pair.with(end, station.id))
        viewModelScope.launch { farePreferences.recordStation(station.id) }
    }

    /**
     * The ids Temukan's list may fill an end with: every station a fare can start or end at. Empty
     * until the index is in.
     */
    val pickableIds: StateFlow<Set<String>> = stations
        .map { stations -> stations.orEmpty().mapTo(HashSet()) { it.id } }
        .stateIn(viewModelScope, WhileUiSubscribed, emptySet())

    /**
     * Sets [end] to the station [stationId] names, from Temukan's list rather than the picker: the
     * web's `handleSelect`. False if the index doesn't know it.
     */
    fun fill(stationId: String, end: PairEnd): Boolean {
        val station = stations.value?.let { resolveStationId(it, stationId) } ?: return false
        riderSetPair(session.value.pair.with(end, station.id))
        viewModelScope.launch { farePreferences.recordStation(station.id) }
        return true
    }

    /** Both ends at once, from a recent pair: the web's `setPair`. False if either is unknown. */
    fun fillPair(fromId: String, toId: String): Boolean {
        val stations = stations.value ?: return false
        val from = resolveStationId(stations, fromId) ?: return false
        val to = resolveStationId(stations, toId) ?: return false
        riderSetPair(StationPair(from.id, to.id))
        return true
    }

    /** Leaves Temukan's route mode: the web's `resetPair`. */
    fun resetPair() {
        riderSetPair(StationPair())
    }

    fun onSwap() {
        riderSetPair(session.value.pair.swapped())
    }

    fun onCriteriaChange(next: JourneyCriteria) {
        criteria.value = next
        viewModelScope.launch { farePreferences.saveCriteria(next.toStored()) }
    }

    /** The pin beside share: pins the pair on screen to home, or unpins it. */
    fun onToggleSaveRoute() {
        val pair = session.value.pair
        val fromId = pair.fromId ?: return
        val toId = pair.toId ?: return
        if (fromId == toId) {
            return
        }
        viewModelScope.launch { pins.toggle(fromId, toId) }
    }

    /** A recent pair, asked for here in place of whatever pair was on screen. */
    fun onOpenRecent(route: RecentRouteRow) {
        riderSetPair(StationPair(route.fromId, route.toId))
    }

    /** A recent pair's pin. */
    fun onToggleRecentRoute(route: RecentRouteRow) {
        viewModelScope.launch { pins.toggle(route.fromId, route.toId) }
    }

    /** The pair whose unpinning has to be confirmed, as the commute uses it. */
    val unpinAsked: StateFlow<CommuteUnpin?> = pins.asking

    fun onConfirmUnpin() {
        viewModelScope.launch { pins.confirm() }
    }

    fun onDismissUnpin() = pins.dismiss()

    /** The "Hapus" beside "Rute terakhir". */
    fun onClearRecentRoutes() {
        viewModelScope.launch { farePreferences.clearRecentRoutes() }
    }

    fun retry() {
        retries.update { it + 1 }
        if (stations.value == null) {
            loadStations()
        }
    }

    /**
     * The screen came back into view: a picked departure the clock overtook while it was away goes
     * back to now, as the web does on `visibilitychange`.
     */
    fun onResume() {
        val current = criteria.value ?: return
        if (isStaleDeparture(current.departure, clock.instant())) {
            onCriteriaChange(current.copy(departure = Departure.Now))
        }
    }

    private fun endpoint(id: String, stations: List<PickableStation>?, answerName: String?): PairEndpoint {
        val station = stations?.let { resolveStationId(it, id) }
        return PairEndpoint(id = id, station = station, name = station?.name ?: answerName)
    }

    private fun loadStations() {
        viewModelScope.launch {
            searchRepository.searchables().onRight { stations.value = toPickableStations(it) }
        }
    }

    private suspend fun fetchTrips() {
        combine(
            session.map { it.pair }.distinctUntilChanged(),
            criteria.filterNotNull(),
            retries,
        ) { pair, criteria, _ -> pair to criteria }
            .collectLatest { (pair, criteria) ->
                val fromId = pair.fromId
                val toId = pair.toId
                answered.value = null
                if (fromId == null || toId == null || fromId == toId) {
                    trip.value = TripState.Idle
                    return@collectLatest
                }
                trip.value = TripState.Loading
                var recorded = false
                // The last answer held for this ask comes first, however old, then a fresh one.
                journeyRepository.trips(fromId, toId, criteria).observe().collect { query ->
                    val answer = query.data
                    if (answer == null) {
                        val failure = query.failure
                        trip.value = when {
                            failure == null -> TripState.Loading
                            failure is Failure.Remote && failure.code == 404 -> TripState.NotFound
                            else -> TripState.Failed
                        }
                        return@collect
                    }
                    trip.value = TripState.Loaded(
                        answer = answer,
                        isRefreshing = query.isFetching,
                        updatedAt = query.updatedAt,
                        isOutdated = query.isOutdated,
                    )
                    answered.value = pair
                    // A pair becomes a recent once it has answered, not on every pick, as on the
                    // web: a half-made selection or a failed lookup is not a trip to offer back.
                    if (!recorded && !query.isFetching && query.failure == null) {
                        recorded = true
                        farePreferences.recordRoute(fromId, toId)
                    }
                }
            }
    }

    /** A picked departure goes back to now once its slot ends, while the screen sits open. */
    private suspend fun followDeparture() {
        criteria.filterNotNull().map { it.departure }.distinctUntilChanged().collectLatest { departure ->
            val wait = untilDepartureStale(departure, clock.instant()) ?: return@collectLatest
            delay(wait.toMillis())
            onResume()
        }
    }

    private companion object {

        /** Enough to cover an interchange's stations and a halte or two, without scrolling. */
        const val NEARBY_PICKS = 4
    }
}
