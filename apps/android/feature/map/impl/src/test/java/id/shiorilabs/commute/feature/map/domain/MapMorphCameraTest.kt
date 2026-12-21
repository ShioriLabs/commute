package id.shiorilabs.commute.feature.map.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.floor
import kotlin.math.max

/**
 * Cases from the web's `map-morph-camera.test.ts`. Its `previewCamera` is [Viewport.initial] on the
 * FDTJ world here; the constants-in-sync cases have nothing to check, the app reading them off the
 * manifest and points.
 */
class MapMorphCameraTest {

    private val worldW = 9513.57
    private val worldH = 6726.88
    private val anchor = WebMapData.points.points.first { it.id == Viewport.INITIAL_STATION_ID }

    private fun previewCamera(w: Double, h: Double): Transform =
        Viewport(w, h, worldW, worldH).initial(anchor.centerX, anchor.centerY)

    @Test
    fun `the preview camera uses scale 0_5 with the anchor centred on a phone`() {
        val (tx, ty, scale) = previewCamera(390.0, 844.0)
        assertEquals(0.5, scale, 0.0)
        assertEquals(390 / 2 - anchor.centerX * 0.5, tx, 1e-6)
        assertEquals(844 / 2 - anchor.centerY * 0.5, ty, 1e-6)
        assertTrue(tx <= 0 && tx >= 390 - worldW * 0.5)
        assertTrue(ty <= 0 && ty >= 844 - worldH * 0.5)
    }

    @Test
    fun `the preview camera clamps rather than centring on a desktop`() {
        val (tx, ty, scale) = previewCamera(1280.0, 720.0)
        assertEquals(0.5, scale, 0.0)
        assertTrue(tx <= 0 && tx >= 1280 - worldW * 0.5)
        assertTrue(ty <= 0 && ty >= 720 - worldH * 0.5)
    }

    @Test
    fun `the preview camera cover-fits above the floor on oversized views`() {
        val scale = previewCamera(6000.0, 4000.0).scale
        assertEquals(max(6000 / worldW, 4000 / worldH), scale, 1e-9)
        assertTrue(scale > 0.5)
    }

    @Test
    fun `the preview camera centres an axis the scaled map doesn't fill`() {
        val (_, ty, scale) = previewCamera(8000.0, 400.0)
        val scaledH = worldH * scale
        if (scaledH <= 400) assertEquals((400 - scaledH) / 2, ty, 1e-6) else assertTrue(ty <= 0)
    }

    @Test
    fun `the draw radiates from the middle of the screen at any size`() {
        for ((w, h) in listOf(390.0 to 844.0, 820.0 to 1180.0, 1440.0 to 900.0, 1920.0 to 1080.0, 3840.0 to 2160.0)) {
            val (tx, ty, scale) = previewCamera(w, h)
            assertEquals(w / 2, tx + anchor.centerX * scale, 1e-6)
            assertEquals(h / 2, ty + anchor.centerY * scale, 1e-6)
        }
    }

    private val card = CardRect(left = 200.0, top = 300.0, width = 168.0, height = 128.0)

    @Test
    fun `card zoom covers the card on the binding axis and overflows the other`() {
        val z = cardZoom(card, 1440.0, 900.0)!!
        assertEquals(max(168.0 / 1440, 128.0 / 900), z.scale, 1e-9)
        // Height binds on a wide desktop: the content's top and bottom land on the card's.
        assertEquals(300.0, z.ty, 1e-6)
        assertEquals(428.0, z.ty + z.scale * 900, 1e-6)
        // Width overflows evenly around the card's centre.
        assertEquals(284.0, z.tx + z.scale * 1440 / 2, 1e-6)
        assertTrue(z.tx <= 200)
    }

    @Test
    fun `card zoom binds width on a tall phone`() {
        val z = cardZoom(card, 390.0, 844.0)!!
        assertEquals(168.0 / 390, z.scale, 1e-9)
        assertEquals(200.0, z.tx, 1e-6)
    }

    @Test
    fun `card zoom insets the viewport down to the card`() {
        val z = cardZoom(card, 1440.0, 900.0)!!
        assertEquals(CardInset(top = 300.0, right = 1440.0 - 368, bottom = 900.0 - 428, left = 200.0), z.inset)
    }

    @Test
    fun `card zoom is null without area`() {
        assertNull(cardZoom(card.copy(width = 0.0), 1440.0, 900.0))
        assertNull(cardZoom(card, 0.0, 900.0))
    }

    @Test
    fun `visible tiles cover exactly the tiles under a phone`() {
        val manifest = MapManifest(
            version = "test",
            build = "test",
            viewBox = listOf(0.0, 0.0, worldW, worldH),
            grid = MapManifest.Grid(rows = 8, cols = 8),
            tileSize = MapManifest.TileSize(worldW / 8, worldH / 8),
            raster = MapManifest.Raster("webp", listOf(0.5, 1.0, 2.0)),
        )
        val cam = previewCamera(390.0, 844.0)
        val tiles = visibleTiles(cam, 390.0, 844.0, manifest)
        val tw = worldW / 8
        val th = worldH / 8
        val left = -cam.tx / cam.scale
        val top = -cam.ty / cam.scale
        val right = left + 390 / cam.scale
        val bottom = top + 844 / cam.scale
        for (tile in tiles) {
            assertTrue(tile.col * tw < right && (tile.col + 1) * tw > left)
            assertTrue(tile.row * th < bottom && (tile.row + 1) * th > top)
        }
        val cols = tiles.map { it.col }.toSet().size
        val rows = tiles.map { it.row }.toSet().size
        assertEquals(cols * rows, tiles.size)
        assertEquals((floor(right / tw) - floor(left / tw) + 1).toInt(), cols)
        assertEquals((floor(bottom / th) - floor(top / th) + 1).toInt(), rows)
    }

    private val lowCard = CardRect(left = 200.0, top = 600.0, width = 168.0, height = 128.0)

    @Test
    fun `the card's world camera puts the first frame's middle at the card's`() {
        val first = previewCamera(390.0, 844.0)
        val cam = cardWorldCamera(lowCard, 390.0, 844.0, first)!!
        assertEquals(lowCard.left + lowCard.width / 2, cam.tx + anchor.centerX * cam.scale, 1e-6)
        assertEquals(lowCard.top + lowCard.height / 2, cam.ty + anchor.centerY * cam.scale, 1e-6)
    }

    @Test
    fun `the card's world camera is the first frame's times the card shrink`() {
        val first = previewCamera(1440.0, 900.0)
        val cam = cardWorldCamera(lowCard, 1440.0, 900.0, first)!!
        assertEquals(first.scale * cardZoom(lowCard, 1440.0, 900.0)!!.scale, cam.scale, 1e-9)
    }

    @Test
    fun `the card's world camera is null without area`() {
        assertNull(cardWorldCamera(lowCard.copy(height = 0.0), 390.0, 844.0, previewCamera(390.0, 844.0)))
    }
}
