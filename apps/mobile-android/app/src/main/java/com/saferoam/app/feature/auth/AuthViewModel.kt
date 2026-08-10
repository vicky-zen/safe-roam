package com.saferoam.app.feature.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.core.datastore.SessionManager
import com.saferoam.app.data.remote.dto.RegisterRequest
import com.saferoam.app.domain.repository.AuthRepository
import com.saferoam.app.domain.usecase.LoginUseCase
import com.saferoam.app.domain.usecase.RegisterUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface AuthUiState {
    object Idle : AuthUiState
    object Loading : AuthUiState
    data class Success(val message: String) : AuthUiState
    data class Error(val error: String) : AuthUiState
}

@HiltViewModel
class AuthViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val loginUseCase: LoginUseCase,
    private val registerUseCase: RegisterUseCase,
    private val sessionManager: SessionManager
) : ViewModel() {

    private val _uiState = MutableStateFlow<AuthUiState>(AuthUiState.Idle)
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    private val _onboardingCompleteState = MutableStateFlow(sessionManager.onboardingComplete)
    val onboardingCompleteState: StateFlow<Boolean> = _onboardingCompleteState.asStateFlow()

    fun completeOnboarding() {
        sessionManager.onboardingComplete = true
        _onboardingCompleteState.value = true
    }

    fun login(email: String, password: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            if (email.isBlank() || password.isBlank()) {
                _uiState.value = AuthUiState.Error("Validation failed: Email and Password are required.")
                return@launch
            }
            _uiState.value = AuthUiState.Loading
            loginUseCase(email, password)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Logged in successfully")
                    onSuccess()
                }
                .onFailure { error ->
                    _uiState.value = AuthUiState.Error(error.message ?: "Authentication failed")
                }
        }
    }

    fun register(
        name: String,
        email: String,
        phone: String,
        password: String,
        duressPassword: String?,
        termsAccepted: Boolean,
        privacyAccepted: Boolean,
        onSuccess: () -> Unit
    ) {
        viewModelScope.launch {
            if (name.isBlank() || email.isBlank() || phone.isBlank() || password.isBlank()) {
                _uiState.value = AuthUiState.Error("Validation failed: Name, Email, Phone, and Password are required.")
                return@launch
            }
            _uiState.value = AuthUiState.Loading
            registerUseCase(
                name = name,
                email = email,
                phone = phone,
                password = password,
                duressPassword = duressPassword,
                termsAccepted = termsAccepted,
                privacyAccepted = privacyAccepted
            )
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Account created! Please verify your phone.")
                    onSuccess()
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Registration failed")
                }
        }
    }

    fun sendOtp(phone: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState.Loading
            authRepository.sendOtp(phone)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Verification code sent to $phone")
                    onSuccess()
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Failed to send OTP")
                }
        }
    }

    fun verifyOtp(phone: String, code: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState.Loading
            authRepository.verifyOtp(phone, code)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Phone number verified successfully!")
                    onSuccess()
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Invalid OTP code")
                }
        }
    }

    fun resendOtp(phone: String) {
        viewModelScope.launch {
            _uiState.value = AuthUiState.Loading
            authRepository.sendOtp(phone)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Code resent successfully!")
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Failed to resend code")
                }
        }
    }

    fun forgotPassword(email: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState.Loading
            authRepository.forgotPassword(email)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Password reset instructions sent!")
                    onSuccess()
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Request failed")
                }
        }
    }

    fun resetPassword(token: String, newPassword:  String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState.Loading
            authRepository.resetPassword(token, newPassword)
                .onSuccess {
                    _uiState.value = AuthUiState.Success("Password reset successfully!")
                    onSuccess()
                }
                .onFailure {
                    _uiState.value = AuthUiState.Error(it.message ?: "Reset password failed")
                }
        }
    }

    fun resetState() {
        _uiState.value = AuthUiState.Idle
    }

    fun checkLoginStatus(onStatusChecked: (isLoggedIn: Boolean) -> Unit) {
        viewModelScope.launch {
            if (authRepository.isUserLoggedIn()) {
                authRepository.getProfile()
                    .onSuccess {
                        onStatusChecked(true)
                    }
                    .onFailure { throwable ->
                        val cause = throwable.cause
                        val isUnauthorized = if (throwable is retrofit2.HttpException) {
                            throwable.code() == 401 || throwable.code() == 403
                        } else if (cause is retrofit2.HttpException) {
                            cause.code() == 401 || cause.code() == 403
                        } else {
                            // If the message contains "401" or "403" or "unauthorized" as a fallback,
                            // check that. But typically the cause check will succeed.
                            throwable.message?.contains("401") == true || 
                                throwable.message?.contains("403") == true ||
                                throwable.message?.contains("unauthorized", ignoreCase = true) == true
                        }

                        if (isUnauthorized) {
                            sessionManager.clearSession()
                            onStatusChecked(false)
                        } else {
                            // Network error or server offline: treat as logged in (offline fallback mode)
                            onStatusChecked(true)
                        }
                    }
            } else {
                onStatusChecked(false)
            }
        }
    }
}
