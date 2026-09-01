import java.util.Properties

plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.android)
  alias(libs.plugins.compose.compiler)
  alias(libs.plugins.kotlin.serialization)
  alias(libs.plugins.hilt)
  alias(libs.plugins.kotlin.kapt)
  alias(libs.plugins.google.services)
}

val localProperties = Properties().apply {
    val localPropertiesFile = rootProject.file("local.properties")
    if (localPropertiesFile.exists()) {
        localPropertiesFile.inputStream().use(::load)
    }
}

fun normalizedBaseUrl(value: String): String =
    value.trim().trim('"').let { if (it.endsWith('/')) it else "$it/" }

val releaseBaseUrl = normalizedBaseUrl(
    System.getenv("SAFEROAM_BASE_URL")
        ?: localProperties.getProperty("BASE_URL", "https://api.saferoam.app/")
)
val debugBaseUrl = normalizedBaseUrl(
    System.getenv("SAFEROAM_DEBUG_BASE_URL")
        ?: localProperties.getProperty("DEBUG_BASE_URL")
        ?: "http://127.0.0.1:4000/"
)

android {
    namespace = "com.saferoam.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.saferoam.app"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"

        ndk {
            abiFilters.add("arm64-v8a")
            abiFilters.add("x86_64")
        }

        buildConfigField("String", "BASE_URL", "\"$releaseBaseUrl\"")
        
        val mapsApiKey = System.getenv("SAFEROAM_MAPS_API_KEY") ?: localProperties.getProperty("MAPS_API_KEY", "")
        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey
    }

    signingConfigs {
        val storePath = System.getenv("SAFEROAM_KEYSTORE_PATH")
        if (!storePath.isNullOrBlank()) {
            create("release") {
                storeFile = file(storePath)
                storePassword = System.getenv("SAFEROAM_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("SAFEROAM_KEY_ALIAS")
                keyPassword = System.getenv("SAFEROAM_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
        debug {
            isMinifyEnabled = false
            buildConfigField("String", "BASE_URL", "\"$debugBaseUrl\"")
            resValue("string", "app_name", "SafeRoam Dev")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
      compose = true
      aidl = false
      buildConfig = true
      shaders = false
    }

    packaging {
      resources {
        excludes += "/META-INF/{AL2.0,LGPL2.1}"
      }
    }
}

kotlin {
    jvmToolchain(17)
}

kapt {
    correctErrorTypes = true
}

dependencies {
  val composeBom = platform(libs.androidx.compose.bom)
  implementation(composeBom)
  androidTestImplementation(composeBom)

  // Core Android dependencies
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.activity.compose)

  // Arch Components
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(libs.androidx.lifecycle.viewmodel.compose)

  // Compose UI
  implementation(libs.androidx.compose.ui)
  implementation(libs.androidx.compose.ui.tooling.preview)
  implementation(libs.androidx.compose.material3)
  implementation(libs.androidx.compose.material.icons.extended)
  debugImplementation(libs.androidx.compose.ui.tooling)
  androidTestImplementation(libs.androidx.compose.ui.test.junit4)
  debugImplementation(libs.androidx.compose.ui.test.manifest)

  // Hilt Dependency Injection
  implementation(libs.hilt.android)
  "kapt"(libs.hilt.compiler)
  implementation(libs.hilt.navigation.compose)

  // Standard Navigation
  implementation(libs.androidx.navigation.compose)

  // Networking (Retrofit, OkHttp, Serialization)
  implementation(libs.retrofit)
  implementation(libs.retrofit.serialization)
  implementation(libs.okhttp)
  implementation(libs.okhttp.logging)
  implementation(libs.kotlinx.serialization.json)

  // Database (Room)
  implementation(libs.room.runtime)
  implementation(libs.room.ktx)
  "kapt"(libs.room.compiler)
  "kapt"("org.xerial:sqlite-jdbc:3.45.1.0") // Force newer sqlite-jdbc to fix Room on Windows x64

  // Storage (DataStore & Encrypted Preferences)
  implementation(libs.datastore.preferences)
  implementation(libs.security.crypto)

  // Biometric Authentication
  implementation(libs.androidx.biometric)

  // Coil Image Loading
  implementation(libs.coil.compose)

  // Timber Logging
  implementation(libs.timber)

  // Security (Rootbeer)
  implementation(libs.rootbeer)

  // Location & Maps
  implementation(libs.play.services.location)
  implementation(libs.maps.compose)

  // Firebase
  implementation(libs.firebase.messaging)
  implementation(libs.kotlinx.coroutines.play.services)

  // CameraX
  implementation(libs.androidx.camera.core)
  implementation(libs.androidx.camera.camera2)
  implementation(libs.androidx.camera.lifecycle)
  implementation(libs.androidx.camera.view)
  implementation(libs.androidx.camera.extensions)
  implementation(libs.androidx.work.runtime.ktx)
  implementation(libs.androidx.hilt.work)
  "kapt"(libs.androidx.hilt.compiler)

  // Testing dependencies
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation("org.mockito:mockito-core:5.3.1")
  androidTestImplementation(libs.androidx.test.core)
  androidTestImplementation(libs.androidx.test.ext.junit)
  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.test.espresso.core)
}
