package id.shiorilabs.commute.core.network.service.impl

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
import id.shiorilabs.commute.core.network.ext.decodeFetched
import id.shiorilabs.commute.core.network.ext.throwUnlessSuccess
import id.shiorilabs.commute.core.network.service.CommuteService
import id.shiorilabs.commute.core.type.Fetched
import io.ktor.client.HttpClient
import io.ktor.client.plugins.retry
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import io.ktor.http.encodeURLPathPart
import javax.inject.Inject

class CommuteServiceImpl @Inject constructor(
    private val client: HttpClient,
) : CommuteService {

    override suspend fun getSearchables(ifNoneMatch: String?): Fetched<SearchableIndex> =
        client.get("_internal/searchables") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getTrackShapes(ifNoneMatch: String?): Fetched<TrackShapes> =
        client.get("_internal/track-shapes") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getStations(ifNoneMatch: String?): Fetched<List<Station>> =
        client.get("stations") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getStation(operator: String, stationCode: String, ifNoneMatch: String?): Fetched<Station> =
        client.get(stationPath(operator, stationCode)) { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getGroupedTimetable(
        operator: String,
        stationCode: String,
        day: String,
        ifNoneMatch: String?,
    ): Fetched<List<GroupedTimetable>> =
        client.get("${stationPath(operator, stationCode)}/timetable/grouped") {
            parameter("day", day)
            validator(ifNoneMatch)
        }.decodeFetched()

    override suspend fun getTransfers(
        operator: String,
        stationCode: String,
        ifNoneMatch: String?,
    ): Fetched<List<Transfer>> =
        client.get("${stationPath(operator, stationCode)}/transfers") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getExits(
        operator: String,
        stationCode: String,
        ifNoneMatch: String?,
    ): Fetched<List<StationExit>> =
        client.get("${stationPath(operator, stationCode)}/exits") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getHeadway(
        operator: String,
        stationCode: String,
        day: String,
        hour: Int,
        ifNoneMatch: String?,
    ): Fetched<List<HeadwayRow>> =
        client.get("${stationPath(operator, stationCode)}/headway") {
            parameter("day", day)
            parameter("hour", hour)
            validator(ifNoneMatch)
        }.decodeFetched()

    override suspend fun getDensity(
        operator: String,
        stationCode: String,
        day: String,
        ifNoneMatch: String?,
    ): Fetched<StationDensity> =
        client.get("${stationPath(operator, stationCode)}/density") {
            parameter("day", day)
            validator(ifNoneMatch)
        }.decodeFetched()

    override suspend fun getHub(slug: String, ifNoneMatch: String?): Fetched<Hub> =
        client.get("hubs/${slug.encodeURLPathPart()}") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getHubs(ifNoneMatch: String?): Fetched<List<Hub>> =
        client.get("hubs") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getLine(operator: String, lineCode: String, ifNoneMatch: String?): Fetched<LineDetail> =
        client.get("lines/${operator.encodeURLPathPart()}/${lineCode.encodeURLPathPart()}") {
            validator(ifNoneMatch)
        }.decodeFetched()

    override suspend fun getOperators(ifNoneMatch: String?): Fetched<List<OperatorWithLines>> =
        client.get("operators") { validator(ifNoneMatch) }.decodeFetched()

    override suspend fun getOtw(
        fromId: String,
        toId: String,
        paymentMethod: String?,
        at: String?,
        modes: String?,
        walking: String?,
        ifNoneMatch: String?,
        arriveBy: String?,
    ): Fetched<OtwResult> =
        client.get("_internal/otw/${fromId.encodeURLPathPart()}/${toId.encodeURLPathPart()}") {
            // Ktor drops a null parameter, so an unset criterion never reaches the query string.
            parameter("paymentMethod", paymentMethod)
            parameter("at", at)
            parameter("arriveBy", arriveBy)
            parameter("modes", modes)
            parameter("walking", walking)
            validator(ifNoneMatch)
        }.decodeFetched()

    override suspend fun uploadTripLog(body: ByteArray, appVersion: String) {
        client.post("uploads/trips") {
            retry { noRetry() }
            contentType(ContentType("application", "zstd"))
            header("X-App-Version", appVersion)
            setBody(body)
        }.throwUnlessSuccess()
    }

    private fun stationPath(operator: String, stationCode: String): String =
        "stations/${operator.encodeURLPathPart()}/${stationCode.encodeURLPathPart()}"

    /** Asks for a 304 instead of the body when the server's copy is still [etag]. */
    private fun HttpRequestBuilder.validator(etag: String?) {
        if (etag != null) {
            header(HttpHeaders.IfNoneMatch, etag)
        }
    }
}
