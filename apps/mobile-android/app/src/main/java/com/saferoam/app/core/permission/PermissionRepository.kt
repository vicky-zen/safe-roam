package com.saferoam.app.core.permission

import android.app.Activity

interface PermissionRepository {
    /**
     * Resolves the current status of an AppPermission.
     */
    fun getPermissionStatus(permission: AppPermission, activity: Activity? = null): PermissionStatus

    /**
     * Checks if this permission has been requested at least once.
     */
    fun hasRequestedPermission(permission: AppPermission): Boolean

    /**
     * Saves that this permission has been prompted to the user.
     */
    fun setRequestedPermission(permission: AppPermission)

    /**
     * Opens system app settings page for permission recovery.
     */
    fun openSettings()
}
