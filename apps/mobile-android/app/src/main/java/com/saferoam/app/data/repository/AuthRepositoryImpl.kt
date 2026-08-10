package com.saferoam.app.data.repository

import android.util.Log
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.core.utils.DeviceInfoProvider
import com.saferoam.app.data.remote.SafeRoamApi
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.AuthRepository
import kotlinx.serialization.json.*
import okhttp3.ResponseBody
import retrofit2.HttpException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    private val sessionManager: SessionManager,
    private val deviceInfo: DeviceInfoProvider,
    private val json: Json
) : AuthRepository {

    private suspend fun buildAndValidateRegisterRequest(
        name: String,
        email: String,
        phone: String,
        password: String,
        duressPassword: String?,
        termsAccepted: Boolean,
        privacyAccepted: Boolean
    ): Result<RegisterRequest> {
        val fcmToken = deviceInfo.getFcmToken() ?: return Result.failure(Exception("Missing mandatory field: fcm_token"))
        val deviceId = deviceInfo.getDeviceId()
        val platform = deviceInfo.getPlatform()
        val appVersion = deviceInfo.getAppVersion()
        val deviceModel = deviceInfo.getDeviceModel()
        val osVersion = deviceInfo.getOsVersion()
        val locale = deviceInfo.getLocale()

        if (name.isBlank()) return Result.failure(Exception("Missing mandatory field: name"))
        if (email.isBlank()) return Result.failure(Exception("Missing mandatory field: email"))
        if (phone.isBlank()) return Result.failure(Exception("Missing mandatory field: phone"))
        if (password.isBlank()) return Result.failure(Exception("Missing mandatory field: password"))

        val request = RegisterRequest(
            name = name.trim(),
            email = email.trim(),
            password = password,
            duressPassword = duressPassword?.takeIf { it.isNotBlank() },
            phone = phone.trim(),
            termsAccepted = termsAccepted,
            privacyAccepted = privacyAccepted,
            deviceId = deviceId,
            fcmToken = fcmToken,
            platform = platform,
            appVersion = appVersion,
            deviceModel = deviceModel,
            osVersion = osVersion,
            locale = locale
        )

        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("AuthRepository", "Register Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun register(
        name: String,
        email: String,
        phone: String,
        password: String,
        duressPassword: String?,
        termsAccepted: Boolean,
        privacyAccepted: Boolean
    ): Result<RegisterResponseData> {
        val requestResult = buildAndValidateRegisterRequest(name, email, phone, password, duressPassword, termsAccepted, privacyAccepted)
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))
        
        return safeApiCall {
            val response = api.register(requestResult.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Registration failed")
            }
        }
    }

    private suspend fun buildAndValidateLoginRequest(email: String, password: String): Result<LoginRequest> {
        val fcmToken = deviceInfo.getFcmToken() ?: return Result.failure(Exception("Missing mandatory field: fcm_token"))
        val deviceId = deviceInfo.getDeviceId()
        val platform = deviceInfo.getPlatform()
        val appVersion = deviceInfo.getAppVersion()
        val deviceModel = deviceInfo.getDeviceModel()
        val osVersion = deviceInfo.getOsVersion()
        val locale = deviceInfo.getLocale()

        if (email.isBlank()) return Result.failure(Exception("Missing mandatory field: email"))
        if (password.isBlank()) return Result.failure(Exception("Missing mandatory field: password"))

        val request = LoginRequest(
            email = email.trim(),
            password = password,
            deviceId = deviceId,
            fcmToken = fcmToken,
            platform = platform,
            appVersion = appVersion,
            deviceModel = deviceModel,
            osVersion = osVersion,
            locale = locale
        )

        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("AuthRepository", "Login Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun login(email: String, password: String): Result<LoginResponseData> {
        val requestResult = buildAndValidateLoginRequest(email, password)
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))
        
        return safeApiCall {
            val response = api.login(requestResult.getOrThrow())
            if (response.isSuccessful) {
                val body = response.body()
                if (body?.success == true && body.data != null) {
                    val data = body.data
                    sessionManager.accessToken = data.accessToken
                    sessionManager.userId = data.user.id
                    sessionManager.userName = data.user.name
                    sessionManager.userEmail = data.user.email
                    
                    val setCookieHeaders = response.headers().values("Set-Cookie")
                    for (header in setCookieHeaders) {
                        if (header.contains("refresh=")) {
                            val newRefreshToken = header.split(";")[0].trim().substringAfter("refresh=")
                            sessionManager.refreshToken = newRefreshToken
                        }
                    }
                    data
                } else {
                    throw Exception(body?.message ?: "Login failed")
                }
            } else {
                val errorMsg = parseErrorMessage(response.errorBody())
                throw Exception(errorMsg)
            }
        }
    }

    override suspend fun logout(): Result<Unit> {
        return safeApiCall {
            api.logout()
            sessionManager.clearSession()
            Unit
        }
    }

    override suspend fun sendOtp(phone: String): Result<Unit> {
        return safeApiCall {
            api.sendOtp(SendOtpRequest(phone))
            Unit
        }
    }

    override suspend fun verifyOtp(phone: String, code: String): Result<Unit> {
        return safeApiCall {
            api.verifyOtp(VerifyOtpRequest(phone, code))
            Unit
        }
    }

    override suspend fun forgotPassword(email: String): Result<Unit> {
        return safeApiCall {
            api.forgotPassword(ForgotPasswordRequest(email))
            Unit
        }
    }

    override suspend fun resetPassword(token: String, password: String): Result<Unit> {
        return safeApiCall {
            api.resetPassword(ResetPasswordRequest(token, password))
            Unit
        }
    }

    override suspend fun getProfile(): Result<UserProfile> {
        return safeApiCall {
            val response = api.getProfile()
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to fetch profile")
            }
        }
    }

    override suspend fun updateProfile(profile: UserProfile): Result<UserProfile> {
        return safeApiCall {
            val response = api.updateProfile(profile)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to update profile")
            }
        }
    }

    override suspend fun isUserLoggedIn(): Boolean {
        return sessionManager.accessToken != null
    }

    override suspend fun getNotificationSettings(): Result<NotificationSettingsResponse> {
        return safeApiCall {
            val response = api.getNotificationSettings()
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to get notification settings")
        }
    }

    override suspend fun updateNotificationSettings(request: UpdateNotificationSettingsRequest): Result<NotificationSettingsResponse> {
        return safeApiCall {
            val response = api.updateNotificationSettings(request)
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to update notification settings")
        }
    }

    override suspend fun getPrivacySettings(): Result<PrivacySettingsResponse> {
        return safeApiCall {
            val response = api.getPrivacySettings()
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to get privacy settings")
        }
    }

    override suspend fun updatePrivacySettings(request: UpdatePrivacySettingsRequest): Result<PrivacySettingsResponse> {
        return safeApiCall {
            val response = api.updatePrivacySettings(request)
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to update privacy settings")
        }
    }

    override suspend fun getEscalationSettings(): Result<EscalationSettingsResponse> {
        return safeApiCall {
            val response = api.getEscalationSettings()
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to get escalation settings")
        }
    }

    override suspend fun updateEscalationSettings(request: UpdateEscalationSettingsRequest): Result<EscalationSettingsResponse> {
        return safeApiCall {
            val response = api.updateEscalationSettings(request)
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to update escalation settings")
        }
    }

    override suspend fun getActiveDevices(): Result<List<ActiveSessionResponse>> {
        return safeApiCall {
            val response = api.getActiveDevices()
            response.data ?: emptyList()
        }
    }

    override suspend fun revokeAllDevices(): Result<Unit> {
        return safeApiCall {
            api.revokeAllDevices()
            Unit
        }
    }

    override suspend fun purgeLocationHistory(): Result<Unit> {
        return safeApiCall {
            api.purgeLocationHistory()
            Unit
        }
    }

    override suspend fun changePassword(request: ChangePasswordRequest): Result<Unit> {
        return safeApiCall {
            api.changePassword(request)
            Unit
        }
    }

    override suspend fun getDuressStatus(): Result<DuressStatusResponse> {
        return safeApiCall {
            val response = api.getDuressStatus()
            if (response.success && response.data != null) response.data else throw Exception(response.message ?: "Failed to fetch duress status")
        }
    }

    override suspend fun updateDuressPassword(request: UpdateDuressPasswordRequest): Result<Unit> {
        return safeApiCall {
            api.updateDuressPassword(request)
            Unit
        }
    }

    override suspend fun removeDuressPassword(request: RemoveDuressPasswordRequest): Result<Unit> {
        return safeApiCall {
            api.removeDuressPassword(request)
            Unit
        }
    }

    override suspend fun deleteAccount(): Result<Unit> {
        return safeApiCall {
            api.deleteAccount()
            sessionManager.clearSession()
            Unit
        }
    }

    override suspend fun getAppVersion(): Result<String> {
        return safeApiCall {
            val response = api.getHealth()
            response.appVersion
        }
    }

    private suspend fun <T> safeApiCall(call: suspend () -> T): Result<T> {
        return try {
            Result.success(call())
        } catch (e: HttpException) {
            val errorMsg = parseErrorMessage(e.response()?.errorBody())
            Result.failure(Exception(errorMsg, e))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun parseErrorMessage(errorBody: ResponseBody?): String {
        if (errorBody == null) return "An unknown error occurred"
        return try {
            val raw = errorBody.string()
            val jsonElement = json.parseToJsonElement(raw)
            
            // 1. Check for nested validation errors: {"errors": {"field": ["msg"]}}
            val dataElement = jsonElement.jsonObject["data"]
            val errorsElement = if (dataElement != null && dataElement is JsonObject) {
                dataElement.jsonObject["errors"]
            } else {
                jsonElement.jsonObject["errors"]
            }
            
            if (errorsElement != null && errorsElement is JsonObject) {
                val formattedErrors = errorsElement.jsonObject.entries.mapNotNull { entry ->
                    val fieldName = entry.key
                    val fieldErrors = entry.value
                    if (fieldErrors is JsonArray) {
                        val firstError = fieldErrors.firstOrNull()?.jsonPrimitive?.content
                        if (!firstError.isNullOrBlank()) {
                            val cleanMsg = firstError.replace("\"", "")
                            "$fieldName: $cleanMsg"
                        } else null
                    } else {
                        val msg = fieldErrors.jsonPrimitive?.content
                        if (!msg.isNullOrBlank()) {
                            val cleanMsg = msg.replace("\"", "")
                            "$fieldName: $cleanMsg"
                        } else null
                    }
                }.joinToString("\n")
                
                if (formattedErrors.isNotBlank()) {
                    return formattedErrors
                }
            }

            // 2. Try to extract message or error from the "data" object
            if (dataElement != null && dataElement is JsonObject) {
                val message = dataElement.jsonObject["message"]?.jsonPrimitive?.content
                if (!message.isNullOrBlank()) return message
                
                val error = dataElement.jsonObject["error"]?.jsonPrimitive?.content
                if (!error.isNullOrBlank()) return error
            }
            
            // 3. Try to extract error or message from the root object
            val rootError = jsonElement.jsonObject["error"]?.jsonPrimitive?.content
            if (!rootError.isNullOrBlank()) return rootError
            
            val rootMessage = jsonElement.jsonObject["message"]?.jsonPrimitive?.content
            if (!rootMessage.isNullOrBlank()) return rootMessage
            
            "An unknown error occurred"
        } catch (e: Exception) {
            "Connection failed. Please check network."
        }
    }
}
