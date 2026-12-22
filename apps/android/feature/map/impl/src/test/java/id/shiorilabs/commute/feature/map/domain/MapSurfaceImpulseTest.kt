package id.shiorilabs.commute.feature.map.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// The web's map-surface-impulse.test.ts.
class MapSurfaceImpulseTest {

    private fun press(released: Boolean = false, depth: Double = 0.0): ImpulseState =
        ImpulseState.Press(id = 1, x = 10.0, y = 20.0, radius = 48.0, released = released, depth = depth)

    private fun run(start: List<ImpulseState>, ms: Int, frameMs: Int = 16): Pair<List<ImpulseState>, List<Double>> {
        var impulses = start
        var now = 0.0
        val depths = mutableListOf<Double>()
        var t = 0
        while (t < ms) {
            now += frameMs
            impulses = stepImpulses(impulses, now, frameMs.toDouble())
            depths += (impulses.firstOrNull { it is ImpulseState.Press } as? ImpulseState.Press)?.depth ?: Double.NaN
            t += frameMs
        }
        return impulses to depths
    }

    @Test
    fun `sinks to full depth within ~120ms and holds there while pressed`() {
        val (impulses, depths) = run(listOf(press()), 600)
        assertTrue(depths[7] > 0.9)
        assertTrue(depths.max() <= 1.0001)
        assertEquals(1, impulses.size)
    }

    @Test
    fun `springs back with one small overshoot, then is dropped`() {
        val (impulses, depths) = run(listOf(press(released = true, depth = 1.0)), 1000)
        val lowest = depths.filterNot { it.isNaN() }.min()
        assertTrue(lowest < 0)
        assertTrue(lowest > -0.15)
        assertEquals(0, impulses.size)
    }

    @Test
    fun `stays stable across a long stall`() {
        val stepped = stepImpulses(listOf(press()), 2000.0, 2000.0).single() as ImpulseState.Press
        assertTrue(stepped.depth.isFinite() && stepped.depth <= 1.0001)
    }

    @Test
    fun `sizes to the shape, within bounds`() {
        assertEquals(40.0, pressRadius(0.0), 0.0)
        assertEquals(54.0, pressRadius(30.0), 0.0)
        assertEquals(60.0, pressRadius(500.0), 0.0)
    }

    @Test
    fun `a ripple lives for RIPPLE_MS with progress clamped to 0 to 1`() {
        val ripple = ImpulseState.Ripple(id = 2, x = 0.0, y = 0.0, start = 100.0)
        assertEquals(0.0, surfaceFrame(listOf(ripple), 50.0)[0].amount, 0.0)
        assertEquals(0.5, surfaceFrame(listOf(ripple), 100 + RIPPLE_MS / 2)[0].amount, 0.01)
        assertEquals(1, stepImpulses(listOf(ripple), 100 + RIPPLE_MS - 1, 16.0).size)
        assertEquals(0, stepImpulses(listOf(ripple), 100 + RIPPLE_MS, 16.0).size)
    }

    @Test
    fun `hands the renderer at most MAX_IMPULSES, newest kept`() {
        val many = (0 until 6).map { ImpulseState.Ripple(id = it.toLong(), x = it.toDouble(), y = 0.0, start = 0.0) }
        val frame = surfaceFrame(many, 10.0)
        assertEquals(MAX_IMPULSES, frame.size)
        assertEquals(5.0, frame.last().x, 0.0)
    }
}
