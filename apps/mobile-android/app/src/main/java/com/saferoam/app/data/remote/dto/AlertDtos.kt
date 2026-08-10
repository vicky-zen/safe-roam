package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

@Serializable
data class AlertResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("alertType")
    val alertType: String,
    @kotlinx.serialization.SerialName("severity")
    val severity: String,
    @kotlinx.serialization.SerialName("severityScore")
    val severityScore: Double,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("isRead")
    val isRead: Boolean,
    @kotlinx.serialization.SerialName("readAt")
    val readAt: String?,
    @kotlinx.serialization.SerialName("sosMessage")
    val sosMessage: String?,
    @kotlinx.serialization.SerialName("lastLat")
    val lastLat: String?,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String?,
    @kotlinx.serialization.SerialName("resolvedAt")
    val resolvedAt: String?,
    @kotlinx.serialization.SerialName("resolutionNote")
    val resolutionNote: String?,
    @kotlinx.serialization.SerialName("anomalyTriggeredAt")
    val anomalyTriggeredAt: String,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String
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
    val lastLat: String?,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String?,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String?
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
    @kotlinx.serialization.SerialName("acknowledged")
    val acknowledged: Boolean,
    @kotlinx.serialization.SerialName("recordedAt")
    val recordedAt: String
)
