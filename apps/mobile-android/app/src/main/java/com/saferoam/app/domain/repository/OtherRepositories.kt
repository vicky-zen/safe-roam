package com.saferoam.app.domain.repository

import com.saferoam.app.data.remote.dto.*
import okhttp3.MultipartBody

interface ContactRepository {
    suspend fun getContacts(): Result<List<ContactResponse>>
    suspend fun createContact(request: CreateContactRequest): Result<ContactResponse>
    suspend fun updatePriorities(orderedIds: List<String>): Result<ReorderContactsResponse>
    suspend fun getContactDetails(id: String): Result<ContactResponse>
    suspend fun updateContact(id: String, request: CreateContactRequest): Result<ContactResponse>
    suspend fun deleteContact(id: String): Result<Unit>
}

interface CheckinRepository {
    suspend fun getCheckins(): Result<List<CheckinResponse>>
    suspend fun createCheckin(request: CreateCheckinRequest): Result<CheckinResponse>
    suspend fun confirmCheckin(id: String): Result<Unit>
    suspend fun cancelCheckin(id: String): Result<Unit>
}

interface ZoneRepository {
    suspend fun getZones(): Result<List<ZoneResponse>>
    suspend fun reportZone(request: CreateZoneRequest): Result<ZoneResponse>
    suspend fun getNearbyZones(lat: String, lng: String, radius: String? = null): Result<List<ZoneResponse>>
    suspend fun getZoneDetails(id: String): Result<ZoneResponse>
    suspend fun voteZone(id: String, type: String): Result<Unit>
    suspend fun flagZone(id: String, reason: String, note: String? = null): Result<Unit>
}

interface EvidenceRepository {
    suspend fun getEvidence(sessionId: String? = null): Result<List<EvidenceResponse>>
    suspend fun createEvidence(request: CreateEvidenceRequest): Result<CreateEvidenceResponse>
    suspend fun uploadEvidenceFile(file: MultipartBody.Part): Result<EvidenceUploadResponse>
    suspend fun exportEvidencePdf(entryIds: List<String>): Result<ExportEvidencePdfResponse>
    suspend fun getEvidenceDetails(id: String): Result<EvidenceResponse>
    suspend fun deleteEvidence(id: String): Result<Unit>
}
