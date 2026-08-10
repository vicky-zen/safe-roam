package com.saferoam.app.feature.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.ActiveSessionSummary
import com.saferoam.app.data.remote.dto.ContactResponse
import com.saferoam.app.domain.repository.AuthRepository
import com.saferoam.app.domain.repository.ContactRepository
import com.saferoam.app.domain.repository.SessionRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface HomeUiState {
    object Loading : HomeUiState
    data class Success(val activeSession: ActiveSessionSummary?) : HomeUiState
    data class Error(val message: String) : HomeUiState
}

@HiltViewModel
class HomeViewModel @Inject constructor(
    private val sessionRepository: SessionRepository,
    private val contactRepository: ContactRepository,
    private val authRepository: AuthRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<HomeUiState>(HomeUiState.Loading)
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    private val _contacts = MutableStateFlow<List<ContactResponse>>(emptyList())
    val contacts: StateFlow<List<ContactResponse>> = _contacts.asStateFlow()

    private val _userName = MutableStateFlow<String>("")
    val userName: StateFlow<String> = _userName.asStateFlow()

    private val _isRefreshing = MutableStateFlow(false)
    val isRefreshing: StateFlow<Boolean> = _isRefreshing.asStateFlow()

    init {
        refreshHomeData()
    }

    fun fetchActiveSession() {
        viewModelScope.launch {
            _uiState.value = HomeUiState.Loading
            sessionRepository.getActiveSession()
                .onSuccess {
                    _uiState.value = HomeUiState.Success(it)
                }
                .onFailure {
                    if (it.message?.contains("404") == true || it.message?.contains("no active session") == true) {
                        _uiState.value = HomeUiState.Success(null)
                    } else {
                        _uiState.value = HomeUiState.Error(it.message ?: "Failed to fetch active session")
                    }
                }
        }
    }

    fun refreshHomeData() {
        viewModelScope.launch {
            _isRefreshing.value = true
            
            // 1. Fetch active session
            sessionRepository.getActiveSession()
                .onSuccess {
                    _uiState.value = HomeUiState.Success(it)
                }
                .onFailure {
                    if (it.message?.contains("404") == true || it.message?.contains("no active session") == true) {
                        _uiState.value = HomeUiState.Success(null)
                    } else {
                        _uiState.value = HomeUiState.Error(it.message ?: "Failed to fetch active session")
                    }
                }

            // 2. Fetch profile info
            authRepository.getProfile().onSuccess { profile ->
                _userName.value = profile.name
            }

            // 3. Fetch contacts
            contactRepository.getContacts().onSuccess { list ->
                _contacts.value = list
            }

            _isRefreshing.value = false
        }
    }

    fun endActiveSession(id: String) {
        viewModelScope.launch {
            _uiState.value = HomeUiState.Loading
            sessionRepository.endSession(id)
                .onSuccess {
                    refreshHomeData()
                }
                .onFailure {
                    _uiState.value = HomeUiState.Error(it.message ?: "Failed to end session")
                }
        }
    }
}
