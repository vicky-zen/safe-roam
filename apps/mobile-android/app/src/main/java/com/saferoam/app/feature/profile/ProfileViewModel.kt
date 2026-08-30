package com.saferoam.app.feature.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val sessionManager: SessionManager
) : ViewModel() {

    private val _userName = MutableStateFlow(sessionManager.userName ?: "User")
    val userName: StateFlow<String> = _userName.asStateFlow()

    private val _userEmail = MutableStateFlow(sessionManager.userEmail ?: "user@saferoam.app")
    val userEmail: StateFlow<String> = _userEmail.asStateFlow()

    private val _userPhone = MutableStateFlow("+91 98765 43210")
    val userPhone: StateFlow<String> = _userPhone.asStateFlow()

    // Notification Preferences
    private val _smsAlertsEnabled = MutableStateFlow(true)
    val smsAlertsEnabled: StateFlow<Boolean> = _smsAlertsEnabled.asStateFlow()

    private val _emailSummariesEnabled = MutableStateFlow(true)
    val emailSummariesEnabled: StateFlow<Boolean> = _emailSummariesEnabled.asStateFlow()

    private val _pushNotificationsEnabled = MutableStateFlow(true)
    val pushNotificationsEnabled: StateFlow<Boolean> = _pushNotificationsEnabled.asStateFlow()

    // Privacy & Security States
    private val _locationSharingConsent = MutableStateFlow(true)
    val locationSharingConsent: StateFlow<Boolean> = _locationSharingConsent.asStateFlow()

    private val _shareHeatmapReports = MutableStateFlow(true)
    val shareHeatmapReports: StateFlow<Boolean> = _shareHeatmapReports.asStateFlow()

    private val _locationRetentionDays = MutableStateFlow(90)
    val locationRetentionDays: StateFlow<Int> = _locationRetentionDays.asStateFlow()

    private val _screenshotPrevention = MutableStateFlow(true)
    val screenshotPrevention: StateFlow<Boolean> = _screenshotPrevention.asStateFlow()

    // Coercion Duress State
    private val _duressConfigured = MutableStateFlow(false)
    val duressConfigured: StateFlow<Boolean> = _duressConfigured.asStateFlow()

    // Escalation Timeout states (in minutes)
    private val _level1Timeout = MutableStateFlow(4)
    val level1Timeout: StateFlow<Int> = _level1Timeout.asStateFlow()

    private val _level2Timeout = MutableStateFlow(3)
    val level2Timeout: StateFlow<Int> = _level2Timeout.asStateFlow()

    private val _level3Timeout = MutableStateFlow(2)
    val level3Timeout: StateFlow<Int> = _level3Timeout.asStateFlow()

    // Active device sessions list
    private val _activeDevices = MutableStateFlow<List<ActiveSessionResponse>>(emptyList())
    val activeDevices: StateFlow<List<ActiveSessionResponse>> = _activeDevices.asStateFlow()

    init {
        fetchProfile()
        fetchSettings()
    }

    fun fetchProfile() {
        viewModelScope.launch {
            authRepository.getProfile().onSuccess { profile ->
                sessionManager.userName = profile.name
                sessionManager.userEmail = profile.email
                _userName.value = profile.name
                _userEmail.value = profile.email
                _userPhone.value = profile.phone ?: "+91 98765 43210"
            }
        }
    }

    fun fetchSettings() {
        viewModelScope.launch {
            // Load Notifications Settings
            authRepository.getNotificationSettings().onSuccess { settings ->
                _smsAlertsEnabled.value = settings.notifyViaSms
                _emailSummariesEnabled.value = settings.notifyViaEmail
                _pushNotificationsEnabled.value = settings.notifyJourneyStart || settings.notifyJourneyEnd || settings.notifyBatteryLow
            }

            // Load Privacy Settings
            authRepository.getPrivacySettings().onSuccess { settings ->
                _locationSharingConsent.value = settings.storeLocationHistory
                _shareHeatmapReports.value = settings.privacyAnonymousReports
                _locationRetentionDays.value = settings.locationRetentionDays
            }

            // Load Escalation Settings
            authRepository.getEscalationSettings().onSuccess { settings ->
                // timeouts are stored in seconds, convert to minutes
                _level1Timeout.value = (settings.escalationLevel1TimeoutS ?: 240) / 60
                _level2Timeout.value = (settings.escalationLevel2TimeoutS ?: 180) / 60
                _level3Timeout.value = (settings.escalationLevel3TimeoutS ?: 120) / 60
            }

            // Load Duress Status
            authRepository.getDuressStatus().onSuccess { status ->
                _duressConfigured.value = status.configured
                sessionManager.duressEnabled = status.configured
            }

            // Load Active Devices
            authRepository.getActiveDevices().onSuccess { devices ->
                _activeDevices.value = devices
            }
        }
    }

    fun updateProfile(name: String, email: String, phone: String, onComplete: () -> Unit) {
        viewModelScope.launch {
            authRepository.updateProfile(UserProfile(
                id = sessionManager.userId ?: "",
                email = email,
                name = name,
                phone = phone
            )).onSuccess {
                sessionManager.userName = it.name
                sessionManager.userEmail = it.email
                _userName.value = it.name
                _userEmail.value = it.email
                _userPhone.value = it.phone ?: phone
                onComplete()
            }.onFailure {
                // Fallback in failure/offline
                sessionManager.userName = name
                sessionManager.userEmail = email
                _userName.value = name
                _userEmail.value = email
                _userPhone.value = phone
                onComplete()
            }
        }
    }

    fun toggleSmsAlerts(enabled: Boolean) {
        viewModelScope.launch {
            _smsAlertsEnabled.value = enabled
            authRepository.updateNotificationSettings(UpdateNotificationSettingsRequest(notifyViaSms = enabled))
        }
    }

    fun toggleEmailSummaries(enabled: Boolean) {
        viewModelScope.launch {
            _emailSummariesEnabled.value = enabled
            authRepository.updateNotificationSettings(UpdateNotificationSettingsRequest(notifyViaEmail = enabled))
        }
    }

    fun togglePushNotifications(enabled: Boolean) {
        viewModelScope.launch {
            _pushNotificationsEnabled.value = enabled
            authRepository.updateNotificationSettings(UpdateNotificationSettingsRequest(
                notifyJourneyStart = enabled,
                notifyJourneyEnd = enabled,
                notifyBatteryLow = enabled,
            ))
        }
    }

    fun toggleLocationSharing(enabled: Boolean) {
        viewModelScope.launch {
            _locationSharingConsent.value = enabled
            authRepository.updatePrivacySettings(UpdatePrivacySettingsRequest(storeLocationHistory = enabled))
        }
    }

    fun toggleHeatmapReports(enabled: Boolean) {
        viewModelScope.launch {
            _shareHeatmapReports.value = enabled
            authRepository.updatePrivacySettings(UpdatePrivacySettingsRequest(privacyAnonymousReports = enabled))
        }
    }

    fun toggleScreenshotPrevention(enabled: Boolean) {
        _screenshotPrevention.value = enabled
    }

    fun updateEscalationTimeouts(level1Min: Int, level2Min: Int, level3Min: Int, onComplete: () -> Unit) {
        viewModelScope.launch {
            _level1Timeout.value = level1Min
            _level2Timeout.value = level2Min
            _level3Timeout.value = level3Min
            authRepository.updateEscalationSettings(UpdateEscalationSettingsRequest(
                escalationLevel1TimeoutS = level1Min * 60,
                escalationLevel2TimeoutS = level2Min * 60,
                escalationLevel3TimeoutS = level3Min * 60
            )).onSuccess {
                onComplete()
            }.onFailure {
                onComplete()
            }
        }
    }

    fun changePassword(current: String, new: String, onResult: (Result<Unit>) -> Unit) {
        viewModelScope.launch {
            val res = authRepository.changePassword(ChangePasswordRequest(current, new))
            onResult(res)
        }
    }

    fun updateDuressPassword(current: String, newDuress: String, onResult: (Result<Unit>) -> Unit) {
        viewModelScope.launch {
            val res = authRepository.updateDuressPassword(UpdateDuressPasswordRequest(current, newDuress))
            res.onSuccess {
                _duressConfigured.value = true
                sessionManager.duressEnabled = true
            }
            onResult(res)
        }
    }

    fun removeDuressPassword(current: String, onResult: (Result<Unit>) -> Unit) {
        viewModelScope.launch {
            val res = authRepository.removeDuressPassword(RemoveDuressPasswordRequest(current))
            res.onSuccess {
                _duressConfigured.value = false
                sessionManager.duressEnabled = false
            }
            onResult(res)
        }
    }

    fun revokeAllDevices(onComplete: () -> Unit) {
        viewModelScope.launch {
            authRepository.revokeAllDevices().onSuccess {
                fetchSettings()
                onComplete()
            }.onFailure {
                onComplete()
            }
        }
    }

    fun purgeLocationHistory(onComplete: () -> Unit) {
        viewModelScope.launch {
            authRepository.purgeLocationHistory().onSuccess {
                onComplete()
            }.onFailure {
                onComplete()
            }
        }
    }

    fun deleteAccount(onComplete: (Result<Unit>) -> Unit) {
        viewModelScope.launch {
            val result = authRepository.deleteAccount()
            result.onSuccess {
                sessionManager.clearSession()
            }
            onComplete(result)
        }
    }

    private val _appVersion = MutableStateFlow<String?>(null)
    val appVersion: StateFlow<String?> = _appVersion.asStateFlow()

    fun loadAppVersion() {
        viewModelScope.launch {
            authRepository.getAppVersion().onSuccess { version ->
                _appVersion.value = version
            }
        }
    }

    fun logout(onComplete: () -> Unit) {
        viewModelScope.launch {
            authRepository.logout().onSuccess {
                sessionManager.clearSession()
                onComplete()
            }.onFailure {
                sessionManager.clearSession()
                onComplete()
            }
        }
    }
}
