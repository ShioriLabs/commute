package id.shiorilabs.commute.feature.map.presentation

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import id.shiorilabs.commute.feature.map.data.MapRepository
import id.shiorilabs.commute.feature.map.data.MapStorage
import id.shiorilabs.commute.feature.map.domain.MapData
import id.shiorilabs.commute.feature.map.domain.MapSkeletonDoc
import id.shiorilabs.commute.feature.map.domain.OrderedStation
import id.shiorilabs.commute.feature.map.domain.TileId
import id.shiorilabs.commute.feature.map.domain.TileRequest
import id.shiorilabs.commute.feature.map.domain.Transform
import id.shiorilabs.commute.feature.map.domain.Viewport
import id.shiorilabs.commute.feature.map.domain.isDrawable
import id.shiorilabs.commute.feature.map.domain.orderSkeleton
import id.shiorilabs.commute.feature.map.domain.orderStations
import id.shiorilabs.commute.feature.map.domain.parsePath
import id.shiorilabs.commute.feature.map.domain.pickTier
import id.shiorilabs.commute.feature.map.domain.visibleTiles
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/**
 * The map's first frame before the map itself is up: what home's card shows, what the map zooms out
 * of the card with, and what the map shows until its own frame is drawn. The map as it was last
 * left still ([MapSession.snapshot]); before it has ever been, the preview and tiles drawn at the
 * camera it opens on, as the web's `MapPreviewBackdrop` draws them.
 *
 * Also the skeleton the map draws itself with while it loads, where no frame is to hand.
 */
@Singleton
class MapStandIn @Inject constructor(
    private val repository: MapRepository,
    private val storage: MapStorage,
    private val session: MapSession,
) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val drawn = MutableStateFlow<Drawn?>(null)

    /** The frame, screen-sized at [MapController.SNAPSHOT_DOWNSCALE]: null until there is one. */
    val frame: StateFlow<Bitmap?> =
        combine(session.snapshot, drawn) { snapshot, drawn -> snapshot ?: drawn?.bitmap }
            .stateIn(scope, SharingStarted.Eagerly, session.snapshot.value)

    private var drawing: Job? = null
    private var drawingFor: Key? = null

    /**
     * Makes sure [frame] has something for a [widthPx] × [heightPx] screen: draws the opening frame
     * if the map hasn't left one. Cheap to call again.
     */
    fun prepare(widthPx: Int, heightPx: Int, density: Float) {
        if (widthPx <= 0 || heightPx <= 0) return
        loadSkeleton()
        if (session.snapshot.value != null) return
        val key = Key(widthPx, heightPx, density, session.camera)
        if (drawn.value?.key == key || (drawingFor == key && drawing?.isActive == true)) return
        drawing?.cancel()
        drawingFor = key
        drawing = scope.launch { draw(key) }
    }

    private suspend fun draw(key: Key) {
        val data = repository.mapData().getOrNull() ?: return
        val manifest = data.manifest
        if (!manifest.isDrawable()) return
        val view = Viewport(
            width = key.widthPx / key.density.toDouble(),
            height = key.heightPx / key.density.toDouble(),
            worldWidth = manifest.worldWidth,
            worldHeight = manifest.worldHeight,
        )
        val camera = openingCamera(view, data)
        val preview = repository.preview(manifest).getOrNull()?.let(::decode) ?: return

        val down = MapController.SNAPSHOT_DOWNSCALE
        val pxPerDp = (key.density / down).toFloat()
        val out = Bitmap.createBitmap(
            (key.widthPx / down).toInt().coerceAtLeast(1),
            (key.heightPx / down).toInt().coerceAtLeast(1),
            Bitmap.Config.ARGB_8888,
        )
        val canvas = Canvas(out)
        canvas.drawColor(android.graphics.Color.WHITE)
        canvas.scale(pxPerDp, pxPerDp)
        canvas.translate(camera.tx.toFloat(), camera.ty.toFloat())
        canvas.scale(camera.scale.toFloat(), camera.scale.toFloat())
        val paint = Paint(Paint.FILTER_BITMAP_FLAG)
        val world = RectF(0f, 0f, manifest.worldWidth.toFloat(), manifest.worldHeight.toFloat())
        canvas.drawBitmap(preview, null, world, paint)
        preview.recycle()
        // The preview alone is already the map in the right place; the tiles sharpen it.
        drawn.value = Drawn(key, out.copy(Bitmap.Config.ARGB_8888, false))

        val tier = pickTier(camera.scale, pxPerDp.toDouble(), 0.0, manifest.tiers)
        val tiles = visibleTiles(camera, view.width, view.height, manifest)
        val bytes = kotlinx.coroutines.coroutineScope {
            tiles.map { tile ->
                async(Dispatchers.IO) { tile to repository.tile(manifest, TileRequest(tile, tier, 0.0)).getOrNull() }
            }.awaitAll()
        }
        val tw = manifest.tileSize.w.toFloat()
        val th = manifest.tileSize.h.toFloat()
        for ((tile: TileId, encoded) in bytes) {
            val bitmap = encoded?.let(::decode) ?: continue
            // A unit's overlap hides the hairline seam between scaled tiles, as on the web.
            val rect = RectF(tile.col * tw, tile.row * th, (tile.col + 1) * tw + 1, (tile.row + 1) * th + 1)
            canvas.drawBitmap(bitmap, null, rect, paint)
            bitmap.recycle()
        }
        drawn.value = Drawn(key, out)
    }

    /** Where the map opens on a [view]: where it was left, else Manggarai, as [MapController] does. */
    fun openingCamera(view: Viewport, data: MapData): Transform =
        session.camera?.let(view::clamp) ?: view.initial(data.initialPoint?.centerX, data.initialPoint?.centerY)

    private fun decode(bytes: ByteArray): Bitmap? = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)

    private val skeletons = MutableStateFlow<PreparedSkeleton?>(null)

    /** The skeleton, laid out in draw order; null until loaded, or if it can't be. */
    val skeleton: StateFlow<PreparedSkeleton?> get() = skeletons

    private var skeletonLoading = false

    /** The web's `prefetchMapSkeleton`: once, and again later if it failed. */
    fun loadSkeleton() {
        if (skeletons.value != null || skeletonLoading) return
        skeletonLoading = true
        scope.launch {
            skeletons.value = runCatching {
                val doc = json.decodeFromString(MapSkeletonDoc.serializer(), storage.bundled(SKELETON_FILE))
                val anchor = repository.mapData().getOrNull()?.initialPoint
                val anchorX = anchor?.centerX ?: (doc.viewBox[2] / 2)
                val anchorY = anchor?.centerY ?: (doc.viewBox[3] / 2)
                val strokes = orderSkeleton(doc.strokes, anchorX, anchorY, SKELETON_SPAN_MS.toDouble())
                PreparedSkeleton(
                    strokes = strokes.map { SkeletonPath.of(it.c, it.w, it.d, it.delayMs) },
                    stations = orderStations(doc.stations, strokes, SKELETON_STROKE_MS.toDouble()),
                )
            }.getOrNull()
            skeletonLoading = false
        }
    }

    private data class Key(val widthPx: Int, val heightPx: Int, val density: Float, val camera: Transform?)

    private class Drawn(val key: Key, val bitmap: Bitmap)

    private companion object {
        val json = Json { ignoreUnknownKeys = true }
        const val SKELETON_FILE = "map-skeleton.json"
    }
}

/** The skeleton in draw order, its paths built. */
class PreparedSkeleton(val strokes: List<SkeletonPath>, val stations: List<OrderedStation>)

/** One stroke of the skeleton, ready to draw on: its world path, length and bounds. */
class SkeletonPath(
    val color: Int,
    val width: Float,
    val delayMs: Double,
    val path: Path,
    val length: Float,
    val bounds: RectF,
) {
    companion object {
        fun of(c: String, w: Double, d: String, delayMs: Double): SkeletonPath {
            val points = parsePath(d)
            val path = Path()
            points.forEachIndexed { i, (x, y) ->
                if (i == 0) path.moveTo(x.toFloat(), y.toFloat()) else path.lineTo(x.toFloat(), y.toFloat())
            }
            val bounds = RectF(
                points.minOf { it.first }.toFloat(),
                points.minOf { it.second }.toFloat(),
                points.maxOf { it.first }.toFloat(),
                points.maxOf { it.second }.toFloat(),
            )
            return SkeletonPath(
                color = android.graphics.Color.parseColor(c),
                width = w.toFloat(),
                delayMs = delayMs,
                path = path,
                length = PathMeasure(path, false).length,
                bounds = bounds,
            )
        }
    }
}

/** How long one corridor takes to draw: the web's `SKELETON_STROKE_MS`. */
internal const val SKELETON_STROKE_MS = 620

/** Between the first corridor starting and the last: the web's `SKELETON_SPAN_MS`. */
internal const val SKELETON_SPAN_MS = 280
