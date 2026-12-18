package id.shiorilabs.commute.core.constants

/**
 * Naming-rights sponsors, by the exact sponsored display name: the web's `STATION_SPONSORS`
 * (`apps/constants`). Exact names, not a suffix list: sponsor words are also plain place names
 * ("Menara Astra", "Graha Mandiri", "Museum Bank Indonesia"). An unlisted name stays whole. Matched
 * ignoring case; the sponsor displays as written here (feeds say "Astra").
 */
val STATION_SPONSORS: Map<String, String> = mapOf(
    // MRT Jakarta
    "Lebak Bulus Bank Syariah Indonesia" to "Bank Syariah Indonesia",
    "Fatmawati Indomaret" to "Indomaret",
    "Cipete Raya TUKU" to "TUKU",
    "Blok A Visa" to "Visa",
    "Blok M BCA" to "BCA",
    "Senayan Mastercard" to "Mastercard",
    "Istora Mandiri" to "Mandiri",
    "Setiabudi Astra" to "Astra",
    "Dukuh Atas BNI" to "BNI",
    "Bundaran HI Bank Jakarta" to "Bank Jakarta",
    // TransJakarta
    "Bundaran HI ASTRA" to "ASTRA",
    "Petukangan D'MASIV" to "D'MASIV",
    "Setiabudi Integritas" to "Integritas",
    "Grogol Grab" to "Grab", // planned
    "Widya Chandra Telkomsel" to "Telkomsel",
    "Senayan Bank Jakarta" to "Bank Jakarta",
    "Swadarma ParagonCorp" to "ParagonCorp",
    "Senen TOYOTA Rangga" to "TOYOTA Rangga",
    "Pancoran bank bjb" to "bank bjb", // in the data, not on the 2026-12-08 roster
    // LRT Jakarta and LRT Jabodebek
    "Dukuh Atas Bank Syariah Indonesia" to "Bank Syariah Indonesia",
    "Kuningan Visa" to "Visa", // planned
    "Boulevard Utara Summarecon Mall" to "Summarecon Mall",
)

private val SPONSORS_BY_NAME: Map<String, String> =
    STATION_SPONSORS.entries.associate { (full, sponsor) -> full.lowercase() to sponsor }

/**
 * "Dukuh Atas Bank Syariah Indonesia" → ("Dukuh Atas", "Bank Syariah Indonesia"): the web's
 * `splitSponsor`. Split only when the sponsor is longer than [maxSponsorLength]; otherwise, or when
 * the name is not listed, the whole name and null.
 */
fun splitSponsor(fullName: String, maxSponsorLength: Int = 8): Pair<String, String?> {
    val sponsor = SPONSORS_BY_NAME[fullName.lowercase()]
    if (
        sponsor == null ||
        sponsor.length <= maxSponsorLength ||
        !fullName.lowercase().endsWith(" ${sponsor.lowercase()}")
    ) {
        return fullName to null
    }
    return fullName.dropLast(sponsor.length + 1) to sponsor
}
