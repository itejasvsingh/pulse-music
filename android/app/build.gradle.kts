import java.util.Properties

plugins {
    id("com.android.application")
}

// Kept out of git. Every update must be signed with this same key.
val signing = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use(::load)
}

// Point a test build at another server with -PpulseBaseUrl=http://localhost:3766
val baseUrl = providers.gradleProperty("pulseBaseUrl")
    .getOrElse("https://pulse-music-steel.vercel.app")

android {
    namespace = "app.pulse.music"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "app.pulse.music"
        minSdk = 26
        targetSdk = 36
        // Set in gradle.properties. Raise both for every release.
        versionCode = providers.gradleProperty("pulseVersionCode").get().toInt()
        versionName = providers.gradleProperty("pulseVersionName").get()
        buildConfigField("String", "BASE_URL", "\"$baseUrl\"")
        manifestPlaceholders["cleartext"] = baseUrl.startsWith("http://").toString()
    }

    signingConfigs {
        if (signing.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    val media3 = "1.11.2"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-session:$media3")
    implementation("androidx.core:core:1.9.0")
    implementation("androidx.webkit:webkit:1.18.0")
}
