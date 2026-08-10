package com.saferoam.app

import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.remote.dto.*
import com.saferoam.app.domain.repository.AuthRepository
import com.saferoam.app.domain.usecase.LoginUseCase
import com.saferoam.app.domain.usecase.RegisterUseCase
import com.saferoam.app.feature.auth.AuthUiState
import com.saferoam.app.feature.auth.AuthViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AuthViewModelTest {

    private val testDispatcher = StandardTestDispatcher()

    private lateinit var mockRepository: FakeAuthRepository
    private lateinit var fakeSessionManager: FakeSessionManager
    private lateinit var loginUseCase: LoginUseCase
    private lateinit var registerUseCase: RegisterUseCase
    private lateinit var viewModel: AuthViewModel

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
        mockRepository = FakeAuthRepository()
        fakeSessionManager = FakeSessionManager()
        loginUseCase = LoginUseCase(mockRepository)
        registerUseCase = RegisterUseCase(mockRepository)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun testLoginSuccess() = runTest(testDispatcher) {
        val testUser = UserProfile("1", "test@test.com", "Tester")
        mockRepository.loginResult = Result.success(LoginResponseData("accessToken", 3600, testUser))

        viewModel = AuthViewModel(mockRepository, loginUseCase, registerUseCase, fakeSessionManager)
        
        var successCalled = false
        viewModel.login("test@test.com", "password") {
            successCalled = true
        }

        testScheduler.advanceUntilIdle()

        assertTrue(viewModel.uiState.value is AuthUiState.Success)
        assertTrue(successCalled)
    }

    @Test
    fun testLoginFailurePropagatesError() = runTest(testDispatcher) {
        mockRepository.loginResult = Result.failure(Exception("Unauthorized Connection"))
        viewModel = AuthViewModel(mockRepository, loginUseCase, registerUseCase, fakeSessionManager)
        
        var successCalled = false
        viewModel.login("test@test.com", "password") {
            successCalled = true
        }

        testScheduler.advanceUntilIdle()

        assertTrue(viewModel.uiState.value is AuthUiState.Error)
        assertEquals("Unauthorized Connection", (viewModel.uiState.value as AuthUiState.Error).error)
        assertTrue(!successCalled)
    }

    // ── FAKE SESSION MANAGER ──────────────────────────────────────
    private class FakeSessionManager : SessionManager {
        override var accessToken: String? = null
        override var refreshToken: String? = null
        override var userId: String? = null
        override var userName: String? = null
        override var userEmail: String? = null
        override var onboardingComplete: Boolean = false
        override var duressEnabled: Boolean = false
        override var activeTripId: String? = null

        override fun clearSession() {
            accessToken = null
            refreshToken = null
            userId = null
            userName = null
            userEmail = null
            activeTripId = null
        }
    }

    // ── FAKE AUTH REPOSITORY ──────────────────────────────────────
    private class FakeAuthRepository : AuthRepository {
        var loginResult: Result<LoginResponseData> = Result.failure(Exception("Not implemented"))

        override suspend fun register(
            name: String,
            email: String,
            phone: String,
            password: String,
            duressPassword: String?,
            termsAccepted: Boolean,
            privacyAccepted: Boolean
        ): Result<RegisterResponseData> {
            return Result.success(RegisterResponseData("1", email, name))
        }

        override suspend fun login(email: String, password: String): Result<LoginResponseData> {
            return loginResult
        }

        override suspend fun logout(): Result<Unit> = Result.success(Unit)
        override suspend fun sendOtp(phone: String): Result<Unit> = Result.success(Unit)
        override suspend fun verifyOtp(phone: String, code: String): Result<Unit> = Result.success(Unit)
        override suspend fun forgotPassword(email: String): Result<Unit> = Result.success(Unit)
        override suspend fun resetPassword(token: String, password: String): Result<Unit> = Result.success(Unit)
        override suspend fun getProfile(): Result<UserProfile> = Result.success(UserProfile("1", "test@test.com", "Test"))
        override suspend fun updateProfile(profile: UserProfile): Result<UserProfile> = Result.success(profile)
        override suspend fun isUserLoggedIn(): Boolean = false
        override suspend fun getNotificationSettings(): Result<NotificationSettingsResponse> = Result.success(NotificationSettingsResponse(true, true, true, true, true, false))
        override suspend fun updateNotificationSettings(request: UpdateNotificationSettingsRequest): Result<NotificationSettingsResponse> = Result.success(NotificationSettingsResponse(true, true, true, true, true, false))
        override suspend fun getPrivacySettings(): Result<PrivacySettingsResponse> = Result.success(PrivacySettingsResponse(true, 90, true))
        override suspend fun updatePrivacySettings(request: UpdatePrivacySettingsRequest): Result<PrivacySettingsResponse> = Result.success(PrivacySettingsResponse(true, 90, true))
        override suspend fun getEscalationSettings(): Result<EscalationSettingsResponse> = Result.success(EscalationSettingsResponse(240, 180, 120))
        override suspend fun updateEscalationSettings(request: UpdateEscalationSettingsRequest): Result<EscalationSettingsResponse> = Result.success(EscalationSettingsResponse(240, 180, 120))
        override suspend fun getActiveDevices(): Result<List<ActiveSessionResponse>> = Result.success(emptyList())
        override suspend fun revokeAllDevices(): Result<Unit> = Result.success(Unit)
        override suspend fun purgeLocationHistory(): Result<Unit> = Result.success(Unit)
        override suspend fun changePassword(request: ChangePasswordRequest): Result<Unit> = Result.success(Unit)
        override suspend fun getDuressStatus(): Result<DuressStatusResponse> = Result.success(DuressStatusResponse(false))
        override suspend fun updateDuressPassword(request: UpdateDuressPasswordRequest): Result<Unit> = Result.success(Unit)
        override suspend fun removeDuressPassword(request: RemoveDuressPasswordRequest): Result<Unit> = Result.success(Unit)
        override suspend fun deleteAccount(): Result<Unit> = Result.success(Unit)
        override suspend fun getAppVersion(): Result<String> = Result.success("1.0.0")
    }
}
