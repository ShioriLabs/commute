package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.time.JAKARTA
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/*
 * Departure times on the grid the API's cache can tell apart: a port of the web's
 * `utils/departure-time.ts`. Times between slot boundaries are not a finer answer, just the same
 * answer under a colder key, so everything here works in whole slots.
 *
 * Jakarta's wall clock throughout, as every other clock in the app is: a rider abroad planning a
 * Jakarta trip reads the times off Jakarta's platform signs.
 */

/** How many days ahead the picker offers, today included. */
private const val DAYS_OFFERED = 7L

/** What the picked time means: when to leave, or when to be there. The web's `TimeMode`. */
enum class TimeMode(
    /** Minutes between the times on offer. */
    val stepMinutes: Int,
) {
    DEPART(DEPARTURE_SLOT_MINUTES),
    ARRIVE(ARRIVAL_SLOT_MINUTES),
    ;

    fun at(instant: Instant): Departure = when (this) {
        DEPART -> Departure.At(instant)
        ARRIVE -> Departure.ArriveBy(instant)
    }
}

val Departure.mode: TimeMode get() = if (this is Departure.ArriveBy) TimeMode.ARRIVE else TimeMode.DEPART

/** The picked time; `null` for "now", which follows the clock. */
val Departure.pickedAt: Instant?
    get() = when (this) {
        Departure.Now -> null
        is Departure.At -> instant
        is Departure.ArriveBy -> instant
    }

private val INDONESIAN = Locale.forLanguageTag("id-ID")

private val CLOCK_FORMAT = DateTimeFormatter.ofPattern("HH.mm")

/** `Sen, 14 Sep`, as the web's `toLocaleDateString('id-ID', …)` reads. */
private val DAY_FORMAT = DateTimeFormatter.ofPattern("EEE, d MMM", INDONESIAN)

/**
 * The slot [instant] falls in, floored: a time must never key to a slot that has not started, or a
 * rider asking for 08.39 is quoted the 08.40 departures.
 */
fun quantiseToSlot(instant: Instant, stepMinutes: Int = DEPARTURE_SLOT_MINUTES): Instant {
    val time = instant.atZone(JAKARTA).truncatedTo(ChronoUnit.MINUTES)
    return time.withMinute(time.minute / stepMinutes * stepMinutes).toInstant()
}

/** Where the arrival picker starts: the next half hour, as "now" is no deadline. */
fun nextHalfHour(now: Instant): Instant = quantiseToSlot(now, HALF_HOUR).plus(Duration.ofMinutes(HALF_HOUR.toLong()))

private const val HALF_HOUR = 30

/** The hours a wheel offers. */
val DEPARTURE_HOURS: List<Int> = (0..23).toList()

/** The minutes a wheel offers: slot boundaries only, so the wheel never shows a time it floors. */
fun minutesFor(mode: TimeMode): List<Int> = (0 until 60 step mode.stepMinutes).toList()

/** A day plus a wall-clock time, as the instant the query carries. */
fun composeDeparture(day: LocalDate, hour: Int, minute: Int): Instant =
    day.atTime(LocalTime.of(hour, minute)).atZone(JAKARTA).toInstant()

/**
 * The same departure moved by whole slots. Nudging from "now" starts at the current slot, which is
 * what "now" already means to the cache.
 */
fun shiftBySlot(departure: Departure, slots: Int, now: Instant): Instant {
    val step = departure.mode.stepMinutes
    return quantiseToSlot(departure.pickedAt ?: now, step).plus(Duration.ofMinutes(step.toLong() * slots))
}

/** Today and the next few days. */
fun departureDays(now: Instant): List<LocalDate> {
    val today = now.atZone(JAKARTA).toLocalDate()
    return (0 until DAYS_OFFERED).map { today.plusDays(it) }
}

/** "Hari ini", "Besok", else a short date: past tomorrow, nobody counts in days. */
fun formatDepartureDay(day: LocalDate, now: Instant): String {
    val today = now.atZone(JAKARTA).toLocalDate()
    return when (ChronoUnit.DAYS.between(today, day)) {
        0L -> "Hari ini"
        1L -> "Besok"
        else -> day.format(DAY_FORMAT)
    }
}

/**
 * The departure chip's face. "Now" is a mode, so it reads as a word; a picked time names its day
 * only when that is not today, and a deadline says it is one: "Tiba besok 08.30".
 */
fun formatDepartureLabel(departure: Departure, now: Instant): String {
    val at = departure.pickedAt?.atZone(JAKARTA) ?: return "Sekarang"
    val clock = at.format(CLOCK_FORMAT)
    val label = if (at.toLocalDate() == now.atZone(JAKARTA).toLocalDate()) clock else "${formatDepartureDay(at.toLocalDate(), now)} $clock"
    return if (departure is Departure.ArriveBy) "Tiba " + label.replace("Besok", "besok") else label
}

/**
 * Whether a picked departure has been overtaken by the clock. Checked against the slot, so the
 * current slot stays good until it ends.
 */
fun isStaleDeparture(departure: Departure, now: Instant): Boolean =
    departure.pickedAt?.let { it < quantiseToSlot(now, departure.mode.stepMinutes) } ?: false

/**
 * How long until a picked departure goes stale: the end of its own slot. At least a second, so a
 * boundary case can never schedule into the past and spin. `null` for "now", which never does.
 */
fun untilDepartureStale(departure: Departure, now: Instant): Duration? = departure.pickedAt?.let { picked ->
    val slotEnd = picked.plus(Duration.ofMinutes(departure.mode.stepMinutes.toLong()))
    Duration.between(now, slotEnd).coerceAtLeast(Duration.ofSeconds(1))
}
