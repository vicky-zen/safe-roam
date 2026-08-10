package com.saferoam.app.core.permission

import android.Manifest
import android.os.Build

object PermissionManager {

    /**
     * Resolves the list of Android Manifest permissions required for a logical AppPermission based on OS Version.
     */
    fun getAndroidPermissions(permission: AppPermission): List<String> {
        return when (permission) {
            AppPermission.Location -> listOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
            AppPermission.BackgroundLocation -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                } else {
                    emptyList() // Auto-granted/handled on older versions
                }
            }
            AppPermission.Notifications -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    listOf(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    emptyList() // Auto-granted below API 33
                }
            }
            AppPermission.Microphone -> listOf(Manifest.permission.RECORD_AUDIO)
            AppPermission.Camera -> listOf(Manifest.permission.CAMERA)
            AppPermission.Contacts -> listOf(Manifest.permission.READ_CONTACTS)
            AppPermission.Media -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    listOf(
                        Manifest.permission.READ_MEDIA_IMAGES,
                        Manifest.permission.READ_MEDIA_VIDEO,
                        Manifest.permission.READ_MEDIA_AUDIO
                    )
                } else {
                    listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
                }
            }
            AppPermission.SMS -> listOf(
                Manifest.permission.SEND_SMS,
                Manifest.permission.RECEIVE_SMS
            )
            AppPermission.Phone -> listOf(
                Manifest.permission.CALL_PHONE
            )
            AppPermission.Biometric -> emptyList()
        }
    }
}
