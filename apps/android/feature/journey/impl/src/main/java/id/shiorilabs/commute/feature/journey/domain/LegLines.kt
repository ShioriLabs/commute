package id.shiorilabs.commute.feature.journey.domain

/** Stand-in for a line key the dictionary does not know yet: grey reads as "unknown line". */
const val LINE_COLOR_FALLBACK = "#888888"

/** One line as the journey cards draw it. */
data class LegLine(
    /** `OPERATOR:CODE`. */
    val key: String,
    /** The bare code a roundel shows. */
    val code: String,
    val name: String,
    /** `#RRGGBB`. */
    val color: String,
    val headsign: String?,
)
