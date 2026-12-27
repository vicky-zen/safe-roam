package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

@Serializable
data class SessionMetadata(
    @kotlinx.serialization.SerialName("clientPlatform")
    val clientPlatform: String = "android"
)

@Serializable
data class StartSessionRequest(
    @kotlinx.serialization.SerialName("originLat")
    val originLat: Double? = null,
    @kotlinx.serialization.SerialName("originLng")
    val originLng: Double? = null,
    @kotlinx.serialization.SerialName("originAddress")
    val originAddress: String? = null,
    @kotlinx.serialization.SerialName("destLat")
    val destLat: Double? = null,
    @kotlinx.serialization.SerialName("destLng")
    val destLng: Double? = null,
    @kotlinx.serialization.SerialName("destAddress")
    val destAddress: String? = null,
    @kotlinx.serialization.SerialName("transportMode")
    val transportMode: String = "walking",
    @kotlinx.serialization.SerialName("expectedDurationS")
    val expectedDurationS: Int? = null,
    @kotlinx.serialization.SerialName("distanceMeters")
    val distanceMeters: Int? = null,
    @kotlinx.serialization.SerialName("routePolyline")
    val routePolyline: String? = null,
    @kotlinx.serialization.SerialName("metadata")
    val metadata: SessionMetadata? = SessionMetadata()
)

@Serializable
data class StartSessionResponse(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("routeId")
    val routeId: String? = null,
    @kotlinx.serialization.SerialName("status")
    val status: String = "active",
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String,
    @kotlinx.serialization.SerialName("startedAt")
    val startedAt: String? = null,
    @kotlinx.serialization.SerialName("expectedEndAt")
    val expectedEndAt: String? = null,
    @kotlinx.serialization.SerialName("transportMode")
    val transportMode: String = "walk"
)

@Serializable
data class PingRequest(
    @kotlinx.serialization.SerialName("lat")
    val lat: Double,
    @kotlinx.serialization.SerialName("lng")
    val lng: Double,
    @kotlinx.serialization.SerialName("speed")
    val speed: Double? = null,
    @kotlinx.serialization.SerialName("accuracy")
    val accuracy: Double? = null,
    @kotlinx.serialization.SerialName("heading")
    val heading: Double? = null
)

@Serializable
data class PingResponse(
    @kotlinx.serialization.SerialName("accepted")
    val accepted: Boolean? = null,
    @kotlinx.serialization.SerialName("deduplicated")
    val deduplicated: Boolean? = null
)

@Serializable
data class BatchPingsRequest(
    @kotlinx.serialization.SerialName("pings")
    val pings: List<PingRequest>
)

@Serializable
data class BatchPingsResponse(
    @kotlinx.serialization.SerialName("accepted")
    val accepted: Int? = null,
    @kotlinx.serialization.SerialName("deduplicated")
    val deduplicated: Int? = null
)

@Serializable
data class TrackingTokenResponse(
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String? = null
)

@Serializable
data class EndSessionResponse(
    @kotlinx.serialization.SerialName("ok")
    val ok: Boolean = true
)

@Serializable
data class SosRequest(
    @kotlinx.serialization.SerialName("message")
    val message: String? = null
)

@Serializable
data class SosResponse(
    @kotlinx.serialization.SerialName("alertId")
    val alertId: String,
    @kotlinx.serialization.SerialName("idempotencyKey")
    val idempotencyKey: String,
    @kotlinx.serialization.SerialName("deduplicated")
    val deduplicated: Boolean = false,
    @kotlinx.serialization.SerialName("deliveryStatus")
    val deliveryStatus: String,
    @kotlinx.serialization.SerialName("deliveryError")
    val deliveryError: String? = null
)

@Serializable
data class SessionCheckinResponse(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("status")
    val status: String
)

@Serializable
data class SessionListItem(
    @kotlinx.serialization.SerialName("sessionId")
    val id: String,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("transportMode")
    val transportMode: String = "walk",
    @kotlinx.serialization.SerialName("originAddress")
    val originAddress: String? = null,
    @kotlinx.serialization.SerialName("destAddress")
    val destAddress: String? = null,
    @kotlinx.serialization.SerialName("startedAt")
    val startedAt: String,
    @kotlinx.serialization.SerialName("endedAt")
    val endedAt: String? = null,
    @kotlinx.serialization.SerialName("pingCount")
    val pingCount: Int = 0,
    @kotlinx.serialization.SerialName("hasAlert")
    val hasAlert: Boolean = false,
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String? = null,
    @kotlinx.serialization.SerialName("expectedEndAt")
    val expectedEndAt: String? = null,
    @kotlinx.serialization.SerialName("lastPingAt")
    val lastPingAt: String? = null,
    @kotlinx.serialization.SerialName("clientPlatform")
    val clientPlatform: String? = null
)

@Serializable
data class RouteDetails(
    @kotlinx.serialization.SerialName("originLat")
    val originLat: String,
    @kotlinx.serialization.SerialName("originLng")
    val originLng: String,
    @kotlinx.serialization.SerialName("originAddress")
    val originAddress: String?,
    @kotlinx.serialization.SerialName("destLat")
    val destLat: String,
    @kotlinx.serialization.SerialName("destLng")
    val destLng: String,
    @kotlinx.serialization.SerialName("destAddress")
    val destAddress: String?,
    @kotlinx.serialization.SerialName("distanceMeters")
    val distanceMeters: Int?,
    @kotlinx.serialization.SerialName("routePolyline")
    val routePolyline: String?
)

@Serializable
data class SessionDetailResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("transportMode")
    val transportMode: String,
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String?,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int,
    @kotlinx.serialization.SerialName("sosTriggered")
    val sosTriggered: Boolean,
    @kotlinx.serialization.SerialName("sosTriggeredAt")
    val sosTriggeredAt: String?,
    @kotlinx.serialization.SerialName("startedAt")
    val startedAt: String,
    @kotlinx.serialization.SerialName("endedAt")
    val endedAt: String?,
    @kotlinx.serialization.SerialName("lastPingAt")
    val lastPingAt: String?,
    @kotlinx.serialization.SerialName("expectedEndAt")
    val expectedEndAt: String?,
    @kotlinx.serialization.SerialName("route")
    val route: RouteDetails?
)

@Serializable
data class ActiveSessionSummary(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("transportMode")
    val transportMode: String = "walk",
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String? = null,
    @kotlinx.serialization.SerialName("startedAt")
    val startedAt: String,
    @kotlinx.serialization.SerialName("expectedEndAt")
    val expectedEndAt: String? = null,
    @kotlinx.serialization.SerialName("lastPingAt")
    val lastPingAt: String? = null,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int = 0,
    @kotlinx.serialization.SerialName("destAddress")
    val destAddress: String? = null,
    @kotlinx.serialization.SerialName("snoozedUntil")
    val snoozedUntil: String? = null,
    @kotlinx.serialization.SerialName("pingCount")
    val pingCount: Int? = null,
    @kotlinx.serialization.SerialName("hasAlert")
    val hasAlert: Boolean? = null,
    @kotlinx.serialization.SerialName("lastLat")
    val lastLat: String? = null,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String? = null
)

@Serializable
data class ActiveEmergencyResponse(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("alertId")
    val alertId: String,
    @kotlinx.serialization.SerialName("alertType")
    val alertType: String,
    @kotlinx.serialization.SerialName("severity")
    val severity: String,
    @kotlinx.serialization.SerialName("escalationLevel")
    val escalationLevel: Int,
    @kotlinx.serialization.SerialName("triggeredAt")
    val triggeredAt: String,
    @kotlinx.serialization.SerialName("lastLat")
    val lastLat: String?,
    @kotlinx.serialization.SerialName("lastLng")
    val lastLng: String?
)

@Serializable
data class SnoozeRequest(
    @kotlinx.serialization.SerialName("durationMinutes")
    val durationMinutes: Int
)

@Serializable
data class SnoozeResponse(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("snoozedUntil")
    val snoozedUntil: String
)

// T11 — Journey completion summary (GET /api/sessions/:id/summary)
@Serializable
data class SessionSummaryResponse(
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String,
    @kotlinx.serialization.SerialName("durationS")
    val durationS: Int,
    @kotlinx.serialization.SerialName("distanceMeters")
    val distanceMeters: Int?,
    @kotlinx.serialization.SerialName("pingCount")
    val pingCount: Int,
    @kotlinx.serialization.SerialName("hasAnomaly")
    val hasAnomaly: Boolean,
    @kotlinx.serialization.SerialName("shareToken")
    val shareToken: String?,
    @kotlinx.serialization.SerialName("startedAt")
    val startedAt: String?,
    @kotlinx.serialization.SerialName("endedAt")
    val endedAt: String?,
    @kotlinx.serialization.SerialName("originAddress")
    val originAddress: String?,
    @kotlinx.serialization.SerialName("destAddress")
    val destAddress: String?
)
