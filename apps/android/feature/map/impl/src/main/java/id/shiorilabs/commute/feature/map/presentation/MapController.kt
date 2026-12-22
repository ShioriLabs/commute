package id.shiorilabs.commute.feature.map.presentation

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.PixelCopy
import android.view.Surface
import id.shiorilabs.commute.feature.map.data.MapRepository
import id.shiorilabs.commute.feature.map.domain.Fling
import id.shiorilabs.commute.feature.map.domain.ImpulseState
import id.shiorilabs.commute.feature.map.domain.MAX_IMPULSES
import id.shiorilabs.commute.feature.map.domain.SurfaceImpulse
import id.shiorilabs.commute.feature.map.domain.pressRadius
import id.shiorilabs.commute.feature.map.domain.stepImpulses
import id.shiorilabs.commute.feature.map.domain.surfaceFrame
import id.shiorilabs.commute.feature.map.domain.Flight
import id.shiorilabs.commute.feature.map.domain.LineIsolate
import id.shiorilabs.commute.feature.map.domain.MAX_FRAME_DT_MS
import id.shiorilabs.commute.feature.map.domain.MAX_RENDER_DPR
import id.shiorilabs.commute.feature.map.domain.MapData
import id.shiorilabs.commute.feature.map.domain.MapGestures
import id.shiorilabs.commute.feature.map.domain.MapHit
import id.shiorilabs.commute.feature.map.domain.MapLine
import id.shiorilabs.commute.feature.map.domain.MapSelection
import id.shiorilabs.commute.feature.map.domain.MapPoint
import id.shiorilabs.commute.feature.map.domain.ROUTE_DESATURATE_MAX
import id.shiorilabs.commute.feature.map.domain.ROUTE_FADE_MAX
import id.shiorilabs.commute.feature.map.domain.Ramp
import id.shiorilabs.commute.feature.map.domain.Rgb
import id.shiorilabs.commute.feature.map.domain.RideProgress
import id.shiorilabs.commute.feature.map.domain.RouteDrawItem
import id.shiorilabs.commute.feature.map.domain.RouteLeg
import id.shiorilabs.commute.feature.map.domain.RouteOverlayModel
import id.shiorilabs.commute.feature.map.domain.RouteTreatment
import id.shiorilabs.commute.feature.map.domain.WorldPoint
import id.shiorilabs.commute.feature.map.domain.buildRouteOverlayModel
import id.shiorilabs.commute.feature.map.domain.markerOf
import id.shiorilabs.commute.feature.map.domain.Spotlight
import id.shiorilabs.commute.feature.map.domain.TilePlanner
import id.shiorilabs.commute.feature.map.domain.lineCutShapes
import id.shiorilabs.commute.feature.map.domain.prepareCorridors
import id.shiorilabs.commute.feature.map.domain.prepareLinePaths
import id.shiorilabs.commute.feature.map.domain.riddenSegments
import id.shiorilabs.commute.feature.map.domain.riderDrawItems
import id.shiorilabs.commute.feature.map.domain.riderSpot
import id.shiorilabs.commute.feature.map.domain.routeDrawItems
import id.shiorilabs.commute.feature.map.domain.lineOf
import id.shiorilabs.commute.feature.map.domain.linesNear
import id.shiorilabs.commute.feature.map.domain.mapTreatment
import id.shiorilabs.commute.feature.map.domain.markerLabel
import id.shiorilabs.commute.feature.map.domain.seedFadeFrom
import id.shiorilabs.commute.feature.map.render.Pill
import id.shiorilabs.commute.feature.map.render.packOverlay
import id.shiorilabs.commute.feature.map.domain.TileRequest
import id.shiorilabs.commute.feature.map.domain.Transform
import id.shiorilabs.commute.feature.map.domain.Viewport
import id.shiorilabs.commute.feature.map.domain.hitTest
import id.shiorilabs.commute.feature.map.domain.lerpTransform
import id.shiorilabs.commute.feature.map.domain.settled
import id.shiorilabs.commute.feature.map.domain.stationsInView
import id.shiorilabs.commute.feature.map.render.MapNative
import id.shiorilabs.commute.feature.map.render.MapRenderThread
import id.shiorilabs.commute.feature.map.render.RenderFrame
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * The map on screen, on the main thread: the camera, the touches that move it, and the frames that
 * draw it. The domain classes decide; this wires them to the surface, the render thread and the
 * tile fetches.
 *
 * @param initialCamera where the camera was when the map last left the screen, if it did.
 * @param hubFor the hub a `HUB-…` tap target names, with its ring colour; null while unknown.
 * @param ringColorOf a station's line colour for the ring, once it can be looked up.
 * @param directionalHubOf the slug of the directional hub a halte is one side of; null for any other.
 * @param lineColorOf a line's `#RRGGBB` by `OPERATOR:CODE`, for a drawn route; null while unknown.
 *
 * Held by the map's view model, so it outlives the screen while the map stays on the back stack:
 * a station's page over it and back finds the camera, the open sheet and the textures as they were.
 */
class MapController(
    private val data: MapData,
    private val repository: MapRepository,
    private val density: Float,
    initialCamera: Transform?,
    initialSnapshot: Bitmap?,
    kept: KeptMapRenderer? = null,
    private val hubFor: (hubId: String) -> Pair<String, Rgb?>?,
    private val ringColorOf: suspend (stationId: String) -> Rgb?,
    private val directionalHubOf: (stationId: String) -> String? = { null },
    private val lineColorOf: (lineKey: String) -> String? = { null },
) {

    /** A tap opened something: the screen showing the map plays its haptic. */
    var onHit: () -> Unit = {}

    /** The rider panned or pinched the map: home on the map turns its sheet to what's in view. */
    var onUserMove: () -> Unit = {}

    /**
     * How much of the view's height a sheet covers with nothing selected: none on the map's own
     * page, home's feed on home's map. The camera keeps the map clear of it as of a selection's.
     */
    private var restFraction: Double = 0.0

    /** The floating header over the map's top, measured; 0 until a sheet has floated one. */
    private var headerHeight: Double = 0.0

    /**
     * Whether OTW's sheet has a pair, and so docks save and share above its peek: the web's
     * `fareDocked`, which keeps the dock's reserve off the foot.
     */
    private var routeDocked: Boolean = false

    /** Where to open once the surface is up, asked for before it was. */
    private var startSpot: Pair<Double, Double>? = null

    /**
     * Whether the camera keeps the running trip's rider in the middle of what shows, zoomed in on
     * them: from the trip's start until the rider pans or pinches the map.
     */
    val isFollowingRider: StateFlow<Boolean> get() = followingRider
    private val followingRider = MutableStateFlow(false)

    /** Where the rider was last drawn, and whether the camera has zoomed in on them yet. */
    private var riderAt: WorldPoint? = null
    private var followZoomed = false

    /**
     * While an end of OTW's pair is being picked on the map: a station tapped, by its id, instead
     * of opened; whether it was taken. Nothing but a station answers a tap meanwhile.
     */
    var pickStation: ((stationId: String) -> Boolean)? = null

    /** Whether the map can draw on this device: false once Vulkan has said it can't. */
    val isSupported: StateFlow<Boolean> get() = supported
    private val supported = MutableStateFlow(true)

    /** Whether the map is zoomed in past its whole-map fit, for the way back to it. */
    val isZoomedIn: StateFlow<Boolean> get() = zoomedIn
    private val zoomedIn = MutableStateFlow(false)

    /**
     * Whether the title pill shows: it goes while the map is dragged or pinched, and a tap on
     * nothing, with nothing open to close, brings it back or sends it away.
     */
    val isChromeVisible: StateFlow<Boolean> get() = chromeVisible
    private val chromeVisible = MutableStateFlow(true)

    // The surface's tap feedback, the web's: presses held per pointer, ripples on empty taps, drawn
    // by the renderer while live. Dp from the view's top left, on the uptime clock.
    private var impulses: List<ImpulseState> = emptyList()
    private val pressByPointer = HashMap<Long, Long>()
    private val pressStarts = HashMap<Long, Pair<Double, Double>>()
    private val downPointers = HashSet<Long>()
    private var impulseIds = 0L
    private var surfaceImpulses: List<SurfaceImpulse> = emptyList()
    // Whether the pointer just lifted had a press: a tap on a point already answered, no ripple.
    private var liftedHadPress = false

    /**
     * Where taps landed, for the ring drawn over the map in place of the surface's ripple, with the
     * system's animations off, in surface pixels; four at most at once.
     */
    val ripples: StateFlow<List<TapRipple>> get() = tapRipples
    private val tapRipples = MutableStateFlow<List<TapRipple>>(emptyList())
    private var rippleIds = 0L

    /** Whether the renderer was lost and couldn't be made again: the map asks to be reloaded. */
    val isLost: StateFlow<Boolean> get() = lost
    private val lost = MutableStateFlow(false)
    private var everReady = false
    private var recoveryAttempt = 0
    private var recovery: Job? = null

    /** The system's animations are off: the camera jumps where it would fly or settle. */
    var reducedMotion: Boolean = false

    /** Any tap on the map, for what floats over it to close. */
    var onTap: () -> Unit = {}

    /** What the sheet shows: null with it closed. */
    val selection: StateFlow<MapSelection?> get() = selected
    private val selected = MutableStateFlow<MapSelection?>(null)

    /** The lines under a tap on a stroke several of them share, to pick from; empty otherwise. */
    val lineChoices: StateFlow<List<MapLine>> get() = choices
    private val choices = MutableStateFlow<List<MapLine>>(emptyList())

    /**
     * The map as it last came to rest, at half resolution: what the window shows in its place while
     * the surface can't follow it, as when the screen morphs into home's rail card and back.
     */
    val snapshot: StateFlow<Bitmap?> get() = snapshots
    private val snapshots = MutableStateFlow(initialSnapshot)

    /** Whether the surface shows the whole view, every tile on it drawn: the stand-in can go. */
    val isShowing: StateFlow<Boolean> get() = showing
    private val showing = MutableStateFlow(false)
    private val main = Handler(Looper.getMainLooper())
    private var surface: Surface? = null
    private var snapshotGeneration = 0

    /** Where the camera is now; kept by the screen for the map's next opening. */
    val camera: Transform? get() = rendered

    private val manifest = data.manifest
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val onComplete = {
        showing.value = true
        recoveryAttempt = 0
    }

    // A closed map's, kept a while for this one: drawn on at once, its textures as they were.
    private val renderer = kept?.renderer?.also {
        it.bind(::onRendererReady, onComplete, ::onTexturesLost, ::onRendererLost)
    } ?: MapRenderThread(
        onReady = ::onRendererReady,
        onComplete = onComplete,
        onTexturesLost = ::onTexturesLost,
        onLost = ::onRendererLost,
    )
    private val planner = kept?.planner?.also { it.abandonFetches() }
        ?: TilePlanner<Bitmap>(manifest, discard = Bitmap::recycle)
    private val gestures = MapGestures()
    private val invalidations = Channel<Unit>(Channel.CONFLATED)

    private var viewport: Viewport? = null
    private var target: Transform? = initialCamera
    private var rendered: Transform? = initialCamera
    private var grabbed = false
    private var fling: Fling? = null
    private var flight: Flight? = null
    private var flightStartNanos = 0L
    private var pinchStartScale = 1.0
    private var lastFrameNanos = 0L

    private var spotlight: Spotlight? = null
    private var isolate: LineIsolate? = null

    // A drawn route: its geometry, its paint at full strength, and two fades, the route's own and
    // the map's set back behind it, which waits for a line to set back for.
    private var route: RouteOverlayModel? = null
    private var builtFor: Triple<List<RouteLeg>, String?, String?>? = null
    private var routePills: List<Pill> = emptyList()
    private val routeRamp = Ramp()
    private val dimRamp = Ramp()
    // The pair the camera last framed, and a framing still to fly.
    private var fittedPair: String? = null
    private var pendingFit: RouteOverlayModel? = null
    private val corridors by lazy { data.corridors?.corridors?.let(::prepareCorridors).orEmpty() }
    private val connectors by lazy { data.corridors?.connectors.orEmpty().map { c -> c.map { WorldPoint(it[0], it[1]) } } }
    private val linePaths by lazy { prepareLinePaths(data.lines, data.points) }

    /** Debug: every tap target drawn in pink over the map. */
    var showHitboxes: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    private val hitboxes: List<Pill> by lazy {
        (data.points + data.labels).map { HITBOX_COLOR.pill(it) }
    }

    private var rendererReady = false
    private var rgb565 = kept?.rgb565 ?: true
    private var preview: Bitmap? = kept?.preview
    private var previewLoading = false
    private var previewUploaded = kept?.previewUploaded ?: false

    /** The surface is up, [widthPx] × [heightPx]. */
    fun onSurface(surface: Surface, widthPx: Int, heightPx: Int) {
        this.surface = surface
        onResize(widthPx, heightPx)
        renderer.attach(surface)
    }

    /**
     * The view is now [widthPx] × [heightPx]. What was in its middle stays there, so a rotation, or a
     * surface first sized before its layout settled, keeps the map on the same place.
     */
    fun onResize(widthPx: Int, heightPx: Int) {
        val previous = viewport
        val height = heightPx / density.toDouble()
        val view = Viewport(
            width = widthPx / density.toDouble(),
            height = height,
            worldWidth = manifest.worldWidth,
            worldHeight = manifest.worldHeight,
        ).withInsets(selected.value)
        viewport = view
        fun recentred(t: Transform): Transform =
            if (previous == null) view.clamp(t) else view.centeredOn(t, t.worldX(previous.width / 2), t.worldY(previous.height / 2))
        val opening = rendered?.let(::recentred) ?: view.initial(data.initialPoint?.centerX, data.initialPoint?.centerY)
        val asked = startSpot
        startSpot = null
        val start = if (asked != null) view.focus(opening, asked.first, asked.second) else opening
        rendered = start
        target = if (asked != null) start else target?.let(::recentred) ?: start
        renderer.resize()
        invalidate()
    }

    /**
     * The surface is going, as when a station's page covers the map: the renderer lets go of it
     * before this returns, keeping its textures, so the map draws whole the moment it's back.
     */
    fun onSurfaceDestroyed() {
        surface = null
        showing.value = false
        snapshotGeneration++
        renderer.detach()
    }

    /** The map went to the background a while ago: its tiles' memory goes back to the system. */
    fun releaseTiles() {
        planner.releaseAll().forEach { renderer.release(it.key(manifest.grid.cols)) }
    }

    fun onPointerDown(id: Long, xPx: Float, yPx: Float, timeMs: Long) {
        downPointers += id
        if (downPointers.size == 1) startPress(id, dp(xPx), dp(yPx)) else releaseAllPresses()
        handle(gestures.down(id, dp(xPx), dp(yPx), timeMs))
    }

    fun onPointerMove(id: Long, xPx: Float, yPx: Float, timeMs: Long) {
        // The moment the touch becomes a drag, the press lets go.
        pressStarts[id]?.let { (startX, startY) ->
            if (hypot(dp(xPx) - startX, dp(yPx) - startY) > MapGestures.TAP_SLOP_DP) releasePress(id)
        }
        handle(gestures.move(id, dp(xPx), dp(yPx), timeMs))
    }

    fun onPointerUp(id: Long, xPx: Float, yPx: Float, timeMs: Long) {
        downPointers -= id
        liftedHadPress = releasePress(id)
        handle(gestures.up(id, dp(xPx), dp(yPx), timeMs))
        liftedHadPress = false
    }

    fun onPointerCancel() {
        downPointers.clear()
        releaseAllPresses()
        handle(gestures.cancel())
    }

    /** With the system's animations off, taps answer with the ring over the map instead. */
    private val surfaceFeedback: Boolean get() = !reducedMotion

    /** Pressed as the finger lands on a point: a hit query alone, the tap's own still runs on lifting. */
    private fun startPress(pointer: Long, x: Double, y: Double) {
        if (!surfaceFeedback) return
        val t = rendered ?: return
        val hit = hitTest(t.worldX(x), t.worldY(y), data.points, data.labels, TOUCH_HIT_SLOP_DP / t.scale) ?: return
        val shape = hit.shape
        val halfExtent = min(hypot(shape.bx - shape.ax, shape.by - shape.ay) / 2 + shape.r, shape.r * 2) * t.scale
        val id = impulseIds++
        impulses = impulses + ImpulseState.Press(id, x, y, pressRadius(halfExtent))
        pressByPointer[pointer] = id
        pressStarts[pointer] = x to y
        invalidate()
    }

    /** Whether [pointer] had a press. */
    private fun releasePress(pointer: Long): Boolean {
        pressStarts.remove(pointer)
        val id = pressByPointer.remove(pointer) ?: return false
        impulses = impulses.map { if (it is ImpulseState.Press && it.id == id) it.copy(released = true) else it }
        invalidate()
        return true
    }

    private fun releaseAllPresses() {
        pressByPointer.keys.toList().forEach(::releasePress)
    }

    /** Waits until the map has something to draw. */
    suspend fun awaitInvalidation() {
        invalidations.receive()
    }

    /**
     * Draws the frame at [frameNanos]: the camera's step, and the tiles it shows. Whether another
     * frame is due straight after.
     */
    fun frame(frameNanos: Long): Boolean {
        val view = viewport ?: return false
        val current = rendered ?: return false
        val dtMs = if (lastFrameNanos == 0L) FIRST_FRAME_DT_MS else ((frameNanos - lastFrameNanos) / 1e6).coerceIn(0.0, MAX_FRAME_DT_MS)
        lastFrameNanos = frameNanos

        pendingFit?.takeIf { !grabbed }?.let { model ->
            pendingFit = null
            frameRoute(model, current, view)
        }
        val activeFlight = flight
        val activeFling = fling
        val next = when {
            activeFlight != null -> {
                val elapsed = (frameNanos - flightStartNanos) / 1e6
                if (activeFlight.isOver(elapsed)) flight = null
                activeFlight.at(elapsed).also { target = it }
            }

            activeFling != null && !grabbed -> {
                val (moved, left) = activeFling.step(current, dtMs, view)
                fling = left.takeUnless { it.isSpent }
                moved.also { target = it }
            }

            grabbed -> target ?: current
            else -> {
                val goal = target ?: current
                lerpTransform(current, goal, dtMs).let { if (settled(it, goal)) goal else it }
            }
        }
        rendered = next
        zoomedIn.value = next.scale > view.minScale * ZOOMED_IN_FACTOR

        // Stepped while live, plus one frame after the last ends so it draws flat.
        if (impulses.isNotEmpty()) {
            val nowMs = frameNanos / 1e6
            impulses = stepImpulses(impulses, nowMs, dtMs)
            surfaceImpulses = surfaceFrame(impulses, nowMs)
        }

        val moving = flight != null || fling != null || target?.let { !settled(next, it) } == true ||
            spotlight?.isAnimating == true || isolate?.isAnimating == true ||
            routeRamp.isAnimating || dimRamp.isAnimating || impulses.isNotEmpty()
        val readyPixels = if (rendererReady) draw(next, view) else false
        val more = moving || readyPixels
        snapshotGeneration++
        if (!more) {
            lastFrameNanos = 0L
            if (rendererReady) scheduleSnapshot()
        }
        return more
    }

    /**
     * Copies what the surface shows once the frame just asked for has had time to reach it; dropped
     * if anything moves first.
     */
    private fun scheduleSnapshot() {
        val generation = snapshotGeneration
        main.postDelayed({
            val target = surface
            val view = viewport
            if (generation != snapshotGeneration || target == null || !target.isValid || view == null) return@postDelayed
            val width = (view.width * density / SNAPSHOT_DOWNSCALE).toInt().coerceAtLeast(1)
            val height = (view.height * density / SNAPSHOT_DOWNSCALE).toInt().coerceAtLeast(1)
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            runCatching {
                PixelCopy.request(target, bitmap, { result ->
                    if (result == PixelCopy.SUCCESS && generation == snapshotGeneration) snapshots.value = bitmap
                }, main)
            }
        }, SNAPSHOT_DELAY_MS)
    }

    /**
     * Done with: the renderer goes to [keep], for the next map to draw on, if it has drawn and is
     * still well; otherwise it lets go of the device and every texture.
     */
    fun dispose(keep: ((KeptMapRenderer) -> Unit)? = null) {
        scope.cancel()
        recovery?.cancel()
        if (keep != null && everReady && !lost.value && supported.value) {
            keep(KeptMapRenderer(manifest, renderer, planner, preview, previewUploaded, rgb565))
        } else {
            renderer.quit()
            preview?.recycle()
        }
        preview = null
    }

    /**
     * Opens station [stationId]'s sheet over the map, as a transfer or a hub's member tapped in a
     * sheet does: its marker spotlit and flown to. False when the map doesn't draw it, for the
     * caller to open its page instead.
     */
    fun selectStation(stationId: String): Boolean {
        val marker = data.points.markerOf(stationId) ?: return false
        select(stationSelection(stationId, marker), null)
        return true
    }

    /** A station's selection: one side of a split halte opens its hub on that side, as on the web. */
    private fun stationSelection(stationId: String, point: MapPoint): MapSelection.Spotlit =
        directionalHubOf(stationId)?.let { slug -> MapSelection.Hub(slug, point, memberId = stationId) }
            ?: MapSelection.Station(stationId, point)

    /**
     * Draws [legs] from [fromId] to [toId] over the map, which fades back behind it once a line is
     * drawn; no legs, just the pair's pins, as a link's come before its fare. The camera frames each
     * pair once, when its line first draws. A route stands an isolated line down.
     */
    fun setRoute(legs: List<RouteLeg>, fromId: String?, toId: String?, progress: RideProgress? = null) {
        // A running trip's every move redraws only the rider, not the route under them.
        val ask = Triple(legs, fromId, toId)
        val model = when {
            ask == builtFor -> route
            // Pins at most: the corridors and line paths, slow to prepare, are only for legs. Every
            // opening clears a route, and preparing them held up the zoom out of home's card.
            legs.isEmpty() -> buildRouteOverlayModel(legs, fromId, toId, data.points, ::lineColor)
            else -> buildRouteOverlayModel(legs, fromId, toId, data.points, ::lineColor, corridors, linePaths, connectors)
        }
        builtFor = ask
        val now = SystemClock.uptimeMillis()
        route = model
        // Without one, the last paint fades out.
        if (model != null) routePills = routePaint(model, progress)
        val hasLine = model?.overlay?.segments?.isNotEmpty() == true
        routeRamp.set(model != null, now)
        dimRamp.set(hasLine, now)
        val pair = "$fromId|$toId"
        when {
            model == null -> {
                fittedPair = null
                pendingFit = null
            }

            pair != fittedPair -> {
                if (hasLine) fittedPair = pair
                pendingFit = model
            }
        }
        if (model != null && selected.value is MapSelection.Line) clearSelection()
        riderAt = if (model != null && progress != null) riderSpot(model, progress)?.at else null
        val rider = riderAt
        if (followingRider.value && rider != null) {
            // On the rider rather than the whole route.
            pendingFit = null
            follow(rider)
        }
        invalidate()
    }

    fun clearRoute() = setRoute(emptyList(), null, null)

    /** [model]'s paint, with [progress]'s rider on it and the stretch behind them greyed. */
    private fun routePaint(model: RouteOverlayModel, progress: RideProgress?): List<Pill> {
        if (progress == null) return routeDrawItems(model.overlay).map { it.pill() }
        val overlay = model.overlay.copy(segments = model.overlay.segments + riddenSegments(model, progress))
        val rider = riderSpot(model, progress)?.let(::riderDrawItems).orEmpty()
        return (routeDrawItems(overlay) + rider).map { it.pill() }
    }

    private fun lineColor(lineKey: String): String? = lineColorOf(lineKey) ?: data.lines.lineOf(lineKey)?.color

    /** Flies onto [model]: its whole line framed, or its lone pins brought into view at this zoom. */
    private fun frameRoute(model: RouteOverlayModel, current: Transform, view: Viewport) {
        val b = model.bounds
        val to = if (model.overlay.segments.isNotEmpty()) {
            view.fit(b.minX, b.minY, b.maxX, b.maxY, ROUTE_FIT_PADDING_DP)
        } else {
            view.focus(target ?: current, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)
        }
        fly(current, to, Flight.TO_ROUTE_MS)
    }

    /** Closes the sheet: the spotlight or the isolate fades out and the camera settles back into range. */
    fun clearSelection() {
        choices.value = emptyList()
        if (selected.value == null) return
        selected.value = null
        val now = SystemClock.uptimeMillis()
        spotlight?.exit(now)
        isolate?.exit(now)
        applyInsets(null)
        riderAt?.let(::follow)
        invalidate()
    }

    /**
     * Isolates line [key], `OPERATOR:CODE`, its sheet taking the place of what was open: opened from
     * station [fromStationId]'s sheet, its way back leads there. False when the map has no traced
     * geometry for it, for the caller to open its page instead.
     */
    fun isolateLine(key: String, fromStationId: String? = null): Boolean {
        val line = data.lines.lineOf(key) ?: return false
        val current = isolate
        if (current == null || current.key != key || current.isLeaving) {
            val shapes = lineCutShapes(line, data.points, data.labels)
            if (shapes.isEmpty()) return false
            val now = SystemClock.uptimeMillis()
            isolate = LineIsolate.after(current, key, shapes, now, alsoDrawn = spotlight?.lastFade)
            // The line is the answer now: a halo left on one stop would read as a second selection.
            spotlight?.exit(now)
        }
        choices.value = emptyList()
        selected.value = MapSelection.Line(line, fromStationId)
        applyInsets(selected.value)
        invalidate()
        return true
    }

    /** OTW's pair is [docked] (both ends set): its sheet's dock takes its reserve off the foot. */
    fun setRouteDocked(docked: Boolean) {
        if (docked == routeDocked) return
        routeDocked = docked
        if (selected.value == MapSelection.Route) applyInsets(selected.value)
    }

    /** Opens OTW's sheet over the route, standing down a spotlight or an isolated line. */
    fun openRouteSheet() {
        choices.value = emptyList()
        val now = SystemClock.uptimeMillis()
        spotlight?.exit(now)
        isolate?.exit(now)
        selected.value = MapSelection.Route
        applyInsets(selected.value)
        invalidate()
    }

    /**
     * Asks which of the lines [keys] a tap meant, as a stroke several lines share does on the artwork:
     * the streets layer draws a colour's lines as one stroke (13, 13E and L13E). False when fewer than
     * two of them are known here, for the caller to open the one it has.
     */
    fun offerLineChoices(keys: List<String>): Boolean {
        val known = keys.distinct().mapNotNull(data.lines::lineOf)
        if (known.size < 2) return false
        choices.value = known
        return true
    }

    /** One of [lineChoices] picked. */
    fun chooseLine(key: String) {
        if (isolateLine(key)) onHit()
    }

    fun dismissLineChoices() {
        choices.value = emptyList()
    }

    /** Back from a line's sheet to the station's it was opened from, else closed. */
    fun backFromLine() {
        val from = (selected.value as? MapSelection.Line)?.fromStationId
        if (from == null || !selectStation(from)) clearSelection()
    }

    /**
     * Shows [selection]: its point spotlit, the rest of the map faded, its name lit with it and a
     * ring in [color] (neutral until the station's line colour arrives), flown to the middle of
     * what the sheet leaves showing. Takes over from what's lit already, an isolated line
     * included, without the map brightening in between.
     */
    private fun select(selection: MapSelection.Spotlit, color: Rgb?) {
        val point = selection.point
        val now = SystemClock.uptimeMillis()
        choices.value = emptyList()
        selected.value = selection
        spotlight = Spotlight(
            point = point,
            label = markerLabel(point, data.labels),
            color = color ?: Rgb.Neutral,
            startMs = now,
            fadeFrom = seedFadeFrom(spotlight?.lastFade, isolate?.lastFade),
        )
        isolate?.exit(now)
        // A side of a split halte tints like the station it is, a hub otherwise by the caller's colour.
        val tintStationId = when (selection) {
            is MapSelection.Station -> selection.stationId
            is MapSelection.Hub -> selection.memberId
        }
        if (tintStationId != null && color == null) {
            scope.launch {
                val tint = ringColorOf(tintStationId) ?: return@launch
                val current = spotlight ?: return@launch
                if (current.point === point) {
                    current.color = tint
                    invalidate()
                }
            }
        }
        val view = viewport
        if (view != null) {
            applyInsets(selection, settle = false)
            val from = rendered ?: return
            fly(from, viewport!!.focus(from, point.centerX, point.centerY), Flight.TO_POINT_MS)
        }
        invalidate()
    }

    /**
     * [selection]'s bands on this view, the web's `surfaceInset`: a sheet's peek off the foot, plus
     * the dock's reserve where actions dock above it, and the floating header off the top (its
     * fallback height until one has been measured). With nothing selected, the rest fraction alone.
     */
    private fun Viewport.withInsets(selection: MapSelection?): Viewport = when (selection) {
        null -> copy(insetBottom = height * restFraction, insetTop = 0.0)
        MapSelection.Route -> copy(
            insetBottom = height * Viewport.PEEK_FRACTION + if (routeDocked) DOCK_RESERVE_DP else 0.0,
            insetTop = floatingHeader(),
        )
        is MapSelection.Line -> copy(insetBottom = height * Viewport.PEEK_FRACTION, insetTop = floatingHeader())
        is MapSelection.Station, is MapSelection.Hub -> copy(
            insetBottom = height * Viewport.PEEK_FRACTION + DOCK_RESERVE_DP,
            insetTop = floatingHeader(),
        )
    }

    private fun floatingHeader(): Double = if (headerHeight > 0) headerHeight else HEADER_FALLBACK_DP

    /**
     * The floating header over the map's top is now [heightDp] tall: the camera keeps a selection
     * out from under it.
     */
    fun setFloatingHeaderHeight(heightDp: Double) {
        if (heightDp <= 0 || heightDp == headerHeight) return
        headerHeight = heightDp
        val selection = selected.value ?: return
        // A spotlit station or hub goes back to the middle of what the header leaves, as the web
        // flies to it again once its header is measured; a line or a route has no point and only settles.
        if (selection !is MapSelection.Spotlit) {
            applyInsets(selection)
            return
        }
        applyInsets(selection, settle = false)
        val from = rendered ?: return
        val view = viewport ?: return
        fly(from, view.focus(target ?: from, selection.point.centerX, selection.point.centerY), Flight.TO_POINT_MS)
    }

    /**
     * The view's bands are now [selection]'s. With [settle], a camera out of the new range glides
     * back into it, as the web re-settles when a sheet goes.
     */
    private fun applyInsets(selection: MapSelection?, settle: Boolean = true) {
        val view = viewport?.withInsets(selection) ?: return
        viewport = view
        val current = rendered ?: return
        val clamped = view.clamp(current)
        if (settle && clamped != current) fly(current, clamped, Flight.SETTLE_MS) else target = target?.let(view::clamp)
    }

    /**
     * With nothing selected, a sheet now covers [fraction] of the view's height: the camera keeps
     * the map clear of it from here on.
     */
    fun setRestInset(fraction: Double) {
        if (fraction == restFraction) return
        restFraction = fraction
        if (selected.value == null) applyInsets(null, settle = false)
    }

    /** The stations shown above the sheet, nearest the middle of what shows first. */
    fun stationsInView(limit: Int = STATIONS_IN_VIEW): List<String> {
        val view = viewport ?: return emptyList()
        val at = rendered ?: return emptyList()
        return stationsInView(data.points, at, view, limit)
    }

    /**
     * Brings world point ([x], [y]) to the middle of what the sheet leaves showing: flown to with the
     * map up, or where it opens with the surface not there yet.
     */
    fun centreOn(x: Double, y: Double) {
        val view = viewport
        val from = rendered
        if (view == null || from == null) {
            startSpot = x to y
            return
        }
        fly(from, view.focus(from, x, y), Flight.TO_POINT_MS)
    }

    /** Keeps the rider in view from here on, zoomed in on them, until the map is panned or pinched. */
    fun followRider() {
        followingRider.value = true
        followZoomed = false
        riderAt?.let { at ->
            // The route's framing, asked for as it was drawn a moment ago, would land after this and
            // pull the camera back out to the whole route.
            pendingFit = null
            follow(at)
        }
    }

    /** The camera onto [at], the rider: flown in close the first time, then kept on them. */
    private fun follow(at: WorldPoint) {
        // A station or line opened over the trip has the camera until its sheet goes.
        if (!followingRider.value || selected.value != null || grabbed) return
        val view = viewport ?: return
        val from = rendered ?: return
        val scale = if (followZoomed) (target ?: from).scale else max(FOLLOW_SCALE, view.minScale)
        val to = view.focus(Transform(from.tx, from.ty, scale), at.x, at.y)
        if (!followZoomed) {
            followZoomed = true
            fly(from, to, Flight.TO_ROUTE_MS)
        } else if (flight == null) {
            target = to
        }
        invalidate()
    }

    /** Back to the whole map, as the web's "Kembali ke tampilan penuh". */
    fun recenter() {
        val view = viewport ?: return
        val from = rendered ?: return
        fly(from, view.clamp(Transform(0.0, 0.0, view.minScale)), Flight.TO_POINT_MS)
    }

    /** A ripple's animation is over. */
    fun rippleDone(id: Long) {
        tapRipples.value = tapRipples.value.filterNot { it.id == id }
    }

    /** "Muat ulang peta": the renderer made again, its tries counted afresh. */
    fun retryRenderer() {
        lost.value = false
        recoveryAttempt = 0
        recovery?.cancel()
        surface?.let { target ->
            onTexturesLost()
            renderer.attach(target)
        }
    }

    private fun fly(from: Transform, to: Transform, durationMs: Double) {
        if (reducedMotion) {
            fling = null
            flight = null
            target = to
            rendered = to
            invalidate()
            return
        }
        fling = null
        flight = Flight(from, to, durationMs)
        flightStartNanos = System.nanoTime()
        invalidate()
    }

    private fun overlay(nowMs: Long): FloatArray {
        val selection = spotlight?.frame(nowMs)
        if (spotlight?.isGone == true) spotlight = null
        val line = isolate?.frame(nowMs)
        if (isolate?.isGone == true) isolate = null
        val routeAlpha = routeRamp.value(nowMs)
        val dim = dimRamp.value(nowMs)
        val treatment = mapTreatment(selection, line, RouteTreatment(ROUTE_FADE_MAX * dim, ROUTE_DESATURATE_MAX * dim).takeIf { dim > 0 })
        val pills = buildList {
            if (routeAlpha > 0) routePills.mapTo(this) { it.copy(alpha = routeAlpha) }
            if (showHitboxes) addAll(hitboxes)
        }
        return packOverlay(treatment, pills)
    }

    private fun draw(t: Transform, view: Viewport): Boolean {
        val nowMs = SystemClock.uptimeMillis()
        val plan = planner.frame(t, view.width, view.height, min(density.toDouble(), MAX_RENDER_DPR), nowMs)
        val cols = manifest.grid.cols
        plan.releases.forEach { renderer.release(it.key(cols)) }
        plan.upload?.let { (request, bitmap) -> renderer.upload(request.tile.key(cols), bitmap) }
        plan.starts.forEach(::fetch)

        val count = plan.draws.size + if (plan.needsPreview && previewUploaded) 1 else 0
        val keys = IntArray(count)
        val rects = FloatArray(count * 4)
        var i = 0
        // Under everything, where any tile is still on its way.
        if (plan.needsPreview && previewUploaded) {
            keys[0] = PREVIEW_KEY
            rects[2] = manifest.worldWidth.toFloat()
            rects[3] = manifest.worldHeight.toFloat()
            i = 1
        }
        val tileW = manifest.tileSize.w
        val tileH = manifest.tileSize.h
        for (draw in plan.draws) {
            keys[i] = draw.tile.key(cols)
            rects[i * 4] = (draw.tile.col * tileW).toFloat()
            rects[i * 4 + 1] = (draw.tile.row * tileH).toFloat()
            rects[i * 4 + 2] = tileW.toFloat()
            rects[i * 4 + 3] = tileH.toFloat()
            i++
        }
        renderer.submit(
            RenderFrame(
                tx = (t.tx * density).toFloat(),
                ty = (t.ty * density).toFloat(),
                scale = (t.scale * density).toFloat(),
                keys = keys,
                rects = rects,
                count = count,
                overlay = overlay(nowMs),
                complete = !plan.needsPreview && plan.draws.isNotEmpty(),
                impulses = packImpulses(),
                impulseCount = min(surfaceImpulses.size, MAX_IMPULSES),
                dpr = density,
            ),
        )
        return plan.hasReadyPixels
    }

    private fun fetch(request: TileRequest) {
        scope.launch {
            val bitmap = repository.tile(manifest, request).getOrNull()?.let { decode(it) }
            if (bitmap != null) {
                planner.fetched(request, bitmap)
            } else {
                planner.failed(request, SystemClock.uptimeMillis())
                // Its retry only comes from a frame; ask for one once it's due.
                scope.launch {
                    delay(TilePlanner.RETRY_AFTER_MS)
                    invalidate()
                }
            }
            invalidate()
        }
    }

    private suspend fun decode(bytes: ByteArray): Bitmap? = withContext(Dispatchers.Default) {
        val options = BitmapFactory.Options().apply {
            inPreferredConfig = if (rgb565) Bitmap.Config.RGB_565 else Bitmap.Config.ARGB_8888
        }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    }

    private fun onRendererReady(rgb565: Boolean) {
        this.rgb565 = rgb565
        rendererReady = true
        everReady = true
        val held = preview
        if (previewUploaded) {
            // Carried over from the last surface with the tiles.
        } else if (held != null) {
            renderer.upload(PREVIEW_KEY, held, recycle = false)
            previewUploaded = true
        } else if (!previewLoading) {
            previewLoading = true
            scope.launch {
                preview = repository.preview(manifest).getOrNull()?.let { decode(it) }
                previewLoading = false
                val loaded = preview
                if (loaded != null && rendererReady) {
                    renderer.upload(PREVIEW_KEY, loaded, recycle = false)
                    previewUploaded = true
                }
                invalidate()
            }
        }
        invalidate()
    }

    /**
     * The renderer couldn't go on. Never having drawn, this device can't draw the map at all; lost
     * after drawing (the GPU reset, or out of memory), it is made again, waiting longer each time as
     * the web's map does, until the tries run out and the rider is asked.
     */
    private fun onRendererLost() {
        rendererReady = false
        if (!everReady) {
            supported.value = false
            return
        }
        val wait = RECOVERY_BACKOFF_MS.getOrNull(recoveryAttempt)
        if (wait == null) {
            lost.value = true
            return
        }
        recoveryAttempt++
        recovery?.cancel()
        recovery = scope.launch {
            delay(wait)
            // Without a surface the next one makes the renderer anyway.
            val target = surface ?: return@launch
            onTexturesLost()
            renderer.attach(target)
        }
    }

    /** The renderer was made afresh for a new surface: every texture goes up again. */
    private fun onTexturesLost() {
        planner.forgetResidency()
        previewUploaded = false
    }

    private fun handle(events: List<MapGestures.Event>) {
        val view = viewport ?: return
        for (event in events) {
            val t = target ?: return
            when (event) {
                MapGestures.Event.Grabbed -> {
                    // The finger picks the map up where the eye sees it.
                    fling = null
                    flight = null
                    target = rendered
                    grabbed = true
                }

                MapGestures.Event.Released -> grabbed = false

                is MapGestures.Event.Pan -> {
                    target = view.clamp(Transform(t.tx + event.dx, t.ty + event.dy, t.scale))
                    chromeVisible.value = false
                    followingRider.value = false
                    onUserMove()
                }

                MapGestures.Event.PinchStarted -> pinchStartScale = t.scale

                is MapGestures.Event.Pinch -> {
                    target = view.zoomAt(t, event.anchorX, event.anchorY, pinchStartScale * event.factor / t.scale)
                    chromeVisible.value = false
                    followingRider.value = false
                    onUserMove()
                }

                is MapGestures.Event.Fling -> fling = Fling(event.vx, event.vy)

                is MapGestures.Event.Tap -> {
                    ripple(event.x, event.y)
                    tap(t, event.x, event.y)
                }

                is MapGestures.Event.DoubleTap -> {
                    ripple(event.x, event.y)
                    val zoomed = if (t.scale >= view.maxScale * MAX_SCALE_TOLERANCE) {
                        view.zoomAt(t, event.x, event.y, view.minScale / t.scale)
                    } else {
                        view.zoomAt(t, event.x, event.y, min(view.maxScale, t.scale * 2) / t.scale)
                    }
                    fly(rendered ?: t, zoomed, Flight.ZOOM_STEP_MS)
                }
            }
            if (grabbed) rendered = target
        }
        invalidate()
    }

    /**
     * A tap: a station's marker or name opens its sheet, a hub's region the hub's, a line's stroke
     * isolates it, and empty map closes whatever is open, as on the web. A stroke several lines
     * share asks which, as the geometry can't tell.
     */
    private fun ripple(x: Double, y: Double) {
        onTap()
        // A tap on a point already pressed; an empty one ripples, in the surface or the ring without it.
        if (liftedHadPress) return
        if (surfaceFeedback) {
            impulses = impulses + ImpulseState.Ripple(impulseIds++, x, y, start = SystemClock.uptimeMillis().toDouble())
            invalidate()
        } else {
            tapRipples.value = (tapRipples.value + TapRipple(rippleIds++, (x * density).toFloat(), (y * density).toFloat())).takeLast(MAX_RIPPLES)
        }
    }

    /** This frame's impulses as [MapNative.draw] reads them: surface pixels, y down. */
    private fun packImpulses(): FloatArray {
        if (surfaceImpulses.isEmpty()) return NO_IMPULSES
        val count = min(surfaceImpulses.size, MAX_IMPULSES)
        val out = FloatArray(count * MapNative.IMPULSE_STRIDE)
        surfaceImpulses.takeLast(count).forEachIndexed { i, impulse ->
            val at = i * MapNative.IMPULSE_STRIDE
            out[at] = (impulse.x * density).toFloat()
            out[at + 1] = (impulse.y * density).toFloat()
            out[at + 2] = (impulse.radius * density).toFloat()
            out[at + 3] = impulse.amount.toFloat()
            out[at + 4] = if (impulse.kind == SurfaceImpulse.Kind.PRESS) 1f else 0f
        }
        return out
    }

    private fun tap(t: Transform, x: Double, y: Double) {
        val choosing = choices.value.isNotEmpty()
        choices.value = emptyList()
        val worldX = t.worldX(x)
        val worldY = t.worldY(y)
        val slop = TOUCH_HIT_SLOP_DP / t.scale
        pickStation?.let { pick ->
            val station = hitTest(worldX, worldY, data.points, data.labels, slop) as? MapHit.Station
            if (station != null && pick(station.point.stationId)) {
                gestures.forgetTap()
                onHit()
            }
            return
        }
        val opened = when (val hit = hitTest(worldX, worldY, data.points, data.labels, slop)) {
            is MapHit.Station -> {
                select(stationSelection(hit.point.stationId, hit.point), null)
                true
            }

            // A hub not yet known (its list still loading) opens nothing rather than the wrong page.
            is MapHit.Hub -> hubFor(hit.point.id)?.let { (slug, color) ->
                select(MapSelection.Hub(slug, hit.point), color)
                true
            } ?: false

            // The lines run under every point, so a stroke only counts once every point has missed.
            null -> {
                val near = linesNear(data.lines, worldX, worldY, slop)
                when {
                    near.size == 1 && isolateLine(near.single()) -> true
                    near.size > 1 -> {
                        choices.value = near.mapNotNull(data.lines::lineOf)
                        true
                    }

                    else -> {
                        // Nothing to close: the tap is for the title pill.
                        if (selected.value == null && !choosing) chromeVisible.value = !chromeVisible.value
                        clearSelection()
                        false
                    }
                }
            }
        }
        if (opened) {
            // It opened something, so a second tap isn't a zoom.
            gestures.forgetTap()
            onHit()
        }
    }

    private fun dp(px: Float): Double = px / density.toDouble()

    private fun invalidate() {
        invalidations.trySend(Unit)
    }

    internal companion object {
        private val NO_IMPULSES = FloatArray(0)


        /** A stand-in for a quarter-second morph needn't be sharp. */
        const val SNAPSHOT_DOWNSCALE = 2.0

        /** The floating header before its first measurement: a row of roundels and a name, padded. */
        const val HEADER_FALLBACK_DP = 104.0

        /** What the docked actions take above the peek: their 24 dp half less the 16 dp they sit inside the sheet. */
        const val DOCK_RESERVE_DP = 8.0

        /** The preview's texture, apart from every tile's `row * cols + col`. */
        const val PREVIEW_KEY = -1

        /** The web's debug pink for tap targets, see-through. */
        val HITBOX_COLOR = Pill(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.6, 0.3)

        /** A route's capsule, at full strength. */
        fun RouteDrawItem.pill(): Pill = Pill(ax, ay, bx, by, r, r, color.r, color.g, color.b, 1.0)

        /** Past this of the whole-map fit, the map is zoomed in and the way back to it shows. */
        const val ZOOMED_IN_FACTOR = 1.02

        /** The web's waits before each try at making a lost renderer again. */
        val RECOVERY_BACKOFF_MS = listOf(250L, 750L, 2_000L, 5_000L, 10_000L)

        /** The web's ripples: four at once at most. */
        const val MAX_RIPPLES = 4

        /** How close the camera comes in on a followed rider: stations and their names easy to read. */
        const val FOLLOW_SCALE = 0.7

        /** How many stations "Sekitar" lists for a panned map. */
        const val STATIONS_IN_VIEW = 6

        /** A route's framing keeps this clear of the view's edges, as on the web. */
        const val ROUTE_FIT_PADDING_DP = 48.0

        /** [point]'s shape in this pill's colour. */
        fun Pill.pill(point: MapPoint): Pill =
            copy(ax = point.ax, ay = point.ay, bx = point.bx, by = point.by, r = point.r, cr = point.cornerRadius)

        /** A finger is broader than a pointer, so taps get this much grace around each target. */
        const val TOUCH_HIT_SLOP_DP = 12.0

        /** At the finest zoom, within rounding: a double tap there zooms back out. */
        const val MAX_SCALE_TOLERANCE = 0.98

        /** The first frame after a still spell has no previous one to measure from. */
        const val FIRST_FRAME_DT_MS = 16.0

        /** Long enough for the frame just asked for to be presented. */
        const val SNAPSHOT_DELAY_MS = 100L

    }
}

/** A tap's ripple, at ([xPx], [yPx]) on the surface. */
data class TapRipple(val id: Long, val xPx: Float, val yPx: Float)
