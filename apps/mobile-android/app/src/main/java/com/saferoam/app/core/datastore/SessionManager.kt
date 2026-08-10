package com.saferoam.app.core.datastore

interface SessionManager {
    var accessToken: String?
    var refreshToken: String?
    var userId: String?
    var userName: String?
    var userEmail: String?
    var onboardingComplete: Boolean
    var duressEnabled: Boolean
    var activeTripId: String?
    var batteryOptimization: Boolean
    var smsFallbackEnabled: Boolean
    fun clearSession()
}
