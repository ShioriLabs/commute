package id.shiorilabs.commute.feature.station.domain

import org.junit.Assert.assertEquals
import org.junit.Test

/** The web's `amenity-groups.test.ts` and `exit-signs.test.ts`, case for case. */
class AmenityGroupsTest {

    private fun a(type: String, text: String? = null) = Amenity(type, text)

    @Test
    fun `folds the accessible toilet into Toilet as a labelled variant`() {
        assertEquals(
            listOf(
                AmenityGroup(
                    "TOILET", "Toilet", "TOILET",
                    listOf(AmenityVariant(null, false, null), AmenityVariant("Aksesibel", true, null)),
                ),
            ),
            groupAmenities(listOf(a("TOILET"), a("TOILET_ACCESSIBLE"))),
        )
    }

    @Test
    fun `names a lone accessible toilet Toilet, drawn with the plain icon`() {
        val group = groupAmenities(listOf(a("TOILET_ACCESSIBLE"))).first()
        assertEquals("Toilet", group.name)
        assertEquals("TOILET", group.iconType)
        assertEquals(listOf(AmenityVariant("Aksesibel", true, null)), group.variants)
    }

    @Test
    fun `keeps each area with its own qualifier, public area first`() {
        val lift = groupAmenities(listOf(a("ELEVATOR_PAID"), a("ELEVATOR_UNPAID", "Pintu Dr. Saharjo"))).first()
        assertEquals("Lift", lift.name)
        assertEquals(
            listOf(AmenityVariant("Area umum", false, "Pintu Dr. Saharjo"), AmenityVariant("Area berbayar", false, null)),
            lift.variants,
        )
    }

    @Test
    fun `lists only the recorded area, never implying the other is absent`() {
        assertEquals(listOf("Area berbayar"), groupAmenities(listOf(a("ESCALATOR_PAID"))).first().variants.map { it.label })
    }

    @Test
    fun `puts toilet beside the nursing room and escalator beside the lift, left column first`() {
        val groups = groupAmenities(
            listOf(a("PRAYING_ROOM"), a("ELEVATOR_UNPAID"), a("NURSING_ROOM"), a("LOCKERS"), a("ESCALATOR_PAID"), a("TOILET")),
        )
        assertEquals(listOf("Toilet", "Ruang Menyusui", "Eskalator", "Lift", "Mushola", "Loker"), groups.map { it.name })
    }

    @Test
    fun `leaves a half pair in data order instead of next to an empty cell`() {
        val groups = groupAmenities(listOf(a("PRAYING_ROOM"), a("TOILET"), a("ESCALATOR_UNPAID"), a("ELEVATOR_PAID")))
        assertEquals(listOf("Eskalator", "Lift", "Mushola", "Toilet"), groups.map { it.name })
    }

    @Test
    fun `passes other facilities through in their first-seen order`() {
        val groups = groupAmenities(
            listOf(a("PRAYING_ROOM"), a("ESCALATOR_UNPAID"), a("TOILET"), a("ESCALATOR_PAID"), a("LOCKERS", "Dekat pintu A")),
        )
        assertEquals(listOf("Mushola", "Eskalator", "Toilet", "Loker"), groups.map { it.name })
        assertEquals(listOf(AmenityVariant(null, false, "Dekat pintu A")), groups[3].variants)
    }

    private fun sign(text: String, kind: SignKind? = null, stationId: String? = null) = ExitSign(text, kind, stationId)

    @Test
    fun `splits Sudirman pintu A as its board reads, keeping printed order`() {
        val groups = groupExitSigns(
            listOf(
                sign("JXB buy local!"),
                sign("Skate Park Dukuh Atas"),
                sign("Jl. Jenderal Sudirman"),
                sign("Jl. Galunggung"),
                sign("TransJakarta Dukuh Atas", SignKind.BUS, "TJ-1"),
                sign("TransJakarta Galunggung", SignKind.BUS),
                sign("Wisma Indocement"),
            ),
        )
        assertEquals(listOf("Jl. Jenderal Sudirman", "Jl. Galunggung"), groups.streets.map { it.text })
        assertEquals(listOf("JXB buy local!", "Skate Park Dukuh Atas", "Wisma Indocement"), groups.landmarks.map { it.text })
        assertEquals(listOf("TransJakarta Dukuh Atas", "TransJakarta Galunggung"), groups.connections.map { it.text })
    }

    @Test
    fun `reads Jl and Gg as streets, and nothing that merely contains them`() {
        assertEquals(true, isStreetSign(sign("Gg. Kelinci")))
        assertEquals(true, isStreetSign(sign("Jl. Blora")))
        assertEquals(false, isStreetSign(sign("Jalan Kaki")))
        assertEquals(false, isStreetSign(sign("Plaza Jl. Thamrin")))
    }

    @Test
    fun `treats a sign with a kind as a connection even if it reads like a street`() {
        val groups = groupExitSigns(listOf(sign("Jl. Halte Bus", SignKind.BUS)))
        assertEquals(1, groups.connections.size)
        assertEquals(0, groups.streets.size)
    }
}
