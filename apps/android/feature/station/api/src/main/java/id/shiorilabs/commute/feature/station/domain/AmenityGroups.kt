package id.shiorilabs.commute.feature.station.domain

import id.shiorilabs.commute.core.constants.AMENITY_LABELS

/*
 * Facilities folded for display, the web's `utils/amenity-groups.ts`: a toilet and an accessible
 * toilet are one toilet, and an escalator in the public area and one in the paid area are one
 * escalator. The tile names the facility once and lists what each variant adds underneath.
 *
 * Display only. Only what is recorded is listed: a lift present only in the paid area shows "Area
 * berbayar" and nothing more, since a missing amenity means unknown, not absent.
 */

/** One recorded variant of a facility. */
data class AmenityVariant(
    /** "Aksesibel", "Area umum", "Area berbayar"; null for the plain variant. */
    val label: String?,
    /** Signs the label with the wheelchair mark. */
    val accessible: Boolean,
    /** The record's own qualifier ("Pintu Dr. Saharjo"), kept with its variant. */
    val text: String?,
)

/**
 * One tile. [iconType] is the plain variant's, so a merged toilet is drawn as a toilet rather than
 * as the accessible one.
 */
data class AmenityGroup(val key: String, val name: String, val iconType: String, val variants: List<AmenityVariant>)

private data class Fold(val key: String, val name: String, val iconType: String, val label: String?, val accessible: Boolean, val order: Int)

private val FOLDS = mapOf(
    "TOILET" to Fold("TOILET", "Toilet", "TOILET", null, false, 0),
    "TOILET_ACCESSIBLE" to Fold("TOILET", "Toilet", "TOILET", "Aksesibel", true, 1),
    "ESCALATOR_UNPAID" to Fold("ESCALATOR", "Eskalator", "ESCALATOR_UNPAID", "Area umum", false, 0),
    "ESCALATOR_PAID" to Fold("ESCALATOR", "Eskalator", "ESCALATOR_UNPAID", "Area berbayar", false, 1),
    "ELEVATOR_UNPAID" to Fold("ELEVATOR", "Lift", "ELEVATOR_UNPAID", "Area umum", false, 0),
    "ELEVATOR_PAID" to Fold("ELEVATOR", "Lift", "ELEVATOR_UNPAID", "Area berbayar", false, 1),
)

/** Groups in the order their first member appears; variants in fixed order. */
fun groupAmenities(amenities: List<Amenity>): List<AmenityGroup> {
    data class Building(val key: String, val name: String, val iconType: String, val variants: MutableList<AmenityVariant>, val orders: MutableList<Int>)

    val groups = LinkedHashMap<String, Building>()
    for (amenity in amenities) {
        val fold = FOLDS[amenity.type]
            ?: Fold(amenity.type, AMENITY_LABELS[amenity.type] ?: amenity.type, amenity.type, null, false, 0)
        val group = groups.getOrPut(fold.key) { Building(fold.key, fold.name, fold.iconType, mutableListOf(), mutableListOf()) }
        // Insert by order so "Area umum" leads whatever order the data lists them.
        val at = group.orders.indexOfFirst { it > fold.order }
        val index = if (at == -1) group.orders.size else at
        group.orders.add(index, fold.order)
        group.variants.add(index, AmenityVariant(fold.label, fold.accessible, amenity.text?.ifEmpty { null }))
    }
    return pairRows(groups.values.map { AmenityGroup(it.key, it.name, it.iconType, it.variants.toList()) })
}

/*
 * Related facilities share a row of the two-column grid: a rider looking for a toilet with a baby
 * is looking for the nursing room too, and someone avoiding stairs reads escalator and lift
 * together. A row only holds if the pair starts in the left column, so complete pairs lead and
 * everything else follows in data order. A pair with one half missing is not a pair.
 */
private val ROW_PAIRS = listOf("TOILET" to "NURSING_ROOM", "ESCALATOR" to "ELEVATOR")

private fun pairRows(groups: List<AmenityGroup>): List<AmenityGroup> {
    val byKey = groups.associateBy { it.key }
    val lead = ROW_PAIRS.flatMap { (left, right) ->
        val a = byKey[left]
        val b = byKey[right]
        if (a != null && b != null) listOf(a, b) else emptyList()
    }
    val placed = lead.map { it.key }.toSet()
    return lead + groups.filter { it.key !in placed }
}
