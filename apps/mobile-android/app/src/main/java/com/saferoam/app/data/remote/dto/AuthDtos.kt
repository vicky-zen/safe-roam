package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

@Serializable
data class PageMeta(
    @kotlinx.serialization.SerialName("limit")
    val limit: Int,
    @kotlinx.serialization.SerialName("nextCursor")
    val nextCursor: String? = null,
    @kotlinx.serialization.SerialName("hasMore")
    val hasMore: Boolean
)

@Serializable
data class SuccessResponse<T>(
    @kotlinx.serialization.SerialName("success")
    val success: Boolean,
    @kotlinx.serialization.SerialName("message")
    val message: String? = null,
    @kotlinx.serialization.SerialName("data")
    val data: T? = null,
    @kotlinx.serialization.SerialName("meta")
    val meta: PageMeta? = null
)

@Serializable
data class ErrorResponse(
    @kotlinx.serialization.SerialName("success")
    val success: Boolean = false,
    @kotlinx.serialization.SerialName("code")
    val code: String = "INTERNAL_ERROR",
    @kotlinx.serialization.SerialName("message")
    val message: String = "",
    @kotlinx.serialization.SerialName("requestId")
    val requestId: String? = null
)

@Serializable
data class RegisterRequest(
    @kotlinx.serialization.SerialName("name")
    val name: String,
    @kotlinx.serialization.SerialName("email")
    val email: String,
    @kotlinx.serialization.SerialName("password")
    val password: String,
    @kotlinx.serialization.SerialName("duressPassword")
    val duressPassword: String? = null,
    @kotlinx.serialization.SerialName("phone")
    val phone: String,
    @kotlinx.serialization.SerialName("termsAccepted")
    val termsAccepted: Boolean,
    @kotlinx.serialization.SerialName("privacyAccepted")
    val privacyAccepted: Boolean,
    @kotlinx.serialization.SerialName("deviceId")
    val deviceId: String,
    @kotlinx.serialization.SerialName("fcmToken")
    val fcmToken: String? = null,
    @kotlinx.serialization.SerialName("platform")
    val platform: String,
    @kotlinx.serialization.SerialName("appVersion")
    val appVersion: String,
    @kotlinx.serialization.SerialName("deviceModel")
    val deviceModel: String,
    @kotlinx.serialization.SerialName("osVersion")
    val osVersion: String,
    @kotlinx.serialization.SerialName("locale")
    val locale: String
)

@Serializable
data class RegisterResponseData(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("email")
    val email: String,
    @kotlinx.serialization.SerialName("name")
    val name: String,
    @kotlinx.serialization.SerialName("phone")
    val phone: String? = null
)

@Serializable
data class LoginRequest(
    @kotlinx.serialization.SerialName("email")
    val email: String,
    @kotlinx.serialization.SerialName("password")
    val password: String,
    @kotlinx.serialization.SerialName("deviceId")
    val deviceId: String,
    @kotlinx.serialization.SerialName("fcmToken")
    val fcmToken: String? = null,
    @kotlinx.serialization.SerialName("platform")
    val platform: String,
    @kotlinx.serialization.SerialName("appVersion")
    val appVersion: String,
    @kotlinx.serialization.SerialName("deviceModel")
    val deviceModel: String,
    @kotlinx.serialization.SerialName("osVersion")
    val osVersion: String,
    @kotlinx.serialization.SerialName("locale")
    val locale: String,
    @kotlinx.serialization.SerialName("totpCode")
    val totpCode: String? = null,
    @kotlinx.serialization.SerialName("recoveryCode")
    val recoveryCode: String? = null
)

@Serializable
data class UserProfile(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("email")
    val email: String,
    @kotlinx.serialization.SerialName("name")
    val name: String,
    @kotlinx.serialization.SerialName("phone")
    val phone: String? = null,
    @kotlinx.serialization.SerialName("avatarUrl")
    val avatarUrl: String? = null,
    @kotlinx.serialization.SerialName("phoneVerified")
    val phoneVerified: Boolean = false,
    @kotlinx.serialization.SerialName("emailVerified")
    val emailVerified: Boolean = false,
    @kotlinx.serialization.SerialName("role")
    val role: String? = null,
    @kotlinx.serialization.SerialName("hasDuressPassword")
    val hasDuressPassword: Boolean = false,
    @kotlinx.serialization.SerialName("mfaEnabled")
    val mfaEnabled: Boolean = false,
    @kotlinx.serialization.SerialName("mfaEnrollmentRequired")
    val mfaEnrollmentRequired: Boolean = false,
    @kotlinx.serialization.SerialName("mfaRecoveryCodesRemaining")
    val mfaRecoveryCodesRemaining: Int = 0
)

@Serializable
data class LoginResponseData(
    @kotlinx.serialization.SerialName("expiresIn")
    val expiresIn: Int,
    @kotlinx.serialization.SerialName("user")
    val user: UserProfile,
    @kotlinx.serialization.SerialName("accessToken")
    val accessToken: String? = null,
    @kotlinx.serialization.SerialName("refreshToken")
    val refreshToken: String? = null
)

@Serializable
data class RefreshResponseData(
    @kotlinx.serialization.SerialName("expiresIn")
    val expiresIn: Int,
    @kotlinx.serialization.SerialName("user")
    val user: UserProfile? = null,
    @kotlinx.serialization.SerialName("accessToken")
    val accessToken: String? = null,
    @kotlinx.serialization.SerialName("refreshToken")
    val refreshToken: String? = null
)

@Serializable
data class LogoutRequest(
    @kotlinx.serialization.SerialName("refreshToken")
    val refreshToken: String? = null
)

@Serializable
data class SendOtpRequest(
    @kotlinx.serialization.SerialName("phone")
    val phone: String
)

@Serializable
data class VerifyOtpRequest(
    @kotlinx.serialization.SerialName("phone")
    val phone: String,
    @kotlinx.serialization.SerialName("code")
    val code: String
)

@Serializable
data class ForgotPasswordRequest(
    @kotlinx.serialization.SerialName("email")
    val email: String
)

@Serializable
data class ResetPasswordRequest(
    @kotlinx.serialization.SerialName("token")
    val token: String,
    @kotlinx.serialization.SerialName("newPassword")
    val password: String
)

@Serializable
data class NotificationSettingsResponse(
    @kotlinx.serialization.SerialName("notifyJourneyStart")
    val notifyJourneyStart: Boolean,
    @kotlinx.serialization.SerialName("notifyJourneyEnd")
    val notifyJourneyEnd: Boolean,
    @kotlinx.serialization.SerialName("notifyBatteryLow")
    val notifyBatteryLow: Boolean,
    @kotlinx.serialization.SerialName("notifyViaSms")
    val notifyViaSms: Boolean,
    @kotlinx.serialization.SerialName("notifyViaEmail")
    val notifyViaEmail: Boolean,
    @kotlinx.serialization.SerialName("quietHoursEnabled")
    val quietHoursEnabled: Boolean,
    @kotlinx.serialization.SerialName("quietHoursStart")
    val quietHoursStart: String? = null,
    @kotlinx.serialization.SerialName("quietHoursEnd")
    val quietHoursEnd: String? = null
)

@Serializable
data class UpdateNotificationSettingsRequest(
    @kotlinx.serialization.SerialName("notifyJourneyStart")
    val notifyJourneyStart: Boolean? = null,
    @kotlinx.serialization.SerialName("notifyJourneyEnd")
    val notifyJourneyEnd: Boolean? = null,
    @kotlinx.serialization.SerialName("notifyBatteryLow")
    val notifyBatteryLow: Boolean? = null,
    @kotlinx.serialization.SerialName("notifyViaSms")
    val notifyViaSms: Boolean? = null,
    @kotlinx.serialization.SerialName("notifyViaEmail")
    val notifyViaEmail: Boolean? = null,
    @kotlinx.serialization.SerialName("quietHoursEnabled")
    val quietHoursEnabled: Boolean? = null,
    @kotlinx.serialization.SerialName("quietHoursStart")
    val quietHoursStart: String? = null,
    @kotlinx.serialization.SerialName("quietHoursEnd")
    val quietHoursEnd: String? = null
)

@Serializable
data class PrivacySettingsResponse(
    @kotlinx.serialization.SerialName("privacyAnonymousReports")
    val privacyAnonymousReports: Boolean,
    @kotlinx.serialization.SerialName("locationRetentionDays")
    val locationRetentionDays: Int,
    @kotlinx.serialization.SerialName("storeLocationHistory")
    val storeLocationHistory: Boolean
)

@Serializable
data class UpdatePrivacySettingsRequest(
    @kotlinx.serialization.SerialName("privacyAnonymousReports")
    val privacyAnonymousReports: Boolean? = null,
    @kotlinx.serialization.SerialName("locationRetentionDays")
    val locationRetentionDays: Int? = null,
    @kotlinx.serialization.SerialName("storeLocationHistory")
    val storeLocationHistory: Boolean? = null
)

@Serializable
data class EscalationSettingsResponse(
    @kotlinx.serialization.SerialName("escalationLevel1TimeoutS")
    val escalationLevel1TimeoutS: Int? = null,
    @kotlinx.serialization.SerialName("escalationLevel2TimeoutS")
    val escalationLevel2TimeoutS: Int? = null,
    @kotlinx.serialization.SerialName("escalationLevel3TimeoutS")
    val escalationLevel3TimeoutS: Int? = null
)

@Serializable
data class UpdateEscalationSettingsRequest(
    @kotlinx.serialization.SerialName("escalationLevel1TimeoutS")
    val escalationLevel1TimeoutS: Int? = null,
    @kotlinx.serialization.SerialName("escalationLevel2TimeoutS")
    val escalationLevel2TimeoutS: Int? = null,
    @kotlinx.serialization.SerialName("escalationLevel3TimeoutS")
    val escalationLevel3TimeoutS: Int? = null
)

@Serializable
data class UpdateDuressPasswordRequest(
    @kotlinx.serialization.SerialName("currentPassword")
    val currentPassword: String,
    @kotlinx.serialization.SerialName("duressPassword")
    val newDuressPassword: String?
)

@Serializable
data class MfaEnrollResponse(
    @kotlinx.serialization.SerialName("otpauthUri")
    val otpauthUri: String,
    @kotlinx.serialization.SerialName("secret")
    val secret: String,
    @kotlinx.serialization.SerialName("recoveryCodes")
    val recoveryCodes: List<String> = emptyList()
)

@Serializable
data class MfaConfirmRequest(
    @kotlinx.serialization.SerialName("totpCode")
    val totpCode: String
)

@Serializable
data class MfaConfirmResponse(
    @kotlinx.serialization.SerialName("mfaEnabled")
    val mfaEnabled: Boolean = true,
    @kotlinx.serialization.SerialName("recoveryCodesRemaining")
    val recoveryCodesRemaining: Int? = null
)

@Serializable
data class MfaDisableRequest(
    @kotlinx.serialization.SerialName("currentPassword")
    val currentPassword: String,
    @kotlinx.serialization.SerialName("totpCode")
    val totpCode: String? = null,
    @kotlinx.serialization.SerialName("recoveryCode")
    val recoveryCode: String? = null
)

@Serializable
data class RemoveDuressPasswordRequest(
    @kotlinx.serialization.SerialName("currentPassword")
    val currentPassword: String
)

@Serializable
data class DuressStatusResponse(
    @kotlinx.serialization.SerialName("configured")
    val configured: Boolean
)

@Serializable
data class ActiveSessionResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("deviceInfo")
    val deviceInfo: String? = null,
    @kotlinx.serialization.SerialName("ipAddress")
    val ipAddress: String? = null,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String,
    @kotlinx.serialization.SerialName("isCurrent")
    val isCurrent: Boolean
)

@Serializable
data class ChangePasswordRequest(
    @kotlinx.serialization.SerialName("currentPassword")
    val currentPassword: String,
    @kotlinx.serialization.SerialName("newPassword")
    val newPassword: String
)
