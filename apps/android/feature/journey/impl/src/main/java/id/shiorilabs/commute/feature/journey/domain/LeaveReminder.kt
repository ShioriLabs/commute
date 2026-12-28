package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.commuteOf
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.time.JAKARTA
import java.time.Duration
import java.time.Instant

/*
 * When to tell a rider it is nearly time to leave ("Pengingat Berangkat"), with the app closed. All
 * of it is worked out on the device. See `docs/commute-places.md`.
 */

/** How long before leaving the reminder comes. */
val REMIND_LEAD: Duration = Duration.ofMinutes(10)

/** This close to its time a reminder goes out at once: another alarm could only come later. */
private val CLOSE_ENOUGH: Duration = Duration.ofMinutes(2)

/** When to ask again after nothing could be had, neither fresh nor held. */
val REMINDER_RETRY: Duration = Duration.ofMinutes(15)

/** The longest Android holds an inexact alarm back past its time. */
private val MAX_DELAY: Duration = Duration.ofHours(1)

/** An inexact alarm may come late by up to this much of the wait for it. */
private const val DELAY_SHARE = 0.75

/** The way there is worked out from this long before the start: a longer commute isn't reminded of. */
private val OUT_AHEAD: Duration = Duration.ofHours(4)

/** The way home can be worth a reminder only shortly before the end, as nobody leaves before it. */
private val HOME_AHEAD: Duration = Duration.ofMinutes(45)

/** A way home with no train this long after the end isn't waited for. */
private val HOME_KEPT: Duration = Duration.ofHours(2)

/** Past the longest run of days off. */
private const val DAYS_AHEAD = 14L

/** The next commute to remind of, first looked into at [checkFrom]. */
data class DueReminder(val commute: NextCommute, val checkFrom: Instant) {

    /** Names this one commute, to remind of it once. */
    val key: String get() = "${commute.direction}:${commute.at.epochSecond}"
}

/** The first commute still ahead whose direction the rider wants reminding of, other than those [done]. */
fun nextReminder(now: Instant, places: CommutePlaces, done: Set<String>): DueReminder? {
    if (!places.remindOut && !places.remindHome) return null
    if (commuteOf(places, CommuteDirection.OUT) == null) return null
    val shift = Duration.ofMinutes(shiftOf(places).toLong())
    val yesterday = now.atZone(JAKARTA).toLocalDate().minusDays(1)
    return (0..DAYS_AHEAD + 1).asSequence()
        .map(yesterday::plusDays)
        .filter { worksOn(it, places) }
        .flatMap { day ->
            val start = day.atStartOfDay(JAKARTA).toInstant().plusMinutes(places.startsAt)
            val end = start + shift
            sequence {
                if (places.remindOut && now < start) {
                    yield(DueReminder(NextCommute(CommuteDirection.OUT, start), start - OUT_AHEAD - MAX_DELAY))
                }
                if (places.remindHome && now < end + HOME_KEPT) {
                    yield(DueReminder(NextCommute(CommuteDirection.HOME, end), end - HOME_AHEAD - MAX_DELAY))
                }
            }
        }
        .firstOrNull { it.key !in done }
}

/** What to do about a [DueReminder] now. */
sealed interface ReminderStep {

    /** Say so. [boardsAt] is null when a bus comes first; [leaveAt] is then when they can go. */
    data class Remind(val leaveAt: Instant, val boardsAt: Instant?, val approx: Boolean, val plan: LeavePlan) : ReminderStep

    /** Not yet: come back by [until]. */
    data class Wait(val until: Instant) : ReminderStep

    /** Nothing to remind of: too late, or nothing runs. */
    data object Skip : ReminderStep
}

/** [stale] is an answer that couldn't be refreshed, so its times may have moved. */
fun reminderStep(now: Instant, commute: NextCommute, trip: LeaveTrip, stale: Boolean): ReminderStep {
    if (trip.missed || trip.late || trip.resumesAt != null) return ReminderStep.Skip
    val plan = trip.plan
    // On the way there only the deadline's own answer says when to leave.
    if (plan == null || (commute.direction == CommuteDirection.OUT && trip.departure !is Departure.ArriveBy)) {
        return if (trip.answered) ReminderStep.Skip else ReminderStep.Wait(now + REMINDER_RETRY)
    }
    val leaveAt = plan.leaveAt ?: commute.at
    val remindAt = leaveAt - REMIND_LEAD
    return when {
        now > leaveAt -> ReminderStep.Skip
        now >= remindAt - CLOSE_ENOUGH -> ReminderStep.Remind(leaveAt, plan.boardsAt, plan.approx || stale, plan)
        else -> ReminderStep.Wait(remindAt)
    }
}

/**
 * What to set an inexact alarm for so that it comes by [until] even when it comes as late as Android
 * allows. It can come well before, and is then set again for what is left.
 */
fun alarmFor(now: Instant, until: Instant): Instant {
    val wait = Duration.between(now, until)
    if (wait <= Duration.ZERO) return now
    val scaled = Duration.ofMillis((wait.toMillis() / (1 + DELAY_SHARE)).toLong())
    return maxOf(now + scaled, until - MAX_DELAY)
}
