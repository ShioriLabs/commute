package id.shiorilabs.commute.feature.journey.reminder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dagger.hilt.android.AndroidEntryPoint
import id.shiorilabs.commute.core.query.di.ApplicationScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The reminder's alarm, and what loses or shifts it: a restart, an update, a changed clock. Not
 * exported: only the app's own alarm and the system reach it.
 */
@AndroidEntryPoint
class LeaveReminderReceiver : BroadcastReceiver() {

    @Inject
    lateinit var reminder: LeaveReminder

    @Inject
    @ApplicationScope
    lateinit var scope: CoroutineScope

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in ACTIONS) return
        val pending = goAsync()
        scope.launch {
            try {
                reminder.check()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // The retry set before asking still stands.
            } finally {
                pending.finish()
            }
        }
    }

    companion object {

        const val ACTION_CHECK = "id.shiorilabs.commute.reminder.CHECK"

        private val ACTIONS = setOf(
            ACTION_CHECK,
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
        )
    }
}
