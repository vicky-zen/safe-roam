package com.saferoam.app.data.repository

import com.saferoam.app.data.remote.SafeRoamApi
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.*
import kotlinx.serialization.json.*
import okhttp3.MultipartBody
import okhttp3.ResponseBody
import retrofit2.HttpException
import javax.inject.Inject
import javax.inject.Singleton

// ── UTILITY CLASS FOR API WRAPPERS ────────────────────────────
import android.util.Log
abstract class BaseRepository(private val json: Json) {
    protected suspend fun <T> safeApiCall(call: suspend () -> T): Result<T> {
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
            "Network error. Please retry."
        }
    }
}

// ── CONTACTS REPOSITORY IMPLEMENTATION ────────────────────────
@Singleton
class ContactRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    json: Json
) : BaseRepository(json), ContactRepository {

    override suspend fun getContacts(): Result<List<ContactResponse>> {
        return safeApiCall {
            val response = api.getContacts()
            response.data ?: emptyList()
        }
    }

    private fun buildAndValidateCreateContactRequest(request: CreateContactRequest): Result<CreateContactRequest> {
        if (request.contactName.isBlank()) return Result.failure(Exception("Missing mandatory field: name"))
        if (request.contactPhone.isBlank()) return Result.failure(Exception("Missing mandatory field: phone"))
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("ContactRepository", "Create/Update Contact Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun createContact(request: CreateContactRequest): Result<ContactResponse> {
        val validatedRequest = buildAndValidateCreateContactRequest(request)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.createContact(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to add contact")
            }
        }
    }

    private fun buildAndValidateUpdatePrioritiesRequest(orderedIds: List<String>): Result<ReorderContactsRequest> {
        if (orderedIds.isEmpty()) return Result.failure(Exception("Missing mandatory field: orderedIds"))
        val request = ReorderContactsRequest(orderedIds)
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("ContactRepository", "Reorder Contacts Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun updatePriorities(orderedIds: List<String>): Result<ReorderContactsResponse> {
        val validatedRequest = buildAndValidateUpdatePrioritiesRequest(orderedIds)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.updatePriorities(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to update priority levels")
            }
        }
    }

    override suspend fun getContactDetails(id: String): Result<ContactResponse> {
        return safeApiCall {
            val response = api.getContactDetails(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Contact details failed")
            }
        }
    }

    override suspend fun updateContact(id: String, request: CreateContactRequest): Result<ContactResponse> {
        val validatedRequest = buildAndValidateCreateContactRequest(request)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.updateContact(id, validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Update contact failed")
            }
        }
    }

    override suspend fun deleteContact(id: String): Result<Unit> {
        return safeApiCall {
            api.deleteContact(id)
            Unit
        }
    }
}

// ── CHECKINS REPOSITORY IMPLEMENTATION ────────────────────────
@Singleton
class CheckinRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    json: Json
) : BaseRepository(json), CheckinRepository {

    override suspend fun getCheckins(): Result<List<CheckinResponse>> {
        return safeApiCall {
            val response = api.getCheckins()
            response.data ?: emptyList()
        }
    }

    private fun buildAndValidateCreateCheckinRequest(request: CreateCheckinRequest): Result<CreateCheckinRequest> {
        val validatedRequest = request.copy(
            message = request.message?.takeIf { it.isNotBlank() }
        )
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("CheckinRepository", "CreateCheckin Payload: $validatedRequest")
        }
        return Result.success(validatedRequest)
    }

    override suspend fun createCheckin(request: CreateCheckinRequest): Result<CheckinResponse> {
        val validatedRequest = buildAndValidateCreateCheckinRequest(request)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.createCheckin(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to create check-in")
            }
        }
    }

    override suspend fun confirmCheckin(id: String): Result<Unit> {
        return safeApiCall {
            api.confirmCheckin(id)
            Unit
        }
    }

    override suspend fun cancelCheckin(id: String): Result<Unit> {
        return safeApiCall {
            api.cancelCheckin(id)
            Unit
        }
    }
}

// ── ZONES REPOSITORY IMPLEMENTATION ───────────────────────────
@Singleton
class ZoneRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    json: Json
) : BaseRepository(json), ZoneRepository {

    override suspend fun getZones(): Result<List<ZoneResponse>> {
        return safeApiCall {
            val response = api.getZones()
            response.data ?: emptyList()
        }
    }

    private fun buildAndValidateReportZoneRequest(request: CreateZoneRequest): Result<CreateZoneRequest> {
        if (request.category.isBlank()) return Result.failure(Exception("Missing mandatory field: category"))
        if (request.title.isBlank()) return Result.failure(Exception("Missing mandatory field: title"))
        val validatedRequest = request.copy(
            description = request.description
        )
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("ZoneRepository", "ReportZone Payload: $validatedRequest")
        }
        return Result.success(validatedRequest)
    }

    override suspend fun reportZone(request: CreateZoneRequest): Result<ZoneResponse> {
        val validatedRequest = buildAndValidateReportZoneRequest(request)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.reportZone(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to report safety zone")
            }
        }
    }

    override suspend fun getNearbyZones(lat: String, lng: String, radius: String?): Result<List<ZoneResponse>> {
        return safeApiCall {
            val response = api.getNearbyZones(lat, lng, radius)
            response.data ?: emptyList()
        }
    }

    override suspend fun getZoneDetails(id: String): Result<ZoneResponse> {
        return safeApiCall {
            val response = api.getZoneDetails(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to fetch zone details")
            }
        }
    }

    private fun buildAndValidateVoteZoneRequest(type: String): Result<VoteZoneRequest> {
        if (type.isBlank()) return Result.failure(Exception("Missing mandatory field: type"))
        val request = VoteZoneRequest(type)
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("ZoneRepository", "VoteZone Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun voteZone(id: String, type: String): Result<Unit> {
        val validatedRequest = buildAndValidateVoteZoneRequest(type)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            api.voteZone(id, validatedRequest.getOrThrow())
            Unit
        }
    }

    private fun buildAndValidateFlagZoneRequest(reason: String, note: String?): Result<FlagZoneRequest> {
        if (reason.isBlank()) return Result.failure(Exception("Missing mandatory field: reason"))
        val request = FlagZoneRequest(reason, note?.takeIf { it.isNotBlank() })
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("ZoneRepository", "FlagZone Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun flagZone(id: String, reason: String, note: String?): Result<Unit> {
        val validatedRequest = buildAndValidateFlagZoneRequest(reason, note)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            api.flagZone(id, validatedRequest.getOrThrow())
            Unit
        }
    }
}

// ── EVIDENCE REPOSITORY IMPLEMENTATION ────────────────────────
@Singleton
class EvidenceRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    json: Json
) : BaseRepository(json), EvidenceRepository {

    override suspend fun getEvidence(sessionId: String?): Result<List<EvidenceResponse>> {
        return safeApiCall {
            val response = api.getEvidence(sessionId)
            response.data ?: emptyList()
        }
    }

    private fun buildAndValidateCreateEvidenceRequest(request: CreateEvidenceRequest): Result<CreateEvidenceRequest> {
        val validatedRequest = request.copy(
            content = request.content?.takeIf { it.isNotBlank() }
        )
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("EvidenceRepository", "CreateEvidence Payload: $validatedRequest")
        }
        return Result.success(validatedRequest)
    }

    override suspend fun createEvidence(request: CreateEvidenceRequest): Result<CreateEvidenceResponse> {
        val validatedRequest = buildAndValidateCreateEvidenceRequest(request)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.createEvidence(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to save journal record")
            }
        }
    }

    override suspend fun uploadEvidenceFile(file: MultipartBody.Part): Result<EvidenceUploadResponse> {
        return safeApiCall {
            val response = api.uploadEvidenceFile(file)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Upload failed")
            }
        }
    }

    private fun buildAndValidateExportEvidencePdfRequest(entryIds: List<String>): Result<ExportEvidencePdfRequest> {
        if (entryIds.isEmpty()) return Result.failure(Exception("Missing mandatory field: entryIds"))
        val request = ExportEvidencePdfRequest(entryIds)
        if (com.saferoam.app.BuildConfig.DEBUG) {
            Log.d("EvidenceRepository", "ExportEvidencePdf Payload: $request")
        }
        return Result.success(request)
    }

    override suspend fun exportEvidencePdf(entryIds: List<String>): Result<ExportEvidencePdfResponse> {
        val validatedRequest = buildAndValidateExportEvidencePdfRequest(entryIds)
        if (validatedRequest.isFailure) return Result.failure(validatedRequest.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.exportEvidencePdf(validatedRequest.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "PDF export failed")
            }
        }
    }

    override suspend fun getEvidenceDetails(id: String): Result<EvidenceResponse> {
        return safeApiCall {
            val response = api.getEvidenceDetails(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to fetch details")
            }
        }
    }

    override suspend fun deleteEvidence(id: String): Result<Unit> {
        return safeApiCall {
            api.deleteEvidence(id)
            Unit
        }
    }
}
