package id.shiorilabs.commute.feature.station.domain

import id.shiorilabs.commute.core.constants.LineDirection
import id.shiorilabs.commute.core.constants.lineDirectionsAt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The web's `line-card/compact.test.ts`, case for case. */
class CompactDirectionsTest {

    private val identity: (Int) -> Long = { it.toLong() }

    private fun dep(minute: Int, trip: String? = null) = Departure(trip, minute)

    private fun dest(
        boundFor: String,
        via: String? = null,
        departures: List<Departure>,
        over: Boolean = false,
        restart: Departure? = null,
    ) = UpcomingDestination(boundFor, via, departures, over, restart)

    private fun group(key: String, label: List<String>, platformCode: String?, vararg destinations: UpcomingDestination) =
        UpcomingGroup(key, label, platformCode, destinations.toList())

    private val cakung = listOf(
        group(
            "east", listOf("Bekasi", "Cikarang"), "1/2",
            dest("Cikarang", departures = listOf(dep(1270))),
            dest("Tambun", departures = listOf(dep(1200)), over = true, restart = dep(345)),
            dest("Bekasi", departures = listOf(dep(1258))),
        ),
        group(
            "west-mri", listOf("Manggarai", "BNI City"), "3/4",
            dest("Kampung Bandan", "Manggarai", listOf(dep(1264))),
            dest("Angke", departures = listOf(dep(1300))),
        ),
        group(
            "west-pse", listOf("Kramat", "Pasar Senen"), "3/4",
            dest("Kampung Bandan", departures = listOf(dep(1290))),
        ),
    )

    @Test
    fun `merges groups sharing a platform and lists the next trains in time order`() {
        val result = compactDirections(cakung, identity)
        assertEquals(2, result.size)
        assertEquals("1/2", result[0].platformCode)
        assertTrue(result[0].multi)
        assertEquals(listOf("Bekasi", "Cikarang"), result[0].departures.map { it.boundFor })
        assertEquals("Kampung Bandan & Angke", result[1].label)
        assertEquals("Bekasi, Cikarang & Tambun", result[0].label)
        assertEquals(
            listOf(Triple("Kampung Bandan", "Manggarai", 1264), Triple("Kampung Bandan", null, 1290), Triple("Angke", null, 1300)),
            result[1].departures.map { Triple(it.boundFor, it.via, it.departure.minute) },
        )
    }

    @Test
    fun `collapses a fully ended direction to its earliest restart, sorted last`() {
        val groups = listOf(
            group(
                "a", listOf("Bogor"), "1",
                dest("Bogor", departures = listOf(dep(1400)), over = true, restart = dep(300)),
                dest("Depok", departures = listOf(dep(1380)), over = true, restart = dep(280)),
            ),
            group("b", listOf("Jakarta Kota"), "2", dest("Jakarta Kota", departures = listOf(dep(1410)))),
        )
        val result = compactDirections(groups, identity)
        assertEquals("platform:2", result[0].key)
        assertFalse(result[0].multi)
        assertEquals(emptyList<CompactDeparture>(), result[1].departures)
        assertEquals(CompactEnded(boundFor = null, restart = dep(280), last = dep(1400)), result[1].ended)
    }

    @Test
    fun `shows one train for a single terminus and caps several at three`() {
        val departures = listOf(dep(1), dep(2), dep(3), dep(4))
        val single = compactDirections(listOf(group("s", listOf("A"), "1", dest("A", departures = departures))), identity)
        assertEquals(1, single[0].departures.size)
        val many = compactDirections(
            listOf(group("m", listOf("A"), "1", dest("A", departures = departures), dest("B", departures = listOf(dep(0))))),
            identity,
        )
        assertEquals(listOf(0, 1, 2), many[0].departures.map { it.departure.minute })
    }

    @Test
    fun `collapses to one row when the next trains share a terminus`() {
        val result = compactDirections(
            listOf(
                group(
                    "b", listOf("Depok", "Bogor"), "11/12",
                    dest("Bogor", departures = listOf(dep(1), dep(2), dep(3))),
                    dest("Depok", departures = listOf(dep(9))),
                ),
            ),
            identity,
        )
        assertTrue(result[0].multi)
        assertEquals("Depok & Bogor", result[0].label)
        assertEquals(listOf(1), result[0].departures.map { it.departure.minute })
    }

    @Test
    fun `keeps groups without a platform separate`() {
        val groups = listOf(
            group("x", listOf("A"), null, dest("A", departures = listOf(dep(10)))),
            group("y", listOf("B"), null, dest("B", departures = listOf(dep(5)))),
        )
        assertEquals(listOf("group:y", "group:x"), compactDirections(groups, identity).map { it.key })
    }

    @Test
    fun `shortStationName abbreviates signage words wherever they start a word`() {
        assertEquals("Kp. Bandan", shortStationName("Kampung Bandan"))
        assertEquals("Ps. Minggu Baru", shortStationName("Pasar Minggu Baru"))
        assertEquals("Tj. Priok", shortStationName("Tanjung Priok"))
        assertEquals("Jakarta Kota", shortStationName("Jakarta Kota"))
    }

    @Test
    fun `direction label orders termini nearest first by the route stop list`() {
        val direction = compactDirections(
            listOf(
                group(
                    "b", listOf("Depok", "Citayam", "Bogor"), "11/12",
                    dest("Bogor", departures = listOf(dep(1))),
                    dest("Nambo", departures = listOf(dep(2))),
                    dest("Depok", departures = listOf(dep(3))),
                ),
            ),
            identity,
        ).first()
        assertEquals("Depok, Bogor & Nambo", direction.label)
    }

    @Test
    fun `curated directions name and merge groups by LINE_DIRECTIONS`() {
        val directions = listOf(
            LineDirection("Jakarta Kota", listOf("Jakarta Kota", "Manggarai")),
            LineDirection("Depok, Bogor & Nambo", listOf("Depok", "Bogor", "Nambo")),
        )
        val result = compactDirections(
            listOf(
                group("a", listOf("Depok"), "11", dest("Bogor", departures = listOf(dep(1)))),
                group("b", listOf("Depok"), null, dest("Nambo", departures = listOf(dep(2)))),
                group("c", listOf("Kota"), "9", dest("Jakarta Kota", departures = listOf(dep(3)))),
            ),
            identity,
            directions,
        )
        assertEquals(listOf("Depok, Bogor & Nambo", "Jakarta Kota"), result.map { it.label })
        assertEquals(2, result[0].departures.size)
    }

    @Test
    fun `joinNames joins like a sentence`() {
        assertEquals("Jakarta Kota", joinNames(listOf("Jakarta Kota")))
        assertEquals("Depok, Bogor & Nambo", joinNames(listOf("Depok", "Bogor", "Nambo")))
    }

    @Test
    fun `Cikarang loop sections split Jatinegara by route and merge the stick`() {
        val jng = listOf(
            group("e", listOf("Bekasi", "Cikarang"), null, dest("Cikarang", departures = listOf(dep(1)))),
            group("m", listOf("Manggarai", "BNI City", "Kampung Bandan"), "2", dest("Kampung Bandan", "Manggarai", listOf(dep(2)))),
            group("s", listOf("Kramat", "Pasar Senen", "Kampung Bandan"), "5", dest("Jakarta Kota", departures = listOf(dep(3)))),
        )
        assertEquals(
            listOf("Bekasi & Cikarang", "Manggarai & Kampung Bandan", "Pasar Senen & Kampung Bandan"),
            compactDirections(jng, identity, lineDirectionsAt("KCI:C", "JNG")).map { it.label },
        )
        assertEquals(
            listOf("Kampung Bandan"),
            compactDirections(jng.drop(1), identity, lineDirectionsAt("KCI:C", "CUK")).map { it.label },
        )
    }

    private val occasional = listOf(LineDirection("Jakarta Kota", listOf("Jakarta Kota"), showWithinMinutes = 60))

    private fun occasionalGroup(minute: Int, over: Boolean = false) =
        listOf(group("k", listOf("Jakarta Kota"), null, dest("Jakarta Kota", departures = listOf(dep(minute)), over = over)))

    private fun until(now: Int): (Int) -> Double = { (it - now).toDouble() }

    @Test
    fun `occasional directions show only within the window`() {
        assertEquals(1, compactDirections(occasionalGroup(100), identity, occasional, until(50)).size)
        assertEquals(0, compactDirections(occasionalGroup(200), identity, occasional, until(50)).size)
    }

    @Test
    fun `occasional directions never show an ended row`() {
        assertEquals(0, compactDirections(occasionalGroup(100, over = true), identity, occasional, until(50)).size)
    }

    @Test
    fun `Angke files onward Full Racket trains by their real side and keeps turnbacks apart`() {
        val ak = listOf(
            group("p", listOf("Kampung Bandan", "Pasar Senen", "Cikarang"), null, dest("Cikarang", departures = listOf(dep(1, "5506")))),
            group("d", listOf("Duri", "Tanah Abang", "Cikarang"), null, dest("Bekasi", departures = listOf(dep(2, "6002")))),
            group("k", listOf("Kampung Bandan"), null, dest("Kampung Bandan", departures = listOf(dep(3, "5037")))),
        )
        assertEquals(
            listOf("Pasar Senen, Bekasi & Cikarang", "Manggarai, Bekasi & Cikarang", "Kampung Bandan"),
            compactDirections(ak, identity, lineDirectionsAt("KCI:C", "AK")).map { it.label },
        )
    }

    @Test
    fun `short-turns keep the header when the next train stops short of the named place`() {
        val directions = listOf(LineDirection("Kampung Bandan", listOf("Kampung Bandan", "Manggarai")))
        val direction = compactDirections(
            listOf(group("w", listOf("Manggarai"), "3/4", dest("Manggarai", departures = listOf(dep(1, "5179"), dep(2, "5181"))))),
            identity,
            directions,
        ).first()
        assertEquals("Kampung Bandan", direction.label)
        assertTrue(direction.multi)
        assertEquals(listOf("Manggarai"), direction.departures.map { it.boundFor })
        assertNull(direction.ended)
    }
}
