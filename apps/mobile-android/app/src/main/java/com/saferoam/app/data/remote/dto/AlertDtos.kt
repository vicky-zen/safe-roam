package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

@Serializable
data class DeliverySummaryDto(
    @kotlinx.serialization.SerialName("totalDeliveries")
    val totalDeliveries: Int = 0,
    @kotlinx.serialization.SerialName("totalContacts")
    val totalContacts: Int = 0,
    @kotlinx.serialization.SerialName("deliveredContacts")
    val deliveredContacts: Int = 0,
    @kotlinx.serialization.SerialName("sentContacts")
    val sentContacts: Int = 0,
    @kotlinx.serialization.SerialName("pendingContacts")
    val pendingContacts: Int = 0,
    @kotlinx.serialization.SerialName("failedContacts")
    val failedContacts: Int = 0,
    @kotlinx.serialization.SerialName("overallStatus")
    val overallStatus: String = "not_dispatched"
)

@Serializable
data class AlertResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("alertType")
    val alertType: String,
    @kotlinx.serialization.SerialName("severity")
    val severity: String,
    @kotlinx.serialization.SerialName("severityScore")
    val severityScore: Double? = null,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("isRead")
    val isRead: Boolean = false,
    @kotlinx.serialization.SerialName("readAt")
    val readAt: String? = null,
    @kotlinx.serialization.SerialName("sosMessage")
    val sosMessage: String? = null,
    @kotlinx.serialization.SerialName("lastLat")
    val lastLat: String? = null,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String? = null,
    @kotlinx.serialization.SerialName("resolvedAt")
    val resolvedAt: String? = null,
    @kotlinx.serialization.SerialName("resolutionNote")
    val resolutionNote: String? = null,
    @kotlinx.serialization.SerialName("anomalyTriggeredAt")
    val anomalyTriggeredAt: String? = null,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int? = null,
    @kotlinx.serialization.SerialName("isCovert")
    val isCovert: Boolean? = null,
    @kotlinx.serialization.SerialName("deliverySummary")
    val deliverySummary: DeliverySummaryDto? = null
)

@Serializable
data class MarkReadRequest(
    @kotlinx.serialization.SerialName("alertIds")
    val alertIds: List<String>? = null
)

@Serializable
data class MarkReadResponse(
    @kotlinx.serialization.SerialName("markedCount")
    val markedCount: Int
)

@Serializable
data class TestAlertRequest(
    @kotlinx.serialization.SerialName("contactId")
    val contactId: String
)

@Serializable
data class TestAlertResponse(
    @kotlinx.serialization.SerialName("contactId")
    val contactId: String,
    @kotlinx.serialization.SerialName("sentVia")
    val sentVia: List<String>,
    @kotlinx.serialization.SerialName("sentAt")
    val sentAt: String
)

@Serializable
data class EmergencyAlertResponse(
    @kotlinx.serialization.SerialName("alertId")
    val alertId: String,
    @kotlinx.serialization.SerialName("userName")
    val userName: String,
    @kotlinx.serialization.SerialName("alertType")
    val alertType: String,
    @kotlinx.serialization.SerialName("severity")
    val severity: String,
    @kotlinx.serialization.SerialName("triggeredAt")
    val triggeredAt: String,
    @kotlinx.serialization.SerialName("lastLat")
    val lastLat: String? = null,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String? = null,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int? = null,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String? = null,
    @kotlinx.serialization.SerialName("status")
    val status: String? = null,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String? = null
)

@Serializable
data class EmergencyAcknowledgeRequest(
    @kotlinx.serialization.SerialName("contactName")
    val contactName: String? = null,
    @kotlinx.serialization.SerialName("outcome")
    val outcome: String // 'acknowledged' or 'called_emergency'
)

@Serializable
data class EmergencyAcknowledgeResponse(
    @kotlinx.serialization.SerialName("status")
    val status: String
)

@Serializable
data class EscalationPolicyDto(
    @kotlinx.serialization.SerialName("intervalsSeconds")
    val intervalsSeconds: List<Int> = emptyList(),
    @kotlinx.serialization.SerialName("contactOrder")
    val contactOrder: List<String> = emptyList(),
    @kotlinx.serialization.SerialName("stagedEscalation")
    val stagedEscalation: Boolean = true,
    @kotlinx.serialization.SerialName("reminderLeadSeconds")
    val reminderLeadSeconds: Int? = null
)

@Serializable
data class AlertDeliveryRecord(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("alertId")
    val alertId: String,
    @kotlinx.serialization.SerialName("contactId")
    val contactId: String? = null,
    @kotlinx.serialization.SerialName("contactName")
    val contactName: String,
    @kotlinx.serialization.SerialName("channel")
    val channel: String,
    @kotlinx.serialization.SerialName("destination")
    val destination: String,
    @kotlinx.serialization.SerialName("provider")
    val provider: String,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int,
    @kotlinx.serialization.SerialName("attempts")
    val attempts: Int,
    @kotlinx.serialization.SerialName("maxAttempts")
    val maxAttempts: Int,
    @kotlinx.serialization.SerialName("nextAttemptAt")
    val nextAttemptAt: String,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("updatedAt")
    val updatedAt: String
)
