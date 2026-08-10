package com.saferoam.app.data.remote

import com.saferoam.app.data.remote.dto.*
import okhttp3.MultipartBody
import retrofit2.Call
import retrofit2.http.*

interface SafeRoamApi {

    // FIXME(Backend): API Design Issues - Add /v1/ versioning to all URLs. Add standardized pagination wrappers to list endpoints.
    
    // ── Health / Version ─────────────────────────────────────────
    @GET("api/health")
    suspend fun getHealth(): HealthResponse

    @POST("api/auth/register")
    suspend fun register(@Body request: RegisterRequest): SuccessResponse<RegisterResponseData>

    @POST("api/auth/login")
    suspend fun login(@Body request: LoginRequest): retrofit2.Response<SuccessResponse<LoginResponseData>>

    @POST("api/auth/refresh")
    fun refreshAccessToken(@Header("Cookie") refreshCookie: String): Call<SuccessResponse<RefreshResponseData>>

    @POST("api/auth/logout")
    suspend fun logout(): retrofit2.Response<Unit>

    @POST("api/auth/send-otp")
    suspend fun sendOtp(@Body request: SendOtpRequest): SuccessResponse<Unit>

    @POST("api/auth/verify-otp")
    suspend fun verifyOtp(@Body request: VerifyOtpRequest): SuccessResponse<Unit>

    @POST("api/auth/resend-otp")
    suspend fun resendOtp(@Body request: SendOtpRequest): SuccessResponse<Unit>

    @POST("api/auth/forgot-password")
    suspend fun forgotPassword(@Body request: ForgotPasswordRequest): SuccessResponse<Unit>

    @POST("api/auth/reset-password")
    suspend fun resetPassword(@Body request: ResetPasswordRequest): SuccessResponse<Unit>

    // ── User / Profile ────────────────────────────────────────────
    @GET("api/users/me")
    suspend fun getProfile(): SuccessResponse<UserProfile>

    @PUT("api/users/me")
    suspend fun updateProfile(@Body profile: UserProfile): SuccessResponse<UserProfile>

    @PUT("api/users/fcm-token")
    suspend fun updateFcmToken(@Body tokenMap: Map<String, String>): SuccessResponse<Unit>

    @GET("api/users/notification-settings")
    suspend fun getNotificationSettings(): SuccessResponse<NotificationSettingsResponse>

    @PUT("api/users/notification-settings")
    suspend fun updateNotificationSettings(@Body request: UpdateNotificationSettingsRequest): SuccessResponse<NotificationSettingsResponse>

    @GET("api/users/privacy-settings")
    suspend fun getPrivacySettings(): SuccessResponse<PrivacySettingsResponse>

    @PUT("api/users/privacy-settings")
    suspend fun updatePrivacySettings(@Body request: UpdatePrivacySettingsRequest): SuccessResponse<PrivacySettingsResponse>

    @GET("api/users/escalation-settings")
    suspend fun getEscalationSettings(): SuccessResponse<EscalationSettingsResponse>

    @PUT("api/users/escalation-settings")
    suspend fun updateEscalationSettings(@Body request: UpdateEscalationSettingsRequest): SuccessResponse<EscalationSettingsResponse>

    @GET("api/users/sessions")
    suspend fun getActiveDevices(): SuccessResponse<List<ActiveSessionResponse>>

    @POST("api/users/sessions/revoke-all")
    suspend fun revokeAllDevices(): SuccessResponse<Unit>

    @DELETE("api/users/location-history")
    suspend fun purgeLocationHistory(): SuccessResponse<Unit>

    @DELETE("api/users/me")
    suspend fun deleteAccount(): SuccessResponse<Unit>

    @POST("api/users/change-password")
    suspend fun changePassword(@Body request: ChangePasswordRequest): SuccessResponse<Unit>

    @GET("api/users/duress-status")
    suspend fun getDuressStatus(): SuccessResponse<DuressStatusResponse>

    @PUT("api/auth/duress-password")
    suspend fun updateDuressPassword(@Body request: UpdateDuressPasswordRequest): SuccessResponse<Unit>

    @DELETE("api/auth/duress-password")
    suspend fun removeDuressPassword(@Body request: RemoveDuressPasswordRequest): SuccessResponse<Unit>

    // ── Trusted Contacts ──────────────────────────────────────────
    @GET("api/contacts")
    suspend fun getContacts(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<ContactResponse>>

    @POST("api/contacts")
    suspend fun createContact(@Body request: CreateContactRequest): SuccessResponse<ContactResponse>

    @PUT("api/contacts/priority")
    suspend fun updatePriorities(@Body request: ReorderContactsRequest): SuccessResponse<ReorderContactsResponse>

    @GET("api/contacts/{id}")
    suspend fun getContactDetails(@Path("id") id: String): SuccessResponse<ContactResponse>

    @PUT("api/contacts/{id}")
    suspend fun updateContact(@Path("id") id: String, @Body request: CreateContactRequest): SuccessResponse<ContactResponse>

    @DELETE("api/contacts/{id}")
    suspend fun deleteContact(@Path("id") id: String): SuccessResponse<Unit>

    // ── Travel Sessions ───────────────────────────────────────────
    @POST("api/sessions/start")
    suspend fun startSession(@Body request: StartSessionRequest): SuccessResponse<StartSessionResponse>

    @GET("api/sessions/active")
    suspend fun getActiveSession(): SuccessResponse<ActiveSessionSummary>

    @GET("api/sessions/active/emergency")
    suspend fun getActiveEmergency(): SuccessResponse<ActiveEmergencyResponse>

    @GET("api/sessions/history")
    suspend fun getSessionHistory(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<SessionListItem>>

    @GET("api/sessions/{id}/details")
    suspend fun getSessionDetails(@Path("id") id: String): SuccessResponse<SessionDetailResponse>

    @GET("api/sessions/{id}/summary")
    suspend fun getSessionSummary(@Path("id") id: String): SuccessResponse<SessionSummaryResponse>

    @DELETE("api/sessions/{id}")
    suspend fun deleteSession(@Path("id") id: String): SuccessResponse<Unit>

    @POST("api/sessions/{id}/snooze")
    suspend fun snoozeSession(@Path("id") id: String, @Body request: SnoozeRequest): SuccessResponse<SnoozeResponse>

    @POST("api/sessions/{id}/ping")
    suspend fun pingLocation(@Path("id") id: String, @Body request: PingRequest): SuccessResponse<PingResponse>

    @POST("api/sessions/{id}/end")
    suspend fun endSession(@Path("id") id: String): SuccessResponse<EndSessionResponse>

    @POST("api/sessions/{id}/sos")
    suspend fun triggerSos(@Path("id") id: String, @Body request: SosRequest): SuccessResponse<SosResponse>

    @POST("api/sessions/{id}/checkin")
    suspend fun sessionCheckin(@Path("id") id: String): SuccessResponse<SessionCheckinResponse>

    // ── Dead Man's Switch Checkins ────────────────────────────────
    @GET("api/checkins")
    suspend fun getCheckins(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<CheckinResponse>>

    @POST("api/checkins")
    suspend fun createCheckin(@Body request: CreateCheckinRequest): SuccessResponse<CheckinResponse>

    @POST("api/checkins/{id}/confirm")
    suspend fun confirmCheckin(@Path("id") id: String): SuccessResponse<Unit>

    @POST("api/checkins/{id}/cancel")
    suspend fun cancelCheckin(@Path("id") id: String): SuccessResponse<Unit>

    // ── Safety Zones ──────────────────────────────────────────────
    @GET("api/zones")
    suspend fun getZones(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<ZoneResponse>>

    @POST("api/zones")
    suspend fun reportZone(@Body request: CreateZoneRequest): SuccessResponse<ZoneResponse>

    @GET("api/zones/nearby")
    suspend fun getNearbyZones(
        @Query("lat") lat: String,
        @Query("lng") lng: String,
        @Query("radius") radius: String? = null
    ): SuccessResponse<List<ZoneResponse>>

    @GET("api/zones/{id}")
    suspend fun getZoneDetails(@Path("id") id: String): SuccessResponse<ZoneResponse>

    @POST("api/zones/{id}/vote")
    suspend fun voteZone(@Path("id") id: String, @Body request: VoteZoneRequest): SuccessResponse<Unit>

    @POST("api/zones/{id}/flag")
    suspend fun flagZone(@Path("id") id: String, @Body request: FlagZoneRequest): SuccessResponse<Unit>

    // ── Evidence Journal ──────────────────────────────────────────
    @GET("api/evidence")
    suspend fun getEvidence(
        @Query("sessionId") sessionId: String? = null,
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<EvidenceResponse>>

    @POST("api/evidence")
    suspend fun createEvidence(@Body request: CreateEvidenceRequest): SuccessResponse<CreateEvidenceResponse>

    @Multipart
    @POST("api/evidence/upload")
    suspend fun uploadEvidenceFile(@Part file: MultipartBody.Part): SuccessResponse<EvidenceUploadResponse>

    @POST("api/evidence/export-pdf")
    suspend fun exportEvidencePdf(@Body request: ExportEvidencePdfRequest): SuccessResponse<ExportEvidencePdfResponse>

    @GET("api/evidence/{id}")
    suspend fun getEvidenceDetails(@Path("id") id: String): SuccessResponse<EvidenceResponse>

    @DELETE("api/evidence/{id}")
    suspend fun deleteEvidence(@Path("id") id: String): SuccessResponse<Unit>

    // ── Alerts Center & Emergency Token ───────────────────────────
    @GET("api/alerts")
    suspend fun getAlerts(
        @Query("status") status: String? = null,
        @Query("type") type: String? = null,
        @Query("unread") unread: String? = null,
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<AlertResponse>>

    @PUT("api/alerts/mark-read")
    suspend fun markAlertsRead(@Body request: MarkReadRequest): SuccessResponse<MarkReadResponse>

    @POST("api/alerts/test")
    suspend fun testAlert(@Body request: TestAlertRequest): SuccessResponse<TestAlertResponse>

    @GET("api/alerts/{id}")
    suspend fun getAlertDetails(@Path("id") id: String): SuccessResponse<AlertResponse>

    @DELETE("api/alerts/{id}")
    suspend fun deleteAlert(@Path("id") id: String): SuccessResponse<Unit>

    @GET("api/alerts/emergency/{token}")
    suspend fun getEmergencyByToken(@Path("token") token: String): SuccessResponse<EmergencyAlertResponse>

    @POST("api/alerts/emergency/{token}/acknowledge")
    suspend fun acknowledgeEmergencyByToken(
        @Path("token") token: String,
        @Body request: EmergencyAcknowledgeRequest
    ): SuccessResponse<EmergencyAcknowledgeResponse>

    // ── Geocoding & Routing ────────────────────────────────────────
    @GET("api/geocode/search")
    suspend fun searchAddress(@Query("q") query: String): SuccessResponse<List<GeocodeSearchResult>>

    @GET("api/geocode/reverse")
    suspend fun reverseGeocode(@Query("lat") lat: Double, @Query("lng") lng: Double): SuccessResponse<GeocodeSearchResult>

    @GET("api/geocode/nearby")
    suspend fun getNearbyServices(@Query("lat") lat: Double, @Query("lng") lng: Double): SuccessResponse<List<EmergencyServiceDto>>

    @GET("api/routing/route")
    suspend fun getRoute(
        @Query("originLat") originLat: Double,
        @Query("originLng") originLng: Double,
        @Query("destLat") destLat: Double,
        @Query("destLng") destLng: Double
    ): SuccessResponse<RouteGeometry>
}
