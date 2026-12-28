package id.shiorilabs.commute.feature.journey.di

import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import id.shiorilabs.commute.feature.journey.reminder.LeaveReminderAlarm
import id.shiorilabs.commute.feature.journey.reminder.LeaveReminderNotice
import id.shiorilabs.commute.feature.journey.reminder.ReminderAlarm
import id.shiorilabs.commute.feature.journey.reminder.ReminderNotice

@Module
@InstallIn(SingletonComponent::class)
abstract class JourneyReminderModule {

    @Binds
    abstract fun bindReminderAlarm(impl: LeaveReminderAlarm): ReminderAlarm

    @Binds
    abstract fun bindReminderNotice(impl: LeaveReminderNotice): ReminderNotice
}
