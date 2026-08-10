package com.saferoam.app.core.permission

import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class PermissionAnalytics @Inject constructor() {

    fun logPermissionRequested(permission: AppPermission) {
        Timber.i("PERMISSION_ANALYTICS: Permission requested: ${permission.id}")
    }

    fun logPermissionGranted(permission: AppPermission) {
        Timber.i("PERMISSION_ANALYTICS: Permission GRANTED: ${permission.id}")
    }

    fun logPermissionDenied(permission: AppPermission, permanently: Boolean) {
        val type = if (permanently) "PERMANENTLY_DENIED" else "DENIED"
        Timber.w("PERMISSION_ANALYTICS: Permission $type: ${permission.id}")
    }

    fun logOnboardingShown(permission: AppPermission) {
        Timber.i("PERMISSION_ANALYTICS: Onboarding rationale shown for: ${permission.id}")
    }
}
