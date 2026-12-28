package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.constants.HOLIDAYS
import id.shiorilabs.commute.core.datastore.CommutePlaces
import id.shiorilabs.commute.core.time.JAKARTA
import java.time.Duration
import java.time.Instant
import java.time.LocalDate

/*
 * Which way the rider commutes next: a port of the web's `utils/commute-places.ts`.
 */

/** [OUT] is from home to the other place. */
enum class CommuteDirection {
    OUT,
    HOME,
    ;

    val other: CommuteDirection get() = if (this == OUT) HOME else OUT
}

/** [at] is when to be there ([CommuteDirection.OUT]), or when they can leave ([CommuteDirection.HOME]). */
data class NextCommute(val direction: CommuteDirection, val at: Instant)

/** The trip, with the minutes at each end. */
data class Commute(
    val fromId: String,
    val toId: String,
    /** To the first station's platform. */
    val minutes: Int,
    /** From the last station. */
    val minutesAfter: Int,
)

private const val DAY = 24 * 60

/** How long after the start a late rider still sees the way there. */
private const val LATE_GRACE = 60

/** From the start to the end, in minutes: a whole day when they are the same. */
internal fun shiftOf(places: CommutePlaces): Int =
    Math.floorMod(places.endsAt - places.startsAt, DAY).takeIf { it > 0 } ?: DAY

/** Whether they go on [day], which is the one the start falls on. */
internal fun worksOn(day: LocalDate, places: CommutePlaces): Boolean =
    day.dayOfWeek in places.days && (places.holidays || day.toString() !in HOLIDAYS)

/**
 * Which way the rider goes next, by Jakarta time. Turns [CommuteDirection.OUT] again halfway through
 * the time off, so night shifts work too. Null when that shift starts on a day off.
 */
fun nextCommute(now: Instant, places: CommutePlaces): NextCommute? {
    val minute = Math.floorDiv(now.epochSecond, 60L)
    val local = now.atZone(JAKARTA)
    val sinceStart = Math.floorMod(local.hour * 60 + local.minute - places.startsAt, DAY)
    val shift = shiftOf(places)
    fun at(minutesFromStart: Int): Instant = Instant.ofEpochSecond((minute - sinceStart + minutesFromStart) * 60)
    // Doubled, so an odd time off keeps its half minute.
    val ahead = 2 * sinceStart >= shift + DAY
    val startAt = at(if (ahead) DAY else 0)
    val startDay = startAt.atZone(JAKARTA).toLocalDate()
    return when {
        !worksOn(startDay, places) -> null
        ahead || 2 * sinceStart < minOf(2 * LATE_GRACE, shift) -> NextCommute(CommuteDirection.OUT, startAt)
        else -> NextCommute(CommuteDirection.HOME, at(shift))
    }
}

/** Null until both places are set, to two stations. */
fun commuteOf(places: CommutePlaces, direction: CommuteDirection): Commute? {
    val home = places.home ?: return null
    val other = places.other ?: return null
    if (places.isSameStation) return null
    val (start, end) = if (direction == CommuteDirection.OUT) home to other else other to home
    return Commute(start.stationId, end.stationId, start.minutes, end.minutes)
}

internal fun Instant.minusMinutes(minutes: Int): Instant = minus(Duration.ofMinutes(minutes.toLong()))

internal fun Instant.plusMinutes(minutes: Int): Instant = plus(Duration.ofMinutes(minutes.toLong()))
