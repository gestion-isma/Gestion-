plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.ismaglobal.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ismaglobal.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0-test"
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
