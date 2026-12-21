package id.shiorilabs.commute.feature.map.domain

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * The geometry of the map's zoom out of home's card and its shrink back in, ported from the web's
 * `utils/map-morph-camera.ts`. The web's `previewCamera` is [Viewport.initial] here, which reads the
 * world's size off the manifest rather than hardcoding it; and the map opens where it was left
 * (MapSession), so the first frame's camera is handed in rather than always that one.
 */

/** A rect on screen, in the same units as the viewport it's measured against. */
data class CardRect(val left: Double, val top: Double, val width: Double, val height: Double)

/** How far each edge of the viewport is cut in to leave the card: the web's `inset()` offsets. */
data class CardInset(val top: Double, val right: Double, val bottom: Double, val left: Double)

/**
 * The viewport shrunk uniformly to cover the card and centred on it: what lands on screen at
 * `point * scale + (tx, ty)`. The card's thumbnail draws exactly this, so the zoom's first frame
 * is the card itself.
 */
data class CardZoom(val scale: Double, val tx: Double, val ty: Double, val inset: CardInset)

/**
 * The web's `cardZoom`. Uniform cover keeps the clip's edge and the content's together on the
 * binding axis for the whole morph, since both interpolate linearly. Null without area.
 */
fun cardZoom(card: CardRect, viewportW: Double, viewportH: Double): CardZoom? {
    if (card.width <= 0 || card.height <= 0 || viewportW <= 0 || viewportH <= 0) return null
    val scale = max(card.width / viewportW, card.height / viewportH)
    return CardZoom(
        scale = scale,
        tx = card.left + card.width / 2 - scale * viewportW / 2,
        ty = card.top + card.height / 2 - scale * viewportH / 2,
        inset = CardInset(
            top = card.top,
            right = viewportW - card.left - card.width,
            bottom = viewportH - card.top - card.height,
            left = card.left,
        ),
    )
}

/**
 * The web's `cardWorldCamera`: the world → screen camera of the card's thumbnail, [first] (the
 * map's first frame) shrunk by [cardZoom]. The shrink back ends here, so its last frame is the card.
 */
fun cardWorldCamera(card: CardRect, viewportW: Double, viewportH: Double, first: Transform): Transform? {
    val zoom = cardZoom(card, viewportW, viewportH) ?: return null
    return Transform(
        tx = zoom.tx + zoom.scale * first.tx,
        ty = zoom.ty + zoom.scale * first.ty,
        scale = zoom.scale * first.scale,
    )
}

/** The web's `visibleTiles`: the tiles of [manifest]'s grid under [camera] on a [viewportW] × [viewportH] view. */
fun visibleTiles(camera: Transform, viewportW: Double, viewportH: Double, manifest: MapManifest): List<TileId> {
    val tw = manifest.tileSize.w
    val th = manifest.tileSize.h
    val cols = manifest.grid.cols
    val rows = manifest.grid.rows
    fun clampCol(v: Double) = min(cols - 1, max(0, floor(v).toInt()))
    fun clampRow(v: Double) = min(rows - 1, max(0, floor(v).toInt()))
    val c0 = clampCol(-camera.tx / camera.scale / tw)
    val c1 = clampCol((viewportW - camera.tx) / camera.scale / tw - 1e-9)
    val r0 = clampRow(-camera.ty / camera.scale / th)
    val r1 = clampRow((viewportH - camera.ty) / camera.scale / th - 1e-9)
    return buildList {
        for (r in r0..r1) for (c in c0..c1) add(TileId(r, c))
    }
}
