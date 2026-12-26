package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

// ── Health/Version DTO ────────────────────────────────────────
@Serializable
data class HealthResponse(
    @kotlinx.serialization.SerialName("success")
    val success: Boolean,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("appVersion")
    val appVersion: String,
    @kotlinx.serialization.SerialName("environment")
    val environment: String? = null,
    @kotlinx.serialization.SerialName("timestamp")
    val timestamp: String? = null
)


// ── Checkin DTOs ──────────────────────────────────────────────
@Serializable
data class CreateCheckinRequest(
    @kotlinx.serialization.SerialName("deadline")
    val deadline: String, // ISO date string
    @kotlinx.serialization.SerialName("message")
    val message: String? = null,
    @kotlinx.serialization.SerialName("contactIds")
    val contactIds: List<String>
)

@Serializable
data class CheckinResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("userId")
    val userId: String,
    @kotlinx.serialization.SerialName("deadline")
    val deadline: String,
    @kotlinx.serialization.SerialName("message")
    val message: String? = null,
    @kotlinx.serialization.SerialName("contactIds")
    val contactIds: List<String>? = null,
    @kotlinx.serialization.SerialName("status")
    val status: String,
    @kotlinx.serialization.SerialName("confirmedAt")
    val confirmedAt: String? = null,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("reminderAt")
    val reminderAt: String? = null,
    @kotlinx.serialization.SerialName("remindedAt")
    val remindedAt: String? = null,
    @kotlinx.serialization.SerialName("missedAt")
    val missedAt: String? = null,
    @kotlinx.serialization.SerialName("escalatedAlertId")
    val escalatedAlertId: String? = null,
    @kotlinx.serialization.SerialName("updatedAt")
    val updatedAt: String? = null
)

// ── Zone DTOs ─────────────────────────────────────────────────
@Serializable
data class CreateZoneRequest(
    @kotlinx.serialization.SerialName("lat")
    val lat: Double,
    @kotlinx.serialization.SerialName("lng")
    val lng: Double,
    @kotlinx.serialization.SerialName("radiusMeters")
    val radiusMeters: Int? = null,
    @kotlinx.serialization.SerialName("title")
    val title: String,
    @kotlinx.serialization.SerialName("description")
    val description: String,
    @kotlinx.serialization.SerialName("category")
    val category: String = "other",
    @kotlinx.serialization.SerialName("isAnonymous")
    val isAnonymous: Boolean = false,
    @kotlinx.serialization.SerialName("incidentTime")
    val incidentTime: String? = null,
    @kotlinx.serialization.SerialName("photoUrl")
    val photoUrl: String? = null
)

@Serializable
data class ZoneResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("lat")
    val lat: String,
    @kotlinx.serialization.SerialName("lng")
    val lng: String,
    @kotlinx.serialization.SerialName("radiusMeters")
    val radiusMeters: Int,
    @kotlinx.serialization.SerialName("title")
    val title: String? = null,
    @kotlinx.serialization.SerialName("description")
    val description: String? = null,
    @kotlinx.serialization.SerialName("category")
    val category: String,
    @kotlinx.serialization.SerialName("voteCount")
    val voteCount: Int = 0,
    @kotlinx.serialization.SerialName("negativeVoteCount")
    val negativeVoteCount: Int = 0,
    @kotlinx.serialization.SerialName("verificationStatus")
    val verificationStatus: String,
    @kotlinx.serialization.SerialName("isAnonymous")
    val isAnonymous: Boolean = false,
    @kotlinx.serialization.SerialName("incidentTime")
    val incidentTime: String? = null,
    @kotlinx.serialization.SerialName("photoUrl")
    val photoUrl: String? = null,
    @kotlinx.serialization.SerialName("flagCount")
    val flagCount: Int = 0,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String
)

@Serializable
data class VoteZoneRequest(
    @kotlinx.serialization.SerialName("type")
    val type: String // upvote or downvote
)

@Serializable
data class FlagZoneRequest(
    @kotlinx.serialization.SerialName("reason")
    val reason: String,
    @kotlinx.serialization.SerialName("note")
    val note: String? = null
)

// ── Evidence DTOs ─────────────────────────────────────────────
@Serializable
data class CreateEvidenceRequest(
    @kotlinx.serialization.SerialName("type")
    val type: String, // text, photo, audio
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("title")
    val title: String? = null,
    @kotlinx.serialization.SerialName("content")
    val content: String? = null,
    @kotlinx.serialization.SerialName("uploadToken")
    val uploadToken: String? = null
)

@Serializable
data class EvidenceResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("type")
    val type: String,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("title")
    val title: String? = null,
    @kotlinx.serialization.SerialName("content")
    val content: String? = null,
    @kotlinx.serialization.SerialName("fileUrl")
    val fileUrl: String? = null,
    @kotlinx.serialization.SerialName("fileSizeBytes")
    val fileSizeBytes: Long? = null,
    @kotlinx.serialization.SerialName("mimeType")
    val mimeType: String? = null,
    @kotlinx.serialization.SerialName("encryptionKeyId")
    val encryptionKeyId: String? = null,
    @kotlinx.serialization.SerialName("encryptionIv")
    val encryptionIv: String? = null,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("updatedAt")
    val updatedAt: String? = null,
    @kotlinx.serialization.SerialName("sha256Checksum")
    val sha256Checksum: String? = null,
    @kotlinx.serialization.SerialName("originalFilename")
    val originalFilename: String? = null,
    @kotlinx.serialization.SerialName("hasFile")
    val hasFile: Boolean = false,
    @kotlinx.serialization.SerialName("pqcKeyId")
    val pqcKeyId: String? = null,
    @kotlinx.serialization.SerialName("cipherMode")
    val cipherMode: String? = null,
    @kotlinx.serialization.SerialName("pqcVerified")
    val pqcVerified: Boolean = false
)

@Serializable
data class CreateEvidenceResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("type")
    val type: String,
    @kotlinx.serialization.SerialName("sessionId")
    val sessionId: String? = null,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("title")
    val title: String? = null,
    @kotlinx.serialization.SerialName("mimeType")
    val mimeType: String? = null,
    @kotlinx.serialization.SerialName("fileSizeBytes")
    val fileSizeBytes: Long? = null,
    @kotlinx.serialization.SerialName("sha256Checksum")
    val sha256Checksum: String? = null,
    @kotlinx.serialization.SerialName("originalFilename")
    val originalFilename: String? = null,
    @kotlinx.serialization.SerialName("hasFile")
    val hasFile: Boolean = false,
    @kotlinx.serialization.SerialName("pqcKeyId")
    val pqcKeyId: String? = null,
    @kotlinx.serialization.SerialName("cipherMode")
    val cipherMode: String? = null,
    @kotlinx.serialization.SerialName("pqcVerified")
    val pqcVerified: Boolean = false
)

@Serializable
data class ExportEvidencePdfRequest(
    @kotlinx.serialization.SerialName("entryIds")
    val entryIds: List<String>,
    @kotlinx.serialization.SerialName("includeLocation")
    val includeLocation: Boolean = true,
    @kotlinx.serialization.SerialName("includeJourney")
    val includeJourney: Boolean = true,
    @kotlinx.serialization.SerialName("orientation")
    val orientation: String = "portrait",
    @kotlinx.serialization.SerialName("paperSize")
    val paperSize: String = "A4"
)

@Serializable
data class ExportEvidencePdfResponse(
    @kotlinx.serialization.SerialName("downloadUrl")
    val downloadUrl: String,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String
)

@Serializable
data class EvidenceUploadResponse(
    @kotlinx.serialization.SerialName("uploadToken")
    val uploadToken: String,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String,
    @kotlinx.serialization.SerialName("fileSizeBytes")
    val fileSizeBytes: Long,
    @kotlinx.serialization.SerialName("mimeType")
    val mimeType: String,
    @kotlinx.serialization.SerialName("sha256Checksum")
    val sha256Checksum: String? = null,
    @kotlinx.serialization.SerialName("originalFilename")
    val originalFilename: String? = null
)

@Serializable
data class EvidenceDownloadGrantResponse(
    @kotlinx.serialization.SerialName("downloadToken")
    val downloadToken: String? = null,
    @kotlinx.serialization.SerialName("token")
    val token: String? = null,
    @kotlinx.serialization.SerialName("downloadUrl")
    val downloadUrl: String? = null,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String? = null
)

// ── PQC & Platform Config DTOs ─────────────────────────────────
@Serializable
data class PqcStatusResponse(
    @kotlinx.serialization.SerialName("enabled")
    val enabled: Boolean = false,
    @kotlinx.serialization.SerialName("required")
    val required: Boolean = false,
    @kotlinx.serialization.SerialName("activeKeyId")
    val activeKeyId: String? = null,
    @kotlinx.serialization.SerialName("modes")
    val modes: List<String> = emptyList()
)

@Serializable
data class PqcPublicKeyResponse(
    @kotlinx.serialization.SerialName("keyId")
    val keyId: String,
    @kotlinx.serialization.SerialName("mode")
    val mode: String,
    @kotlinx.serialization.SerialName("publicKeyBase64")
    val publicKeyBase64: String,
    @kotlinx.serialization.SerialName("expiresAt")
    val expiresAt: String? = null
)

@Serializable
data class PqcHandshakeRequest(
    @kotlinx.serialization.SerialName("keyId")
    val keyId: String,
    @kotlinx.serialization.SerialName("mode")
    val mode: String,
    @kotlinx.serialization.SerialName("cipherTextBase64")
    val cipherTextBase64: String,
    @kotlinx.serialization.SerialName("confirmationMac")
    val confirmationMac: String
)

@Serializable
data class PqcHandshakeResponse(
    @kotlinx.serialization.SerialName("verified")
    val verified: Boolean = true,
    @kotlinx.serialization.SerialName("keyId")
    val keyId: String? = null,
    @kotlinx.serialization.SerialName("mode")
    val mode: String? = null
)

@Serializable
data class PqcRotateRequest(
    @kotlinx.serialization.SerialName("reason")
    val reason: String? = null,
    @kotlinx.serialization.SerialName("revokeActiveSessions")
    val revokeActiveSessions: Boolean? = null
)

@Serializable
data class ClientConfigResponse(
    @kotlinx.serialization.SerialName("market")
    val market: String? = null,
    @kotlinx.serialization.SerialName("supportEmail")
    val supportEmail: String? = null
)

// ── Geocoding DTOs ────────────────────────────────────────────
@Serializable
data class GeocodeSearchResult(
    @kotlinx.serialization.SerialName("name")
    val name: String,
    @kotlinx.serialization.SerialName("lat")
    val lat: Double,
    @kotlinx.serialization.SerialName("lon")
    val lon: Double,
    @kotlinx.serialization.SerialName("displayName")
    val displayName: String? = null
)

@Serializable
data class RouteGeometry(
    @kotlinx.serialization.SerialName("routePolyline")
    val routePolyline: String? = null,
    @kotlinx.serialization.SerialName("distanceMeters")
    val distanceMeters: Int? = null,
    @kotlinx.serialization.SerialName("expectedDurationS")
    val expectedDurationS: Int? = null
)

@Serializable
data class EmergencyServiceDto(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("name")
    val name: String,
    @kotlinx.serialization.SerialName("type")
    val type: String,
    @kotlinx.serialization.SerialName("lat")
    val lat: Double,
    @kotlinx.serialization.SerialName("lng")
    val lng: Double,
    @kotlinx.serialization.SerialName("phone")
    val phone: String? = null,
    @kotlinx.serialization.SerialName("address")
    val address: String? = null
)

