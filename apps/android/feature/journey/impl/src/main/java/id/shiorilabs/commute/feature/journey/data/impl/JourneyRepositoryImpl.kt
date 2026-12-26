package id.shiorilabs.commute.feature.journey.data.impl

import id.shiorilabs.commute.core.model.models.OtwResult
import id.shiorilabs.commute.core.network.service.CommuteService
import id.shiorilabs.commute.core.query.QueryClient
import id.shiorilabs.commute.core.query.QueryPolicy
import id.shiorilabs.commute.core.query.QuerySpec
import id.shiorilabs.commute.core.query.Refetched
import id.shiorilabs.commute.core.query.Resource
import id.shiorilabs.commute.core.query.queryKey
import id.shiorilabs.commute.core.query.resource
import id.shiorilabs.commute.core.type.ApiException
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.DEPARTURE_SLOT_MINUTES
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.domain.quantiseToSlot
import id.shiorilabs.commute.feature.journey.domain.tripQueryParams
import java.time.Duration
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Serves answers through the [QueryClient], keyed by the pair and the criteria as they are sent.
 *
 * A departure of "now" leaves the clock out of the key and goes stale instead when its 20-minute
 * slot ends, the grain the API keys its own cache by: an answer is reused while its times are still
 * the ones the API would give, asked again in the next slot, and the last one for a pair is still
 * there to show (with its age) when the next can't be had. A picked departure is its own key, kept
 * as briefly as a fare.
 *
 * A pair that is closed when asked (`404 CLOSED`, which says when service opens) is asked again at
 * the opening, and answers with those journeys: the first service, as other transit apps give, and
 * not an error. Partial service needs none of this: the API routes over whatever runs.
 */
@Singleton
class JourneyRepositoryImpl @Inject constructor(
    private val service: CommuteService,
    private val queries: QueryClient,
) : JourneyRepository {

    private fun tripsQuery(fromId: String, toId: String, criteria: JourneyCriteria): QuerySpec<OtwResult> {
        val params = tripQueryParams(criteria)
        val sent = listOfNotNull(
            params.paymentMethod?.let { "pay=$it" },
            params.at?.let { "at=$it" },
            params.arriveBy?.let { "by=$it" },
            params.modes?.let { "modes=$it" },
            params.walking?.let { "walk=$it" },
        ).joinToString("&").ifEmpty { "default" }
        return QuerySpec(
            key = queryKey(OTW, fromId, toId, sent),
            serializer = OtwResult.serializer(),
            policy = when (criteria.departure) {
                Departure.Now -> UntilSlotEnds
                is Departure.At, is Departure.ArriveBy -> QueryPolicy.Fare
            },
        ) { etag ->
            suspend fun ask(at: String?) = service.getOtw(
                fromId = fromId,
                toId = toId,
                paymentMethod = params.paymentMethod,
                at = at,
                modes = params.modes,
                walking = params.walking,
                arriveBy = params.arriveBy,
                ifNoneMatch = etag,
            )
            try {
                ask(params.at)
            } catch (closed: ApiException) {
                val opening = closed.nextServiceAt
                // Leaving at the opening is no answer to a deadline, and the API takes only one of the two.
                if (closed.status != 404 || closed.code != CLOSED || opening == null || params.arriveBy != null) throw closed
                ask(opening)
            }
        }
    }

    override fun trips(fromId: String, toId: String, criteria: JourneyCriteria): Resource<TripAnswer> =
        queries.resource(tripsQuery(fromId, toId, criteria)) { it.toTripAnswer() }

    override suspend fun refresh(fromId: String, toId: String): Refetched =
        queries.refetch(queryKey(OTW, fromId, toId))

    private companion object {

        const val OTW = "otw"

        const val CLOSED = "CLOSED"

        /** Fresh until the end of the departure slot it was fetched in. */
        val UntilSlotEnds = QueryPolicy { fetchedAt ->
            quantiseToSlot(fetchedAt).plus(Duration.ofMinutes(DEPARTURE_SLOT_MINUTES.toLong()))
        }
    }
}
