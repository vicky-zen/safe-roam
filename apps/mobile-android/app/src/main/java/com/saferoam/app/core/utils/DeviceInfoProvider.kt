package com.saferoam.app.core.utils

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import com.google.firebase.messaging.FirebaseMessaging
import com.saferoam.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class DeviceInfoProvider @Inject constructor(
    @ApplicationContext private val context: Context
) {

    @SuppressLint("HardwareIds")
    fun getDeviceId(): String {
        return Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: "unknown_device_id"
    }

    suspend fun getFcmToken(): String? {
        return try {
            FirebaseMessaging.getInstance().token.await()
        } catch (e: Exception) {
            android.util.Log.e("DeviceInfoProvider", "Failed to fetch FCM token", e)
            "" // Fallback for devices without Play Services
        }
    }

    fun getDeviceModel(): String {
        return Build.MODEL ?: "unknown_model"
    }

    fun getOsVersion(): String {
        return Build.VERSION.RELEASE ?: "unknown_os_version"
    }

    fun getAppVersion(): String {
        return BuildConfig.VERSION_NAME
    }

    fun getPlatform(): String {
        return "android"
    }

    fun getLocale(): String {
        return java.util.Locale.getDefault().toLanguageTag()
    }
}
