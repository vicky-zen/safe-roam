package com.saferoam.app.data.repository

import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.local.dao.OfflinePingDao
import com.saferoam.app.data.local.entity.OfflinePing
import com.saferoam.app.data.remote.SafeRoamApi
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.SessionRepository
import kotlinx.serialization.json.*
import okhttp3.ResponseBody
import android.util.Log
import retrofit2.HttpException
import android.content.Context
import android.location.Geocoder
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SessionRepositoryImpl @Inject constructor(
    private val api: SafeRoamApi,
    private val offlinePingDao: OfflinePingDao,
    private val sessionManager: SessionManager,
    private val json: Json,
    @ApplicationContext private val context: Context
) : SessionRepository {

    private fun buildAndValidateStartSessionRequest(
        originLat: Double,
        originLng: Double,
        originAddress: String?,
        destLat: Double,
        destLng: Double,
        destAddress: String?,
        transportMode: String
    ): Result<StartSessionRequest> {
        val request = StartSessionRequest(
            originLat = originLat,
            originLng = originLng,
            originAddress = originAddress?.takeIf { it.isNotBlank() },
            destLat = destLat,
            destLng = destLng,
            destAddress = destAddress?.takeIf { it.isNotBlank() },
            transportMode = transportMode.ifBlank { "walking" },
            // Computation for duration/distance would go here if not already provided
            expectedDurationS = null,
            distanceMeters = null,
            routePolyline = null
        )

        if (com.saferoam.app.BuildConfig.DEBUG) {
        }
        return Result.success(request)
    }

    override suspend fun startSession(
        originLat: Double,
        originLng: Double,
        originAddress: String?,
        destLat: Double,
        destLng: Double,
        destAddress: String?,
        transportMode: String
    ): Result<StartSessionResponse> {
        val requestResult = buildAndValidateStartSessionRequest(
            originLat, originLng, originAddress, destLat, destLng, destAddress, transportMode
        )
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.startSession(requestResult.getOrThrow())
            if (response.success && response.data != null) {
                sessionManager.activeTripId = response.data.sessionId
                response.data
            } else {
                throw Exception(response.message ?: "Failed to start travel session")
            }
        }
    }

    override suspend fun getActiveSession(): Result<ActiveSessionSummary> {
        return safeApiCall {
            val response = api.getActiveSession()
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "No active session")
            }
        }
    }

    override suspend fun getActiveEmergency(): Result<ActiveEmergencyResponse> {
        return safeApiCall {
            val response = api.getActiveEmergency()
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "No active emergency found")
            }
        }
    }

    override suspend fun getSessionHistory(): Result<List<SessionListItem>> {
        return safeApiCall {
            val response = api.getSessionHistory()
            if (response.success && response.data != null) {
                response.data
            } else {
                response.data ?: emptyList()
            }
        }
    }

    override suspend fun getSessionDetails(id: String): Result<SessionDetailResponse> {
        return safeApiCall {
            val response = api.getSessionDetails(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to fetch session details")
            }
        }
    }

    // T11 — Session summary for JourneyCompletedScreen
    override suspend fun getSessionSummary(id: String): Result<SessionSummaryResponse> {
        return safeApiCall {
            val response = api.getSessionSummary(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to fetch session summary")
            }
        }
    }

    // T09 — Delete session from JourneyDetailsScreen
    override suspend fun deleteSession(id: String): Result<Unit> {
        return safeApiCall {
            val response = api.deleteSession(id)
            if (response.success) {
                if (sessionManager.activeTripId == id) sessionManager.activeTripId = null
            } else {
                throw Exception(response.message ?: "Failed to delete session")
            }
        }
    }

    private fun buildAndValidateSnoozeRequest(durationMinutes: Int): Result<SnoozeRequest> {
        if (durationMinutes <= 0) return Result.failure(Exception("Duration must be positive"))
        val request = SnoozeRequest(durationMinutes)
        if (com.saferoam.app.BuildConfig.DEBUG) {
        }
        return Result.success(request)
    }

    override suspend fun snoozeSession(id: String, durationMinutes: Int): Result<SnoozeResponse> {
        val requestResult = buildAndValidateSnoozeRequest(durationMinutes)
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.snoozeSession(id, requestResult.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to snooze session")
            }
        }
    }

    private fun buildAndValidatePingRequest(
        lat: Double,
        lng: Double,
        speed: Double?,
        accuracy: Double?,
        heading: Double?
    ): Result<PingRequest> {
        val request = PingRequest(
            lat = lat,
            lng = lng,
            speed = speed,
            accuracy = accuracy,
            heading = heading
        )
        if (com.saferoam.app.BuildConfig.DEBUG) {
        }
        return Result.success(request)
    }

    override suspend fun pingLocation(
        id: String,
        lat: Double,
        lng: Double,
        speed: Double?,
        accuracy: Double?,
        heading: Double?
    ): Result<PingResponse> {
        val requestResult = buildAndValidatePingRequest(lat, lng, speed, accuracy, heading)
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))

        return try {
            val response = api.pingLocation(id, requestResult.getOrThrow())
            if (response.success && response.data != null) {
                Result.success(response.data)
            } else {
                throw Exception(response.message ?: "Ping failed")
            }
        } catch (e: Exception) {
            // Save offline when api fails
            val offlinePing = OfflinePing(
                sessionId = id,
                lat = lat,
                lng = lng,
                speed = speed,
                accuracy = accuracy,
                heading = heading,
                pingedAt = System.currentTimeMillis()
            )
            saveOfflinePing(offlinePing)
            Result.failure(e)
        }
    }

    override suspend fun endSession(id: String): Result<EndSessionResponse> {
        return safeApiCall {
            val response = api.endSession(id)
            if (response.success && response.data != null) {
                sessionManager.activeTripId = null
                response.data
            } else {
                throw Exception(response.message ?: "Failed to end session")
            }
        }
    }

    private fun buildAndValidateSosRequest(message: String?): Result<SosRequest> {
        val request = SosRequest(message = message?.takeIf { it.isNotBlank() })
        if (com.saferoam.app.BuildConfig.DEBUG) {
        }
        return Result.success(request)
    }

    override suspend fun triggerSos(id: String, message: String?): Result<SosResponse> {
        val requestResult = buildAndValidateSosRequest(message)
        if (requestResult.isFailure) return Result.failure(requestResult.exceptionOrNull() ?: Exception("Unknown error"))

        return safeApiCall {
            val response = api.triggerSos(id, requestResult.getOrThrow())
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "SOS trigger failed")
            }
        }
    }

    override suspend fun sessionCheckin(id: String): Result<SessionCheckinResponse> {
        return safeApiCall {
            val response = api.sessionCheckin(id)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Check-in confirmation failed")
            }
        }
    }

    // Offline caching implementations
    override suspend fun saveOfflinePing(ping: OfflinePing) {
        offlinePingDao.insertPing(ping)
    }

    override suspend fun getOfflinePings(): List<OfflinePing> {
        return offlinePingDao.getAllPings()
    }

    override suspend fun syncOfflinePings(): Result<Int> {
        return try {
            val pings = offlinePingDao.getAllPings()
            var successCount = 0
            for (ping in pings) {
                val request = PingRequest(
                    lat = ping.lat,
                    lng = ping.lng,
                    speed = ping.speed,
                    accuracy = ping.accuracy,
                    heading = ping.heading
                )
                val response = api.pingLocation(ping.sessionId, request)
                if (response.success) {
                    offlinePingDao.deletePingById(ping.id)
                    successCount++
                }
            }
            Result.success(successCount)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun searchAddress(query: String): Result<List<GeocodeSearchResult>> {
        val backendResult = safeApiCall {
            val response = api.searchAddress(query)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to find address")
            }
        }

        if (backendResult.isSuccess) {
            val data = backendResult.getOrNull()
            if (!data.isNullOrEmpty()) {
                return backendResult
            }
        }

        // Fallback: Local Android Geocoder
        return try {
            val geocoder = Geocoder(context)
            @Suppress("DEPRECATION")
            val addresses = withContext(Dispatchers.IO) {
                geocoder.getFromLocationName(query, 5)
            }
            if (!addresses.isNullOrEmpty()) {
                val mapped = addresses.map { address ->
                    val name = address.featureName ?: address.thoroughfare ?: address.locality ?: query
                    val displayName = (0..address.maxAddressLineIndex).joinToString(", ") { address.getAddressLine(it) }
                    GeocodeSearchResult(
                        name = name,
                        lat = address.latitude,
                        lon = address.longitude,
                        displayName = displayName
                    )
                }
                Result.success(mapped)
            } else {
                Result.failure(Exception("No local addresses found"))
            }
        } catch (e: Exception) {
            Log.e("SessionRepository", "Local Geocoder failed", e)
            Result.failure(e)
        }
    }

    override suspend fun getRoute(
        originLat: Double,
        originLng: Double,
        destLat: Double,
        destLng: Double
    ): Result<RouteGeometry> {
        return safeApiCall {
            val response = api.getRoute(originLat, originLng, destLat, destLng)
            if (response.success && response.data != null) {
                response.data
            } else {
                throw Exception(response.message ?: "Failed to calculate route")
            }
        }
    }

    override suspend fun getNearbyServices(lat: Double, lng: Double): Result<List<EmergencyServiceDto>> {
        return safeApiCall {
            val response = api.getNearbyServices(lat, lng)
            if (response.success) {
                response.data ?: emptyList()
            } else {
                throw Exception(response.message ?: "Failed to load nearby emergency services")
            }
        }
    }

    private suspend fun <T> safeApiCall(call: suspend () -> T): Result<T> {
        return try {
            Result.success(call())
        } catch (e: HttpException) {
            val errorMsg = parseErrorMessage(e.response()?.errorBody())
            Result.failure(Exception(errorMsg))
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
