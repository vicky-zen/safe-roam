package com.saferoam.app.core.datastore

interface SessionManager {
    var userId: String?
    var userName: String?
    var userEmail: String?
    var onboardingComplete: Boolean
    var duressEnabled: Boolean
    var activeTripId: String?
    var batteryOptimization: Boolean
    var smsFallbackEnabled: Boolean
    var accessToken: String?
        get() = null
        set(value) {}
    var refreshToken: String?
        get() = null
        set(value) {}
    var offlineSosToken: String?
        get() = null
        set(value) {}
    fun clearSession()
}
