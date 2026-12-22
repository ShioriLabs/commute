package id.shiorilabs.commute.core.ui.motion

import android.content.ContentResolver
import android.content.Context
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/**
 * Whether the rider has turned animations off ("Remove animations" in accessibility, or the
 * animator scale at zero), read live: decorative motion (a band drawing in, a marker on a loop)
 * should then hold still in its finished state. Transitions Compose runs itself already follow the
 * setting; this is for motion that loops or that a screen drives by hand.
 */
@Composable
fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) { ReducedMotion.state(context.applicationContext) }.value
}

// One reading for the whole process, kept live by one observer: each screen asking for its own
// read and registration costs a binder round trip per call, on the frame that composes it.
private object ReducedMotion {
    private var reduced: MutableState<Boolean>? = null

    fun state(context: Context): State<Boolean> {
        reduced?.let { return it }
        val resolver = context.contentResolver
        val state = mutableStateOf(animationsOff(resolver))
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                state.value = animationsOff(resolver)
            }
        }
        resolver.registerContentObserver(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, observer)
        reduced = state
        return state
    }
}

private fun animationsOff(resolver: ContentResolver): Boolean =
    Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
