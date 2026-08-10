package com.saferoam.app.domain.repository

import com.saferoam.app.data.remote.dto.*

interface AlertRepository {
    suspend fun getAlerts(
        status: String? = null,
        type: String? = null,
        unread: String? = null
    ): Result<List<AlertResponse>>

    suspend fun markAlertsRead(alertIds: List<String>? = null): Result<MarkReadResponse>
    suspend fun testAlert(contactId: String): Result<TestAlertResponse>
    suspend fun getAlertDetails(id: String): Result<AlertResponse>
    suspend fun deleteAlert(id: String): Result<Unit>
    suspend fun getEmergencyByToken(token: String): Result<EmergencyAlertResponse>
    suspend fun acknowledgeEmergencyByToken(token: String, contactName: String?, outcome: String): Result<EmergencyAcknowledgeResponse>
}
