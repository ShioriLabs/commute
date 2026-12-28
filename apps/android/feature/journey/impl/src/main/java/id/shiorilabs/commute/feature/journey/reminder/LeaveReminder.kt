package id.shiorilabs.commute.feature.journey.reminder

import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.query.Query
import id.shiorilabs.commute.core.query.di.ApplicationScope
import id.shiorilabs.commute.core.query.toUIState
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.DueReminder
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.LeaveTrip
import id.shiorilabs.commute.feature.journey.domain.REMINDER_RETRY
import id.shiorilabs.commute.feature.journey.domain.ReminderStep
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.domain.alarmFor
import id.shiorilabs.commute.feature.journey.domain.boardsAtOf
import id.shiorilabs.commute.core.datastore.commuteOf
import id.shiorilabs.commute.feature.journey.domain.leaveTripOf
import id.shiorilabs.commute.feature.journey.domain.minusMinutes
import id.shiorilabs.commute.feature.journey.domain.nextReminder
import id.shiorilabs.commute.feature.journey.domain.reminderStep
import id.shiorilabs.commute.feature.journey.presentation.savedroute.homeRouteCriteria
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute
import id.shiorilabs.commute.feature.trip.TripController
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Clock
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/** The one alarm behind the reminders. */
interface ReminderAlarm {
    fun set(at: Instant)
    fun cancel()
}

/** Shows a reminder. */
interface ReminderNotice {
    fun show(reminder: ReminderStep.Remind, route: Route.Trip)
}

/**
 * "Pengingat Berangkat": each alarm works out again when to leave, then reminds the rider or sets the
 * next one, nearer the time. Home and work stay on the device: only a route search goes out, as the
 * card on home does.
 */
@Singleton
class LeaveReminder @Inject constructor(
    private val places: CommutePlacesRepository,
    private val farePreferences: FarePreferencesRepository,
    private val journeys: JourneyRepository,
    private val trips: TripController,
    private val alarm: ReminderAlarm,
    private val notice: ReminderNotice,
    private val clock: Clock,
    @param:ApplicationScope private val scope: CoroutineScope,
) {

    /** An alarm, a changed setting and the app opening can all come at once. */
    private val mutex = Mutex()

    /** Sets the alarm now and whenever the commute or its saved pairs change. Call once. */
    fun start() {
        scope.launch {
            places.commute.collectLatest {
                try {
                    check()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    // Opening the app can't fail over a reminder. The retry set first still stands.
                }
            }
        }
    }

    /** Reminds the rider if it is time, and sets the alarm for whatever comes next. */
    suspend fun check() = mutex.withLock {
        // An update starts here, by its broadcast, before the app is opened.
        places.backOnce()
        while (true) {
            val stored = places.commute.first()
            val now = clock.instant()
            val due = stored?.let { nextReminder(now, it, places.reminded.first()) }
            if (due == null) {
                alarm.cancel()
                return@withLock
            }
            if (now < due.checkFrom) {
                alarm.set(due.checkFrom)
                return@withLock
            }
            // Before asking anything, in case the process doesn't live to see the answer.
            alarm.set(now + REMINDER_RETRY)
            val asked = ask(due, stored, now)
            when (val step = reminderStep(clock.instant(), due.commute, asked.trip, asked.stale)) {
                is ReminderStep.Wait -> {
                    alarm.set(alarmFor(clock.instant(), step.until))
                    return@withLock
                }

                is ReminderStep.Remind -> {
                    // On the way already: nothing to remind of.
                    val running = trips.awaitActive() != null
                    withContext(NonCancellable) {
                        if (!running) notice.show(step, asked.routeOf(step))
                        places.setReminded(due.key)
                    }
                }

                ReminderStep.Skip -> places.setReminded(due.key)
            }
        }
    }

    private class Asked(
        val fromId: String,
        val toId: String,
        val criteria: JourneyCriteria,
        val trip: LeaveTrip,
        val stale: Boolean,
    ) {
        fun routeOf(step: ReminderStep.Remind): Route.Trip = tripRoute(
            fromId = fromId,
            toId = toId,
            journey = step.plan.journey,
            criteria = criteria.copy(departure = trip.departure ?: Departure.Now),
            boardsAt = step.boardsAt ?: boardsAtOf(step.plan.journey),
        )
    }

    private suspend fun ask(due: DueReminder, places: CommutePlaces, now: Instant): Asked {
        val (direction, at) = due.commute
        val commute = checkNotNull(commuteOf(places, direction))
        val criteria = farePreferences.criteria.first().homeRouteCriteria(now)
        val answers = mutableMapOf<Departure, Query<TripAnswer>>()
        // Past the end the card moves on to what leaves now. A reminder is of the first trip after the
        // end only: once that has gone, the rider has too, or is staying on.
        val asOf = if (direction == CommuteDirection.HOME) minOf(now, at.minusSeconds(1)) else now
        fun trip() = leaveTripOf(
            now = asOf,
            minutes = commute.minutes,
            arriveBy = at.takeIf { direction == CommuteDirection.OUT }?.minusMinutes(commute.minutesAfter),
            leaveFrom = at.takeIf { direction == CommuteDirection.HOME },
            answerOf = { answers[it]?.toUIState() ?: UIState.Loading },
        )
        withTimeoutOrNull(ANSWER_WAIT_MILLIS) {
            while (true) {
                // On the way there, what leaves now is no use to a reminder: only the deadline is asked for.
                val next = trip().asks.firstOrNull {
                    it !in answers && (direction == CommuteDirection.HOME || it is Departure.ArriveBy)
                } ?: break
                val asked = journeys.trips(commute.fromId, commute.toId, criteria.copy(departure = next))
                asked.observe().first { query ->
                    // An answer held from before counts until a fresh one is in, as one that is old.
                    answers[next] = query
                    !query.isFetching && (query.data != null || query.failure != null)
                }
            }
        }
        val trip = trip()
        val used = trip.departure?.let(answers::get)
        return Asked(commute.fromId, commute.toId, criteria, trip, stale = used != null && (used.isOutdated || used.isFetching))
    }

    private companion object {

        /** Under a broadcast's allowance, for all that is asked together. */
        const val ANSWER_WAIT_MILLIS = 20_000L
    }
}
