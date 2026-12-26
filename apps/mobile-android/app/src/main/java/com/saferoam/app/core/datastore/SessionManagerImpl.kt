package com.saferoam.app.core.datastore

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SessionManagerImpl @Inject constructor(
    @ApplicationContext private val context: Context
) : SessionManager {
    private val masterKey: MasterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val sharedPreferences: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "saferoam_secure_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    companion object {
        private const val KEY_USER_ID = "user_id"
        private const val KEY_USER_NAME = "user_name"
        private const val KEY_USER_EMAIL = "user_email"
        private const val KEY_ONBOARDING_COMPLETE = "onboarding_complete"
        private const val KEY_DURESS_ENABLED = "duress_enabled"
        private const val KEY_ACTIVE_TRIP_ID = "active_trip_id"
        private const val KEY_BATTERY_OPTIMIZATION = "battery_optimization"
        private const val KEY_SMS_FALLBACK_ENABLED = "sms_fallback_enabled"
        private const val KEY_OFFLINE_SOS_TOKEN = "offline_sos_token"
    }

    override var batteryOptimization: Boolean
        get() = sharedPreferences.getBoolean(KEY_BATTERY_OPTIMIZATION, true)
        set(value) = sharedPreferences.edit().putBoolean(KEY_BATTERY_OPTIMIZATION, value).apply()

    override var smsFallbackEnabled: Boolean
        get() = sharedPreferences.getBoolean(KEY_SMS_FALLBACK_ENABLED, true)
        set(value) = sharedPreferences.edit().putBoolean(KEY_SMS_FALLBACK_ENABLED, value).apply()

    override var userId: String?
        get() = sharedPreferences.getString(KEY_USER_ID, null)
        set(value) = sharedPreferences.edit().putString(KEY_USER_ID, value).apply()

    override var userName: String?
        get() = sharedPreferences.getString(KEY_USER_NAME, null)
        set(value) = sharedPreferences.edit().putString(KEY_USER_NAME, value).apply()

    override var userEmail: String?
        get() = sharedPreferences.getString(KEY_USER_EMAIL, null)
        set(value) = sharedPreferences.edit().putString(KEY_USER_EMAIL, value).apply()

    override var onboardingComplete: Boolean
        get() = sharedPreferences.getBoolean(KEY_ONBOARDING_COMPLETE, false)
        set(value) = sharedPreferences.edit().putBoolean(KEY_ONBOARDING_COMPLETE, value).apply()

    override var duressEnabled: Boolean
        get() = sharedPreferences.getBoolean(KEY_DURESS_ENABLED, false)
        set(value) = sharedPreferences.edit().putBoolean(KEY_DURESS_ENABLED, value).apply()

    override var activeTripId: String?
        get() = sharedPreferences.getString(KEY_ACTIVE_TRIP_ID, null)
        set(value) = sharedPreferences.edit().putString(KEY_ACTIVE_TRIP_ID, value).apply()

    override var offlineSosToken: String?
        get() = sharedPreferences.getString(KEY_OFFLINE_SOS_TOKEN, null)
        set(value) = sharedPreferences.edit().putString(KEY_OFFLINE_SOS_TOKEN, value).apply()

    override fun clearSession() {
        sharedPreferences.edit()
            .remove(KEY_USER_ID)
            .remove(KEY_USER_NAME)
            .remove(KEY_USER_EMAIL)
            .remove(KEY_ACTIVE_TRIP_ID)
            .remove(KEY_OFFLINE_SOS_TOKEN)
            .apply()
    }
}
