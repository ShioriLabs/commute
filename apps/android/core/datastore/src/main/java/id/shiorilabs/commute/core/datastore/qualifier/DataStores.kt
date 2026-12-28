package id.shiorilabs.commute.core.datastore.qualifier

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import javax.inject.Qualifier

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing what the rider pinned to
 * the home screen: stations and Dari→Ke pairs.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class SavedDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing the places the rider last
 * opened from search.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class RecentSearchesDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing the OTW search's standing
 * settings and its recently picked stations.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class FarePreferencesDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing home's own settings: for
 * now, whether the rider waved off the "near you" prompt.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class HomeDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing what the rider lets the
 * app use their location for (Pengaturan → Lokasi).
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class LocationDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing the switches for trying
 * the app out (Pengaturan → Developer, debug builds only).
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class DeveloperDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing how the trip page shows a
 * trip under way (Pengaturan → OTW).
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class OtwDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing what the rider has been
 * shown on first open: for now, the closed test's welcome page.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class OnboardingDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing the app's look
 * (Pengaturan → Tema).
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class AppearanceDataStore

/**
 * Hilt [Qualifier] for the preferences [DataStore]<[Preferences]> backing where the rider lives and
 * goes (Pengaturan → Rumah & Tujuan). A file of its own, so backup can leave it out.
 */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class CommutePlacesDataStore
