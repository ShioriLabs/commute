package id.shiorilabs.commute.feature.trip.presentation

import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripChangeStep
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.roundToInt

/** One step of a walk as the timeline draws it: inside a station (a solid rail) or out (dotted) either side of it. */
internal data class WalkRow(
    val step: TripChangeStep,
    val insideBefore: Boolean,
    val insideAfter: Boolean,
    /** Where the rider sets off on foot, which the walker marks: the first walk of a paid corridor's three. */
    val setsOff: Boolean,
)

/** Everything done on this walk. A trip stored before the gates were kept has its exit and how far, at most. */
private fun TripLeg.Transfer.allSteps(): List<TripChangeStep> = steps.ifEmpty {
    listOfNotNull(
        fromExit?.let { TripChangeStep.Gate(out = true, tap = false, door = it) },
        TripChangeStep.Walk(to.name, distanceM, durationS = 0),
    )
}

/** The way out of the station a ride ends at, which its own card shows. A gate with a fee stays with the walk. */
internal fun TripLeg.Transfer.wayOut(): TripChangeStep.Gate? =
    (allSteps().first() as? TripChangeStep.Gate)?.takeIf { it.out && it.fee == null }

/** The walk's own rows: all it takes, less the [wayOut] when a ride comes before it. */
internal fun TripLeg.Transfer.changeRows(afterRide: Boolean): List<WalkRow> {
    val rest = if (afterRide && wayOut() != null) allSteps().drop(1) else allSteps()
    val setsOffAt = rest.indexOfFirst { it is TripChangeStep.Walk }
    var inside = false
    return rest.mapIndexed { index, step ->
        val before = inside
        if (step is TripChangeStep.Gate) inside = !step.out
        WalkRow(step, insideBefore = before, insideAfter = inside, setsOff = index == setsOffAt)
    }
}

/** A walk's minutes, at least one. */
internal fun walkMinutes(durationS: Int): Int = (durationS / 60.0).roundToInt().coerceAtLeast(1)

/** `Rp3.500`, as the trip details print it. */
internal fun rupiah(amount: Int): String =
    "Rp" + DecimalFormat("#,##0", DecimalFormatSymbols(Locale.ROOT).apply { groupingSeparator = '.' }).format(amount)
