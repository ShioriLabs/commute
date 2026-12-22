package id.shiorilabs.commute.feature.map.presentation

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import dagger.hilt.android.qualifiers.ApplicationContext
import id.shiorilabs.commute.feature.map.domain.MapManifest
import id.shiorilabs.commute.feature.map.domain.TilePlanner
import id.shiorilabs.commute.feature.map.render.MapRenderThread
import javax.inject.Inject
import javax.inject.Singleton

/**
 * A closed map's renderer, with its textures and what its planner knows of them: the next map
 * draws on it at once, with no device to make and no tile to send up again.
 */
class KeptMapRenderer(
    val manifest: MapManifest,
    val renderer: MapRenderThread,
    val planner: TilePlanner<Bitmap>,
    val preview: Bitmap?,
    val previewUploaded: Boolean,
    val rgb565: Boolean,
) {
    fun quit() {
        renderer.quit()
        preview?.recycle()
    }
}

/**
 * Keeps the last closed map's renderer for [KEEP_MS], so opening the map again from home doesn't
 * wait on the GPU, and lets it go sooner when the system asks for memory or the app is hidden.
 * Main thread only.
 */
@Singleton
class MapRendererKeep @Inject constructor(@ApplicationContext context: Context) {

    private val main = Handler(Looper.getMainLooper())
    private var held: KeptMapRenderer? = null
    private val expire = Runnable { drop() }

    init {
        context.registerComponentCallbacks(
            object : ComponentCallbacks2 {
                @Suppress("DEPRECATION")
                override fun onTrimMemory(level: Int) {
                    // From running low on, the app hidden included.
                    if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) drop()
                }

                override fun onConfigurationChanged(newConfig: Configuration) = Unit

                @Deprecated("Deprecated in Java")
                override fun onLowMemory() = drop()
            },
        )
    }

    /** Holds [kept] in place of whatever was held, until it is taken or expires. */
    fun keep(kept: KeptMapRenderer) {
        drop()
        kept.renderer.bind(onReady = {}, onComplete = {}, onTexturesLost = {}, onLost = ::drop)
        held = kept
        main.postDelayed(expire, KEEP_MS)
    }

    /** What is held, if it drew [manifest]'s edition; anything else is let go. */
    fun take(manifest: MapManifest): KeptMapRenderer? {
        main.removeCallbacks(expire)
        val kept = held ?: return null
        held = null
        if (kept.manifest != manifest) {
            kept.quit()
            return null
        }
        return kept
    }

    private fun drop() {
        main.removeCallbacks(expire)
        held?.quit()
        held = null
    }

    private companion object {
        /** How long a closed map's renderer waits to be opened again. */
        const val KEEP_MS = 30_000L
    }
}
