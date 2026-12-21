package id.shiorilabs.commute.feature.map.presentation

import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.feature.map.domain.Transform

/*
 * The map drawing itself while it loads, the web's `components/map-skeleton.tsx`: the rail
 * corridors stroked on outward from Manggarai on paper, each station popping in as its own line
 * reaches it, at the camera the map opens with, so the lines land on the bands they become.
 */

/** The whole cascade: the last corridor starts at the span and takes a stroke to finish. */
internal const val SKELETON_DRAW_MS = SKELETON_SPAN_MS + SKELETON_STROKE_MS

/** How long the draw runs before a ready map may cut it short: the web's `SKELETON_MIN_DRAW_MS`. */
internal const val SKELETON_MIN_DRAW_MS = 260

/** What's left of the draw is compressed into this once the map is ready: `SKELETON_SETTLE_MS`. */
internal const val SKELETON_SETTLE_MS = 150

/** The skeleton's fade, longer than the stand-in's own: `SKELETON_FADE_MS`. */
internal const val SKELETON_FADE_MS = 260

/** One marker popping in: `SKELETON_STATION_MS`. */
private const val SKELETON_STATION_MS = 220

/** Past this from the tap, a draw only starting would be worse than none: `SKELETON_LOAD_BUDGET_MS`. */
internal const val SKELETON_LOAD_BUDGET_MS = 500L

/** The source weight, unscaled, so each line lands exactly on the band it becomes. */
private const val STROKE_SCALE = 1f

/** A marker's ring, world units: thicker than the tiles' 2 so it reads at the loading zoom. */
private const val STATION_RING = 6f

/** Markers and strokes just off screen still reach in: dp. */
private const val STATION_MARGIN = 80f
private const val STROKE_MARGIN = 40f

/** A marker pops from this size. */
private const val STATION_POP_FROM = 0.3f

/**
 * The draw's clock: when it began, and where the settle took over. After the settle every element
 * still running is sped up to end within [SKELETON_SETTLE_MS], keeping its progress, as the web's
 * `fastForwardDraw` changes each animation's playback rate; none is slowed down.
 */
@Stable
internal class SkeletonClock {
    var startNanos by mutableLongStateOf(-1L)
    var nowNanos by mutableLongStateOf(-1L)

    /** Ms into the draw at which the settle began, or NaN. */
    var settleAtMs by mutableDoubleStateOf(Double.NaN)

    val elapsedMs: Double get() = if (startNanos < 0) 0.0 else (nowNanos - startNanos) / 1e6

    /** An element ending [endMs] into the draw: how far into the draw it has got. */
    fun localMs(endMs: Double): Double {
        val t = elapsedMs
        val settle = settleAtMs
        if (settle.isNaN() || t <= settle) return t
        val remaining = endMs - settle
        if (remaining <= SKELETON_SETTLE_MS) return t
        return settle + (t - settle) * remaining / SKELETON_SETTLE_MS
    }
}

/** The skeleton at [camera] (dp), on [clock]. Ticks the clock while it shows. */
@Composable
internal fun MapSkeletonCanvas(skeleton: PreparedSkeleton, camera: (widthDp: Double, heightDp: Double) -> Transform, clock: SkeletonClock, modifier: Modifier) {
    LaunchedEffect(clock) {
        while (true) withFrameNanos { clock.nowNanos = it }
    }
    val tools = remember { SkeletonTools() }
    Canvas(modifier) {
        if (clock.startNanos < 0 || clock.nowNanos < 0) return@Canvas
        val cam = camera(size.width / density.toDouble(), size.height / density.toDouble())
        val widthDp = size.width / density
        val heightDp = size.height / density
        drawIntoCanvas { canvas ->
            val native = canvas.nativeCanvas
            native.save()
            native.scale(density, density)
            native.translate(cam.tx.toFloat(), cam.ty.toFloat())
            native.scale(cam.scale.toFloat(), cam.scale.toFloat())
            val s = cam.scale.toFloat()
            val tx = cam.tx.toFloat()
            val ty = cam.ty.toFloat()

            for (stroke in skeleton.strokes) {
                val b = stroke.bounds
                if (tx + b.right * s < -STROKE_MARGIN || tx + b.left * s > widthDp + STROKE_MARGIN ||
                    ty + b.bottom * s < -STROKE_MARGIN || ty + b.top * s > heightDp + STROKE_MARGIN
                ) continue
                val local = clock.localMs(stroke.delayMs + SKELETON_STROKE_MS)
                val t = ((local - stroke.delayMs) / SKELETON_STROKE_MS).coerceIn(0.0, 1.0).toFloat()
                if (t <= 0f) continue
                val f = IosSpringEasing.transform(t)
                tools.line.color = stroke.color
                tools.line.strokeWidth = stroke.width * STROKE_SCALE
                if (f >= 1f) {
                    native.drawPath(stroke.path, tools.line)
                } else {
                    tools.measure.setPath(stroke.path, false)
                    tools.segment.reset()
                    tools.measure.getSegment(0f, stroke.length * f, tools.segment, true)
                    native.drawPath(tools.segment, tools.line)
                }
            }

            // After the lines, so a marker sits on its track; white inside, as the tiles draw it.
            for (station in skeleton.stations) {
                val x = tx + station.x.toFloat() * s
                val y = ty + station.y.toFloat() * s
                if (x < -STATION_MARGIN || x > widthDp + STATION_MARGIN || y < -STATION_MARGIN || y > heightDp + STATION_MARGIN) continue
                val local = clock.localMs(station.delayMs + SKELETON_STATION_MS)
                val t = ((local - station.delayMs) / SKELETON_STATION_MS).coerceIn(0.0, 1.0).toFloat()
                if (t <= 0f) continue
                val f = IosSpringEasing.transform(t)
                val alpha = (f.coerceIn(0f, 1f) * 255).toInt()
                val pop = STATION_POP_FROM + (1 - STATION_POP_FROM) * f
                val r = station.r.toFloat() - STATION_RING / 2
                native.save()
                native.translate(station.x.toFloat(), station.y.toFloat())
                native.scale(pop, pop)
                tools.disc.alpha = alpha
                native.drawCircle(0f, 0f, r, tools.disc)
                tools.ring.color = android.graphics.Color.parseColor(station.c)
                tools.ring.alpha = alpha
                native.drawCircle(0f, 0f, r, tools.ring)
                native.restore()
            }
            native.restore()
        }
    }
}

private class SkeletonTools {
    val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    val disc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = android.graphics.Color.WHITE
    }
    val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = STATION_RING
    }
    val measure = PathMeasure()
    val segment = Path()
}
