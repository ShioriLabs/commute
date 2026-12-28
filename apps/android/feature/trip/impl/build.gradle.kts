plugins {
    alias(libs.plugins.commute.android.library.compose)
    // TripControllerImpl (@Binds), the nav contribution (@IntoSet), the service's injection.
    alias(libs.plugins.commute.android.hilt)
    alias(libs.plugins.commute.kotlin.serialization)
    // TripStepsScreenshotTest: `recordPaparazziDebug` draws them into src/test/snapshots.
    alias(libs.plugins.paparazzi)
}

android {
    namespace = "id.shiorilabs.commute.feature.trip"

    // The controller logs its trip's life to logcat; on the JVM that's a no-op, not a crash.
    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    // The trip log, shared as .ndjson.zst.
    implementation(variantOf(libs.zstd.jni) { artifactType("aar") })
    implementation(project(":feature:trip:api"))
    // LineRepository: a ride's line name and colour, for the Live Update's segments and the screen.
    implementation(project(":feature:station:api"))
    // The trip engine.
    implementation(project(":core:trip"))
    // The words a ride is named in, shared with the watch.
    implementation(project(":core:tripcopy"))
    // The trip as the watch gets it, over the Wearable Data Layer.
    implementation(project(":core:wearable"))
    implementation(libs.play.services.wearable)
    // Opening the watch app as a trip starts.
    implementation(libs.androidx.wear.remote.interactions)
    implementation(libs.kotlinx.coroutines.play.services)
    implementation(project(":core:location"))
    implementation(project(":core:datastore"))
    implementation(project(":core:notification"))
    implementation(project(":core:common"))
    implementation(project(":core:navigation"))
    // The track shapes a trip's hops are followed along.
    implementation(project(":core:network"))
    implementation(project(":core:model"))
    // @ApplicationScope: the trip outlives every screen.
    implementation(project(":core:query"))
    // LineRoundel, FrostedHeaderPage, icons, previews.
    implementation(project(":core:ui"))
    // Environment.debug: the sensor recordings are a debug build's alone.
    implementation(project(":core:config"))

    implementation(libs.androidx.core.ktx)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.runtime)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.haze)
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.hilt.navigation.compose)

    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(testFixtures(project(":core:location")))
    testImplementation(testFixtures(project(":core:datastore")))
}
