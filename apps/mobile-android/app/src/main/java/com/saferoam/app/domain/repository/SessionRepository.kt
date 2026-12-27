package com.saferoam.app.domain.repository

import com.saferoam.app.data.local.entity.OfflinePing
import com.saferoam.app.data.remote.dto.*

interface SessionRepository {
    suspend fun startSession(
        originLat: Double?,
        originLng: Double?,
        originAddress: String?,
        destLat: Double?,
        destLng: Double?,
        destAddress: String?,
        transportMode: String,
        expectedDurationS: Int? = null
    ): Result<StartSessionResponse>

    suspend fun getActiveSession(): Result<ActiveSessionSummary>
    suspend fun getActiveEmergency(): Result<ActiveEmergencyResponse>
    suspend fun getSessionHistory(): Result<List<SessionListItem>>
    suspend fun getSessionDetails(id: String): Result<SessionDetailResponse>
    suspend fun getSessionSummary(id: String): Result<SessionSummaryResponse>   // T11
    suspend fun deleteSession(id: String): Result<Unit>                          // T09
    suspend fun snoozeSession(id: String, durationMinutes: Int): Result<SnoozeResponse>
    suspend fun pingLocation(id: String, lat: Double, lng: Double, speed: Double?, accuracy: Double?, heading: Double?): Result<PingResponse>
    suspend fun endSession(id: String): Result<EndSessionResponse>
    suspend fun triggerSos(id: String, message: String? = null): Result<SosResponse>
    suspend fun sessionCheckin(id: String): Result<SessionCheckinResponse>

    // Offline caching support
    suspend fun saveOfflinePing(ping: OfflinePing)
    suspend fun getOfflinePings(): List<OfflinePing>
    suspend fun syncOfflinePings(): Result<Int>

    // Geocoding and Routing
    suspend fun searchAddress(query: String): Result<List<GeocodeSearchResult>>
    suspend fun getNearbyServices(lat: Double, lng: Double): Result<List<EmergencyServiceDto>>
    suspend fun getRoute(originLat: Double, originLng: Double, destLat: Double, destLng: Double): Result<RouteGeometry>
}
