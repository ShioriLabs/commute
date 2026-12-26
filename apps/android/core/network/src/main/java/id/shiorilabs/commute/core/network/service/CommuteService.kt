package id.shiorilabs.commute.core.network.service

import id.shiorilabs.commute.core.model.models.GroupedTimetable
import id.shiorilabs.commute.core.model.models.HeadwayRow
import id.shiorilabs.commute.core.model.models.Hub
import id.shiorilabs.commute.core.model.models.LineDetail
import id.shiorilabs.commute.core.model.models.OperatorWithLines
import id.shiorilabs.commute.core.model.models.OtwResult
import id.shiorilabs.commute.core.model.models.SearchableIndex
import id.shiorilabs.commute.core.model.models.Station
import id.shiorilabs.commute.core.model.models.StationDensity
import id.shiorilabs.commute.core.model.models.StationExit
import id.shiorilabs.commute.core.model.models.TrackShapes
import id.shiorilabs.commute.core.model.models.Transfer
import id.shiorilabs.commute.core.type.Fetched

/**
 * The one backend: the Commute API. Every method throws
 * [id.shiorilabs.commute.core.type.ApiException] on a non-2xx response and returns the envelope's
 * `data` as a [Fetched].
 *
 * Every method takes an optional `ifNoneMatch`: the ETag of the copy the caller already holds. When
 * the server's copy is still that one it answers a bodyless 304, [Fetched.NotModified], instead of
 * sending the body again. Without one the answer is always a [Fetched.Body].
 */
interface CommuteService {

    /**
     * The whole search index in one response: stations, hubs and lines, with the lines they
     * reference sent once in a dictionary.
     */
    suspend fun getSearchables(ifNoneMatch: String? = null): Fetched<SearchableIndex>

    /**
     * The real shape of every hop a ride can contain, keyed `{from}>{to}` by station id, for trip
     * mode to place a rider on the track rather than the straight line between two stops.
     */
    suspend fun getTrackShapes(ifNoneMatch: String? = null): Fetched<TrackShapes>

    /** Every searchable station, coordinates included. Routing-only stops are left out. */
    suspend fun getStations(ifNoneMatch: String? = null): Fetched<List<Station>>

    /** One station. [operator] and [stationCode] are the two halves of its id (`KCI`, `MRI`). */
    suspend fun getStation(operator: String, stationCode: String, ifNoneMatch: String? = null): Fetched<Station>

    /**
     * The station's departures on [day] (`WD`, `SAT` or `SUN`), grouped by line, then direction,
     * then terminus. Always the full form: the compact one's tuples have no typed model.
     */
    suspend fun getGroupedTimetable(
        operator: String,
        stationCode: String,
        day: String,
        ifNoneMatch: String? = null,
    ): Fetched<List<GroupedTimetable>>

    /**
     * The station's transfers: nearby stations to walk to, on this API's network (`INTERNAL`, with
     * a station reference) or off it (`EXTERNAL`, a name only), each with its walking distance.
     */
    suspend fun getTransfers(
        operator: String,
        stationCode: String,
        ifNoneMatch: String? = null,
    ): Fetched<List<Transfer>>

    /**
     * The station's exits, each with the signs the board there prints. Backfilled station by
     * station, so most answer an empty list.
     */
    suspend fun getExits(
        operator: String,
        stationCode: String,
        ifNoneMatch: String? = null,
    ): Fetched<List<StationExit>>

    /**
     * How often each line passes the station on [day] (`WD`, `SAT` or `SUN`) at [hour] (0-23,
     * Jakarta): an average gap, not a schedule, so it can't say when the next one comes.
     * TransJakarta's stand-in for a timetable. A corridor's figure changes through the day, measured
     * from where its buses were seen where the API has that.
     */
    suspend fun getHeadway(
        operator: String,
        stationCode: String,
        day: String,
        hour: Int,
        ifNoneMatch: String? = null,
    ): Fetched<List<HeadwayRow>>

    /**
     * How crowded the station usually is on [day] (`WD`, `SAT` or `SUN`), hour by hour: a forecast,
     * not a live reading. Rail only; a TransJakarta halte answers 24 nulls.
     */
    suspend fun getDensity(
        operator: String,
        stationCode: String,
        day: String,
        ifNoneMatch: String? = null,
    ): Fetched<StationDensity>

    /** One hub, by its URL [slug] (`dukuh-atas`): its kind and its member stations, in display order. */
    suspend fun getHub(slug: String, ifNoneMatch: String? = null): Fetched<Hub>

    /**
     * Every hub, busiest first: what turns the map's `HUB-…` tap targets into the slugs their pages
     * open by.
     */
    suspend fun getHubs(ifNoneMatch: String? = null): Fetched<List<Hub>>

    /**
     * One line's topology: its trunk, then any branches and loops, each with its stations in order.
     * Only lines with topology have one; the rest answer 404.
     */
    suspend fun getLine(operator: String, lineCode: String, ifNoneMatch: String? = null): Fetched<LineDetail>

    /** Every operator with its lines: the dictionary line keys resolve against. */
    suspend fun getOperators(ifNoneMatch: String? = null): Fetched<List<OperatorWithLines>>

    /**
     * Several priced route options from station [fromId] to [toId] (full ids, `KCI-SUD`), each with
     * what the rider does in order (tap, walk, board, ride), fare segments and labels, and clock
     * times where the schedule is known. See docs/trip-events.md.
     *
     * Every criterion is optional and is sent only when non-null: an absent one is the server's
     * default, which keeps a default search on the same cache entry the web warms.
     * [paymentMethod] is `STORED_VALUE` or `QRIS_TAP`; [at] an ISO-8601 instant; [modes] `rail` to
     * leave TransJakarta out; [walking] `BRISK`, `SLOW` or `SLOWEST`. [arriveBy], an instant to be
     * there by, goes in place of [at]: both at once are a 400.
     */
    suspend fun getOtw(
        fromId: String,
        toId: String,
        paymentMethod: String? = null,
        at: String? = null,
        modes: String? = null,
        walking: String? = null,
        ifNoneMatch: String? = null,
        arriveBy: String? = null,
    ): Fetched<OtwResult>

    /**
     * Hands one trip mode log ([body]: zstd-compressed NDJSON) to the API's anonymous
     * `uploads/trips`, from build [appVersion]. Sent once, never retried: each try would be stored
     * as an upload of its own. A 503 is the API not taking uploads just now.
     */
    suspend fun uploadTripLog(body: ByteArray, appVersion: String)
}
