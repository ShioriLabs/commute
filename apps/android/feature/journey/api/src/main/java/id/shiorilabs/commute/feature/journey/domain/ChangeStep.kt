package id.shiorilabs.commute.feature.journey.domain

/** One thing the rider does between two rides, or before the first and after the last. */
sealed interface ChangeStep {

    /**
     * A station's gates, [out] of it or in. [tap] false is a way through that takes none; [door] is
     * the signed exit, where it is on record.
     */
    data class Gate(val out: Boolean, val tap: Boolean, val door: ExitDoor? = null, val fee: Fee? = null) : ChangeStep

    /** On foot. [from] and [to] are one station inside a paid corridor. [distanceM] is 0 where nobody has measured. */
    data class Walk(val from: JourneyStop, val to: JourneyStop, val distanceM: Int, val durationS: Int) : ChangeStep

    /** Across the station's tracks to the platform. */
    data class Cross(val via: CrossingVia, val platformCode: String?) : ChangeStep
}

/** A station's exit as its board prints it: `B`, and the street or landmark it opens onto. */
data class ExitDoor(val ref: String, val name: String? = null)

/** What passing through a station's gates costs, on top of the rides. */
data class Fee(val fare: Int, val label: String)
