package id.shiorilabs.commute.feature.map.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.hypot

/** Cases from the web's `map-skeleton-order.test.ts`. */
class MapSkeletonTest {

    private val span = 280.0
    private val strokeMs = 620.0
    private val skeleton = WebMapData.skeleton
    private val points = WebMapData.points.points
    private val anchor = points.first { it.id == Viewport.INITIAL_STATION_ID }

    private fun stroke(c: String, d: String, w: Double = 15.0): SkeletonStroke {
        val p = parsePath(d)
        return SkeletonStroke(c, w, (p.minOf { it.first } + p.maxOf { it.first }) / 2, (p.minOf { it.second } + p.maxOf { it.second }) / 2, d)
    }

    private fun distance(p: Pair<Double, Double>, x: Double, y: Double) = hypot(p.first - x, p.second - y)

    // orderSkeleton

    @Test
    fun `orients every stroke so it draws away from the anchor`() {
        val result = orderSkeleton(listOf(stroke("#AAAAAA", "M10 0L200 0L400 0"), stroke("#BBBBBB", "M400 0L200 0L10 0")), 0.0, 0.0, span)
        for (item in result) {
            val p = parsePath(item.d)
            assertTrue(distance(p.first(), 0.0, 0.0) <= distance(p.last(), 0.0, 0.0))
        }
    }

    @Test
    fun `splits a stroke through the anchor so both halves grow outward`() {
        val result = orderSkeleton(listOf(stroke("#AAAAAA", "M-300 0L0 0L300 0")), 0.0, 0.0, span)
        assertEquals(2, result.size)
        for (item in result) {
            val p = parsePath(item.d)
            assertEquals(0.0 to 0.0, p.first())
            assertEquals(300.0, distance(p.last(), 0.0, 0.0), 0.0)
        }
    }

    @Test
    fun `leaves a stroke whole when the anchor is nearest one of its ends`() {
        val result = orderSkeleton(listOf(stroke("#AAAAAA", "M10 0L200 0L400 0")), 0.0, 0.0, span)
        assertEquals(1, result.size)
        assertEquals("M10 0L200 0L400 0", result[0].d)
    }

    @Test
    fun `delays groups by distance, spanning the full range`() {
        val result = orderSkeleton(
            listOf(stroke("#FF0000", "M9000 9000L9400 9000"), stroke("#00FF00", "M10 10L400 10"), stroke("#0000FF", "M3000 3000L3400 3000")),
            0.0, 0.0, span,
        )
        fun delayOf(c: String) = result.first { it.c == c }.delayMs
        assertEquals(0.0, delayOf("#00FF00"), 0.0)
        assertEquals(span, delayOf("#FF0000"), 0.0)
        assertTrue(delayOf("#0000FF") > 0 && delayOf("#0000FF") < span)
    }

    @Test
    fun `gives every piece of one corridor the same delay`() {
        val result = orderSkeleton(
            listOf(stroke("#AAAAAA", "M10 10L400 10"), stroke("#AAAAAA", "M4000 4000L4400 4000"), stroke("#BBBBBB", "M2000 2000L2400 2000")),
            0.0, 0.0, span,
        )
        assertEquals(1, result.filter { it.c == "#AAAAAA" }.map { it.delayMs }.toSet().size)
    }

    @Test
    fun `separates strokes that share a colour but not a width`() {
        val result = orderSkeleton(listOf(stroke("#AAAAAA", "M10 10L400 10", 15.0), stroke("#AAAAAA", "M4000 4000L4400 4000", 25.0)), 0.0, 0.0, span)
        assertEquals(2, result.map { it.delayMs }.toSet().size)
    }

    @Test
    fun `does not divide by zero on a single group or empty input`() {
        assertEquals(emptyList<OrderedStroke>(), orderSkeleton(emptyList(), 0.0, 0.0, span))
        val single = orderSkeleton(listOf(stroke("#AAAAAA", "M10 10L400 10")), 0.0, 0.0, span)
        assertEquals(1, single.size)
        assertEquals(0.0, single[0].delayMs, 0.0)
    }

    @Test
    fun `drops degenerate strokes`() {
        assertEquals(emptyList<OrderedStroke>(), orderSkeleton(listOf(stroke("#AAAAAA", "M10 10")), 0.0, 0.0, span))
    }

    // map-skeleton.json stays in sync with the map

    @Test
    fun `the skeleton is on the tap targets' edition`() {
        assertEquals(WebMapData.points.version, skeleton.version)
    }

    @Test
    fun `contains enough lines to be worth animating`() {
        assertTrue(skeleton.strokes.size >= 12)
    }

    @Test
    fun `is rail only`() {
        for (item in skeleton.strokes) assertEquals(25.0, item.w, 0.0)
    }

    @Test
    fun `emits only absolute integer polylines inside the view box`() {
        val w = skeleton.viewBox[2]
        val h = skeleton.viewBox[3]
        for (item in skeleton.strokes) {
            assertTrue(Regex("""^M-?\d+ -?\d+(L-?\d+ -?\d+)+$""").matches(item.d))
            assertTrue(Regex("^#[0-9A-F]{6}$").matches(item.c))
            for ((x, y) in parsePath(item.d)) {
                assertTrue(x >= -50 && x <= w + 50 && y >= -50 && y <= h + 50)
            }
        }
    }

    @Test
    fun `orders the real map without leaving a stroke pointing inward`() {
        val result = orderSkeleton(skeleton.strokes, anchor.centerX, anchor.centerY, span)
        assertTrue(result.size >= skeleton.strokes.size)
        for (item in result) {
            val p = parsePath(item.d)
            assertTrue(distance(p.first(), anchor.centerX, anchor.centerY) <= distance(p.last(), anchor.centerX, anchor.centerY))
            assertTrue(item.delayMs in 0.0..span)
        }
    }

    // Per-line spawn points

    private val ordered by lazy { orderSkeleton(skeleton.strokes, anchor.centerX, anchor.centerY, span) }

    private fun spawnOf(id: String): Pair<Double, Double> = points.first { it.id == id }.let { it.centerX to it.centerY }

    private fun startsNear(colour: String, at: Pair<Double, Double>) =
        ordered.filter { sameColour(it.c, colour) }.map { parsePath(it.d).first() }.filter { distance(it, at.first, at.second) < 150 }

    @Test
    fun `keeps the hardcoded spawns in sync with points`() {
        for ((id, colour) in listOf("MRTJ-BHI" to "#CC1C4E", "LRTJBDB-DKA" to "#20693B", "LRTJBDB-DKA" to "#294CA5", "KCI-JNG" to "#50C3F1")) {
            val spawn = FDTJ_SPAWNS.first { sameColour(it.c, colour) }
            val station = spawnOf(id)
            assertEquals(station.first, spawn.x, 1e-9)
            assertEquals(station.second, spawn.y, 1e-9)
        }
    }

    @Test
    fun `starts MRT Jakarta at Bundaran HI`() {
        assertEquals(1, startsNear("#CC1C4E", spawnOf("MRTJ-BHI")).size)
    }

    @Test
    fun `draws MRT Jakarta as one line, not one per source stroke`() {
        val istora = spawnOf("MRTJ-IST")
        val fatmawati = spawnOf("MRTJ-FTM")
        assertEquals(0, startsNear("#CC1C4E", istora).size)
        assertEquals(0, startsNear("#CC1C4E", fatmawati).size)
        val bhi = spawnOf("MRTJ-BHI")
        val line = ordered.first { sameColour(it.c, "#CC1C4E") && distance(parsePath(it.d).first(), bhi.first, bhi.second) < 150 }
        val path = parsePath(line.d)
        fun passesNear(at: Pair<Double, Double>) = path.any { distance(it, at.first, at.second) < 150 }
        assertTrue(passesNear(istora))
        assertTrue(passesNear(fatmawati))
        val lbb = spawnOf("MRTJ-LBB")
        assertTrue(distance(path.last(), lbb.first, lbb.second) < 150)
    }

    @Test
    fun `starts both LRT Jabodebek branches at Dukuh Atas`() {
        val dukuhAtas = spawnOf("LRTJBDB-DKA")
        assertEquals(1, startsNear("#20693B", dukuhAtas).size)
        assertEquals(1, startsNear("#294CA5", dukuhAtas).size)
    }

    @Test
    fun `starts the Cikarang loop's Pasar Senen arc at Jatinegara, heading for Kampung Bandan`() {
        val jatinegara = spawnOf("KCI-JNG")
        assertEquals(1, startsNear("#50C3F1", jatinegara).size)
        val arc = ordered.first { sameColour(it.c, "#50C3F1") && distance(parsePath(it.d).first(), jatinegara.first, jatinegara.second) < 150 }
        val path = parsePath(arc.d)
        fun nearestIndex(at: Pair<Double, Double>) = path.indices.minBy { distance(path[it], at.first, at.second) }
        assertTrue(nearestIndex(spawnOf("KCI-PSE")) < nearestIndex(spawnOf("KCI-KPB")))
    }

    @Test
    fun `does not leak a spawn onto other strokes of the same colour`() {
        val jatinegara = spawnOf("KCI-JNG")
        val cikarang = ordered.filter { sameColour(it.c, "#50C3F1") }
        assertTrue(cikarang.size > 1)
        assertEquals(1, cikarang.count { distance(parsePath(it.d).first(), jatinegara.first, jatinegara.second) < 150 })
    }

    @Test
    fun `leaves unmatched lines anchored on Manggarai`() {
        val plain = orderSkeleton(skeleton.strokes, anchor.centerX, anchor.centerY, span, emptyList())
        fun isSpawnLine(c: String) = FDTJ_SPAWNS.any { sameColour(it.c, c) }
        fun key(list: List<OrderedStroke>) = list.filter { !isSpawnLine(it.c) }.joinToString("|") { it.d }
        assertEquals(key(plain), key(ordered))
    }

    // Station markers

    private val stations by lazy { orderStations(skeleton.stations, ordered, strokeMs) }

    @Test
    fun `keeps every marker, each on a line that exists`() {
        assertTrue(skeleton.stations.size >= 60)
        assertEquals(skeleton.stations.size, stations.size)
        val colours = skeleton.strokes.map { it.c }.toSet()
        for (station in skeleton.stations) assertTrue(station.c in colours)
    }

    @Test
    fun `gives an interchange one marker per line it serves`() {
        val here = skeleton.stations.filter { distance(it.x to it.y, anchor.centerX, anchor.centerY) < 80 }
        assertEquals(3, here.size)
        assertEquals(1, here.count { sameColour(it.c, "#EE2634") })
        assertEquals(1, here.count { sameColour(it.c, "#50C3F1") })
        assertEquals(1, here.count { sameColour(it.c, "#262B63") })
    }

    @Test
    fun `finds every MRT Jakarta station`() {
        val discs = skeleton.stations.filter { sameColour(it.c, "#CC1C4E") }
        assertEquals(13, discs.count { it.x < 8000 })
        assertEquals(4, discs.count { it.x >= 8000 })
    }

    @Test
    fun `carries markers sized as the tiles draw them`() {
        for (station in skeleton.stations) {
            assertTrue(station.r in 18.0..28.0)
            assertTrue(Regex("^#[0-9A-F]{6}$").matches(station.c))
            assertEquals(station.x, Math.rint(station.x), 0.0)
            assertEquals(station.y, Math.rint(station.y), 0.0)
        }
    }

    @Test
    fun `pops each marker while its own line is being stroked, never before it starts`() {
        for (station in stations) {
            val own = ordered.filter { it.c == station.c }
            assertTrue(station.delayMs >= own.minOf { it.delayMs })
            assertTrue(station.delayMs <= own.maxOf { it.delayMs } + strokeMs)
        }
    }

    @Test
    fun `places a marker later the further along its line it sits`() {
        val bogor = stations.filter { sameColour(it.c, "#EE2634") }.sortedBy { it.delayMs }
        assertTrue(bogor.size > 2)
        assertTrue(bogor.first().delayMs < bogor.last().delayMs)
    }

    @Test
    fun `drops a marker whose line is not in the skeleton`() {
        assertEquals(emptyList<OrderedStation>(), orderStations(listOf(SkeletonStation(0.0, 0.0, 22.0, "#123456")), ordered, strokeMs))
    }
}
