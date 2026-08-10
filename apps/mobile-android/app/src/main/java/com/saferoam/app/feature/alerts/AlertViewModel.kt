package com.saferoam.app.feature.alerts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.saferoam.app.data.remote.dto.AlertResponse
import com.saferoam.app.data.remote.dto.EmergencyAlertResponse
import com.saferoam.app.domain.repository.AlertRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface AlertsUiState {
    object Idle : AlertsUiState
    object Loading : AlertsUiState
    data class Success(val alerts: List<AlertResponse>) : AlertsUiState
    data class Error(val message: String) : AlertsUiState
}

sealed interface TrackingUiState {
    object Idle : TrackingUiState
    object Loading : TrackingUiState
    data class Success(val emergency: EmergencyAlertResponse) : TrackingUiState
    data class Error(val message: String) : TrackingUiState
}

@HiltViewModel
class AlertViewModel @Inject constructor(
    private val alertRepository: AlertRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<AlertsUiState>(AlertsUiState.Idle)
    val uiState: StateFlow<AlertsUiState> = _uiState.asStateFlow()

    private val _trackingUiState = MutableStateFlow<TrackingUiState>(TrackingUiState.Idle)
    val trackingUiState: StateFlow<TrackingUiState> = _trackingUiState.asStateFlow()

    private val _selectedAlert = MutableStateFlow<AlertResponse?>(null)
    val selectedAlert: StateFlow<AlertResponse?> = _selectedAlert.asStateFlow()

    fun fetchAlerts(unreadOnly: Boolean = false) {
        viewModelScope.launch {
            _uiState.value = AlertsUiState.Loading
            alertRepository.getAlerts(unread = if (unreadOnly) "true" else null)
                .onSuccess {
                    _uiState.value = AlertsUiState.Success(it)
                }
                .onFailure {
                    _uiState.value = AlertsUiState.Error(it.message ?: "Failed to load alerts")
                }
        }
    }

    fun fetchAlertDetails(id: String) {
        viewModelScope.launch {
            alertRepository.getAlertDetails(id)
                .onSuccess {
                    _selectedAlert.value = it
                }
                .onFailure {
                    _selectedAlert.value = null
                }
        }
    }

    fun markAllRead() {
        viewModelScope.launch {
            alertRepository.markAlertsRead()
                .onSuccess {
                    fetchAlerts()
                }
        }
    }

    fun deleteAlert(id: String, onComplete: () -> Unit) {
        viewModelScope.launch {
            alertRepository.deleteAlert(id)
                .onSuccess {
                    fetchAlerts()
                    onComplete()
                }
        }
    }

    fun fetchEmergencyByToken(token: String) {
        viewModelScope.launch {
            _trackingUiState.value = TrackingUiState.Loading
            alertRepository.getEmergencyByToken(token)
                .onSuccess {
                    _trackingUiState.value = TrackingUiState.Success(it)
                }
                .onFailure {
                    _trackingUiState.value = TrackingUiState.Error(it.message ?: "Invalid or expired tracking token")
                }
        }
    }

    fun acknowledgeEmergency(token: String, contactName: String?, outcome: String, onComplete: () -> Unit) {
        viewModelScope.launch {
            alertRepository.acknowledgeEmergencyByToken(token, contactName, outcome)
                .onSuccess {
                    onComplete()
                }
        }
    }

    fun triggerTestAlert(contactId: String, onComplete: (String) -> Unit) {
        viewModelScope.launch {
            alertRepository.testAlert(contactId)
                .onSuccess {
                    onComplete("Test alert sent to contact.")
                }
                .onFailure {
                    onComplete("Failed: ${it.message}")
                }
        }
    }
}
