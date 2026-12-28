package id.shiorilabs.commute.feature.journey.di

import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.IntoSet
import id.shiorilabs.commute.core.navigation.NavGraphContribution
import id.shiorilabs.commute.feature.journey.navigation.JourneyNavContribution
import id.shiorilabs.commute.feature.journey.presentation.MapRouteSheet
import id.shiorilabs.commute.feature.journey.presentation.MapRouteSheetImpl
import id.shiorilabs.commute.feature.journey.presentation.RouteFinder
import id.shiorilabs.commute.feature.journey.presentation.RouteFinderImpl
import id.shiorilabs.commute.feature.journey.presentation.CommuteCard
import id.shiorilabs.commute.feature.journey.presentation.CommutePlaceSheets
import id.shiorilabs.commute.feature.journey.presentation.SavedRouteCard
import id.shiorilabs.commute.feature.journey.presentation.commute.CommuteCardImpl
import id.shiorilabs.commute.feature.journey.presentation.commute.CommutePlaceSheetsImpl
import id.shiorilabs.commute.feature.journey.presentation.savedroute.SavedRouteCardImpl

@Module
@InstallIn(SingletonComponent::class)
abstract class JourneyNavModule {

    @Binds
    @IntoSet
    abstract fun bindJourneyNavContribution(impl: JourneyNavContribution): NavGraphContribution

    /** Temukan's route mode. */
    @Binds
    abstract fun bindRouteFinder(impl: RouteFinderImpl): RouteFinder

    /** OTW in the map's sheet. */
    @Binds
    abstract fun bindMapRouteSheet(impl: MapRouteSheetImpl): MapRouteSheet

    /** What home renders for a saved pair. */
    @Binds
    abstract fun bindSavedRouteCard(impl: SavedRouteCardImpl): SavedRouteCard

    /** When to leave, on home. */
    @Binds
    abstract fun bindCommuteCard(impl: CommuteCardImpl): CommuteCard

    /** The station picker and time wheels, for Pengaturan → Rumah & Tujuan. */
    @Binds
    abstract fun bindCommutePlaceSheets(impl: CommutePlaceSheetsImpl): CommutePlaceSheets
}
