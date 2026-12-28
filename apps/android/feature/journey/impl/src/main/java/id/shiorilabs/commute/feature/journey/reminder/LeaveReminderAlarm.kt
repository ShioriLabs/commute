package id.shiorilabs.commute.feature.journey.reminder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import dagger.hilt.android.qualifiers.ApplicationContext
import id.shiorilabs.commute.core.ext.sunda
import java.time.Instant
import javax.inject.Inject

/**
 * Fires through Doze and wakes a process the system killed. Inexact, as trip mode's, since an exact
 * alarm needs a permission granted by hand; `alarmFor` allows for how late that can make it.
 */
class LeaveReminderAlarm @Inject constructor(
    @param:ApplicationContext private val context: Context,
) : ReminderAlarm {

    private val alarms = context.getSystemService(AlarmManager::class.sunda)

    override fun set(at: Instant) {
        alarms?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.toEpochMilli(), check())
    }

    override fun cancel() {
        alarms?.cancel(check())
    }

    private fun check(): PendingIntent = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, LeaveReminderReceiver::class.sunda).setAction(LeaveReminderReceiver.ACTION_CHECK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
