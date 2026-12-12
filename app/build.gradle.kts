plugins {
    id("com.android.application")
}

android {
    namespace = "com.nbahoops.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.nbahoops.app"
        minSdk = 21
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    signingConfigs {
        create("hoops") {
            storeFile = file("hoops.keystore")
            storePassword = "nbahoops123"
            keyAlias = "hoops"
            keyPassword = "nbahoops123"
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("hoops")
        }
        getByName("debug") {
            signingConfig = signingConfigs.getByName("hoops")
        }
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.4.1")
    implementation("androidx.media3:media3-ui:1.4.1")
}
