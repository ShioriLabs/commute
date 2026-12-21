package id.shiorilabs.commute.feature.map.domain

import kotlinx.serialization.Serializable
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/*
 * The map drawing itself while it loads: the web's `app/data/map-skeleton.json` (the rail
 * centrelines its build script extracts) and `utils/map-skeleton-order.ts`, which turns them into
 * the order the draw plays. The network grows outward from Manggarai.
 *
 * Three things make that read as growth rather than lines arriving in distance order. A stroke
 * drawn on always grows from its own first point, so a corridor whose path data starts at its far
 * end is turned round ([orient]). A corridor running straight through Manggarai becomes two
 * strokes, or one half grows backwards whichever end it starts from. And a few lines grow from
 * their own terminus instead ([FDTJ_SPAWNS]).
 */

/** The web's `map-skeleton.json`. */
@Serializable
data class MapSkeletonDoc(
    val version: String,
    val viewBox: List<Double>,
    val strokes: List<SkeletonStroke>,
    val stations: List<SkeletonStation> = emptyList(),
)

/** One corridor's centreline: colour [c], width [w] in world units, path [d] as `M12 34L56 78`. */
@Serializable
data class SkeletonStroke(val c: String, val w: Double, val cx: Double, val cy: Double, val d: String)

/** A station marker: a disc at ([x], [y]) of radius [r], ringed in [c]. */
@Serializable
data class SkeletonStation(val x: Double, val y: Double, val r: Double, val c: String)

/** A stroke in draw order, starting [delayMs] into the draw. */
data class OrderedStroke(val c: String, val w: Double, val d: String, val delayMs: Double)

/** A marker popping in [delayMs] into the draw. */
data class OrderedStation(val x: Double, val y: Double, val r: Double, val c: String, val delayMs: Double)

/**
 * A line that grows from ([x], [y]) rather than from Manggarai, for the line in colour [c]. With
 * [chain], every stroke that chains onto it end to end is absorbed and drawn as one path: set when
 * the spawn is a whole line's terminus, not when it only heads one section of a line.
 */
data class SkeletonSpawn(val c: String, val x: Double, val y: Double, val chain: Boolean = false)

/**
 * The web's `FDTJ_SPAWNS`: lines that grow from where they actually begin, Manggarai being merely
 * their nearest point. Tap-target midpoints from `points.json`, checked against it by the test.
 */
val FDTJ_SPAWNS: List<SkeletonSpawn> = listOf(
    // MRTJ-BHI, Bundaran HI: MRT Jakarta's northern terminus. Chained: the PDF splits MRT into
    // three strokes, and unchained the others would sprout from Istora at the same moment.
    SkeletonSpawn("#CC1C4E", 3635.36081619927, 3493.8723452556296, chain = true),
    // LRTJBDB-DKA, Dukuh Atas: both LRT Jabodebek branches start here and fan out.
    SkeletonSpawn("#20693B", 3835.3879440387554, 3871.541068789468, chain = true),
    SkeletonSpawn("#294CA5", 3835.3879440387554, 3871.541068789468, chain = true),
    // KCI-JNG, Jatinegara: head of the Cikarang loop's Pasar Senen arc, so it runs towards Kampung
    // Bandan. Not chained: that would swallow the whole Cikarang line into one sweep.
    SkeletonSpawn("#50C3F1", 5985.446268073702, 4119.887766850177),
)

/** A spawn claims a stroke only when it sits at one of the stroke's ends, never merely near it. */
private const val SPAWN_RADIUS = 150.0

/** How close two ends must be to count as the same junction when chaining. */
private const val JOIN_RADIUS = 60.0

/**
 * Line colours compare within this much per channel: every FDTJ edition is re-rasterised, and
 * colour-profile rounding moves channels a step or two with no design change. Far tighter than
 * the gap between any two line colours.
 */
private const val COLOUR_TOLERANCE = 8

/** A polyline's vertices, as `(x, y)` pairs. */
typealias SkeletonPoints = List<Pair<Double, Double>>

private val PathNumbers = Regex("""(-?\d+) (-?\d+)""")

/** The build script writes integer coordinates as `M12 34L56 78`, and nothing else. */
fun parsePath(d: String): SkeletonPoints =
    PathNumbers.findAll(d).map { it.groupValues[1].toDouble() to it.groupValues[2].toDouble() }.toList()

fun serializePath(points: SkeletonPoints): String =
    "M" + points.joinToString("L") { (x, y) -> "${x.toLong()} ${y.toLong()}" }

private fun distanceSquared(p: Pair<Double, Double>, x: Double, y: Double): Double =
    (p.first - x) * (p.first - x) + (p.second - y) * (p.second - y)

private fun channels(hex: String): IntArray? {
    if (!Regex("^#[0-9a-fA-F]{6}$").matches(hex)) return null
    return IntArray(3) { hex.substring(1 + it * 2, 3 + it * 2).toInt(16) }
}

fun sameColour(a: String, b: String): Boolean {
    if (a == b) return true
    val ca = channels(a) ?: return false
    val cb = channels(b) ?: return false
    return (0 until 3).all { abs(ca[it] - cb[it]) <= COLOUR_TOLERANCE }
}

/**
 * Splits a polyline at its closest vertex to the anchor when that vertex is interior, so a corridor
 * through Manggarai grows away from it both ways at once. Each half keeps the shared vertex.
 */
private fun splitAtNearest(points: SkeletonPoints, x: Double, y: Double): List<SkeletonPoints> {
    var nearest = 0
    var best = Double.POSITIVE_INFINITY
    points.forEachIndexed { i, p ->
        val d = distanceSquared(p, x, y)
        if (d < best) {
            best = d
            nearest = i
        }
    }
    if (nearest == 0 || nearest == points.size - 1) return listOf(points)
    return listOf(points.subList(0, nearest + 1), points.subList(nearest, points.size))
}

private fun touchesSpawn(points: SkeletonPoints, spawn: SkeletonSpawn): Boolean {
    val limit = SPAWN_RADIUS * SPAWN_RADIUS
    return listOf(points.first(), points.last()).any { distanceSquared(it, spawn.x, spawn.y) <= limit }
}

private fun findSpawn(colour: String, points: SkeletonPoints, spawns: List<SkeletonSpawn>): SkeletonSpawn? =
    spawns.firstOrNull { sameColour(it.c, colour) && touchesSpawn(points, it) }

private class PoolEntry(val index: Int, val points: SkeletonPoints)

/**
 * Walks outward from [head], absorbing same-colour polylines that meet it end to end, into one.
 * The source PDF has no notion of a line, only whatever fragments the draughtsman drew.
 */
private fun chainFrom(head: SkeletonPoints, pool: List<PoolEntry>): Pair<SkeletonPoints, List<Int>> {
    val chained = head.toMutableList()
    val remaining = pool.toMutableList()
    val used = mutableListOf<Int>()
    while (true) {
        val tail = chained.last()
        var pick = -1
        var reversed = false
        var best = JOIN_RADIUS * JOIN_RADIUS
        remaining.forEachIndexed { i, candidate ->
            val atStart = distanceSquared(candidate.points.first(), tail.first, tail.second)
            val atEnd = distanceSquared(candidate.points.last(), tail.first, tail.second)
            if (atStart < best) {
                best = atStart
                pick = i
                reversed = false
            }
            if (atEnd < best) {
                best = atEnd
                pick = i
                reversed = true
            }
        }
        if (pick == -1) return chained to used
        val next = remaining.removeAt(pick)
        used += next.index
        val oriented = if (reversed) next.points.reversed() else next.points
        // Drop the joining vertex when the two genuinely share it; keep it when they only come
        // close, since that short connector is the real geometry between them.
        chained += if (best == 0.0) oriented.drop(1) else oriented
    }
}

/** Reverses the polyline if its far end comes first, so drawing always heads outward. */
private fun orient(points: SkeletonPoints, x: Double, y: Double): SkeletonPoints {
    val head = distanceSquared(points.first(), x, y)
    val tail = distanceSquared(points.last(), x, y)
    return if (head <= tail) points else points.reversed()
}

private class Piece(val c: String, val w: Double, val points: SkeletonPoints, val near: Double)

/**
 * The web's `orderSkeleton`: draw order and each stroke's delay. Strokes are grouped by colour and
 * width so a corridor draws as one unit, and the groups are ranked by how close they come to the
 * anchor, their delays spread evenly over [spanMs].
 */
fun orderSkeleton(
    strokes: List<SkeletonStroke>,
    anchorX: Double,
    anchorY: Double,
    spanMs: Double,
    spawns: List<SkeletonSpawn> = FDTJ_SPAWNS,
): List<OrderedStroke> {
    class Parsed(val c: String, val w: Double, val points: SkeletonPoints)

    val parsed = strokes.map { Parsed(it.c, it.w, parsePath(it.d)) }.filter { it.points.size >= 2 }
    val pieces = mutableListOf<Piece>()
    val claimed = mutableSetOf<Int>()

    fun emit(c: String, w: Double, points: SkeletonPoints) {
        pieces += Piece(c, w, points, points.minOf { distanceSquared(it, anchorX, anchorY) })
    }

    // Chained spawns run first: they absorb their neighbours, so they claim those strokes before
    // the fallback below gives any of them an origin of its own.
    for (spawn in spawns) {
        if (!spawn.chain) continue
        val headIndex = parsed.indices.firstOrNull { index ->
            index !in claimed && sameColour(parsed[index].c, spawn.c) && touchesSpawn(parsed[index].points, spawn)
        } ?: continue
        val head = parsed[headIndex]
        claimed += headIndex
        val pool = parsed.indices
            .filter { it !in claimed && sameColour(parsed[it].c, head.c) && parsed[it].w == head.w }
            .map { PoolEntry(it, parsed[it].points) }
        val (points, used) = chainFrom(orient(head.points, spawn.x, spawn.y), pool)
        claimed += used
        emit(head.c, head.w, points)
    }

    parsed.forEachIndexed { index, stroke ->
        if (index in claimed) return@forEachIndexed
        // Where this line grows from. Only the split and the orientation follow it; the delay
        // ranking stays on the global anchor, so the cascade still blooms out of Manggarai.
        val spawn = findSpawn(stroke.c, stroke.points, spawns)
        val originX = spawn?.x ?: anchorX
        val originY = spawn?.y ?: anchorY
        // A spawn is a terminus, so the line runs one way out of it and isn't split.
        val parts = if (spawn != null) listOf(stroke.points) else splitAtNearest(stroke.points, originX, originY)
        for (part in parts) {
            if (part.size < 2) continue
            emit(stroke.c, stroke.w, orient(part, originX, originY))
        }
    }

    fun groupKey(piece: Piece) = "${piece.c}|${piece.w}"
    val groupNear = LinkedHashMap<String, Double>()
    for (piece in pieces) {
        val key = groupKey(piece)
        groupNear[key] = min(groupNear[key] ?: Double.POSITIVE_INFINITY, piece.near)
    }
    val ranked = groupNear.entries.sortedBy { it.value }
    val rankOf = ranked.withIndex().associate { (index, entry) -> entry.key to index }
    // A single group has no spread to distribute.
    val divisor = max(1, ranked.size - 1)

    return pieces.map { piece ->
        OrderedStroke(
            c = piece.c,
            w = piece.w,
            d = serializePath(piece.points),
            delayMs = rankOf.getValue(groupKey(piece)).toDouble() / divisor * spanMs,
        )
    }
}

/** Shortest distance from [p] to segment [a]–[b], and how far along it the closest point sits. */
private fun projectOnSegment(p: Pair<Double, Double>, a: Pair<Double, Double>, b: Pair<Double, Double>): Pair<Double, Double> {
    val dx = b.first - a.first
    val dy = b.second - a.second
    val lengthSquared = dx * dx + dy * dy
    if (lengthSquared == 0.0) return hypot(p.first - a.first, p.second - a.second) to 0.0
    val t = (((p.first - a.first) * dx + (p.second - a.second) * dy) / lengthSquared).coerceIn(0.0, 1.0)
    val distance = hypot(p.first - (a.first + t * dx), p.second - (a.second + t * dy))
    return distance to t * sqrt(lengthSquared)
}

/**
 * The web's `orderStations`: each marker pops the moment its own line's stroke reaches it, so it
 * never lands on track not yet laid. A marker whose line isn't in the skeleton doesn't appear.
 */
fun orderStations(stations: List<SkeletonStation>, strokes: List<OrderedStroke>, strokeMs: Double): List<OrderedStation> {
    class Line(val c: String, val delayMs: Double, val points: SkeletonPoints, val cumulative: DoubleArray, val total: Double)

    val lines = strokes.map { stroke ->
        val points = parsePath(stroke.d)
        val cumulative = DoubleArray(points.size)
        var total = 0.0
        for (i in 1 until points.size) {
            total += hypot(points[i].first - points[i - 1].first, points[i].second - points[i - 1].second)
            cumulative[i] = total
        }
        Line(stroke.c, stroke.delayMs, points, cumulative, total)
    }

    return stations.mapNotNull { station ->
        var best = Double.POSITIVE_INFINITY
        var delayMs: Double? = null
        for (line in lines) {
            if (line.c != station.c || line.total == 0.0) continue
            for (i in 0 until line.points.size - 1) {
                val (distance, along) = projectOnSegment(station.x to station.y, line.points[i], line.points[i + 1])
                if (distance >= best) continue
                best = distance
                delayMs = line.delayMs + (line.cumulative[i] + along) / line.total * strokeMs
            }
        }
        delayMs?.let { OrderedStation(station.x, station.y, station.r, station.c, it) }
    }
}
