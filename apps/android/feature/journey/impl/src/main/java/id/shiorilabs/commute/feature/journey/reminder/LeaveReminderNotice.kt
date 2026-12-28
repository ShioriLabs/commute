package id.shiorilabs.commute.feature.journey.reminder

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dagger.hilt.android.qualifiers.ApplicationContext
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.navigation.putTripRoute
import id.shiorilabs.commute.core.notification.NotificationChannels
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.tripcopy.R as CopyR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.ReminderStep
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import java.time.Clock
import java.time.Duration
import javax.inject.Inject

/**
 * The reminder itself. Clock times only, never a station or which place it is about: a lock screen
 * shows it in full unless the rider hides sensitive notifications.
 */
class LeaveReminderNotice @Inject constructor(
    @param:ApplicationContext private val context: Context,
    private val clock: Clock,
) : ReminderNotice {

    @SuppressLint("MissingPermission") // Checked first; without it nothing is posted.
    override fun show(reminder: ReminderStep.Remind, route: Route.Trip) {
        if (!NotificationChannels.allowed(context)) return
        NotificationChannels.ensure(context)
        // Rounded up: ten minutes less the alarm's few seconds is still ten.
        val minutes = -Math.floorDiv(Duration.between(reminder.leaveAt, clock.instant()).toMillis(), 60_000L).toInt()
        val title = if (minutes > 0) {
            context.getString(R.string.journey_reminder_title, minutes)
        } else {
            context.getString(R.string.journey_reminder_title_now)
        }
        val leaveAt = formatClock(reminder.leaveAt)
        val leaves = context.getString(
            if (reminder.approx) R.string.journey_reminder_leave_about else R.string.journey_reminder_leave,
            leaveAt,
        )
        val then = reminder.boardsAt?.let { context.getString(R.string.journey_reminder_train, formatClock(it)) }
            ?: estimatedDurationOf(reminder.plan.journey)?.let { context.getString(R.string.journey_reminder_trip, it) }
        val hidden = builder().setContentTitle(context.getString(R.string.journey_reminder_hidden)).build()
        val notification = builder()
            .setContentTitle(title)
            .setContentText(listOfNotNull(leaves, then).joinToString(" · "))
            .setContentIntent(open(route))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(hidden)
            .build()
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    }

    private fun builder() = NotificationCompat.Builder(context, NotificationChannels.COMMUTE_LEAVE)
        .setSmallIcon(CopyR.drawable.ic_stat_boarding)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setCategory(NotificationCompat.CATEGORY_REMINDER)

    private fun open(route: Route.Trip): PendingIntent {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?.setAction(Intent.ACTION_VIEW)
            ?.putTripRoute(route)
            ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            ?: Intent()
        return PendingIntent.getActivity(
            context,
            NOTIFICATION_ID,
            launch,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private companion object {

        /** 41 to 46 are the trip's (`TripNotifier`). */
        const val NOTIFICATION_ID = 47
    }
}
