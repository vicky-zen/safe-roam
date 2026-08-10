package com.saferoam.app.domain.repository

import com.saferoam.app.data.remote.dto.*

interface AuthRepository {
    suspend fun register(
        name: String,
        email: String,
        phone: String,
        password: String,
        duressPassword: String?,
        termsAccepted: Boolean,
        privacyAccepted: Boolean
    ): Result<RegisterResponseData>
    
    suspend fun login(email: String, password: String): Result<LoginResponseData>
    suspend fun logout(): Result<Unit>
    suspend fun sendOtp(phone: String): Result<Unit>
    suspend fun verifyOtp(phone: String, code: String): Result<Unit>
    suspend fun forgotPassword(email: String): Result<Unit>
    suspend fun resetPassword(token: String, password: String): Result<Unit>
    suspend fun getProfile(): Result<UserProfile>
    suspend fun updateProfile(profile: UserProfile): Result<UserProfile>
    suspend fun isUserLoggedIn(): Boolean
    suspend fun getNotificationSettings(): Result<NotificationSettingsResponse>
    suspend fun updateNotificationSettings(request: UpdateNotificationSettingsRequest): Result<NotificationSettingsResponse>
    suspend fun getPrivacySettings(): Result<PrivacySettingsResponse>
    suspend fun updatePrivacySettings(request: UpdatePrivacySettingsRequest): Result<PrivacySettingsResponse>
    suspend fun getEscalationSettings(): Result<EscalationSettingsResponse>
    suspend fun updateEscalationSettings(request: UpdateEscalationSettingsRequest): Result<EscalationSettingsResponse>
    suspend fun getActiveDevices(): Result<List<ActiveSessionResponse>>
    suspend fun revokeAllDevices(): Result<Unit>
    suspend fun purgeLocationHistory(): Result<Unit>
    suspend fun changePassword(request: ChangePasswordRequest): Result<Unit>
    suspend fun getDuressStatus(): Result<DuressStatusResponse>
    suspend fun updateDuressPassword(request: UpdateDuressPasswordRequest): Result<Unit>
    suspend fun removeDuressPassword(request: RemoveDuressPasswordRequest): Result<Unit>
    suspend fun deleteAccount(): Result<Unit>
    suspend fun getAppVersion(): Result<String>
}
