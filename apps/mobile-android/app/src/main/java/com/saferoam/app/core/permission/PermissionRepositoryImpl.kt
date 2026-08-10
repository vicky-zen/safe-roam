package com.saferoam.app.core.permission

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.saferoam.app.core.datastore.SessionManager
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class PermissionRepositoryImpl @Inject constructor(
    @ApplicationContext private val context: Context,
    private val sessionManager: SessionManager
) : PermissionRepository {

    private val prefs = context.getSharedPreferences("saferoam_permission_history", Context.MODE_PRIVATE)

    override fun getPermissionStatus(permission: AppPermission, activity: Activity?): PermissionStatus {
        if (permission == AppPermission.Biometric) {
            val bm = androidx.biometric.BiometricManager.from(context)
            val res = bm.canAuthenticate(
                androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG or
                androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
            )
            return if (res == androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS) {
                if (sessionManager.duressEnabled) {
                    PermissionStatus.GRANTED
                } else {
                    PermissionStatus.DENIED
                }
            } else {
                PermissionStatus.PERMANENTLY_DENIED
            }
        }
        val systemPermissions = PermissionManager.getAndroidPermissions(permission)
        if (systemPermissions.isEmpty()) {
            return PermissionStatus.GRANTED
        }

        val allGranted = if (permission == AppPermission.Media) {
            systemPermissions.any { perm ->
                ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
            } || (android.os.Build.VERSION.SDK_INT >= 34 &&
                  ContextCompat.checkSelfPermission(context, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED)
        } else {
            systemPermissions.all { perm ->
                ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
            }
        }

        if (allGranted) {
            return PermissionStatus.GRANTED
        }

        // Check if any of them can show rationales or is permanently denied
        if (activity != null) {
            var anyShowRationale = false
            for (perm in systemPermissions) {
                if (ActivityCompat.shouldShowRequestPermissionRationale(activity, perm)) {
                    anyShowRationale = true
                    break
                }
            }

            return if (anyShowRationale) {
                PermissionStatus.DENIED
            } else {
                if (hasRequestedPermission(permission)) {
                    PermissionStatus.PERMANENTLY_DENIED
                } else {
                    PermissionStatus.NOT_DETERMINED
                }
            }
        }

        return if (hasRequestedPermission(permission)) {
            PermissionStatus.DENIED
        } else {
            PermissionStatus.NOT_DETERMINED
        }
    }

    override fun hasRequestedPermission(permission: AppPermission): Boolean {
        return prefs.getBoolean("requested_${permission.id}", false)
    }

    override fun setRequestedPermission(permission: AppPermission) {
        prefs.edit().putBoolean("requested_${permission.id}", true).apply()
    }

    override fun openSettings() {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", context.packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
