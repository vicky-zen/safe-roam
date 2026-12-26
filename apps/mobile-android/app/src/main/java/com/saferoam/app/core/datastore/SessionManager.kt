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
    var offlineSosToken: String?
        get() = null
        set(_) {}
    fun clearSession()
}
