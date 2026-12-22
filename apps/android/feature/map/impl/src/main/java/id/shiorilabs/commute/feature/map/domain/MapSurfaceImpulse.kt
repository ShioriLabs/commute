package id.shiorilabs.commute.feature.map.domain

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

// Tap feedback on the map's surface, the web's map-surface-impulse.ts: a faint ripple for taps on
// empty map, a cloth-like press for taps on a point. Screen space, dp.

const val RIPPLE_MS = 450.0
const val RIPPLE_MAX_RADIUS_DP = 90f
const val RIPPLE_WIDTH_DP = 14f
const val RIPPLE_AMPLITUDE_DP = 2f

const val PRESS_RADIUS_MIN_DP = 40.0
const val PRESS_RADIUS_MAX_DP = 60.0

/** How far the artwork is drawn into the dimple at full depth, as a fraction of the distance to its centre. */
const val PRESS_PULL = 0.16f

/** Slope lighting strength at full depth. */
const val PRESS_SHADE = 0.1f

// Pressing in: critically damped, settles in ~100ms.
private const val PRESS_IN_OMEGA = 40.0
private const val PRESS_IN_ZETA = 1.0

// Letting go: one small overshoot (~10%), settles in ~300ms.
private const val PRESS_OUT_OMEGA = 22.0
private const val PRESS_OUT_ZETA = 0.6
private const val SETTLED_DEPTH = 0.004
private const val SETTLED_VELOCITY = 0.05

// Longest step one frame may integrate; a stall must not blow the spring up.
private const val MAX_STEP_S = 1.0 / 30

const val MAX_IMPULSES = 4

sealed interface ImpulseState {
    val id: Long
    val x: Double
    val y: Double

    data class Ripple(override val id: Long, override val x: Double, override val y: Double, val start: Double) : ImpulseState

    data class Press(
        override val id: Long,
        override val x: Double,
        override val y: Double,
        val radius: Double,
        val released: Boolean = false,
        val depth: Double = 0.0,
        val velocity: Double = 0.0,
    ) : ImpulseState
}

/** What the renderer draws this frame. */
data class SurfaceImpulse(
    val kind: Kind,
    val x: Double,
    val y: Double,
    /** Ripple: ring progress 0..1. Press: depth, 0 = flat, 1 = fully pressed, negative = bulging on the rebound. */
    val amount: Double,
    /** Press only. */
    val radius: Double,
) {
    enum class Kind { RIPPLE, PRESS }
}

fun pressRadius(shapeHalfExtentDp: Double): Double = min(PRESS_RADIUS_MAX_DP, max(PRESS_RADIUS_MIN_DP, shapeHalfExtentDp + 24))

/** Advances every impulse to [now] (ms) over [dtMs], dropping the finished ones. */
fun stepImpulses(impulses: List<ImpulseState>, now: Double, dtMs: Double): List<ImpulseState> {
    val next = mutableListOf<ImpulseState>()
    for (impulse in impulses) {
        when (impulse) {
            is ImpulseState.Ripple -> if (now - impulse.start < RIPPLE_MS) next += impulse
            is ImpulseState.Press -> {
                val stepped = stepPress(impulse, dtMs)
                if (!stepped.released || abs(stepped.depth) > SETTLED_DEPTH || abs(stepped.velocity) > SETTLED_VELOCITY) next += stepped
            }
        }
    }
    return next
}

private fun stepPress(press: ImpulseState.Press, dtMs: Double): ImpulseState.Press {
    val target = if (press.released) 0.0 else 1.0
    val omega = if (press.released) PRESS_OUT_OMEGA else PRESS_IN_OMEGA
    val zeta = if (press.released) PRESS_OUT_ZETA else PRESS_IN_ZETA
    var depth = press.depth
    var velocity = press.velocity
    // Substeps keep semi-implicit Euler stable at the stiff press-in spring.
    var remaining = min(max(dtMs, 0.0) / 1000, MAX_STEP_S)
    while (remaining > 0) {
        val h = min(remaining, 1.0 / 240)
        val accel = -omega * omega * (depth - target) - 2 * zeta * omega * velocity
        velocity += accel * h
        depth += velocity * h
        remaining -= h
    }
    return press.copy(depth = depth, velocity = velocity)
}

fun surfaceFrame(impulses: List<ImpulseState>, now: Double): List<SurfaceImpulse> =
    impulses.takeLast(MAX_IMPULSES).map { impulse ->
        when (impulse) {
            is ImpulseState.Ripple -> SurfaceImpulse(
                SurfaceImpulse.Kind.RIPPLE,
                impulse.x,
                impulse.y,
                ((now - impulse.start) / RIPPLE_MS).coerceIn(0.0, 1.0),
                RIPPLE_MAX_RADIUS_DP.toDouble(),
            )

            is ImpulseState.Press -> SurfaceImpulse(SurfaceImpulse.Kind.PRESS, impulse.x, impulse.y, impulse.depth, impulse.radius)
        }
    }
