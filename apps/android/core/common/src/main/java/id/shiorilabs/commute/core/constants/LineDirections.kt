package id.shiorilabs.commute.core.constants

/**
 * A hand-named direction on a line, the web's `LineDirection` (`apps/constants`).
 *
 * @property through when set, the departure must also run through (or be "via") one of these stops.
 * @property showWithinMinutes occasional services: show only when the next train is within this
 *   many minutes.
 */
data class LineDirection(
    val name: String,
    val termini: List<String>,
    val through: List<String>? = null,
    val showWithinMinutes: Int? = null,
)

/**
 * Hand-named directions per line, for compact departure cards. A departure takes the direction
 * whose termini hold its boundFor. Loop lines vary by station ([LINE_DIRECTION_SECTIONS]). Unlisted
 * lines fall back to listing their termini.
 */
val LINE_DIRECTIONS: Map<String, List<LineDirection>> = mapOf(
    "KCI:A" to listOf(
        LineDirection("Bandara Soekarno-Hatta", listOf("Bandara Soekarno-Hatta")),
        LineDirection("Manggarai & Bogor", listOf("BNI City", "Manggarai", "Bogor")),
    ),
    "KCI:B" to listOf(
        LineDirection("Jakarta Kota", listOf("Jakarta Kota", "Manggarai")),
        LineDirection("Bogor & Nambo", listOf("Depok", "Citayam", "Bogor", "Nambo")),
    ),
    "KCI:R" to listOf(
        LineDirection("Tanah Abang", listOf("Tanah Abang")),
        LineDirection(
            "Serpong, Parung Panjang & Rangkasbitung",
            listOf("Serpong", "Parung Panjang", "Tigaraksa", "Maja", "Rangkasbitung"),
        ),
    ),
    "KCI:T" to listOf(
        LineDirection("Tangerang", listOf("Tangerang")),
        LineDirection("Duri", listOf("Duri")),
    ),
    "KCI:TP" to listOf(
        LineDirection("Tanjung Priok", listOf("Tanjung Priok")),
        LineDirection("Jakarta Kota", listOf("Jakarta Kota")),
    ),
)

private val C_EAST = LineDirection("Bekasi & Cikarang", listOf("Bekasi", "Cikarang", "Tambun"))

/** One stretch of a loop line whose stations share a set of directions. */
data class LineDirectionSection(val stations: List<String>, val directions: List<LineDirection>)

/**
 * Station-dependent directions for loop lines. A station listed in a section uses that section; any
 * other station on the line uses [LINE_DIRECTIONS].
 */
val LINE_DIRECTION_SECTIONS: Map<String, List<LineDirectionSection>> = mapOf(
    "KCI:C" to listOf(
        // The lollipop stick, plus Matraman
        LineDirectionSection(
            stations = listOf("CKR", "TLM", "CIT", "TB", "BKST", "BKS", "KRI", "CUK", "KLDB", "BUA", "KLD", "MTR"),
            directions = listOf(
                LineDirection("Kampung Bandan", listOf("Kampung Bandan", "Angke", "Manggarai", "Jakarta Kota")),
                C_EAST,
            ),
        ),
        LineDirectionSection(
            stations = listOf("JNG"),
            directions = listOf(
                LineDirection(
                    "Manggarai & Kampung Bandan",
                    listOf("Kampung Bandan", "Angke", "Manggarai"),
                    through = listOf("Manggarai"),
                ),
                LineDirection(
                    "Pasar Senen & Kampung Bandan",
                    listOf("Kampung Bandan", "Jakarta Kota"),
                    through = listOf("Pasar Senen", "Kramat"),
                ),
                C_EAST,
            ),
        ),
        LineDirectionSection(
            stations = listOf("MRI", "SUD", "SUDB", "THB", "DU"),
            directions = listOf(
                LineDirection("Kampung Bandan", listOf("Kampung Bandan", "Angke")),
                C_EAST.copy(termini = C_EAST.termini + "Manggarai"),
            ),
        ),
        LineDirectionSection(
            stations = listOf("AK", "KPB", "RJW"),
            directions = listOf(
                LineDirection(
                    "Manggarai, Bekasi & Cikarang",
                    C_EAST.termini + "Manggarai",
                    through = listOf("Duri", "Tanah Abang", "Manggarai"),
                ),
                LineDirection(
                    "Pasar Senen, Bekasi & Cikarang",
                    C_EAST.termini,
                    through = listOf("Pasar Senen", "Kramat"),
                ),
                // Half Racket and the few Full Racket trips that end here (the API shows continuing
                // Full Racket trains by their onward terminus)
                LineDirection("Kampung Bandan", listOf("Kampung Bandan")),
                LineDirection("Jakarta Kota", listOf("Jakarta Kota"), showWithinMinutes = 60),
            ),
        ),
        LineDirectionSection(
            stations = listOf("KMO", "PSE", "GST", "KMT", "POK"),
            directions = listOf(
                LineDirection("Kampung Bandan", listOf("Kampung Bandan", "Jakarta Kota")),
                C_EAST,
            ),
        ),
    ),
)

/** The directions a [line] key reads under at [stationCode]: its section's, else the line's. */
fun lineDirectionsAt(line: String, stationCode: String? = null): List<LineDirection> {
    val section = stationCode?.let { code -> LINE_DIRECTION_SECTIONS[line]?.find { code in it.stations } }
    return section?.directions ?: LINE_DIRECTIONS[line].orEmpty()
}

/**
 * Lines listed last at a station, keyed `OPERATOR:STATION`: thin or non-revenue service there that
 * would otherwise crowd out the main line.
 */
val DEPRIORITIZED_LINES: Map<String, List<String>> = mapOf(
    // Only late-night sapu jagat runs and repositioning trips
    "KCI:JAKK" to listOf("KCI:C"),
)

/** Moves a station's [DEPRIORITIZED_LINES] to the end, keeping the rest in order (the web's). */
fun <T> deprioritizeLines(items: List<T>, keyOf: (T) -> String, operator: String?, stationCode: String?): List<T> {
    val last = if (operator != null && stationCode != null) {
        DEPRIORITIZED_LINES["$operator:${stationCode.uppercase()}"]
    } else {
        null
    } ?: return items.toList()
    return items.filter { keyOf(it) !in last } + items.filter { keyOf(it) in last }
}
