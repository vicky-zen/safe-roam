package com.saferoam.app.data.remote

import com.saferoam.app.data.remote.dto.*
import okhttp3.MultipartBody
import okhttp3.ResponseBody
import retrofit2.http.*

interface SafeRoamApi {

    // ── Platform Config & Health ─────────────────────────────────
    @GET("api/v1/config/client")
    suspend fun getClientConfig(): SuccessResponse<ClientConfigResponse>

    @Deprecated("Gateway serves /health rather than /api/v1/health; planned route.")
    @GET("api/v1/health")
    suspend fun getHealth(): HealthResponse

    // ── Post-Quantum Cryptography ────────────────────────────────
    @GET("api/v1/crypto/pqc-status")
    suspend fun getPqcStatus(): SuccessResponse<PqcStatusResponse>

    @GET("api/v1/crypto/pqc-key")
    suspend fun getPqcPublicKey(@Query("mode") mode: String? = null): SuccessResponse<PqcPublicKeyResponse>

    @POST("api/v1/crypto/pqc-handshake")
    suspend fun pqcHandshake(@Body request: PqcHandshakeRequest): SuccessResponse<PqcHandshakeResponse>

    @POST("api/v1/crypto/pqc-keys/rotate")
    suspend fun rotatePqcKeys(@Body request: PqcRotateRequest = PqcRotateRequest()): SuccessResponse<PqcPublicKeyResponse>

    // ── Authentication & MFA ─────────────────────────────────────
    @POST("api/v1/auth/register")
    suspend fun register(@Body request: RegisterRequest): SuccessResponse<RegisterResponseData>

    @POST("api/v1/auth/login")
    suspend fun login(@Body request: LoginRequest): retrofit2.Response<SuccessResponse<LoginResponseData>>

    @POST("api/v1/auth/refresh")
    suspend fun refreshSession(): retrofit2.Response<SuccessResponse<RefreshResponseData>>

    @POST("api/v1/auth/logout")
    suspend fun logout(@Body request: LogoutRequest? = null): retrofit2.Response<Unit>

    @POST("api/v1/auth/mfa/enroll")
    suspend fun enrollMfa(): SuccessResponse<MfaEnrollResponse>

    @POST("api/v1/auth/mfa/confirm")
    suspend fun confirmMfa(@Body request: MfaConfirmRequest): SuccessResponse<MfaConfirmResponse>

    @POST("api/v1/auth/mfa/disable")
    suspend fun disableMfa(@Body request: MfaDisableRequest): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/auth/send-otp")
    suspend fun sendOtp(@Body request: SendOtpRequest): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/auth/verify-otp")
    suspend fun verifyOtp(@Body request: VerifyOtpRequest): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/auth/resend-otp")
    suspend fun resendOtp(@Body request: SendOtpRequest): SuccessResponse<Unit>

    @POST("api/v1/auth/password/forgot")
    suspend fun forgotPassword(@Body request: ForgotPasswordRequest): SuccessResponse<Unit>

    @POST("api/v1/auth/password/reset")
    suspend fun resetPassword(@Body request: ResetPasswordRequest): SuccessResponse<Unit>

    @POST("api/v1/auth/password/change")
    suspend fun changePassword(@Body request: ChangePasswordRequest): SuccessResponse<Unit>

    // ── User / Profile ────────────────────────────────────────────
    @GET("api/v1/users/me")
    suspend fun getProfile(): SuccessResponse<UserProfile>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @PUT("api/v1/users/me")
    suspend fun updateProfile(@Body profile: UserProfile): SuccessResponse<UserProfile>

    @PUT("api/v1/users/fcm-token")
    suspend fun updateFcmToken(@Body tokenMap: Map<String, String>): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/users/notification-settings")
    suspend fun getNotificationSettings(): SuccessResponse<NotificationSettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @PUT("api/v1/users/notification-settings")
    suspend fun updateNotificationSettings(@Body request: UpdateNotificationSettingsRequest): SuccessResponse<NotificationSettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/users/privacy-settings")
    suspend fun getPrivacySettings(): SuccessResponse<PrivacySettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @PUT("api/v1/users/privacy-settings")
    suspend fun updatePrivacySettings(@Body request: UpdatePrivacySettingsRequest): SuccessResponse<PrivacySettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend; use alerts/escalation-policy instead.")
    @GET("api/v1/users/escalation-settings")
    suspend fun getEscalationSettings(): SuccessResponse<EscalationSettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend; use alerts/escalation-policy instead.")
    @PUT("api/v1/users/escalation-settings")
    suspend fun updateEscalationSettings(@Body request: UpdateEscalationSettingsRequest): SuccessResponse<EscalationSettingsResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/users/sessions")
    suspend fun getActiveDevices(): SuccessResponse<List<ActiveSessionResponse>>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/users/sessions/revoke-all")
    suspend fun revokeAllDevices(): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @DELETE("api/v1/users/location-history")
    suspend fun purgeLocationHistory(): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @DELETE("api/v1/users/me")
    suspend fun deleteAccount(): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend; read hasDuressPassword from GET api/v1/users/me.")
    @GET("api/v1/users/duress-status")
    suspend fun getDuressStatus(): SuccessResponse<DuressStatusResponse>

    @PUT("api/v1/users/duress-password")
    suspend fun updateDuressPassword(@Body request: UpdateDuressPasswordRequest): SuccessResponse<Unit>

    @Deprecated("Planned endpoint not yet implemented in backend; send duressPassword=null to PUT api/v1/users/duress-password.")
    @DELETE("api/v1/users/duress-password")
    suspend fun removeDuressPassword(@Body request: RemoveDuressPasswordRequest): SuccessResponse<Unit>

    // ── Trusted Contacts ──────────────────────────────────────────
    @GET("api/v1/contacts")
    suspend fun getContacts(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<ContactResponse>>

    @POST("api/v1/contacts")
    suspend fun createContact(@Body request: CreateContactRequest): SuccessResponse<ContactResponse>

    @PUT("api/v1/contacts/reorder")
    suspend fun updatePriorities(@Body request: ReorderContactsRequest): SuccessResponse<List<ContactResponse>>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/contacts/{id}")
    suspend fun getContactDetails(@Path("id") id: String): SuccessResponse<ContactResponse>

    @PATCH("api/v1/contacts/{id}")
    suspend fun updateContact(@Path("id") id: String, @Body request: CreateContactRequest): SuccessResponse<ContactResponse>

    @DELETE("api/v1/contacts/{id}")
    suspend fun deleteContact(@Path("id") id: String): SuccessResponse<Unit>

    // ── Travel Sessions ───────────────────────────────────────────
    @POST("api/v1/sessions/start")
    suspend fun startSession(@Body request: StartSessionRequest): SuccessResponse<StartSessionResponse>

    @GET("api/v1/sessions/active")
    suspend fun getActiveSession(): SuccessResponse<ActiveSessionSummary>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/sessions/active/emergency")
    suspend fun getActiveEmergency(): SuccessResponse<ActiveEmergencyResponse>

    @GET("api/v1/sessions/history")
    suspend fun getSessionHistory(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null,
        @Query("cursor") cursor: String? = null
    ): SuccessResponse<List<SessionListItem>>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/sessions/{id}/details")
    suspend fun getSessionDetails(@Path("id") id: String): SuccessResponse<SessionDetailResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/sessions/{id}/summary")
    suspend fun getSessionSummary(@Path("id") id: String): SuccessResponse<SessionSummaryResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @DELETE("api/v1/sessions/{id}")
    suspend fun deleteSession(@Path("id") id: String): SuccessResponse<Unit>

    @POST("api/v1/sessions/{id}/snooze")
    suspend fun snoozeSession(@Path("id") id: String, @Body request: SnoozeRequest): SuccessResponse<SnoozeResponse>

    @POST("api/v1/sessions/{id}/ping")
    suspend fun pingLocation(@Path("id") id: String, @Body request: PingRequest): SuccessResponse<PingResponse>

    @POST("api/v1/sessions/{id}/pings/batch")
    suspend fun pingLocationBatch(@Path("id") id: String, @Body request: BatchPingsRequest): SuccessResponse<BatchPingsResponse>

    @POST("api/v1/sessions/{id}/tracking-token")
    suspend fun rotateTrackingToken(@Path("id") id: String): SuccessResponse<TrackingTokenResponse>

    @POST("api/v1/sessions/{id}/end")
    suspend fun endSession(@Path("id") id: String): SuccessResponse<EndSessionResponse>

    @POST("api/v1/sessions/{id}/sos")
    suspend fun triggerSos(
        @Path("id") id: String,
        @Body request: SosRequest,
        @Header("X-Idempotency-Key") idempotencyKey: String? = null
    ): SuccessResponse<SosResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/sessions/{id}/checkin")
    suspend fun sessionCheckin(@Path("id") id: String): SuccessResponse<SessionCheckinResponse>

    // ── Dead Man's Switch Checkins ────────────────────────────────
    @GET("api/v1/checkins")
    suspend fun getCheckins(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null
    ): SuccessResponse<List<CheckinResponse>>

    @POST("api/v1/checkins")
    suspend fun createCheckin(@Body request: CreateCheckinRequest): SuccessResponse<CheckinResponse>

    @POST("api/v1/checkins/{id}/confirm")
    suspend fun confirmCheckin(@Path("id") id: String): SuccessResponse<Unit>

    @POST("api/v1/checkins/{id}/cancel")
    suspend fun cancelCheckin(@Path("id") id: String): SuccessResponse<Unit>

    // ── Safety Zones ──────────────────────────────────────────────
    @GET("api/v1/zones")
    suspend fun getZones(
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null,
        @Query("cursor") cursor: String? = null
    ): SuccessResponse<List<ZoneResponse>>

    @POST("api/v1/zones")
    suspend fun reportZone(@Body request: CreateZoneRequest): SuccessResponse<ZoneResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/zones/nearby")
    suspend fun getNearbyZones(
        @Query("lat") lat: String,
        @Query("lng") lng: String,
        @Query("radius") radius: String? = null
    ): SuccessResponse<List<ZoneResponse>>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/zones/{id}")
    suspend fun getZoneDetails(@Path("id") id: String): SuccessResponse<ZoneResponse>

    @POST("api/v1/zones/{id}/vote")
    suspend fun voteZone(@Path("id") id: String, @Body request: VoteZoneRequest): SuccessResponse<Unit>

    @POST("api/v1/zones/{id}/flag")
    suspend fun flagZone(@Path("id") id: String, @Body request: FlagZoneRequest): SuccessResponse<Unit>

    // ── Evidence Journal ──────────────────────────────────────────
    @GET("api/v1/evidence")
    suspend fun getEvidence(
        @Query("sessionId") sessionId: String? = null,
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null,
        @Query("cursor") cursor: String? = null
    ): SuccessResponse<List<EvidenceResponse>>

    @POST("api/v1/evidence")
    suspend fun createEvidence(@Body request: CreateEvidenceRequest): SuccessResponse<CreateEvidenceResponse>

    @Multipart
    @POST("api/v1/evidence/upload")
    suspend fun uploadEvidenceFile(@Part file: MultipartBody.Part): SuccessResponse<EvidenceUploadResponse>

    @POST("api/v1/evidence/{id}/download-grant")
    suspend fun createEvidenceDownloadGrant(@Path("id") id: String): SuccessResponse<EvidenceDownloadGrantResponse>

    @Streaming
    @GET("api/v1/evidence/{id}/download")
    suspend fun downloadEvidenceFile(
        @Path("id") id: String,
        @Query("token") token: String? = null
    ): retrofit2.Response<ResponseBody>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/evidence/export-pdf")
    suspend fun exportEvidencePdf(@Body request: ExportEvidencePdfRequest): SuccessResponse<ExportEvidencePdfResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @GET("api/v1/evidence/{id}")
    suspend fun getEvidenceDetails(@Path("id") id: String): SuccessResponse<EvidenceResponse>

    @DELETE("api/v1/evidence/{id}")
    suspend fun deleteEvidence(@Path("id") id: String): SuccessResponse<Unit>

    // ── Alerts Center & Emergency Token ───────────────────────────
    @GET("api/v1/alerts")
    suspend fun getAlerts(
        @Query("status") status: String? = null,
        @Query("type") type: String? = null,
        @Query("unread") unread: String? = null,
        @Query("page") page: Int? = null,
        @Query("limit") limit: Int? = null,
        @Query("cursor") cursor: String? = null
    ): SuccessResponse<List<AlertResponse>>

    @GET("api/v1/alerts/escalation-policy")
    suspend fun getEscalationPolicy(): SuccessResponse<EscalationPolicyDto>

    @PUT("api/v1/alerts/escalation-policy")
    suspend fun updateEscalationPolicy(@Body request: EscalationPolicyDto): SuccessResponse<EscalationPolicyDto>

    @PATCH("api/v1/alerts/{id}/read")
    suspend fun markAlertRead(@Path("id") id: String): SuccessResponse<AlertResponse>

    @POST("api/v1/alerts/{id}/resolve")
    suspend fun resolveAlert(@Path("id") id: String): SuccessResponse<AlertResponse>

    @GET("api/v1/alerts/{id}/deliveries")
    suspend fun getAlertDeliveries(@Path("id") id: String): SuccessResponse<List<AlertDeliveryRecord>>

    @Deprecated("Planned bulk endpoint not yet implemented; prefer PATCH api/v1/alerts/{id}/read")
    @PUT("api/v1/alerts/mark-read")
    suspend fun markAlertsRead(@Body request: MarkReadRequest): SuccessResponse<MarkReadResponse>

    @Deprecated("Planned endpoint not yet implemented in backend.")
    @POST("api/v1/alerts/test")
    suspend fun testAlert(@Body request: TestAlertRequest): SuccessResponse<TestAlertResponse>

    @GET("api/v1/alerts/{id}")
    suspend fun getAlertDetails(@Path("id") id: String): SuccessResponse<AlertResponse>

    @DELETE("api/v1/alerts/{id}")
    suspend fun deleteAlert(@Path("id") id: String): SuccessResponse<Unit>

    @GET("api/v1/alerts/emergency/{token}")
    suspend fun getEmergencyByToken(@Path("token") token: String): SuccessResponse<EmergencyAlertResponse>

    @POST("api/v1/alerts/emergency/{token}/acknowledge")
    suspend fun acknowledgeEmergencyByToken(
        @Path("token") token: String,
        @Body request: EmergencyAcknowledgeRequest
    ): SuccessResponse<EmergencyAcknowledgeResponse>

    // ── Geocoding & Routing ────────────────────────────────────────
    @GET("api/v1/geocode/search")
    suspend fun searchAddress(@Query("q") query: String): SuccessResponse<List<GeocodeSearchResult>>

    @GET("api/v1/geocode/reverse")
    suspend fun reverseGeocode(@Query("lat") lat: Double, @Query("lng") lng: Double): SuccessResponse<GeocodeSearchResult>

    @GET("api/v1/geocode/nearby")
    suspend fun getNearbyServices(@Query("lat") lat: Double, @Query("lng") lng: Double): SuccessResponse<List<EmergencyServiceDto>>

    @GET("api/v1/routing/route")
    suspend fun getRoute(
        @Query("originLat") originLat: Double,
        @Query("originLng") originLng: Double,
        @Query("destLat") destLat: Double,
        @Query("destLng") destLng: Double,
        @Query("mode") mode: String? = null
    ): SuccessResponse<RouteGeometry>
}
