package com.saferoam.app.feature.checkin

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.CheckinResponse
import com.saferoam.app.data.remote.dto.CreateCheckinRequest
import com.saferoam.app.domain.repository.CheckinRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface CheckinUiState {
    object Idle : CheckinUiState
    object Loading : CheckinUiState
    data class Success(val checkins: List<CheckinResponse>) : CheckinUiState
    data class Error(val message: String) : CheckinUiState
}

@HiltViewModel
class CheckinViewModel @Inject constructor(
    private val checkinRepository: CheckinRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<CheckinUiState>(CheckinUiState.Idle)
    val uiState: StateFlow<CheckinUiState> = _uiState.asStateFlow()

    private val _selectedCheckin = MutableStateFlow<CheckinResponse?>(null)
    val selectedCheckin: StateFlow<CheckinResponse?> = _selectedCheckin.asStateFlow()

    fun selectCheckin(checkin: CheckinResponse?) {
        _selectedCheckin.value = checkin
    }

    fun getCheckinById(id: String) {
        viewModelScope.launch {
            _uiState.value = CheckinUiState.Loading
            checkinRepository.getCheckins()
                .onSuccess { list ->
                    val found = list.find { it.id == id }
                    _selectedCheckin.value = found
                    _uiState.value = CheckinUiState.Success(list)
                }
                .onFailure {
                    _uiState.value = CheckinUiState.Error(it.message ?: "Failed to fetch check-in details")
                }
        }
    }

    fun fetchCheckins() {
        viewModelScope.launch {
            _uiState.value = CheckinUiState.Loading
            checkinRepository.getCheckins()
                .onSuccess {
                    _uiState.value = CheckinUiState.Success(it)
                }
                .onFailure {
                    _uiState.value = CheckinUiState.Error(it.message ?: "Failed to load check-ins")
                }
        }
    }

    fun createCheckin(minutes: Int, message: String, contactIds: List<String>, onCompleted: () -> Unit) {
        viewModelScope.launch {
            if (contactIds.isEmpty()) {
                _uiState.value = CheckinUiState.Error("Validation failed: At least one contact must be selected.")
                return@launch
            }
            _uiState.value = CheckinUiState.Loading
            // Calculate ISO deadline string
            val deadlineMillis = System.currentTimeMillis() + (minutes * 60 * 1000)
            val sdf = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }
            val deadlineStr = sdf.format(java.util.Date(deadlineMillis))

            val request = CreateCheckinRequest(
                deadline = deadlineStr,
                message = if (message.isBlank()) null else message,
                contactIds = contactIds
            )
            checkinRepository.createCheckin(request)
                .onSuccess {
                    fetchCheckins()
                    onCompleted()
                }
                .onFailure {
                    _uiState.value = CheckinUiState.Error(it.message ?: "Failed to set check-in switch")
                }
        }
    }

    fun confirmCheckin(id: String, onCompleted: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = CheckinUiState.Loading
            checkinRepository.confirmCheckin(id)
                .onSuccess {
                    fetchCheckins()
                    onCompleted()
                }
                .onFailure {
                    _uiState.value = CheckinUiState.Error(it.message ?: "Failed to confirm check-in")
                }
        }
    }

    fun cancelCheckin(id: String, onCompleted: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = CheckinUiState.Loading
            checkinRepository.cancelCheckin(id)
                .onSuccess {
                    fetchCheckins()
                    onCompleted()
                }
                .onFailure {
                    _uiState.value = CheckinUiState.Error(it.message ?: "Failed to cancel check-in")
                }
        }
    }
}
