package com.saferoam.app.data.repository

import com.saferoam.app.data.remote.SafeRoamApi
import android.util.Log
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.AlertRepository
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.json.Json

@Singleton
class AlertRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    json: Json
) : BaseRepository(json), AlertRepository {

    override suspend fun getAlerts(
        status: String?,
        type: String?,
        unread: String?
    ): Result<List<AlertResponse>> = safeApiCall {
        val response = api.getAlerts(status, type, unread)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to fetch alerts")
        }
    }

    private fun buildAndValidateMarkAlertsReadRequest(alertIds: List<String>?): Result<MarkReadRequest> {
        val request = MarkReadRequest(alertIds)
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("AlertRepository", "MarkAlertsRead Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun markAlertsRead(alertIds: List<String>?): Result<MarkReadResponse> = safeApiCall {
        val validatedRequest = buildAndValidateMarkAlertsReadRequest(alertIds).getOrThrow()
        val response = api.markAlertsRead(validatedRequest)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to mark alerts as read")
        }
    }

    private fun buildAndValidateTestAlertRequest(contactId: String): Result<TestAlertRequest> {
        if (contactId.isBlank()) return Result.failure(Exception("Missing mandatory field: contactId"))
        val request = TestAlertRequest(contactId)
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("AlertRepository", "TestAlert Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun testAlert(contactId: String): Result<TestAlertResponse> = safeApiCall {
        val validatedRequest = buildAndValidateTestAlertRequest(contactId).getOrThrow()
        val response = api.testAlert(validatedRequest)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to test alert")
        }
    }

    override suspend fun getAlertDetails(id: String): Result<AlertResponse> = safeApiCall {
        val response = api.getAlertDetails(id)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to fetch alert details")
        }
    }

    override suspend fun deleteAlert(id: String): Result<Unit> = safeApiCall {
        val response = api.deleteAlert(id)
        if (response.success) {
            Unit
        } else {
            throw Exception(response.message ?: "Failed to delete alert")
        }
    }

    override suspend fun getEmergencyByToken(token: String): Result<EmergencyAlertResponse> = safeApiCall {
        val response = api.getEmergencyByToken(token)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to fetch emergency details by token")
        }
    }

    private fun buildAndValidateAcknowledgeEmergencyRequest(
        contactName: String?,
        outcome: String
    ): Result<EmergencyAcknowledgeRequest> {
        if (outcome.isBlank()) return Result.failure(Exception("Missing mandatory field: outcome"))
        val request = EmergencyAcknowledgeRequest(
            contactName = contactName?.takeIf { it.isNotBlank() },
            outcome = outcome
        )
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("AlertRepository", "AcknowledgeEmergency Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun acknowledgeEmergencyByToken(
        token: String,
        contactName: String?,
        outcome: String
    ): Result<EmergencyAcknowledgeResponse> = safeApiCall {
        val validatedRequest = buildAndValidateAcknowledgeEmergencyRequest(contactName, outcome).getOrThrow()
        val response = api.acknowledgeEmergencyByToken(token, validatedRequest)
        if (response.success && response.data != null) {
            response.data
        } else {
            throw Exception(response.message ?: "Failed to acknowledge emergency")
        }
    }
}
