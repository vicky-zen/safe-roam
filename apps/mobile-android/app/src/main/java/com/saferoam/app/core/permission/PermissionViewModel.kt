package com.saferoam.app.core.permission

import android.app.Activity
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class PermissionViewModel @Inject constructor(
    private val permissionRepository: PermissionRepository,
    private val permissionAnalytics: PermissionAnalytics
) : ViewModel() {

    private val _permissionStates = MutableStateFlow<Map<String, PermissionState>>(emptyMap())
    val permissionStates: StateFlow<Map<String, PermissionState>> = _permissionStates.asStateFlow()

    // Holds a permission that needs a pre-request rationale dialog shown
    private val _pendingRationale = MutableStateFlow<AppPermission?>(null)
    val pendingRationale: StateFlow<AppPermission?> = _pendingRationale.asStateFlow()

    // Holds a permission that has been permanently denied and requires a settings recovery dialog
    private val _pendingSettingsRecovery = MutableStateFlow<AppPermission?>(null)
    val pendingSettingsRecovery: StateFlow<AppPermission?> = _pendingSettingsRecovery.asStateFlow()

    // Triggers actual launch of the system permission request dialog
    private val _launchSystemRequest = MutableStateFlow<AppPermission?>(null)
    val launchSystemRequest: StateFlow<AppPermission?> = _launchSystemRequest.asStateFlow()

    private val monitoredPermissions = listOf(
        AppPermission.Location,
        AppPermission.BackgroundLocation,
        AppPermission.Notifications,
        AppPermission.Microphone,
        AppPermission.Camera,
        AppPermission.Contacts,
        AppPermission.Media,
        AppPermission.SMS,
        AppPermission.Phone,
        AppPermission.Biometric
    )

    private var activeCallback: ((PermissionResult) -> Unit)? = null

    init {
        refreshAllStates()
    }

    fun refreshAllStates(activity: Activity? = null) {
        val states = monitoredPermissions.associate { permission ->
            val status = permissionRepository.getPermissionStatus(permission, activity)
            permission.id to PermissionState(
                permission = permission,
                status = status,
                shouldShowRationale = status == PermissionStatus.DENIED
            )
        }
        _permissionStates.value = states
    }

    /**
     * Entry point to check or request a permission with a result callback.
     */
    fun checkAndRequestPermission(
        permission: AppPermission,
        activity: Activity?,
        bypassRationale: Boolean = false,
        onResult: (PermissionResult) -> Unit
    ) {
        viewModelScope.launch {
            refreshAllStates(activity)
            val currentState = _permissionStates.value[permission.id] ?: return@launch
            
            permissionAnalytics.logPermissionRequested(permission)

            when (currentState.status) {
                PermissionStatus.GRANTED, PermissionStatus.LIMITED -> {
                    permissionAnalytics.logPermissionGranted(permission)
                    onResult(PermissionResult.Granted)
                }
                PermissionStatus.NOT_DETERMINED, PermissionStatus.DENIED -> {
                    if (bypassRationale) {
                        activeCallback = onResult
                        _launchSystemRequest.value = permission
                    } else {
                        // Show custom onboarding pre-rationalization dialog first
                        permissionAnalytics.logOnboardingShown(permission)
                        activeCallback = onResult
                        _pendingRationale.value = permission
                    }
                }
                PermissionStatus.PERMANENTLY_DENIED -> {
                    // Show custom settings recovery warning dialog
                    activeCallback = onResult
                    _pendingSettingsRecovery.value = permission
                }
            }
        }
    }

    /**
     * Expose a way to show the rationale dialog explicitly on demand.
     */
    fun showRationaleDialog(permission: AppPermission) {
        _pendingRationale.value = permission
    }

    fun onRationaleDismissed() {
        _pendingRationale.value = null
        activeCallback?.invoke(PermissionResult.Denied)
        activeCallback = null
    }

    fun onRationaleAccepted(permission: AppPermission) {
        _pendingRationale.value = null
        // Trigger system request
        _launchSystemRequest.value = permission
    }

    fun onSystemRequestLaunched() {
        _launchSystemRequest.value = null
    }

    fun onSystemResultReturned(permission: AppPermission, granted: Boolean, activity: Activity? = null) {
        permissionRepository.setRequestedPermission(permission)
        refreshAllStates(activity)
        
        val status = _permissionStates.value[permission.id]?.status ?: PermissionStatus.DENIED
        if (status == PermissionStatus.GRANTED || status == PermissionStatus.LIMITED) {
            permissionAnalytics.logPermissionGranted(permission)
            activeCallback?.invoke(PermissionResult.Granted)
        } else {
            val permanently = status == PermissionStatus.PERMANENTLY_DENIED
            permissionAnalytics.logPermissionDenied(permission, permanently)
            if (permanently) {
                activeCallback?.invoke(PermissionResult.PermanentlyDenied)
            } else {
                activeCallback?.invoke(PermissionResult.Denied)
            }
        }
        activeCallback = null
    }

    fun onSettingsRecoveryDismissed() {
        _pendingSettingsRecovery.value = null
        activeCallback?.invoke(PermissionResult.Denied)
        activeCallback = null
    }

    fun onSettingsRecoveryAccepted() {
        _pendingSettingsRecovery.value = null
        permissionRepository.openSettings()
        activeCallback?.invoke(PermissionResult.Denied)
        activeCallback = null
    }
}
