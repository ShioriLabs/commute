// Top-level build file where you can add configuration options common to all subprojects/modules.
buildscript {
    // Paparazzi asks for a newer sdk-common, which would lift half of AGP above its own version for
    // every module. Held to AGP's.
    configurations.classpath {
        resolutionStrategy.force("com.android.tools:sdk-common:${libs.versions.androidTools.get()}")
    }
}

plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.android.test) apply false
    alias(libs.plugins.androidx.baselineprofile) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.hilt) apply false
    alias(libs.plugins.paparazzi) apply false
    alias(libs.plugins.sentry.android) apply false
}
